import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { validateEnv } from './config/env';
import { DbModule } from './db/db.module';
import { SettingsModule } from './modules/admin/settings.module';
import { AuditModule } from './modules/audit/audit.module';
import { LlmModule } from './modules/llm/llm.module';
import { QueueModule } from './queue/queue.module';
import { StorageModule } from './storage/storage.module';

/** Infrastructure shared by the API and worker processes. */
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      // Apps run with their package as cwd; the .env lives at the repo root.
      envFilePath: ['.env', '../../.env'],
      validate: validateEnv,
    }),
    DbModule,
    QueueModule,
    LlmModule,
    StorageModule,
    AuditModule,
    SettingsModule,
  ],
})
export class CoreModule {}
