import { Body, Controller, Get, Inject, Patch } from '@nestjs/common';
import {
  UpdateAdminSettingsRequestSchema,
  type AdminSettingsView,
  type AuthUser,
  type UpdateAdminSettingsRequest,
} from '@hr/shared';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { ACTIVE_PROMPTS } from '../../prompts';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequireFeature } from '../auth/decorators/roles.decorator';
import {
  EMBEDDING_PROVIDER,
  LLM_PROVIDER,
  RERANKER,
  type EmbeddingProvider,
  type LlmProvider,
  type Reranker,
} from '../llm/llm.types';
import { SettingsService } from './settings.service';

/** Kill switches, thresholds and pilot mode (PRD safety rules: switch off any topic or the whole assistant instantly). */
@Controller('admin')
@RequireFeature('admin')
export class AdminController {
  constructor(
    private readonly settings: SettingsService,
    @Inject(LLM_PROVIDER) private readonly llm: LlmProvider,
    @Inject(EMBEDDING_PROVIDER) private readonly embeddings: EmbeddingProvider,
    @Inject(RERANKER) private readonly reranker: Reranker,
  ) {}

  @Get('settings')
  get(): Promise<AdminSettingsView> {
    return this.view();
  }

  @Patch('settings')
  async update(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(UpdateAdminSettingsRequestSchema)) body: UpdateAdminSettingsRequest,
  ): Promise<AdminSettingsView> {
    await this.settings.update(user, body);
    return this.view();
  }

  private async view(): Promise<AdminSettingsView> {
    const { settings, updatedAt, updatedBy } = await this.settings.describe();
    return {
      settings,
      updatedAt,
      updatedBy,
      models: { llm: this.llm.modelId, embedding: this.embeddings.modelId, reranker: this.reranker.modelId },
      prompts: [...ACTIVE_PROMPTS],
    };
  }
}
