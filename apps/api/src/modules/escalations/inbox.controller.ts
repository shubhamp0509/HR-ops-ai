import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import {
  InboxViewSchema,
  RegenerateRequestSchema,
  SendReplyRequestSchema,
  type AuthUser,
  type EscalationDetail,
  type InboxList,
  type InboxView,
  type RegenerateRequest,
  type SendReplyRequest,
} from '@hr/shared';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequireFeature } from '../auth/decorators/roles.decorator';
import { InboxService } from './inbox.service';

@Controller('escalations')
@RequireFeature('inbox')
export class InboxController {
  constructor(private readonly inbox: InboxService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query('view', new ZodValidationPipe(InboxViewSchema.default('open'))) view: InboxView): Promise<InboxList> {
    return this.inbox.list(user, view);
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string): Promise<EscalationDetail> {
    return this.inbox.detail(id);
  }

  @Post(':id/claim')
  @HttpCode(200)
  claim(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<EscalationDetail> {
    return this.inbox.claim(user, id);
  }

  @Post(':id/regenerate')
  @HttpCode(200)
  regenerate(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(RegenerateRequestSchema)) body: RegenerateRequest,
  ): Promise<EscalationDetail> {
    return this.inbox.regenerate(user, id, body.tasks);
  }

  @Post(':id/reply')
  @HttpCode(200)
  reply(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(SendReplyRequestSchema)) body: SendReplyRequest,
  ): Promise<EscalationDetail> {
    return this.inbox.reply(user, id, body);
  }

  @Post(':id/resolve')
  @HttpCode(200)
  resolve(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<EscalationDetail> {
    return this.inbox.resolve(user, id);
  }
}
