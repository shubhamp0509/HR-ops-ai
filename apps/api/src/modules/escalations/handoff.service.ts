import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, asc, eq, isNull, ne, or } from 'drizzle-orm';
import { escalations, messages, users, type Db } from '@hr/db';
import type { HandoffTask } from '@hr/shared';
import { DB } from '../../db/db.module';
import { buildHandoffSummaryMessages, HANDOFF_SUMMARY_PROMPT_ID, HandoffSummarySchema } from '../../prompts/handoff-summary';
import { buildHrDraftMessages, HR_DRAFT_PROMPT_ID } from '../../prompts/hr-draft';
import { SettingsService } from '../admin/settings.service';
import { AuditService } from '../audit/audit.service';
import { toSources } from '../chat/answer-checks';
import { retrievalConfidence } from '../chat/confidence';
import { HRMS_ADAPTER, type HrmsAdapter } from '../hrms/hrms.adapter';
import { todayInIndia } from '../knowledge/domain';
import { LLM_PROVIDER, type LlmProvider } from '../llm/llm.types';
import { HybridRetriever } from '../retrieval/hybrid-retriever';
import type { HandoffJobData } from './handoff.queue';
import {
  buildTranscript,
  draftQuery,
  draftWarnings,
  handoffReasonText,
  SENSITIVE_TOPIC_TEXT,
  summaryLines,
  tidyDraft,
  withStableMarkers,
  type TranscriptMessage,
} from './handoff-text';

type Escalation = typeof escalations.$inferSelect;

export type PrepareResult = { failed: HandoffTask[]; errors: string[] };

/**
 * Writes the handoff summary (AI-09) and the AI-drafted reply (AI-10) for an escalation.
 * Runs in the worker: on a CPU-only model each takes tens of seconds, and the employee shouldn't wait.
 */
@Injectable()
export class HandoffService {
  private readonly logger = new Logger(HandoffService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(HRMS_ADAPTER) private readonly hrms: HrmsAdapter,
    @Inject(LLM_PROVIDER) private readonly llm: LlmProvider,
    private readonly retriever: HybridRetriever,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  /** Runs the requested tasks. Work that succeeds is saved even if the other task fails. */
  async prepare(job: HandoffJobData): Promise<PrepareResult> {
    const [row] = await this.db
      .select({ escalation: escalations, employeeId: users.employeeId })
      .from(escalations)
      .innerJoin(users, eq(users.id, escalations.employeeUserId))
      .where(eq(escalations.id, job.escalationId));
    if (!row) {
      this.logger.warn(`Escalation ${job.escalationId} not found; skipping`);
      return { failed: [], errors: [] };
    }
    const e = row.escalation;
    if (e.status === 'resolved') return { failed: [], errors: [] };

    const history: TranscriptMessage[] = await this.db
      .select({ role: messages.role, content: messages.content, standaloneQuestion: messages.standaloneQuestion })
      .from(messages)
      .where(eq(messages.conversationId, e.conversationId))
      .orderBy(asc(messages.createdAt));

    const result: PrepareResult = { failed: [], errors: [] };
    const attempt = async (task: HandoffTask, fn: () => Promise<void>) => {
      try {
        await fn();
      } catch (err) {
        result.failed.push(task);
        result.errors.push(`${task === 'summary' ? 'Summary' : 'Draft'}: ${(err as Error).message}`);
      }
    };

    if (job.tasks.includes('summary') && (job.force || e.summaryStatus !== 'ready')) {
      await attempt('summary', () => this.summarise(e, history));
    }
    if (job.tasks.includes('draft')) {
      if (e.sensitiveCategory === 'self_harm') {
        // A person writes to someone at risk; the AI does not draft it.
        await this.db.update(escalations).set({ draftStatus: 'skipped' }).where(eq(escalations.id, e.id));
      } else if (job.force || e.draftStatus !== 'ready') {
        await attempt('draft', () => this.draft(e, row.employeeId, history));
      }
    }
    if (result.failed.length === 0) await this.db.update(escalations).set({ aiError: null }).where(eq(escalations.id, e.id));
    return result;
  }

  /** Marks tasks failed after the last retry, so the inbox can show the error and offer a retry. */
  async recordFailure(escalationId: string, tasks: HandoffTask[], error: string): Promise<void> {
    const [e] = await this.db.select({ draftStatus: escalations.draftStatus }).from(escalations).where(eq(escalations.id, escalationId));
    if (!e) return;
    await this.db
      .update(escalations)
      .set({
        aiError: error.slice(0, 1000),
        ...(tasks.includes('summary') ? { summaryStatus: 'failed' as const } : {}),
        ...(tasks.includes('draft') && e.draftStatus !== 'skipped' ? { draftStatus: 'failed' as const } : {}),
      })
      .where(eq(escalations.id, escalationId));
  }

  private async summarise(e: Escalation, history: TranscriptMessage[]): Promise<void> {
    let lines: string[];
    let promptVersion: string | null = null;
    if (!history.some((m) => m.role === 'employee')) {
      lines = ['The employee asked to talk to a person before asking a question.'];
    } else {
      const out = await this.llm.json(
        buildHandoffSummaryMessages({ reason: handoffReasonText(e.reason, e.sensitiveCategory), transcript: buildTranscript(history) }),
        HandoffSummarySchema,
        { schemaName: 'handoff_summary', maxTokens: 400, temperature: 0 },
      );
      lines = summaryLines(out.lines);
      if (lines.length === 0) throw new Error('The model returned an empty summary.');
      promptVersion = HANDOFF_SUMMARY_PROMPT_ID;
    }
    await this.db
      .update(escalations)
      .set({ summary: lines.join('\n'), summaryStatus: 'ready', summaryPromptVersion: promptVersion })
      .where(eq(escalations.id, e.id));
    await this.audit.record({
      actorUserId: null,
      action: 'escalation.summarised',
      entityType: 'escalation',
      entityId: e.id,
      payload: { promptVersion, model: promptVersion ? this.llm.modelId : null },
    });
  }

  private async draft(e: Escalation, employeeId: string, history: TranscriptMessage[]): Promise<void> {
    const [profile, settings] = await Promise.all([this.hrms.getProfile(employeeId), this.settings.get()]);
    const query = draftQuery(history);
    let results = profile && query ? (await this.retriever.search(query, { kind: 'employee', profile, asOf: todayInIndia() }, { topK: 4 })).results : [];
    // Same bar as answers (AI-04): weak matches would only tempt the model to cite the wrong clause.
    const confidence = retrievalConfidence(results);
    if (confidence < settings.confidenceThreshold) results = [];
    const { sources, citations } = withStableMarkers(toSources(results), e.draftCitations);

    const text = tidyDraft(
      await this.llm.complete(
        buildHrDraftMessages({
          transcript: buildTranscript(history),
          excerpts: sources,
          profile,
          sensitiveTopic: e.sensitiveCategory ? SENSITIVE_TOPIC_TEXT[e.sensitiveCategory] : null,
        }),
        { temperature: 0.2, maxTokens: 450 },
      ),
    );
    if (!text) throw new Error('The model returned an empty draft.');

    const warnings = draftWarnings(text, sources);
    const [saved] = await this.db
      .update(escalations)
      .set({
        aiDraft: text,
        aiDraftPromptVersion: HR_DRAFT_PROMPT_ID,
        draftStatus: 'ready',
        draftCitations: citations,
        draftWarnings: warnings,
        draftGeneratedAt: new Date(),
      })
      // The case may have turned into a self-harm case while the model was writing: then no draft.
      .where(and(eq(escalations.id, e.id), or(isNull(escalations.sensitiveCategory), ne(escalations.sensitiveCategory, 'self_harm'))))
      .returning({ id: escalations.id });
    if (!saved) return;
    await this.audit.record({
      actorUserId: null,
      action: 'escalation.drafted',
      entityType: 'escalation',
      entityId: e.id,
      payload: { promptVersion: HR_DRAFT_PROMPT_ID, model: this.llm.modelId, query, confidence, clauseIds: results.map((r) => r.clauseId), warnings },
    });
  }
}
