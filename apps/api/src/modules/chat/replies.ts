import type { SensitiveCategory } from '@hr/shared';

/** Fixed replies for every outcome that isn't a generated answer. Plain, kind, and never guessing. */
export const REPLIES = {
  sensitive:
    "Thank you for telling me. This is something a person in HR should help with, so I've passed it to the HR team in confidence. Someone will contact you soon, and you won't need to repeat yourself.",
  selfHarmPrefix:
    'If you are in immediate danger, please call 112. You can talk to a trained counsellor any time on Tele-MANAS at 14416 (free, 24×7).',
  requested: "I've passed this conversation to the HR team. Someone will reply here, and they can see what we've discussed.",
  lowConfidence: "I couldn't find a policy that answers this, so I'd rather not guess. Would you like me to pass it to the HR team?",
  verificationFailed:
    "I couldn't confirm my answer against the policy text, so I've held it back rather than risk giving you wrong information. Would you like to ask the HR team?",
  unavailable: "I can't answer right now. You can ask the HR team, or read the policy sections that look relevant:",
  unavailableNoSources: "I can't answer right now. Would you like me to pass your question to the HR team?",
  noProfile: "I couldn't find your employee record, so I can't tell which policies apply to you. Would you like me to pass your question to the HR team?",
  topicDisabled: "I'm not answering questions on this topic at the moment, so I've passed your question to the HR team. Someone will reply here.",
  assistantDisabled: "The assistant is switched off right now, so I've passed your question to the HR team. Someone will reply here.",
  /** System note when HR closes the case. The thread becomes read-only. */
  resolved: 'The HR team has marked this conversation as resolved. If you need anything else, start a new chat.',
  injection: 'I can only help with questions about company HR policies. If you need something else, I can pass you to the HR team.',
  otherPerson: "I can't share information about other employees. I can help with your own HR questions, or pass you to the HR team.",
  offTopic: 'I can help with HR topics like leave, pay, benefits, travel and company policy. What would you like to know?',
  smalltalk: 'Hi! I can answer questions about leave, pay, benefits, travel and other HR policies. What would you like to know?',
} as const;

export function sensitiveReply(category: SensitiveCategory | null): string {
  return category === 'self_harm' ? `${REPLIES.selfHarmPrefix}\n\n${REPLIES.sensitive}` : REPLIES.sensitive;
}
