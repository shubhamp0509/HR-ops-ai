import { ANSWER_PROMPT_ID } from './answer';
import { HANDOFF_SUMMARY_PROMPT_ID } from './handoff-summary';
import { HR_DRAFT_PROMPT_ID } from './hr-draft';
import { TAG_SUGGESTION_PROMPT_ID } from './tag-suggestion';
import { UNDERSTAND_PROMPT_ID } from './understand';

/** Every prompt template in use, shown on the admin settings page (AI-11). */
export const ACTIVE_PROMPTS = [
  UNDERSTAND_PROMPT_ID,
  ANSWER_PROMPT_ID,
  HANDOFF_SUMMARY_PROMPT_ID,
  HR_DRAFT_PROMPT_ID,
  TAG_SUGGESTION_PROMPT_ID,
] as const;
