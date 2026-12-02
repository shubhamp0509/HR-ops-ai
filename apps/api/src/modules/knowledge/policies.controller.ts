import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  CreateFaqVersionRequestSchema,
  CreatePolicyRequestSchema,
  UpdatePolicyRequestSchema,
  type AuthUser,
  type CreateFaqVersionRequest,
  type CreatePolicyRequest,
  type OwnerCandidate,
  type PolicyDetail,
  type PolicySummary,
  type UpdatePolicyRequest,
  type VersionDetail,
} from '@hr/shared';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequireFeature, Roles } from '../auth/decorators/roles.decorator';
import { PoliciesService } from './policies.service';
import { VersionsService } from './versions.service';

@Controller('policies')
@RequireFeature('policies')
export class PoliciesController {
  constructor(
    private readonly policies: PoliciesService,
    private readonly versions: VersionsService,
  ) {}

  @Get()
  list(): Promise<PolicySummary[]> {
    return this.policies.list();
  }

  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(CreatePolicyRequestSchema)) body: CreatePolicyRequest,
  ): Promise<PolicyDetail> {
    return this.policies.create(user, body);
  }

  // Declared before ":id" so the literal path wins.
  @Get('owner-candidates')
  ownerCandidates(): Promise<OwnerCandidate[]> {
    return this.policies.ownerCandidates();
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<PolicyDetail> {
    return this.policies.get(user, id);
  }

  @Patch(':id')
  @Roles('hr_admin')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(UpdatePolicyRequestSchema)) body: UpdatePolicyRequest,
  ): Promise<PolicyDetail> {
    return this.policies.updateOwner(user, id, body);
  }

  @Post(':id/versions')
  @UseInterceptors(FileInterceptor('file'))
  upload(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
  ): Promise<VersionDetail> {
    if (!file) throw new BadRequestException('Attach a file in the "file" field.');
    return this.versions.uploadDocument(user, id, file);
  }

  @Post(':id/faq-versions')
  createFaqVersion(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(CreateFaqVersionRequestSchema)) body: CreateFaqVersionRequest,
  ): Promise<VersionDetail> {
    return this.versions.createFaqVersion(user, id, body.pairs);
  }
}
