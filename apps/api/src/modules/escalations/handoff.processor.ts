import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { QUEUES } from '../../queue/queue.module';
import type { HandoffJobData } from './handoff.queue';
import { HandoffService, type PrepareResult } from './handoff.service';

/**
 * Runs in the worker process only. One job at a time: a CPU-bound model server handles one
 * generation at a time anyway, and queued work keeps its order.
 */
@Processor(QUEUES.handoff, { concurrency: 1 })
export class HandoffProcessor extends WorkerHost {
  private readonly logger = new Logger(HandoffProcessor.name);

  constructor(private readonly handoff: HandoffService) {
    super();
  }

  async process(job: Job<HandoffJobData>): Promise<unknown> {
    const started = Date.now();
    let result: PrepareResult;
    try {
      result = await this.handoff.prepare(job.data);
    } catch (err) {
      result = { failed: job.data.tasks, errors: [(err as Error).message] };
    }
    const label = `${job.data.tasks.join('+')} for escalation ${job.data.escalationId}`;
    if (result.failed.length === 0) {
      this.logger.log(`${label} done in ${Date.now() - started} ms`);
      return { ok: true };
    }

    const error = result.errors.join(' ');
    const finalAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
    this.logger.error(`${label} failed (attempt ${job.attemptsMade + 1}): ${error}`);
    if (finalAttempt) {
      await this.handoff.recordFailure(job.data.escalationId, result.failed, error);
    } else {
      // Retry only what failed: a summary that was saved shouldn't be written again.
      await job.updateData({ ...job.data, tasks: result.failed });
    }
    throw new Error(error);
  }
}
