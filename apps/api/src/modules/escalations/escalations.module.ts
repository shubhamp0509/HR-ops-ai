import { Module } from '@nestjs/common';
import { ChatModule } from '../chat/chat.module';
import { HrmsModule } from '../hrms/hrms.module';
import { HandoffQueueModule } from './handoff.queue';
import { InboxController } from './inbox.controller';
import { InboxService } from './inbox.service';

/** HTTP side of handoffs: the HR inbox. Summaries and drafts are written by the worker (EscalationsWorkerModule). */
@Module({
  imports: [ChatModule, HrmsModule, HandoffQueueModule],
  controllers: [InboxController],
  providers: [InboxService],
})
export class EscalationsModule {}
