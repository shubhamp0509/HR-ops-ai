import { z } from 'zod';

/** Topics the intent classifier assigns. Admins can switch any of them off. */
export const TOPICS = [
  'leave',
  'payroll',
  'benefits',
  'travel',
  'attendance',
  'onboarding',
  'exit',
  'conduct',
  'general_policy',
  'other',
] as const;
export const TopicSchema = z.enum(TOPICS);
export type Topic = z.infer<typeof TopicSchema>;

/** Sensitive categories (PRD AI-05). Any hit skips answer generation and goes to a human. */
export const SENSITIVE_CATEGORIES = [
  'harassment',
  'posh',
  'health',
  'grievance',
  'legal',
  'self_harm',
] as const;
export const SensitiveCategorySchema = z.enum(SENSITIVE_CATEGORIES);
export type SensitiveCategory = z.infer<typeof SensitiveCategorySchema>;
