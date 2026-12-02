import { Body, ConflictException, Controller, Get, HttpCode, Logger, Param, ParseUUIDPipe, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import {
  FeedbackRequestSchema,
  SendMessageRequestSchema,
  type AuthUser,
  type ChatStreamEvent,
  type ConversationDetail,
  type ConversationSummary,
  type FeedbackRequest,
  type SendMessageRequest,
} from '@hr/shared';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequireFeature } from '../auth/decorators/roles.decorator';
import { ChatPipelineService } from './chat-pipeline.service';
import { ConversationsService } from './conversations.service';

@Controller('chat')
@RequireFeature('chat')
export class ChatController {
  private readonly logger = new Logger(ChatController.name);

  constructor(
    private readonly conversations: ConversationsService,
    private readonly pipeline: ChatPipelineService,
  ) {}

  @Get('conversations')
  list(@CurrentUser() user: AuthUser): Promise<ConversationSummary[]> {
    return this.conversations.list(user);
  }

  @Post('conversations')
  create(@CurrentUser() user: AuthUser): Promise<ConversationDetail> {
    return this.conversations.create(user);
  }

  @Get('conversations/:id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<ConversationDetail> {
    return this.conversations.get(user, id);
  }

  /** Streams the pipeline's progress and answer as server-sent events (one POST per message). */
  @Post('conversations/:id/messages')
  async send(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(SendMessageRequestSchema)) body: SendMessageRequest,
    @Res() res: Response,
  ): Promise<void> {
    // 404 and 409 as normal responses, before streaming starts.
    const conversation = await this.conversations.loadOwned(user, id);
    if (conversation.status === 'closed') throw new ConflictException('This conversation is closed. Start a new chat.');

    res.status(200).set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();

    const aborter = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) aborter.abort();
    });
    const emit = (event: ChatStreamEvent) => {
      if (!res.writableEnded) res.write(`data: ${JSON.stringify(event)}\n\n`);
    };
    // CPU-only models can be quiet for a while; comments keep proxies from closing the stream.
    const heartbeat = setInterval(() => !res.writableEnded && res.write(': keep-alive\n\n'), 10_000);

    try {
      await this.pipeline.handle(user, id, body.text, emit, aborter.signal);
    } catch (err) {
      if (!aborter.signal.aborted) {
        this.logger.error(`Chat pipeline failed: ${(err as Error).stack ?? err}`);
        emit({ type: 'error', message: 'Something went wrong. Please try again, or ask for a person.' });
      }
    } finally {
      clearInterval(heartbeat);
      if (!res.writableEnded) res.end();
    }
  }

  @Post('conversations/:id/handoff')
  @HttpCode(200)
  handoff(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<ConversationDetail> {
    return this.conversations.requestHuman(user, id);
  }

  @Post('messages/:id/feedback')
  @HttpCode(204)
  rate(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(FeedbackRequestSchema)) body: FeedbackRequest,
  ): Promise<void> {
    return this.conversations.rate(user, id, body);
  }
}
