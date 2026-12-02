import { Module } from '@nestjs/common';
import { HandoffQueueModule } from '../escalations/handoff.queue';
import { HrmsModule } from '../hrms/hrms.module';
import { RetrievalModule } from '../retrieval/retrieval.module';
import { AnswerEngine } from './answer-engine';
import { ChatController } from './chat.controller';
import { ChatPipelineService } from './chat-pipeline.service';
import { ConversationsService } from './conversations.service';
import { UnderstandService } from './understand.service';

@Module({
  imports: [HrmsModule, RetrievalModule, HandoffQueueModule],
  controllers: [ChatController],
  providers: [ConversationsService, UnderstandService, AnswerEngine, ChatPipelineService],
  exports: [ConversationsService, AnswerEngine],
})
export class ChatModule {}
