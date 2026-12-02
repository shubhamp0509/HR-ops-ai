import { z } from 'zod';
import { TopicSchema } from './topics';

/** Runtime settings HR admins can change without a deploy. */
export const AdminSettingsSchema = z.object({
  /** Global kill switch: when false, every message goes to a human. */
  assistantEnabled: z.boolean(),
  disabledTopics: z.array(TopicSchema),
  /** Minimum retrieval confidence to answer (AI-04). Tuned on the eval set. */
  confidenceThreshold: z.number().min(0).max(1),
  /**
   * Model sensitivity at or above which a message goes to a person (AI-05). The model reports a
   * category and whether it is their own situation: 0 none, 0.25 general question, 0.9 own situation, 1 self-harm.
   */
  sensitivityThreshold: z.number().min(0).max(1),
  /** Pilot mode: every answer goes to the HR review queue. */
  pilotMode: z.boolean(),
});
export type AdminSettings = z.infer<typeof AdminSettingsSchema>;
export type AdminSettingKey = keyof AdminSettings;

export const DEFAULT_ADMIN_SETTINGS: AdminSettings = {
  assistantEnabled: true,
  disabledTopics: [],
  confidenceThreshold: 0.5,
  sensitivityThreshold: 0.5,
  pilotMode: true,
};

/** PATCH /admin/settings: any subset of settings. */
export const UpdateAdminSettingsRequestSchema = AdminSettingsSchema.partial()
  .strict()
  .refine((patch) => Object.keys(patch).length > 0, 'Change at least one setting');
export type UpdateAdminSettingsRequest = z.infer<typeof UpdateAdminSettingsRequestSchema>;

export type AdminSettingsView = {
  settings: AdminSettings;
  /** Last change to any setting. */
  updatedAt: string | null;
  updatedBy: string | null;
  /** What is serving answers right now (read-only; set in the server's environment). */
  models: { llm: string; embedding: string; reranker: string };
  /** Active prompt template versions. */
  prompts: string[];
};
