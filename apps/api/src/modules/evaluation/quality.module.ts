import { Module } from '@nestjs/common';
import { MetricsService } from './metrics.service';
import { QualityController } from './quality.controller';
import { QualityCoreModule } from './quality-core.module';
import { QualityService } from './quality.service';

@Module({
  imports: [QualityCoreModule],
  controllers: [QualityController],
  providers: [QualityService, MetricsService],
})
export class QualityModule {}
