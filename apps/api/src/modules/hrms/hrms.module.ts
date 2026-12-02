import { Module } from '@nestjs/common';
import { HRMS_ADAPTER } from './hrms.adapter';
import { MockHrmsAdapter } from './mock-hrms.adapter';

@Module({
  providers: [{ provide: HRMS_ADAPTER, useClass: MockHrmsAdapter }],
  exports: [HRMS_ADAPTER],
})
export class HrmsModule {}
