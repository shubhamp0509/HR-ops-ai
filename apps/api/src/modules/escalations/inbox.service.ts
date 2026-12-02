import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, ne, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { conversations, escalations, users, type Db } from '@hr/db';
import {
  classifyDraftEdit,
  draftEditRatio,
  type AuthUser,
  type EscalationDetail,
  type EscalationListItem,
  type HandoffTask,
  type InboxList,
  type InboxView,
  type MessageRole,
  type SendReplyRequest,
} from '@hr/shared';
import { DB } from '../../db/db.module';
import { AuditService, type DbTx } from '../audit/audit.service';
import { ConversationsService } from '../chat/conversations.service';
import { HRMS_ADAPTER, type HrmsAdapter } from '../hrms/hrms.adapter';
import { HandoffQueue } from './handoff.queue';
import { citationsUsed } from './handoff-text';

const employee = alias(users, 'employee');
const assignee = alias(users, 'assignee');
const resolver = alias(users, 'resolver');

/** Who wrote the latest non-system message in the escalated conversation. */
const lastRole = sql<MessageRole | null>`(
  SELECT m.role FROM messages m
  WHERE m.conversation_id = ${escalations.conversationId} AND m.role <> 'system'
  ORDER BY m.created_at DESC LIMIT 1)`;

const QUEUE_DOWN = 'The background job queue is unavailable. Try again shortly.';

type Escalation = typeof escalations.$inferSelect;

/**
 * The HR inbox (PRD AI-09, AI-10): the queue of handed-off conversations, each with its summary
 * and an AI-drafted reply that a person edits, approves and sends into the employee's chat.
 */
@Injectable()
export class InboxService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(HRMS_ADAPTER) private readonly hrms: HrmsAdapter,
    private readonly conversationsService: ConversationsService,
    private readonly queue: HandoffQueue,
    private readonly audit: AuditService,
  ) {}

  async list(user: AuthUser, view: InboxView): Promise<InboxList> {
    const open = ne(escalations.status, 'resolved');
    const where: SQL | undefined =
      view === 'resolved' ? eq(escalations.status, 'resolved') : view === 'mine' ? and(open, eq(escalations.assigneeUserId, user.id)) : open;
    // Urgent first, then oldest first; resolved cases newest first.
    const order =
      view === 'resolved'
        ? [desc(escalations.resolvedAt)]
        : [sql`CASE WHEN ${escalations.priority} = 'urgent' THEN 0 ELSE 1 END`, asc(escalations.createdAt)];

    const [rows, [counts]] = await Promise.all([
      this.baseQuery()
        .where(where)
        .orderBy(...order)
        .limit(200),
      this.db
        .select({
          open: sql<number>`count(*) FILTER (WHERE ${escalations.status} <> 'resolved')`.mapWith(Number),
          mine: sql<number>`count(*) FILTER (WHERE ${escalations.status} <> 'resolved' AND ${escalations.assigneeUserId} = ${user.id})`.mapWith(Number),
          urgent: sql<number>`count(*) FILTER (WHERE ${escalations.status} <> 'resolved' AND ${escalations.priority} = 'urgent')`.mapWith(Number),
        })
        .from(escalations),
    ]);
    return { items: rows.map(toItem), counts: counts ?? { open: 0, mine: 0, urgent: 0 } };
  }

  async detail(id: string): Promise<EscalationDetail> {
    const [row] = await this.baseQuery().where(eq(escalations.id, id));
    if (!row) throw new NotFoundException('Case not found');
    const e = row.escalation;
    const [profile, messages] = await Promise.all([
      this.hrms.getProfile(row.employeeEmployeeId),
      this.conversationsService.transcript(e.conversationId),
    ]);
    const draftReady = e.draftStatus === 'ready';
    return {
      ...toItem(row),
      conversationTitle: row.conversationTitle,
      employeeEmail: row.employeeEmail,
      profile,
      summary: e.summaryStatus === 'ready' && e.summary ? e.summary.split('\n') : [],
      draft: {
        status: e.draftStatus,
        text: draftReady ? e.aiDraft : null,
        citations: e.draftCitations,
        warnings: draftReady ? e.draftWarnings : [],
        generatedAt: e.draftGeneratedAt?.toISOString() ?? null,
      },
      aiError: e.aiError,
      aiRequestedAt: e.aiRequestedAt?.toISOString() ?? null,
      messages,
      editRatio: e.editRatio,
      resolvedBy: e.resolvedByUserId && row.resolverName ? { id: e.resolvedByUserId, name: row.resolverName } : null,
    };
  }

  /** "Pick up" or "Take over": the signed-in agent owns the case from now on. */
  async claim(user: AuthUser, id: string): Promise<EscalationDetail> {
    await this.db.transaction(async (tx) => {
      const e = await this.lockOpen(tx, id);
      if (e.assigneeUserId === user.id) return;
      await tx
        .update(escalations)
        .set({ assigneeUserId: user.id, assignedAt: new Date(), status: 'in_progress' })
        .where(eq(escalations.id, id));
      await this.audit.record(
        { actorUserId: user.id, action: 'escalation.assigned', entityType: 'escalation', entityId: id, payload: { from: e.assigneeUserId, to: user.id } },
        tx,
      );
    });
    return this.detail(id);
  }

  /** Asks the worker for a fresh summary and/or draft. */
  async regenerate(user: AuthUser, id: string, tasks: HandoffTask[]): Promise<EscalationDetail> {
    const [e] = await this.db.select().from(escalations).where(eq(escalations.id, id));
    if (!e) throw new NotFoundException('Case not found');
    if (e.status === 'resolved') throw new ConflictException('This case is resolved.');
    const wanted = [...new Set(tasks)].filter((t) => !(t === 'draft' && e.sensitiveCategory === 'self_harm'));
    if (wanted.length === 0) throw new BadRequestException('There is no AI draft for self-harm cases. Write to the employee yourself.');

    // Mark pending before enqueueing, so a fast worker's result is never overwritten by this update.
    await this.db
      .update(escalations)
      .set({
        aiRequestedAt: new Date(),
        aiError: null,
        ...(wanted.includes('summary') ? { summaryStatus: 'pending' as const } : {}),
        ...(wanted.includes('draft') ? { draftStatus: 'pending' as const } : {}),
      })
      .where(eq(escalations.id, id));
    const queued = await this.queue.request(id, wanted, true);
    if (!queued) {
      await this.db
        .update(escalations)
        .set({
          aiError: QUEUE_DOWN,
          ...(wanted.includes('summary') ? { summaryStatus: 'failed' as const } : {}),
          ...(wanted.includes('draft') ? { draftStatus: 'failed' as const } : {}),
        })
        .where(eq(escalations.id, id));
    }
    await this.audit.record({ actorUserId: user.id, action: 'escalation.regenerate_requested', entityType: 'escalation', entityId: id, payload: { tasks: wanted, queued } });
    return this.detail(id);
  }

  /** Approve and send: the reply appears in the employee's chat under the agent's name. */
  async reply(user: AuthUser, id: string, body: SendReplyRequest): Promise<EscalationDetail> {
    await this.db.transaction(async (tx) => {
      const e = await this.lockOpen(tx, id);
      const now = new Date();
      const message = await this.conversationsService.addMessage(
        e.conversationId,
        // Markers resolve against the draft's clause list, which only ever grows, so a marker always means the same clause.
        { role: 'hr', content: body.text, authorUserId: user.id, citations: citationsUsed(body.text, e.draftCitations) },
        tx,
      );
      // Draft acceptance (PRD metric): how much the reply closest to the AI draft changed it.
      const ratio = e.aiDraft && e.draftStatus === 'ready' ? draftEditRatio(e.aiDraft, body.text) : null;
      const editRatio = ratio === null ? e.editRatio : e.editRatio === null ? ratio : Math.min(e.editRatio, ratio);

      await tx
        .update(escalations)
        .set({
          finalReply: body.text,
          editRatio,
          firstReplyAt: e.firstReplyAt ?? now,
          assigneeUserId: e.assigneeUserId ?? user.id,
          assignedAt: e.assignedAt ?? now,
          status: body.resolve ? 'resolved' : 'in_progress',
          ...(body.resolve ? { resolvedAt: now, resolvedByUserId: user.id } : {}),
        })
        .where(eq(escalations.id, id));
      await this.audit.record(
        {
          actorUserId: user.id,
          action: 'escalation.replied',
          entityType: 'escalation',
          entityId: id,
          payload: {
            messageId: message.id,
            draftPromptVersion: e.draftStatus === 'ready' ? e.aiDraftPromptVersion : null,
            editRatio: ratio,
            draftEdit: ratio === null ? null : classifyDraftEdit(ratio),
          },
        },
        tx,
      );
      if (body.resolve) await this.close(tx, user, e);
    });
    return this.detail(id);
  }

  /** Closes a case without a chat reply, e.g. after a phone call. */
  async resolve(user: AuthUser, id: string): Promise<EscalationDetail> {
    await this.db.transaction(async (tx) => {
      const e = await this.lockOpen(tx, id);
      const now = new Date();
      await tx
        .update(escalations)
        .set({ status: 'resolved', resolvedAt: now, resolvedByUserId: user.id, assigneeUserId: e.assigneeUserId ?? user.id, assignedAt: e.assignedAt ?? now })
        .where(eq(escalations.id, id));
      await this.close(tx, user, e);
    });
    return this.detail(id);
  }

  private async close(tx: DbTx, user: AuthUser, e: Escalation): Promise<void> {
    await this.conversationsService.close(e.conversationId, tx);
    await this.audit.record({ actorUserId: user.id, action: 'escalation.resolved', entityType: 'escalation', entityId: e.id, payload: { conversationId: e.conversationId } }, tx);
  }

  private async lockOpen(tx: DbTx, id: string): Promise<Escalation> {
    const [e] = await tx.select().from(escalations).where(eq(escalations.id, id)).for('update');
    if (!e) throw new NotFoundException('Case not found');
    if (e.status === 'resolved') throw new ConflictException('This case is already resolved.');
    return e;
  }

  private baseQuery() {
    return this.db
      .select({
        escalation: escalations,
        employeeName: employee.name,
        employeeEmail: employee.email,
        employeeEmployeeId: employee.employeeId,
        assigneeName: assignee.name,
        resolverName: resolver.name,
        conversationTitle: conversations.title,
        lastMessageAt: conversations.lastMessageAt,
        lastRole,
      })
      .from(escalations)
      .innerJoin(employee, eq(employee.id, escalations.employeeUserId))
      .innerJoin(conversations, eq(conversations.id, escalations.conversationId))
      .leftJoin(assignee, eq(assignee.id, escalations.assigneeUserId))
      .leftJoin(resolver, eq(resolver.id, escalations.resolvedByUserId))
      .$dynamic();
  }
}

type Row = {
  escalation: Escalation;
  employeeName: string;
  assigneeName: string | null;
  lastMessageAt: Date;
  lastRole: MessageRole | null;
};

function toItem(row: Row): EscalationListItem {
  const e = row.escalation;
  return {
    id: e.id,
    conversationId: e.conversationId,
    employee: { id: e.employeeUserId, name: row.employeeName },
    reason: e.reason,
    sensitiveCategory: e.sensitiveCategory,
    priority: e.priority,
    status: e.status,
    summaryStatus: e.summaryStatus,
    summaryPreview: e.summaryStatus === 'ready' && e.summary ? (e.summary.split('\n')[0] ?? null) : null,
    assignee: e.assigneeUserId && row.assigneeName ? { id: e.assigneeUserId, name: row.assigneeName } : null,
    createdAt: e.createdAt.toISOString(),
    lastMessageAt: row.lastMessageAt.toISOString(),
    resolvedAt: e.resolvedAt?.toISOString() ?? null,
    awaitingReply: e.status !== 'resolved' && row.lastRole === 'employee',
  };
}
