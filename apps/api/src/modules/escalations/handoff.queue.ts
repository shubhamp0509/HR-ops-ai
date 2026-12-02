import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger, Module } from '@nestjs/common';
import type { Queue } from 'bullmq';
import type { HandoffTask } from '@hr/shared';
import { QUEUES } from '../../queue/queue.module';

export type HandoffJobData = {
  escalationId: string;
  tasks: HandoffTask[];
  /** Redo tasks that already succeeded (the agent asked for a new draft). */
  force: boolean;
};

/** How long a request waits for Redis before giving up on enqueueing. */
const ENQUEUE_TIMEOUT_MS = 3_000;

/** Enqueues handoff summaries and reply drafts for the worker. */
@Injectable()
export class HandoffQueue {
  private readonly logger = new Logger(HandoffQueue.name);

  constructor(@InjectQueue(QUEUES.handoff) private readonly queue: Queue<HandoffJobData>) {}

  /**
   * Never throws: the escalation is already saved, so a Redis outage must not fail the employee's
   * request. Unfinished work is picked up again when the worker starts, and the inbox offers a retry.
   */
  async request(escalationId: string, tasks: HandoffTask[] = ['summary', 'draft'], force = false): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        this.queue.add(
          'prepare',
          { escalationId, tasks, force },
          // The model server can hiccup: one retry, then the inbox shows the failure.
          { attempts: 2, backoff: { type: 'fixed', delay: 10_000 }, removeOnComplete: 500, removeOnFail: 1000 },
        ),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('timed out waiting for Redis')), ENQUEUE_TIMEOUT_MS);
        }),
      ]);
      return true;
    } catch (err) {
      this.logger.error(`Could not enqueue handoff work for escalation ${escalationId}: ${(err as Error).message}`);
      return false;
    } finally {
      clearTimeout(timer);
    }
  }
}

/** Imported by the chat module (new escalations) and the inbox (regenerate). */
@Module({ providers: [HandoffQueue], exports: [HandoffQueue] })
export class HandoffQueueModule {}
