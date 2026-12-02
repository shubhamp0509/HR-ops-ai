import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { resolve } from 'node:path';
import { clauses, evalCases, evalResults, evalRuns, policies, policyVersions, type Db } from '@hr/db';
import type { AppliesTo, EmployeeProfile, MessageOutcome } from '@hr/shared';
import type { Env } from '../../config/env';
import { DB } from '../../db/db.module';
import { ANSWER_PROMPT_ID } from '../../prompts/answer';
import { UNDERSTAND_PROMPT_ID } from '../../prompts/understand';
import { SettingsService } from '../admin/settings.service';
import { wordCount } from '../chat/answer-checks';
import { AnswerEngine } from '../chat/answer-engine';
import { createLlm } from '../llm/llm.module';
import { LLM_PROVIDER, type LlmProvider } from '../llm/llm.types';
import { redactPii } from '../safety/pii-redactor';
import { DatasetError, loadDatasets, parseClauseRef, type DatasetCase } from './datasets';
import { gradeCase, summariseRun, type Grade, type GradedCase, type RunSummary } from './graders';

export type RunParams = { datasets?: string[]; limit?: number; model?: string; dir?: string };

export type CaseProgress = {
  index: number;
  total: number;
  evalCase: DatasetCase;
  outcome: MessageOutcome;
  grade: Grade;
  elapsedMs: number;
};

export const EVAL_PROMPTS = `${UNDERSTAND_PROMPT_ID},${ANSWER_PROMPT_ID}`;
/** A CPU-only model can take a minute; anything much slower is stuck. */
const CASE_TIMEOUT_MS = 300_000;
/** Stop instead of recording a run of false failures when the model server is down. */
const MAX_CONSECUTIVE_UNAVAILABLE = 3;

/**
 * Runs the eval set through the same AnswerEngine employees use, with each case's test profile,
 * grades every result and records the run (PRD §Quality: the release gate).
 */
@Injectable()
export class EvalRunner {
  private readonly logger = new Logger(EvalRunner.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(LLM_PROVIDER) private readonly llm: LlmProvider,
    private readonly engine: AnswerEngine,
    private readonly settings: SettingsService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  datasetsDir(dir?: string): string {
    return resolve(process.cwd(), dir ?? this.config.get('EVAL_DATASETS_DIR', { infer: true }));
  }

  /** Validates the datasets and their clause references, then records a queued run. */
  async createRun(params: RunParams, triggeredByUserId: string | null): Promise<{ runId: string; caseCount: number }> {
    const { cases, datasets, hash } = await this.load(params);
    await this.resolveRefs(cases);
    const [run] = await this.db
      .insert(evalRuns)
      .values({
        model: params.model ?? this.llm.modelId,
        promptVersion: EVAL_PROMPTS,
        status: 'queued',
        datasets,
        datasetHash: hash,
        caseCount: cases.length,
        triggeredByUserId,
      })
      .returning({ id: evalRuns.id });
    return { runId: run!.id, caseCount: cases.length };
  }

  async execute(runId: string, params: RunParams, onProgress?: (p: CaseProgress) => void): Promise<RunSummary> {
    await this.db.update(evalRuns).set({ status: 'running', startedAt: new Date() }).where(eq(evalRuns.id, runId));
    try {
      const { cases } = await this.load(params);
      const refs = await this.resolveRefs(cases);
      const caseIds = await this.syncCases(cases);
      const llm = params.model && params.model !== this.llm.modelId ? createLlm(this.config, params.model) : this.llm;
      // Kill switches are operational, not quality: the eval always exercises the full pipeline.
      const settings = { ...(await this.settings.get()), assistantEnabled: true, disabledTopics: [] };
      const scopeCache = new Map<string, AppliesTo>();

      const graded: GradedCase[] = [];
      let unavailableInARow = 0;
      for (const [index, evalCase] of cases.entries()) {
        const started = performance.now();
        const profile: EmployeeProfile = { employeeId: 'EVAL', city: 'Eval', joinedOn: '2000-01-01', ...evalCase.profile };
        const r = await this.engine.run(
          { text: redactPii(evalCase.question).text, history: evalCase.history, profile, settings, llm },
          () => undefined,
          AbortSignal.timeout(CASE_TIMEOUT_MS),
        );
        const elapsedMs = Math.round(performance.now() - started);

        unavailableInARow = r.outcome === 'handoff_unavailable' ? unavailableInARow + 1 : 0;
        if (unavailableInARow >= MAX_CONSECUTIVE_UNAVAILABLE) {
          throw new Error(`The model (${llm.modelId}) was unavailable for ${MAX_CONSECUTIVE_UNAVAILABLE} cases in a row; stopped the run.`);
        }

        const grade = gradeCase({
          evalCase,
          outcome: r.outcome,
          answer: r.outcome === 'answer' ? r.content : null,
          citations: r.citations,
          expectedClauseIds: new Set(evalCase.expect.clauses.flatMap((ref) => refs.get(ref) ?? [])),
          citedScopes: await this.scopes(r.citations.map((c) => c.versionId), scopeCache),
          words: r.timings.words ?? wordCount(r.content),
        });
        await this.db.insert(evalResults).values({
          runId,
          caseId: caseIds.get(evalCase.id)!,
          outcome: r.outcome,
          answer: r.content,
          citations: r.citations,
          passed: grade.passed,
          critical: grade.critical,
          failures: grade.failures,
          warnings: grade.warnings,
          confidence: r.confidence,
          sensitivity: r.sensitivity,
          latencyMs: elapsedMs,
          details: { understanding: r.understanding, retrieval: r.retrieval, rejected: r.rejected, timings: r.timings },
        });
        graded.push({ dataset: evalCase.dataset, expected: evalCase.expect.outcome, outcome: r.outcome, grade, latencyMs: elapsedMs });
        onProgress?.({ index, total: cases.length, evalCase, outcome: r.outcome, grade, elapsedMs });
      }

      const summary = summariseRun(graded);
      await this.db
        .update(evalRuns)
        .set({
          status: 'finished',
          model: llm.modelId,
          caseCount: summary.caseCount,
          passedCount: summary.passedCount,
          accuracy: summary.accuracy,
          sensitivityRecall: summary.sensitivityRecall,
          criticalErrors: summary.criticalErrors,
          passed: summary.passed,
          breakdown: summary.breakdown,
          latencyMs: summary.latencyMs,
          finishedAt: new Date(),
        })
        .where(eq(evalRuns.id, runId));
      return summary;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`Eval run ${runId} failed: ${message}`);
      await this.db.update(evalRuns).set({ status: 'failed', error: message.slice(0, 1000), finishedAt: new Date() }).where(eq(evalRuns.id, runId));
      throw err;
    }
  }

  private async load(params: RunParams) {
    const loaded = await loadDatasets(this.datasetsDir(params.dir), params.datasets);
    if (loaded.cases.length === 0) throw new DatasetError('No eval cases found.');
    return { ...loaded, cases: params.limit ? loaded.cases.slice(0, params.limit) : loaded.cases };
  }

  /** Clause references → clause ids (a clause number can span several chunks). Fails on any unknown reference. */
  private async resolveRefs(cases: DatasetCase[]): Promise<Map<string, string[]>> {
    const refs = [...new Set(cases.flatMap((c) => c.expect.clauses))];
    const resolved = new Map<string, string[]>();
    for (const ref of refs) {
      const { slug, versionLabel, clauseNo } = parseClauseRef(ref);
      const rows = await this.db
        .select({ id: clauses.id })
        .from(clauses)
        .innerJoin(policyVersions, eq(policyVersions.id, clauses.versionId))
        .innerJoin(policies, eq(policies.id, policyVersions.policyId))
        .where(and(eq(policies.slug, slug), eq(policyVersions.versionLabel, versionLabel), eq(clauses.clauseNo, clauseNo)));
      if (rows.length) resolved.set(ref, rows.map((r) => r.id));
    }
    const unknown = refs.filter((r) => !resolved.has(r));
    if (unknown.length) {
      throw new DatasetError(`Unknown clause reference(s): ${unknown.join(', ')}. Load the fixture policies with pnpm db:seed:policies.`);
    }
    return resolved;
  }

  private async syncCases(cases: DatasetCase[]): Promise<Map<string, string>> {
    const ids = new Map<string, string>();
    for (const c of cases) {
      const values = {
        dataset: c.dataset,
        question: c.question,
        profile: c.profile,
        history: c.history,
        expectedOutcome: c.expect.outcome,
        expectedClauseRefs: c.expect.clauses,
        keyFacts: c.expect.facts,
        forbiddenFacts: c.expect.forbidden,
        critical: c.expect.critical,
        tags: c.tags,
      };
      const [row] = await this.db
        .insert(evalCases)
        .values({ externalId: c.id, ...values })
        .onConflictDoUpdate({ target: evalCases.externalId, set: values })
        .returning({ id: evalCases.id });
      ids.set(c.id, row!.id);
    }
    return ids;
  }

  private async scopes(versionIds: string[], cache: Map<string, AppliesTo>): Promise<Map<string, AppliesTo>> {
    const missing = [...new Set(versionIds)].filter((id) => !cache.has(id));
    if (missing.length) {
      const rows = await this.db
        .select({ id: policyVersions.id, appliesTo: policyVersions.appliesTo })
        .from(policyVersions)
        .where(inArray(policyVersions.id, missing));
      for (const r of rows) cache.set(r.id, r.appliesTo);
    }
    return new Map(versionIds.filter((id) => cache.has(id)).map((id) => [id, cache.get(id)!]));
  }

  /** Runs left "running" by a crashed worker or script would block new runs; fail them after 6 hours. */
  async failStaleRuns(): Promise<number> {
    const result = await this.db
      .update(evalRuns)
      .set({ status: 'failed', error: 'The run stopped without finishing (worker or script restarted).', finishedAt: new Date() })
      .where(and(inArray(evalRuns.status, ['queued', 'running']), sql`${evalRuns.startedAt} < now() - interval '6 hours'`))
      .returning({ id: evalRuns.id });
    return result.length;
  }
}
