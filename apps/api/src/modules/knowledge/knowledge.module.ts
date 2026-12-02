import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MulterModule } from '@nestjs/platform-express';
import type { Env } from '../../config/env';
import { RetrievalModule } from '../retrieval/retrieval.module';
import { IngestionQueue } from './ingestion.queue';
import { PoliciesController } from './policies.controller';
import { PoliciesService } from './policies.service';
import { PolicyDocumentsController, VersionsController } from './versions.controller';
import { VersionsService } from './versions.service';

/** HTTP side of the knowledge base. Background work goes to the worker through IngestionQueue. */
@Module({
  imports: [
    RetrievalModule,
    MulterModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        limits: { fileSize: config.get('UPLOAD_MAX_MB', { infer: true }) * 1024 * 1024, files: 1, fields: 5 },
      }),
    }),
  ],
  controllers: [PoliciesController, VersionsController, PolicyDocumentsController],
  providers: [PoliciesService, VersionsService, IngestionQueue],
  exports: [PoliciesService, VersionsService],
})
export class KnowledgeModule {}
