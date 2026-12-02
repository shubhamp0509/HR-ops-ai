import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { asc, desc, eq, inArray, like } from 'drizzle-orm';
import { policies, policyVersions, users, type Db } from '@hr/db';
import type {
  AuthUser,
  CreatePolicyRequest,
  OwnerCandidate,
  PolicyDetail,
  PolicySummary,
  UpdatePolicyRequest,
} from '@hr/shared';
import { PROCESSING_STATUSES } from '@hr/shared';
import { DB } from '../../db/db.module';
import { AuditService } from '../audit/audit.service';
import { slugify } from './domain';
import { canManage, isUniqueViolation, loadVersionSummaries } from './knowledge.common';

@Injectable()
export class PoliciesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
  ) {}

  async list(): Promise<PolicySummary[]> {
    const rows = await this.policyRows();
    const versions = await this.db
      .select({
        id: policyVersions.id,
        policyId: policyVersions.policyId,
        versionLabel: policyVersions.versionLabel,
        status: policyVersions.status,
        ingestionError: policyVersions.ingestionError,
      })
      .from(policyVersions)
      .orderBy(desc(policyVersions.createdAt));

    return rows.map((p) => {
      const own = versions.filter((v) => v.policyId === p.id);
      const latest = own[0];
      return {
        ...p,
        liveVersionCount: own.filter((v) => v.status === 'live').length,
        latestVersion: latest
          ? {
              id: latest.id,
              versionLabel: latest.versionLabel,
              status: latest.status,
              ingestionError: latest.ingestionError,
              processing: PROCESSING_STATUSES.includes(latest.status) && !latest.ingestionError,
            }
          : null,
      };
    });
  }

  async get(user: AuthUser, policyId: string): Promise<PolicyDetail> {
    const [policy] = await this.policyRows(policyId);
    if (!policy) throw new NotFoundException('Policy not found');
    const versions = await loadVersionSummaries(this.db, eq(policyVersions.policyId, policyId));
    const latest = versions[0];
    return {
      ...policy,
      versions,
      liveVersionCount: versions.filter((v) => v.status === 'live').length,
      latestVersion: latest
        ? { id: latest.id, versionLabel: latest.versionLabel, status: latest.status, processing: latest.processing, ingestionError: latest.ingestionError }
        : null,
      canManage: canManage(user, policy.owner.id),
    };
  }

  async create(user: AuthUser, body: CreatePolicyRequest): Promise<PolicyDetail> {
    const base = slugify(body.name);
    const taken = new Set(
      (await this.db.select({ slug: policies.slug }).from(policies).where(like(policies.slug, `${base}%`))).map((r) => r.slug),
    );
    let slug = base;
    for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;

    let id: string;
    try {
      id = await this.db.transaction(async (tx) => {
        const [created] = await tx
          .insert(policies)
          .values({ name: body.name, slug, topic: body.topic, kind: body.kind, ownerUserId: user.id })
          .returning({ id: policies.id });
        await this.audit.record(
          { actorUserId: user.id, action: 'policy.created', entityType: 'policy', entityId: created!.id, payload: { name: body.name, topic: body.topic, kind: body.kind } },
          tx,
        );
        return created!.id;
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw new BadRequestException('A policy with a similar name was just created. Try again.');
      throw err;
    }
    return this.get(user, id);
  }

  /** Reassign the named owner (HR admins only; enforced by the controller). */
  async updateOwner(user: AuthUser, policyId: string, body: UpdatePolicyRequest): Promise<PolicyDetail> {
    const [policy] = await this.db.select({ ownerUserId: policies.ownerUserId }).from(policies).where(eq(policies.id, policyId));
    if (!policy) throw new NotFoundException('Policy not found');
    const [owner] = await this.db.select({ role: users.role }).from(users).where(eq(users.id, body.ownerUserId));
    if (!owner || !['policy_owner', 'hr_admin'].includes(owner.role)) {
      throw new BadRequestException('The new owner must be a policy owner or HR admin.');
    }
    await this.db.transaction(async (tx) => {
      await tx.update(policies).set({ ownerUserId: body.ownerUserId }).where(eq(policies.id, policyId));
      await this.audit.record(
        { actorUserId: user.id, action: 'policy.owner_changed', entityType: 'policy', entityId: policyId, payload: { from: policy.ownerUserId, to: body.ownerUserId } },
        tx,
      );
    });
    return this.get(user, policyId);
  }

  async ownerCandidates(): Promise<OwnerCandidate[]> {
    const rows = await this.db
      .select({ id: users.id, name: users.name, role: users.role })
      .from(users)
      .where(inArray(users.role, ['policy_owner', 'hr_admin']))
      .orderBy(asc(users.name));
    return rows as OwnerCandidate[];
  }

  async findBySlug(slug: string): Promise<{ id: string } | null> {
    const [row] = await this.db.select({ id: policies.id }).from(policies).where(eq(policies.slug, slug));
    return row ?? null;
  }

  private async policyRows(policyId?: string) {
    const rows = await this.db
      .select({
        id: policies.id,
        name: policies.name,
        slug: policies.slug,
        topic: policies.topic,
        kind: policies.kind,
        ownerId: policies.ownerUserId,
        ownerName: users.name,
        nextReviewOn: policies.nextReviewOn,
        createdAt: policies.createdAt,
      })
      .from(policies)
      .innerJoin(users, eq(users.id, policies.ownerUserId))
      .where(policyId ? eq(policies.id, policyId) : undefined)
      .orderBy(asc(policies.name));
    return rows.map(({ ownerId, ownerName, createdAt, ...p }) => ({
      ...p,
      owner: { id: ownerId, name: ownerName },
      createdAt: createdAt.toISOString(),
    }));
  }
}
