import { sql } from 'drizzle-orm';
import { index, jsonb, pgTable, real, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import type {
  AiTaskStatus,
  Citation,
  EscalationPriority,
  EscalationStatus,
  MessageOutcome,
  SensitiveCategory,
} from '@hr/shared';
import { users } from './people';
import { conversations } from './chat';

export const escalations = pgTable(
  'escalations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id),
    employeeUserId: uuid('employee_user_id')
      .notNull()
      .references(() => users.id),
    reason: text('reason').$type<MessageOutcome>().notNull(),
    sensitiveCategory: text('sensitive_category').$type<SensitiveCategory>(),
    priority: text('priority').$type<EscalationPriority>().notNull().default('normal'),
    status: text('status').$type<EscalationStatus>().notNull().default('open'),

    /** 3–5 line handoff summary (PRD AI-09), one line per row of text. Written by a background job. */
    summary: text('summary'),
    summaryStatus: text('summary_status').$type<AiTaskStatus>().notNull().default('pending'),
    summaryPromptVersion: text('summary_prompt_version'),

    /** AI-drafted reply for HR to edit and approve (PRD AI-10). Written by a background job. */
    aiDraft: text('ai_draft'),
    aiDraftPromptVersion: text('ai_draft_prompt_version'),
    draftStatus: text('draft_status').$type<AiTaskStatus>().notNull().default('pending'),
    /** Clauses the draft was given, so [C1] markers resolve when HR sends it. */
    draftCitations: jsonb('draft_citations').$type<Citation[]>().notNull().default([]),
    draftWarnings: text('draft_warnings').array().notNull().default(sql`'{}'::text[]`),
    draftGeneratedAt: timestamp('draft_generated_at', { withTimezone: true }),
    /** Last failure of either background task. */
    aiError: text('ai_error'),
    aiRequestedAt: timestamp('ai_requested_at', { withTimezone: true }),

    finalReply: text('final_reply'),
    /** 0 = first reply sent as drafted, 1 = fully rewritten. Null when there was no draft. Feeds the draft-acceptance metric. */
    editRatio: real('edit_ratio'),
    assigneeUserId: uuid('assignee_user_id').references(() => users.id),
    assignedAt: timestamp('assigned_at', { withTimezone: true }),
    firstReplyAt: timestamp('first_reply_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    resolvedByUserId: uuid('resolved_by_user_id').references(() => users.id),
  },
  (t) => [
    index('escalations_status_idx').on(t.status, t.priority, t.createdAt),
    index('escalations_conversation_idx').on(t.conversationId),
  ],
);
