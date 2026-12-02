import { z } from 'zod';
import type { ChatMessageView, Citation, MessageOutcome } from './chat';
import type { EmployeeProfile } from './employee';
import type { UserRef } from './knowledge';
import type { SensitiveCategory } from './topics';

export const ESCALATION_STATUSES = ['open', 'in_progress', 'resolved'] as const;
export type EscalationStatus = (typeof ESCALATION_STATUSES)[number];

export const ESCALATION_PRIORITIES = ['urgent', 'normal'] as const;
export type EscalationPriority = (typeof ESCALATION_PRIORITIES)[number];

/**
 * State of a background AI task on an escalation (handoff summary, reply draft).
 * "skipped" means the AI deliberately does not do it, e.g. no reply drafts for self-harm cases.
 */
export const AI_TASK_STATUSES = ['pending', 'ready', 'failed', 'skipped'] as const;
export type AiTaskStatus = (typeof AI_TASK_STATUSES)[number];

/** Inbox tabs: everything still open, what the signed-in agent owns, and closed cases. */
export const INBOX_VIEWS = ['open', 'mine', 'resolved'] as const;
export const InboxViewSchema = z.enum(INBOX_VIEWS);
export type InboxView = z.infer<typeof InboxViewSchema>;

/** Background AI work on an escalation. */
export const HANDOFF_TASKS = ['summary', 'draft'] as const;
export type HandoffTask = (typeof HANDOFF_TASKS)[number];

// ---------- Requests ----------

export const RegenerateRequestSchema = z.object({
  tasks: z.array(z.enum(HANDOFF_TASKS)).min(1).max(2),
});
export type RegenerateRequest = z.infer<typeof RegenerateRequestSchema>;

export const SendReplyRequestSchema = z.object({
  text: z.string().trim().min(1, 'Write a reply').max(4000),
  /** Close the case with this reply. False keeps it open for a back-and-forth. */
  resolve: z.boolean().default(true),
});
export type SendReplyRequest = z.infer<typeof SendReplyRequestSchema>;

// ---------- Responses ----------

export type EscalationListItem = {
  id: string;
  conversationId: string;
  employee: UserRef;
  reason: MessageOutcome;
  sensitiveCategory: SensitiveCategory | null;
  priority: EscalationPriority;
  status: EscalationStatus;
  summaryStatus: AiTaskStatus;
  /** First line of the handoff summary. */
  summaryPreview: string | null;
  assignee: UserRef | null;
  createdAt: string;
  lastMessageAt: string;
  resolvedAt: string | null;
  /** The employee wrote last and is waiting for HR. */
  awaitingReply: boolean;
};

export type InboxList = {
  items: EscalationListItem[];
  counts: { open: number; mine: number; urgent: number };
};

export type EscalationDraft = {
  status: AiTaskStatus;
  /** AI-drafted reply (PRD AI-10). Never sent without a person approving it. */
  text: string | null;
  /** Clauses the draft may cite as [C1]… */
  citations: Citation[];
  /** Grounding problems found in the draft, for the agent to check before sending. */
  warnings: string[];
  generatedAt: string | null;
};

export type EscalationDetail = EscalationListItem & {
  conversationTitle: string;
  employeeEmail: string;
  /** Read live from the HRMS. Null if the HRMS has no record. */
  profile: EmployeeProfile | null;
  /** 3–5 line handoff summary (PRD AI-09), one line per entry. */
  summary: string[];
  draft: EscalationDraft;
  /** Why the last summary or draft attempt failed. */
  aiError: string | null;
  /** When summary or draft generation was last requested. */
  aiRequestedAt: string | null;
  messages: ChatMessageView[];
  /** How much the first reply changed the AI draft: 0 = sent as drafted, 1 = rewritten. */
  editRatio: number | null;
  resolvedBy: UserRef | null;
};

// ---------- Draft acceptance (PRD metric: ≥ 70% of drafts sent with light or no edits) ----------

export const DRAFT_EDITS = ['unchanged', 'light', 'rewritten'] as const;
export type DraftEdit = (typeof DRAFT_EDITS)[number];

/** Up to this share of words changed still counts as a light edit. */
export const LIGHT_EDIT_MAX_RATIO = 0.3;

export function classifyDraftEdit(ratio: number): DraftEdit {
  if (ratio <= 0) return 'unchanged';
  return ratio <= LIGHT_EDIT_MAX_RATIO ? 'light' : 'rewritten';
}

/**
 * Word-level edit distance between the AI draft and the reply that was sent, divided by the longer
 * length: 0 when sent unchanged, 1 when nothing of the draft survived. Whitespace changes don't count.
 */
export function draftEditRatio(draft: string, sent: string): number {
  const a = words(draft);
  const b = words(sent);
  const longest = Math.max(a.length, b.length);
  if (longest === 0) return 0;

  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const substitution = previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1);
      current.push(Math.min(previous[j]! + 1, current[j - 1]! + 1, substitution));
    }
    previous = current;
  }
  return Math.round((previous[b.length]! / longest) * 1000) / 1000;
}

function words(text: string): string[] {
  return text.trim().split(/\s+/).filter(Boolean);
}
