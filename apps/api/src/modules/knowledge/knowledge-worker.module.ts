import { Module } from '@nestjs/common';
import { IngestionProcessor } from './ingestion.processor';
import { KnowledgeCoreModule } from './knowledge-core.module';

@Module({
  imports: [KnowledgeCoreModule],
  providers: [IngestionProcessor],
})
export class KnowledgeWorkerModule {}
