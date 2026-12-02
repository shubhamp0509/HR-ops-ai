import { Inject, Injectable, Logger } from '@nestjs/common';
import { desc, eq } from 'drizzle-orm';
import { adminSettings, users, type Db } from '@hr/db';
import {
  AdminSettingsSchema,
  DEFAULT_ADMIN_SETTINGS,
  type AdminSettings,
  type AuthUser,
  type UpdateAdminSettingsRequest,
} from '@hr/shared';
import { DB } from '../../db/db.module';
import { AuditService } from '../audit/audit.service';

/**
 * Each process caches settings this long, so a change reaches every API and worker process within
 * a few seconds (the process that saves it sees it at once).
 */
const CACHE_MS = 5_000;

export type SettingsDescription = { settings: AdminSettings; updatedAt: string | null; updatedBy: string | null };

/** Runtime switches and thresholds HR admins change without a deploy (kill switches, AI-04/05 thresholds). */
@Injectable()
export class SettingsService {
  private readonly logger = new Logger(SettingsService.name);
  private cache?: { value: AdminSettings; at: number };

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
  ) {}

  async get(): Promise<AdminSettings> {
    if (this.cache && Date.now() - this.cache.at < CACHE_MS) return this.cache.value;
    const rows = await this.db.select().from(adminSettings);
    const merged: Record<string, unknown> = { ...DEFAULT_ADMIN_SETTINGS };
    for (const row of rows) merged[row.key] = row.value;
    const parsed = AdminSettingsSchema.safeParse(merged);
    if (!parsed.success) this.logger.error(`Invalid admin settings, using defaults: ${parsed.error.message}`);
    const value = parsed.success ? parsed.data : DEFAULT_ADMIN_SETTINGS;
    this.cache = { value, at: Date.now() };
    return value;
  }

  /** Current settings plus who changed them last, read fresh. */
  async describe(): Promise<SettingsDescription> {
    this.invalidate();
    const [settings, [last]] = await Promise.all([
      this.get(),
      this.db
        .select({ at: adminSettings.updatedAt, by: users.name })
        .from(adminSettings)
        .leftJoin(users, eq(users.id, adminSettings.updatedByUserId))
        .orderBy(desc(adminSettings.updatedAt))
        .limit(1),
    ]);
    return { settings, updatedAt: last?.at.toISOString() ?? null, updatedBy: last?.by ?? null };
  }

  /** Saves the changed keys and records before/after in the audit log. */
  async update(user: AuthUser, patch: UpdateAdminSettingsRequest): Promise<AdminSettings> {
    this.invalidate();
    const before = await this.get();
    const next: Partial<AdminSettings> = { ...patch };
    if (next.disabledTopics) next.disabledTopics = [...new Set(next.disabledTopics)];
    const changed = (Object.keys(next) as (keyof AdminSettings)[]).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(next[k]));

    if (changed.length > 0) {
      const now = new Date();
      await this.db.transaction(async (tx) => {
        for (const key of changed) {
          const value = next[key];
          await tx
            .insert(adminSettings)
            .values({ key, value, updatedByUserId: user.id, updatedAt: now })
            .onConflictDoUpdate({ target: adminSettings.key, set: { value, updatedByUserId: user.id, updatedAt: now } });
        }
        await this.audit.record(
          {
            actorUserId: user.id,
            action: 'settings.updated',
            entityType: 'admin_settings',
            entityId: 'global',
            payload: { changes: Object.fromEntries(changed.map((k) => [k, { from: before[k], to: next[k] }])) },
          },
          tx,
        );
      });
    }
    this.invalidate();
    return this.get();
  }

  invalidate(): void {
    this.cache = undefined;
  }
}
