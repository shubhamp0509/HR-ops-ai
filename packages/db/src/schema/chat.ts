import {
  index,
  jsonb,
  pgTable,
  real,
  smallint,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import type { Citation, ConversationStatus, MessageOutcome, MessageRole, Topic } from '@hr/shared';
import { users } from './people';

export type RetrievalRecord = {
  clauseId: string;
  versionId: string;
  score: number;
  rerankScore: number | null;
  vectorSimilarity: number | null;
  keywordRank: number | null;
  vectorRank: number | null;
};

export const conversations = pgTable(
  'conversations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Owner. Every read of a conversation is scoped by this id (PRD AI-06: no memory across employees). */
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    /** The first question (redacted), shortened. */
    title: text('title').notNull().default('New conversation'),
    status: text('status').$type<ConversationStatus>().notNull().default('active'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    lastMessageAt: timestamp('last_message_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('conversations_user_idx').on(t.userId, t.lastMessageAt)],
);

export const messages = pgTable(
  'messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id),
    role: text('role').$type<MessageRole>().notNull(),
    /** Always the PII-redacted text (PRD AI-07). The raw text is never stored. */
    content: text('content').notNull(),
    /** Set on HR replies. */
    authorUserId: uuid('author_user_id').references(() => users.id),
    outcome: text('outcome').$type<MessageOutcome>(),
    intent: text('intent'),
    topic: text('topic').$type<Topic>(),
    /** The rewritten, self-contained question used for retrieval. */
    standaloneQuestion: text('standalone_question'),
    sensitivity: real('sensitivity'),
    confidence: real('confidence'),
    citations: jsonb('citations').$type<Citation[]>().notNull().default([]),
    /** Every clause retrieved for this answer with its scores, so the answer can be audited later. */
    retrieval: jsonb('retrieval').$type<RetrievalRecord[]>(),
    promptVersion: text('prompt_version'),
    model: text('model'),
    /** Per-step timings, e.g. { understand: 410, retrieve: 85, firstToken: 1320, total: 5200 }. */
    latencyMs: jsonb('latency_ms').$type<Record<string, number>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('messages_conversation_idx').on(t.conversationId, t.createdAt)],
);

export const feedback = pgTable('feedback', {
  id: uuid('id').primaryKey().defaultRandom(),
  messageId: uuid('message_id')
    .notNull()
    .unique()
    .references(() => messages.id),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id),
  rating: smallint('rating').notNull(),
  reason: text('reason'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
