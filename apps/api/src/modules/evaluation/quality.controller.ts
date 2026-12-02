import { Body, Controller, DefaultValuePipe, Get, HttpCode, Param, ParseIntPipe, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import {
  GradeReviewRequestSchema,
  StartEvalRunRequestSchema,
  type AuthUser,
  type EvalRunDetail,
  type EvalRunSummary,
  type GradeReviewRequest,
  type MetricsSummary,
  type ReviewQueue,
  type StartEvalRunRequest,
} from '@hr/shared';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequireFeature } from '../auth/decorators/roles.decorator';
import { MetricsService } from './metrics.service';
import { QualityService } from './quality.service';
import { ReviewService } from './review.service';

@Controller('quality')
@RequireFeature('quality')
export class QualityController {
  constructor(
    private readonly quality: QualityService,
    private readonly reviews: ReviewService,
    private readonly metrics: MetricsService,
  ) {}

  @Get('metrics')
  getMetrics(@Query('days', new DefaultValuePipe(30), ParseIntPipe) days: number): Promise<MetricsSummary> {
    return this.metrics.summary(Math.min(Math.max(days, 1), 365));
  }

  @Get('eval-runs')
  listRuns(): Promise<EvalRunSummary[]> {
    return this.quality.listRuns();
  }

  @Get('eval-runs/:id')
  getRun(@Param('id', ParseUUIDPipe) id: string): Promise<EvalRunDetail> {
    return this.quality.getRun(id);
  }

  @Post('eval-runs')
  startRun(@CurrentUser() user: AuthUser, @Body(new ZodValidationPipe(StartEvalRunRequestSchema)) body: StartEvalRunRequest): Promise<EvalRunSummary> {
    return this.quality.startRun(user, body);
  }

  @Get('reviews')
  queue(@Query('status') status?: string): Promise<ReviewQueue> {
    return this.reviews.queue(status === 'reviewed' ? 'reviewed' : 'pending');
  }

  @Post('reviews/sample')
  @HttpCode(200)
  async sample(): Promise<{ added: number }> {
    return { added: await this.reviews.sampleWeekly() };
  }

  @Post('reviews/:id')
  @HttpCode(204)
  grade(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(GradeReviewRequestSchema)) body: GradeReviewRequest,
  ): Promise<void> {
    return this.reviews.grade(user, id, body);
  }
}
