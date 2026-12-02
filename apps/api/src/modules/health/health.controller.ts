import { InjectQueue } from '@nestjs/bullmq';
import { Controller, Get, Inject, Res } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { sql } from 'drizzle-orm';
import type { Response } from 'express';
import type { Db } from '@hr/db';
import { DB } from '../../db/db.module';
import { QUEUES } from '../../queue/queue.module';
import { Public } from '../auth/decorators/public.decorator';
import { EMBEDDING_PROVIDER, LLM_PROVIDER, type EmbeddingProvider, type LlmProvider } from '../llm/llm.types';

type Status = 'up' | 'down';

@Controller('health')
export class HealthController {
  constructor(
    @Inject(DB) private readonly db: Db,
    @InjectQueue(QUEUES.ingestion) private readonly queue: Queue,
    @Inject(LLM_PROVIDER) private readonly llm: LlmProvider,
    @Inject(EMBEDDING_PROVIDER) private readonly embeddings: EmbeddingProvider,
  ) {}

  /**
   * 503 when the database or Redis is down (the app can't work).
   * 200 with status "degraded" when only the model servers are down (the app runs, but answers hand off).
   */
  @Public()
  @Get()
  async check(@Res({ passthrough: true }) res: Response) {
    const [database, redis, llm, embeddings] = await Promise.all([
      probe(async () => {
        await this.db.execute(sql`select 1`);
      }),
      probe(async () => {
        // Any round trip proves Redis is reachable; this one is cheap and uses the public API.
        await this.queue.getJobCounts('waiting');
      }),
      probe(async () => {
        if (!(await this.llm.ping())) throw new Error('unreachable');
      }),
      probe(async () => {
        if (!(await this.embeddings.ping())) throw new Error('unreachable');
      }),
    ]);

    const coreUp = database === 'up' && redis === 'up';
    if (!coreUp) res.status(503);
    return {
      status: !coreUp ? 'down' : llm === 'up' && embeddings === 'up' ? 'ok' : 'degraded',
      checks: { database, redis, llm, embeddings },
      models: { llm: this.llm.modelId, embeddings: this.embeddings.modelId },
    };
  }
}

async function probe(fn: () => Promise<void>, timeoutMs = 3_000): Promise<Status> {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      fn(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
      }),
    ]);
    return 'up';
  } catch {
    return 'down';
  } finally {
    clearTimeout(timer);
  }
}
