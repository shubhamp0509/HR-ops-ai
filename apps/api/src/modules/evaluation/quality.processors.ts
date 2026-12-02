import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { QUEUES } from '../../queue/queue.module';
import { EvalRunner } from './eval-runner.service';
import type { EvalJob } from './quality.service';
import { ReviewService } from './review.service';

/** One eval run at a time: they share one CPU-bound model server. */
@Processor(QUEUES.evaluation, { concurrency: 1 })
export class EvalProcessor extends WorkerHost implements OnApplicationBootstrap {
  private readonly logger = new Logger(EvalProcessor.name);

  constructor(private readonly runner: EvalRunner) {
    super();
  }

  async onApplicationBootstrap(): Promise<void> {
    const failed = await this.runner.failStaleRuns();
    if (failed) this.logger.warn(`Marked ${failed} stale eval run(s) as failed.`);
  }

  async process(job: Job<EvalJob>): Promise<unknown> {
    const { runId, params } = job.data;
    const summary = await this.runner.execute(runId, params, (p) => {
      if ((p.index + 1) % 10 === 0 || p.index + 1 === p.total) this.logger.log(`Eval ${runId}: ${p.index + 1}/${p.total}`);
    });
    this.logger.log(`Eval ${runId} finished: accuracy ${summary.accuracy}, critical ${summary.criticalErrors}, gate ${summary.passed ? 'PASS' : 'FAIL'}`);
    return summary;
  }
}

/** Weekly random sample of answers for HR review (PRD: 200 a week). */
@Processor(QUEUES.metrics)
export class MetricsProcessor extends WorkerHost implements OnApplicationBootstrap {
  private readonly logger = new Logger(MetricsProcessor.name);

  constructor(
    private readonly reviews: ReviewService,
    @InjectQueue(QUEUES.metrics) private readonly queue: Queue,
  ) {
    super();
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.queue.upsertJobScheduler('weekly-review-sample', { pattern: '0 7 * * 1', tz: 'Asia/Kolkata' }, { name: 'weekly-review-sample', data: {} });
  }

  async process(job: Job): Promise<unknown> {
    if (job.name !== 'weekly-review-sample') throw new Error(`Unknown metrics job "${job.name}"`);
    const added = await this.reviews.sampleWeekly();
    this.logger.log(`Weekly review sample: ${added} answer(s) added to the queue.`);
    return { added };
  }
}
