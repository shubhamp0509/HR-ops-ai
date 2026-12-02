import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { conversations, escalations, feedback, messages, users, type Db, type RetrievalRecord } from '@hr/db';
import type {
  AuthUser,
  ChatMessageView,
  Citation,
  ConversationDetail,
  ConversationSummary,
  EscalationPriority,
  FeedbackRequest,
  MessageOutcome,
  MessageRole,
  SensitiveCategory,
  Topic,
} from '@hr/shared';
import { DB } from '../../db/db.module';
import { AuditService, type DbTx } from '../audit/audit.service';
import { HandoffQueue } from '../escalations/handoff.queue';
import type { Turn } from '../../prompts/understand';
import { REPLIES } from './replies';

export type NewMessage = {
  role: MessageRole;
  content: string;
  authorUserId?: string | null;
  outcome?: MessageOutcome | null;
  intent?: string | null;
  topic?: Topic | null;
  standaloneQuestion?: string | null;
  sensitivity?: number | null;
  confidence?: number | null;
  citations?: Citation[];
  retrieval?: RetrievalRecord[] | null;
  promptVersion?: string | null;
  model?: string | null;
  latencyMs?: Record<string, number> | null;
};

export type EscalationInput = {
  conversationId: string;
  employeeUserId: string;
  reason: MessageOutcome;
  sensitiveCategory: SensitiveCategory | null;
  priority: EscalationPriority;
};

const DEFAULT_TITLE = 'New conversation';

/**
 * Conversations belong to one employee. Every read is filtered by the signed-in user, so one
 * employee can never load another's conversation or carry memory across employees (PRD AI-06).
 */
@Injectable()
export class ConversationsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
    private readonly handoff: HandoffQueue,
  ) {}

  async list(user: AuthUser): Promise<ConversationSummary[]> {
    const rows = await this.db
      .select()
      .from(conversations)
      .where(eq(conversations.userId, user.id))
      .orderBy(desc(conversations.lastMessageAt))
      .limit(30);
    return rows.map(toSummary);
  }

  async create(user: AuthUser): Promise<ConversationDetail> {
    const [row] = await this.db.insert(conversations).values({ userId: user.id }).returning();
    return { ...toSummary(row!), messages: [], escalation: null };
  }

  async get(user: AuthUser, conversationId: string): Promise<ConversationDetail> {
    const conversation = await this.loadOwned(user, conversationId);
    const transcript = await this.transcript(conversationId);
    const [escalation] = await this.db
      .select({ id: escalations.id, status: escalations.status, reason: escalations.reason, sensitiveCategory: escalations.sensitiveCategory })
      .from(escalations)
      .where(eq(escalations.conversationId, conversationId))
      .orderBy(desc(escalations.createdAt))
      .limit(1);
    return {
      ...toSummary(conversation),
      messages: transcript,
      escalation: escalation ?? null,
    };
  }

  /**
   * Every message in a conversation, oldest first, WITHOUT an ownership check: for the HR inbox,
   * which guards access by role. Employee-facing reads go through get().
   */
  async transcript(conversationId: string): Promise<ChatMessageView[]> {
    const rows = await this.db
      .select({ m: messages, rating: feedback.rating, authorName: users.name })
      .from(messages)
      .leftJoin(feedback, eq(feedback.messageId, messages.id))
      .leftJoin(users, eq(users.id, messages.authorUserId))
      .where(eq(messages.conversationId, conversationId))
      .orderBy(asc(messages.createdAt));
    return rows.map((r) => toView(r.m, r.rating, r.authorName));
  }

  async summary(conversationId: string): Promise<ConversationSummary> {
    const [row] = await this.db.select().from(conversations).where(eq(conversations.id, conversationId));
    if (!row) throw new NotFoundException('Conversation not found');
    return toSummary(row);
  }

  async loadOwned(user: AuthUser, conversationId: string) {
    const [row] = await this.db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, conversationId), eq(conversations.userId, user.id)));
    if (!row) throw new NotFoundException('Conversation not found');
    return row;
  }

  async addMessage(conversationId: string, input: NewMessage, tx?: DbTx): Promise<ChatMessageView> {
    const db = tx ?? this.db;
    const [row] = await db
      .insert(messages)
      .values({ conversationId, ...input, citations: input.citations ?? [] })
      .returning();
    await db
      .update(conversations)
      .set({
        lastMessageAt: new Date(),
        ...(input.role === 'employee'
          ? { title: sql`CASE WHEN ${conversations.title} = ${DEFAULT_TITLE} THEN ${titleFrom(input.content)} ELSE ${conversations.title} END` }
          : {}),
      })
      .where(eq(conversations.id, conversationId));
    return toView(row!, null, null);
  }

  /** The last few employee/assistant turns before `beforeMessageId`, oldest first. */
  async recentTurns(conversationId: string, beforeMessageId: string, limit = 6): Promise<Turn[]> {
    const rows = await this.db
      .select({ role: messages.role, content: messages.content })
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, conversationId),
          inArray(messages.role, ['employee', 'assistant']),
          ne(messages.id, beforeMessageId),
        ),
      )
      .orderBy(desc(messages.createdAt))
      .limit(limit);
    return rows.reverse().map((r) => ({ role: r.role as Turn['role'], content: r.content }));
  }

  /**
   * Opens an escalation unless one is already open for the conversation. When `created`, the caller
   * enqueues the handoff summary and draft AFTER its transaction commits (requestHandoffWork).
   */
  async escalate(input: EscalationInput, tx?: DbTx): Promise<{ id: string; created: boolean }> {
    const db = tx ?? this.db;
    const [open] = await db
      .select({ id: escalations.id })
      .from(escalations)
      .where(and(eq(escalations.conversationId, input.conversationId), inArray(escalations.status, ['open', 'in_progress'])));
    if (open) return { id: open.id, created: false };

    const [created] = await db
      .insert(escalations)
      .values({
        conversationId: input.conversationId,
        employeeUserId: input.employeeUserId,
        reason: input.reason,
        sensitiveCategory: input.sensitiveCategory,
        priority: input.priority,
        aiRequestedAt: new Date(),
        // A person writes to someone at risk; the AI never drafts that reply.
        ...(input.sensitiveCategory === 'self_harm' ? { draftStatus: 'skipped' as const } : {}),
      })
      .returning({ id: escalations.id });
    await db.update(conversations).set({ status: 'escalated' }).where(eq(conversations.id, input.conversationId));
    await this.audit.record(
      {
        actorUserId: input.employeeUserId,
        action: 'conversation.escalated',
        entityType: 'conversation',
        entityId: input.conversationId,
        payload: { escalationId: created!.id, reason: input.reason, sensitiveCategory: input.sensitiveCategory, priority: input.priority },
      },
      tx,
    );
    return { id: created!.id, created: true };
  }

  /**
   * Starts the background summary and draft for a new escalation. Call after the transaction that
   * created it has committed, so the worker can see it. Never throws and never blocks on Redis.
   */
  requestHandoffWork(escalation: { id: string; created: boolean } | null | undefined): void {
    if (escalation?.created) void this.handoff.request(escalation.id);
  }

  /**
   * A sensitive-word hit in a message added to a conversation HR already has: records the category
   * on the open escalation and makes self-harm urgent, then refreshes the summary. Lexicon only:
   * these messages never reach the answer model.
   */
  async flagFollowUp(conversationId: string, category: SensitiveCategory, actorUserId: string): Promise<void> {
    const [open] = await this.db
      .select()
      .from(escalations)
      .where(and(eq(escalations.conversationId, conversationId), inArray(escalations.status, ['open', 'in_progress'])));
    if (!open) return;
    const selfHarm = category === 'self_harm';
    const nextCategory = selfHarm || !open.sensitiveCategory ? category : open.sensitiveCategory;
    const nextPriority = selfHarm ? 'urgent' : open.priority;
    if (nextCategory === open.sensitiveCategory && nextPriority === open.priority) return;

    await this.db.transaction(async (tx) => {
      await tx
        .update(escalations)
        .set({
          sensitiveCategory: nextCategory,
          priority: nextPriority,
          summaryStatus: 'pending',
          aiRequestedAt: new Date(),
          ...(selfHarm ? { draftStatus: 'skipped' as const } : {}),
        })
        .where(eq(escalations.id, open.id));
      await this.audit.record(
        {
          actorUserId,
          action: 'escalation.flagged',
          entityType: 'escalation',
          entityId: open.id,
          payload: { from: { category: open.sensitiveCategory, priority: open.priority }, to: { category: nextCategory, priority: nextPriority } },
        },
        tx,
      );
    });
    void this.handoff.request(open.id, ['summary'], true);
  }

  /** HR resolved the case: the thread becomes read-only, with a note saying so. */
  async close(conversationId: string, tx: DbTx): Promise<void> {
    await this.addMessage(conversationId, { role: 'system', content: REPLIES.resolved }, tx);
    await tx.update(conversations).set({ status: 'closed' }).where(eq(conversations.id, conversationId));
  }

  /** The always-visible "Talk to a human" button. */
  async requestHuman(user: AuthUser, conversationId: string): Promise<ConversationDetail> {
    const conversation = await this.loadOwned(user, conversationId);
    if (conversation.status === 'closed') throw new ConflictException('This conversation is closed. Start a new chat.');
    if (conversation.status !== 'escalated') {
      const escalation = await this.db.transaction(async (tx) => {
        const opened = await this.escalate(
          { conversationId, employeeUserId: user.id, reason: 'handoff_requested', sensitiveCategory: null, priority: 'normal' },
          tx,
        );
        await this.addMessage(conversationId, { role: 'assistant', content: REPLIES.requested, outcome: 'handoff_requested' }, tx);
        return opened;
      });
      this.requestHandoffWork(escalation);
    }
    return this.get(user, conversationId);
  }

  async rate(user: AuthUser, messageId: string, body: FeedbackRequest): Promise<void> {
    const [owned] = await this.db
      .select({ id: messages.id })
      .from(messages)
      .innerJoin(conversations, eq(conversations.id, messages.conversationId))
      .where(and(eq(messages.id, messageId), eq(conversations.userId, user.id), eq(messages.role, 'assistant')));
    if (!owned) throw new NotFoundException('Message not found');
    await this.db
      .insert(feedback)
      .values({ messageId, userId: user.id, rating: body.rating, reason: body.reason ?? null })
      .onConflictDoUpdate({ target: feedback.messageId, set: { rating: body.rating, reason: body.reason ?? null, createdAt: new Date() } });
  }
}

function titleFrom(text: string): string {
  const oneLine = text.replace(/\s+/g, ' ').trim();
  return oneLine.length > 80 ? `${oneLine.slice(0, 77)}…` : oneLine || DEFAULT_TITLE;
}

function toSummary(row: typeof conversations.$inferSelect): ConversationSummary {
  return {
    id: row.id,
    title: row.title,
    status: row.status,
    startedAt: row.startedAt.toISOString(),
    lastMessageAt: row.lastMessageAt.toISOString(),
  };
}

function toView(row: typeof messages.$inferSelect, rating: number | null, authorName: string | null): ChatMessageView {
  return {
    id: row.id,
    role: row.role,
    content: row.content,
    outcome: row.outcome,
    citations: row.citations,
    createdAt: row.createdAt.toISOString(),
    rating,
    authorName,
  };
}
