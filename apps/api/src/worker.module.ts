import { Module } from '@nestjs/common';
import { CoreModule } from './core.module';
import { QualityWorkerModule } from './modules/evaluation/quality-worker.module';
import { EscalationsWorkerModule } from './modules/escalations/escalations-worker.module';
import { KnowledgeWorkerModule } from './modules/knowledge/knowledge-worker.module';

/**
 * Background job processors: ingestion (M2); handoff summaries and drafts (M4); metrics and evaluation (M5); compliance (M6).
 */
@Module({
  imports: [CoreModule, KnowledgeWorkerModule, EscalationsWorkerModule, QualityWorkerModule],
})
export class WorkerModule {}
