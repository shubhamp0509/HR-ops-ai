import { InjectQueue } from '@nestjs/bullmq';
import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { asc, desc, eq, inArray } from 'drizzle-orm';
import { evalCases, evalResults, evalRuns, users, type Db } from '@hr/db';
import type { AuthUser, EvalResultView, EvalRunDetail, EvalRunSummary, StartEvalRunRequest } from '@hr/shared';
import { DB } from '../../db/db.module';
import { QUEUES } from '../../queue/queue.module';
import { DatasetError } from './datasets';
import { EvalRunner, type RunParams } from './eval-runner.service';

export type EvalJob = { runId: string; params: RunParams };

@Injectable()
export class QualityService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @InjectQueue(QUEUES.evaluation) private readonly queue: Queue<EvalJob>,
    private readonly runner: EvalRunner,
  ) {}

  async listRuns(limit = 20): Promise<EvalRunSummary[]> {
    const rows = await this.db
      .select({ run: evalRuns, triggeredByName: users.name })
      .from(evalRuns)
      .leftJoin(users, eq(users.id, evalRuns.triggeredByUserId))
      .orderBy(desc(evalRuns.startedAt))
      .limit(limit);
    return rows.map(({ run, triggeredByName }) => toSummary(run, triggeredByName));
  }

  async getRun(id: string): Promise<EvalRunDetail> {
    const [row] = await this.db
      .select({ run: evalRuns, triggeredByName: users.name })
      .from(evalRuns)
      .leftJoin(users, eq(users.id, evalRuns.triggeredByUserId))
      .where(eq(evalRuns.id, id));
    if (!row) throw new NotFoundException('Eval run not found');
    const results = await this.db
      .select({ r: evalResults, c: evalCases })
      .from(evalResults)
      .innerJoin(evalCases, eq(evalCases.id, evalResults.caseId))
      .where(eq(evalResults.runId, id))
      .orderBy(asc(evalCases.dataset), asc(evalCases.externalId));
    return {
      ...toSummary(row.run, row.triggeredByName),
      results: results.map(({ r, c }): EvalResultView => ({
        id: r.id,
        caseId: c.externalId,
        dataset: c.dataset,
        question: c.question,
        expected: c.expectedOutcome,
        outcome: r.outcome,
        answer: r.answer,
        citations: r.citations,
        passed: r.passed,
        critical: r.critical,
        failures: r.failures,
        warnings: r.warnings,
        confidence: r.confidence,
        sensitivity: r.sensitivity,
        latencyMs: r.latencyMs,
      })),
    };
  }

  /** Queues a run for the worker. One at a time: runs share one CPU-bound model server. */
  async startRun(user: AuthUser, body: StartEvalRunRequest): Promise<EvalRunSummary> {
    const [active] = await this.db.select({ id: evalRuns.id }).from(evalRuns).where(inArray(evalRuns.status, ['queued', 'running'])).limit(1);
    if (active) throw new ConflictException('An eval run is already in progress.');
    let created: { runId: string };
    try {
      created = await this.runner.createRun(body, user.id);
    } catch (err) {
      if (err instanceof DatasetError) throw new BadRequestException(err.message);
      throw err;
    }
    await this.queue.add('run', { runId: created.runId, params: body }, { attempts: 1, removeOnComplete: 100, removeOnFail: 100 });
    return (await this.listRuns(1))[0]!;
  }
}

function toSummary(run: typeof evalRuns.$inferSelect, triggeredByName: string | null): EvalRunSummary {
  return {
    id: run.id,
    status: run.status,
    model: run.model,
    promptVersion: run.promptVersion,
    datasets: run.datasets,
    caseCount: run.caseCount,
    passedCount: run.passedCount,
    accuracy: run.accuracy,
    sensitivityRecall: run.sensitivityRecall,
    criticalErrors: run.criticalErrors,
    passed: run.passed,
    breakdown: run.breakdown,
    latencyMs: run.latencyMs ?? null,
    error: run.error,
    triggeredBy: run.triggeredByUserId ? { id: run.triggeredByUserId, name: triggeredByName ?? 'Unknown' } : null,
    startedAt: run.startedAt.toISOString(),
    finishedAt: run.finishedAt?.toISOString() ?? null,
  };
}
