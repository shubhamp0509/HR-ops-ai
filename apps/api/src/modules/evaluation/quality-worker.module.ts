import { Module } from '@nestjs/common';
import { QualityCoreModule } from './quality-core.module';
import { EvalProcessor, MetricsProcessor } from './quality.processors';

@Module({
  imports: [QualityCoreModule],
  providers: [EvalProcessor, MetricsProcessor],
})
export class QualityWorkerModule {}
