import { Module } from '@nestjs/common';
import { ChatModule } from '../chat/chat.module';
import { HrmsModule } from '../hrms/hrms.module';
import { EvalRunner } from './eval-runner.service';
import { ReviewService } from './review.service';

/** The eval runner and review queue: shared by the API, the worker and the eval script. */
@Module({
  imports: [ChatModule, HrmsModule],
  providers: [EvalRunner, ReviewService],
  exports: [EvalRunner, ReviewService],
})
export class QualityCoreModule {}
