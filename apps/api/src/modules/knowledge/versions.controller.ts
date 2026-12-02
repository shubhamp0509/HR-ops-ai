import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  StreamableFile,
} from '@nestjs/common';
import {
  ConfirmTagsRequestSchema,
  TestQuestionRequestSchema,
  type AuthUser,
  type ClauseView,
  type ConfirmTagsRequest,
  type PolicyDocument,
  type TestQuestionRequest,
  type VersionDetail,
  type VersionTest,
} from '@hr/shared';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequireFeature } from '../auth/decorators/roles.decorator';
import { VersionsService } from './versions.service';

@Controller('policy-versions')
@RequireFeature('policies')
export class VersionsController {
  constructor(private readonly versions: VersionsService) {}

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<VersionDetail> {
    return this.versions.get(user, id);
  }

  @Get(':id/clauses')
  clauses(@Param('id', ParseUUIDPipe) id: string): Promise<ClauseView[]> {
    return this.versions.listClauses(id);
  }

  @Get(':id/source')
  async source(@Param('id', ParseUUIDPipe) id: string): Promise<StreamableFile> {
    const { buffer, fileName, mimeType } = await this.versions.getSource(id);
    return new StreamableFile(buffer, {
      type: mimeType,
      disposition: `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      length: buffer.length,
    });
  }

  @Put(':id/tags')
  confirmTags(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(ConfirmTagsRequestSchema)) body: ConfirmTagsRequest,
  ): Promise<VersionDetail> {
    return this.versions.confirmTags(user, id, body);
  }

  @Post(':id/tests')
  test(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(TestQuestionRequestSchema)) body: TestQuestionRequest,
  ): Promise<VersionTest> {
    return this.versions.runTest(user, id, body.question);
  }

  @Post(':id/approve')
  @HttpCode(200)
  approve(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<VersionDetail> {
    return this.versions.approve(user, id);
  }

  @Post(':id/publish')
  @HttpCode(200)
  publish(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<VersionDetail> {
    return this.versions.publish(user, id);
  }

  @Post(':id/retire')
  @HttpCode(200)
  retire(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<VersionDetail> {
    return this.versions.retire(user, id);
  }

  @Post(':id/retry')
  @HttpCode(200)
  retry(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<VersionDetail> {
    return this.versions.retry(user, id);
  }

  @Delete(':id')
  @HttpCode(204)
  discard(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.versions.discard(user, id);
  }
}

/** Read-only policy text for anyone signed in; this is where answer citations link. */
@Controller('policy-documents')
export class PolicyDocumentsController {
  constructor(private readonly versions: VersionsService) {}

  @Get(':versionId')
  get(@CurrentUser() user: AuthUser, @Param('versionId', ParseUUIDPipe) versionId: string): Promise<PolicyDocument> {
    return this.versions.getDocument(user, versionId);
  }
}
