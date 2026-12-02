import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { QUEUES } from '../../queue/queue.module';
import type { IngestionJobData } from './ingestion.queue';
import { IngestionService } from './ingestion.service';

/** Runs in the worker process only. */
@Processor(QUEUES.ingestion, { concurrency: 2 })
export class IngestionProcessor extends WorkerHost implements OnApplicationBootstrap {
  private readonly logger = new Logger(IngestionProcessor.name);

  constructor(
    private readonly ingestion: IngestionService,
    @InjectQueue(QUEUES.ingestion) private readonly queue: Queue<IngestionJobData>,
  ) {
    super();
  }

  async onApplicationBootstrap(): Promise<void> {
    // Retire versions whose replacement has taken effect, shortly after midnight India time.
    await this.queue.upsertJobScheduler(
      'retire-expired-versions',
      { pattern: '5 0 * * *', tz: 'Asia/Kolkata' },
      { name: 'retire-expired', data: {} },
    );
  }

  async process(job: Job<IngestionJobData>): Promise<unknown> {
    const started = Date.now();
    try {
      const result = await this.run(job);
      this.logger.log(`${job.name} ${job.data.versionId ?? ''} done in ${Date.now() - started} ms`);
      return result;
    } catch (err) {
      const finalAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
      this.logger.error(`${job.name} ${job.data.versionId ?? ''} failed (attempt ${job.attemptsMade + 1}): ${(err as Error).message}`);
      if (finalAttempt && job.data.versionId) await this.ingestion.recordFailure(job.data.versionId, err);
      throw err;
    }
  }

  private run(job: Job<IngestionJobData>): Promise<unknown> {
    switch (job.name) {
      case 'parse':
        return this.ingestion.parseVersion(required(job.data.versionId));
      case 'index':
        return this.ingestion.indexVersion(required(job.data.versionId));
      case 'retire-expired':
        return this.ingestion.retireExpired().then((retired) => ({ retired }));
      default:
        throw new Error(`Unknown ingestion job "${job.name}"`);
    }
  }
}

function required(versionId: string | undefined): string {
  if (!versionId) throw new Error('Job is missing versionId');
  return versionId;
}
