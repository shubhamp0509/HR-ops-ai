import { Inject, Injectable } from '@nestjs/common';
import { auditLog, type Db } from '@hr/db';
import { DB } from '../../db/db.module';

/** A transaction handle, so audit rows commit or roll back with the change they describe. */
export type DbTx = Parameters<Parameters<Db['transaction']>[0]>[0];

export type AuditEntry = {
  /** Null for system actions (background jobs). */
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  payload?: Record<string, unknown>;
};

/** Append-only record of who changed what. Nothing updates or deletes audit rows. */
@Injectable()
export class AuditService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async record(entry: AuditEntry, tx?: DbTx): Promise<void> {
    await (tx ?? this.db).insert(auditLog).values({
      actorUserId: entry.actorUserId,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      payload: entry.payload ?? {},
    });
  }
}
