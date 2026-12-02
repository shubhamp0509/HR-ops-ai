import { Global, Module } from '@nestjs/common';
import { SettingsService } from './settings.service';

/** Runtime settings, read by the API (kill switches, thresholds) and the worker (draft grounding threshold). */
@Global()
@Module({ providers: [SettingsService], exports: [SettingsService] })
export class SettingsModule {}
