import { Module } from '@nestjs/common';
import { HrmsModule } from '../hrms/hrms.module';
import { RetrievalModule } from '../retrieval/retrieval.module';
import { HandoffProcessor } from './handoff.processor';
import { HandoffService } from './handoff.service';

/** Background side of handoffs: summaries and reply drafts. */
@Module({
  imports: [HrmsModule, RetrievalModule],
  providers: [HandoffService, HandoffProcessor],
  exports: [HandoffService],
})
export class EscalationsWorkerModule {}
