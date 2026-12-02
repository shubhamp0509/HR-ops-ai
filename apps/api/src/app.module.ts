import { Module } from '@nestjs/common';
import { CoreModule } from './core.module';
import { AdminModule } from './modules/admin/admin.module';
import { AuthModule } from './modules/auth/auth.module';
import { ChatModule } from './modules/chat/chat.module';
import { EscalationsModule } from './modules/escalations/escalations.module';
import { HealthModule } from './modules/health/health.module';
import { HrmsModule } from './modules/hrms/hrms.module';
import { KnowledgeModule } from './modules/knowledge/knowledge.module';
import { QualityModule } from './modules/evaluation/quality.module';

@Module({
  imports: [CoreModule, AdminModule, AuthModule, HrmsModule, HealthModule, KnowledgeModule, ChatModule, EscalationsModule, QualityModule],
})
export class AppModule {}
