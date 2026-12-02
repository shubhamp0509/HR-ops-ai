import { ConflictException, ForbiddenException } from '@nestjs/common';
import { desc, eq, getTableColumns, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { policyVersions, users, type Db } from '@hr/db';
import { PROCESSING_STATUSES, type AuthUser, type PolicyVersionStatus, type VersionSummary } from '@hr/shared';

/** Stored as the source "file" of an FAQ version: the question/answer pairs as JSON. */
export const FAQ_MIME = 'application/vnd.hr-ops.faq+json';

export function canManage(user: AuthUser, ownerUserId: string): boolean {
  return user.role === 'hr_admin' || user.id === ownerUserId;
}

export function assertCanManage(user: AuthUser, ownerUserId: string): void {
  if (!canManage(user, ownerUserId)) {
    throw new ForbiddenException('Only the policy owner or an HR admin can change this policy.');
  }
}

export function assertStatus(status: PolicyVersionStatus, allowed: PolicyVersionStatus[], action: string): void {
  if (!allowed.includes(status)) throw new ConflictException(`You can't ${action} a version that is ${status}.`);
}

export function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code === '23505' || e?.cause?.code === '23505';
}

const creator = alias(users, 'creator');
const approver = alias(users, 'approver');
const { rawText: _rawText, tagSuggestion: _tags, parseStats: _stats, ...summaryColumns } = getTableColumns(policyVersions);

/** Version rows for lists: no raw text or parse metadata, plus creator and approver names. */
export async function loadVersionSummaries(db: Db, where: SQL): Promise<VersionSummary[]> {
  const rows = await db
    .select({ ...summaryColumns, creatorName: creator.name, approverName: approver.name })
    .from(policyVersions)
    .innerJoin(creator, eq(creator.id, policyVersions.createdByUserId))
    .leftJoin(approver, eq(approver.id, policyVersions.approvedByUserId))
    .where(where)
    .orderBy(desc(policyVersions.createdAt));

  return rows.map((v) => ({
    id: v.id,
    policyId: v.policyId,
    versionLabel: v.versionLabel,
    status: v.status,
    effectiveFrom: v.effectiveFrom,
    effectiveTo: v.effectiveTo,
    appliesTo: v.appliesTo,
    sourceFileName: v.sourceFileName,
    createdAt: v.createdAt.toISOString(),
    createdBy: { id: v.createdByUserId, name: v.creatorName },
    approvedBy: v.approvedByUserId ? { id: v.approvedByUserId, name: v.approverName ?? 'Unknown' } : null,
    approvedAt: v.approvedAt?.toISOString() ?? null,
    ingestionError: v.ingestionError,
    processing: PROCESSING_STATUSES.includes(v.status) && !v.ingestionError,
  }));
}
