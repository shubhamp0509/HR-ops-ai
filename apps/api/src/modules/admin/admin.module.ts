import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller';

/** The admin settings screen's API. SettingsService itself lives in the global SettingsModule. */
@Module({ controllers: [AdminController] })
export class AdminModule {}
