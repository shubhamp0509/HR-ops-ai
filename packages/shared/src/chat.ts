import { z } from 'zod';
import type { EscalationStatus } from './escalation';
import type { SensitiveCategory } from './topics';

export const MESSAGE_ROLES = ['employee', 'assistant', 'hr', 'system'] as const;
export type MessageRole = (typeof MESSAGE_ROLES)[number];

/** What the pipeline did with a message: answered it, or handed off and why. */
export const MESSAGE_OUTCOMES = [
  'answer',
  /** Greetings and thanks: no policy content, so no citations needed. */
  'smalltalk',
  /** Off-topic or a prompt-injection attempt. */
  'declined',
  'handoff_sensitive',
  'handoff_low_confidence',
  'handoff_requested',
  'handoff_topic_disabled',
  'handoff_verification_failed',
  /** The model server was down. */
  'handoff_unavailable',
] as const;
export const MessageOutcomeSchema = z.enum(MESSAGE_OUTCOMES);
export type MessageOutcome = z.infer<typeof MessageOutcomeSchema>;

/** Outcomes where the employee is offered (not automatically given) a person. */
export const OFFER_HUMAN_OUTCOMES: readonly MessageOutcome[] = [
  'handoff_low_confidence',
  'handoff_verification_failed',
  'handoff_unavailable',
  'declined',
];

export const CitationSchema = z.object({
  /** Marker used in the answer text, e.g. "C1". */
  marker: z.string(),
  clauseId: z.string().uuid(),
  versionId: z.string().uuid(),
  policyName: z.string(),
  versionLabel: z.string(),
  clauseNo: z.string().nullable(),
  /** Last heading above the clause, e.g. "4.3 Carry forward". */
  heading: z.string(),
});
export type Citation = z.infer<typeof CitationSchema>;

// ---------- Requests ----------

export const SendMessageRequestSchema = z.object({
  text: z.string().trim().min(1, 'Type a question').max(2000),
});
export type SendMessageRequest = z.infer<typeof SendMessageRequestSchema>;

export const FeedbackRequestSchema = z.object({
  rating: z.number().int().min(1).max(5),
  reason: z.string().trim().max(500).optional(),
});
export type FeedbackRequest = z.infer<typeof FeedbackRequestSchema>;

// ---------- Responses ----------

export type ChatMessageView = {
  id: string;
  role: MessageRole;
  /** Always the PII-redacted text. */
  content: string;
  outcome: MessageOutcome | null;
  citations: Citation[];
  createdAt: string;
  /** The employee's rating of an assistant answer, if given. */
  rating: number | null;
  authorName: string | null;
};

export type ConversationSummary = {
  id: string;
  title: string;
  status: ConversationStatus;
  startedAt: string;
  lastMessageAt: string;
};

export type ConversationDetail = ConversationSummary & {
  messages: ChatMessageView[];
  escalation: { id: string; status: EscalationStatus; reason: MessageOutcome; sensitiveCategory: SensitiveCategory | null } | null;
};

/** Conversation states. "closed" follows an HR resolution: the thread is read-only and a new chat starts fresh. */
export const CONVERSATION_STATUSES = ['active', 'escalated', 'closed'] as const;
export type ConversationStatus = (typeof CONVERSATION_STATUSES)[number];

/** Server-sent events for one employee message (POST /chat/conversations/:id/messages). */
export type ChatStreamEvent =
  /** The stored, redacted version of what the employee sent. */
  | { type: 'accepted'; message: ChatMessageView }
  | { type: 'status'; stage: 'understanding' | 'searching' | 'writing' }
  /** Clauses the answer may cite, so the UI can render [C1] markers while streaming. */
  | { type: 'sources'; sources: Citation[] }
  | { type: 'token'; text: string }
  /** The streamed text failed verification: discard it. The final message follows in "done". */
  | { type: 'retract'; reason: string }
  /** message is null when nothing replies, e.g. the employee adds details to a case HR already has. */
  | { type: 'done'; message: ChatMessageView | null; conversation: ConversationSummary }
  | { type: 'error'; message: string };
