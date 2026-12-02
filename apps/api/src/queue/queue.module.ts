import { BullModule } from '@nestjs/bullmq';
import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env';
import { redisConnectionFromUrl } from './redis-connection';

/** Background job queues. Processors run in the worker process (main.worker.ts). */
export const QUEUES = {
  /** Parse, chunk, tag and index policy versions (milestone 2). */
  ingestion: 'ingestion',
  /** Handoff summaries and HR reply drafts for escalations (milestone 4). */
  handoff: 'handoff',
  /** Obligation extraction, comparison and re-checks (milestone 6). */
  compliance: 'compliance',
  /** Eval runs (milestone 5). */
  evaluation: 'evaluation',
  /** Nightly metrics and review sampling (milestone 5). */
  metrics: 'metrics',
} as const;

@Global()
@Module({
  imports: [
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        connection: redisConnectionFromUrl(config.get('REDIS_URL', { infer: true })),
        prefix: config.get('QUEUE_PREFIX', { infer: true }),
      }),
    }),
    BullModule.registerQueue(...Object.values(QUEUES).map((name) => ({ name }))),
  ],
  exports: [BullModule],
})
export class QueueModule {}
