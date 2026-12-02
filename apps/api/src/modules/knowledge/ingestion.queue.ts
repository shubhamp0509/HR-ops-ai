import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { QUEUES } from '../../queue/queue.module';

export type IngestionJobName = 'parse' | 'index' | 'retire-expired';
export type IngestionJobData = { versionId?: string };

/** Enqueues ingestion work for the worker process. */
@Injectable()
export class IngestionQueue {
  constructor(@InjectQueue(QUEUES.ingestion) private readonly queue: Queue<IngestionJobData>) {}

  async parse(versionId: string): Promise<void> {
    // Parsing is deterministic: a failure won't fix itself on retry.
    await this.queue.add('parse', { versionId }, { attempts: 1, removeOnComplete: 500, removeOnFail: 1000 });
  }

  async index(versionId: string): Promise<void> {
    // Embedding servers do hiccup: retry with backoff.
    await this.queue.add(
      'index',
      { versionId },
      { attempts: 3, backoff: { type: 'exponential', delay: 5_000 }, removeOnComplete: 500, removeOnFail: 1000 },
    );
  }
}
