import type { EscalationStatus, MessageOutcome, SensitiveCategory } from '@hr/shared';

/** Why a conversation reached HR, as the inbox shows it. */
export const REASON_LABELS: Record<MessageOutcome, string> = {
  handoff_sensitive: 'Sensitive',
  handoff_requested: 'Asked for a person',
  handoff_topic_disabled: 'Assistant or topic off',
  handoff_low_confidence: 'No policy found',
  handoff_verification_failed: 'Answer not confirmed',
  handoff_unavailable: 'Assistant unavailable',
  answer: 'Answered',
  smalltalk: 'Small talk',
  declined: 'Declined',
};

export const CATEGORY_LABELS: Record<SensitiveCategory, string> = {
  harassment: 'Harassment',
  posh: 'POSH',
  health: 'Health',
  grievance: 'Grievance',
  legal: 'Legal',
  self_harm: 'Self-harm',
};

export const ESCALATION_STATUS_LABELS: Record<EscalationStatus, string> = {
  open: 'New',
  in_progress: 'In progress',
  resolved: 'Resolved',
};

/** Short note shown above an assistant reply in the HR transcript, for outcomes HR should notice. */
export const OUTCOME_NOTES: Partial<Record<MessageOutcome, string>> = {
  answer: 'Answered from policy',
  handoff_sensitive: 'Flagged sensitive, not answered',
  handoff_requested: 'Employee asked for a person',
  handoff_topic_disabled: 'Assistant or topic switched off',
  handoff_low_confidence: 'No confident policy match',
  handoff_verification_failed: 'Answer withheld: failed grounding check',
  handoff_unavailable: 'Model unavailable',
  declined: 'Declined',
};
