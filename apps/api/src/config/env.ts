import { z } from 'zod';

const PLACEHOLDER_SECRET = 'change-me-to-a-long-random-string-at-least-32-chars';

export const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    API_PORT: z.coerce.number().int().positive().default(3000),
    WEB_ORIGIN: z.string().url().default('http://localhost:5173'),

    DATABASE_URL: z.string().url(),
    REDIS_URL: z.string().url(),
    /** Redis key prefix for job queues. Tests use their own so a running dev worker never takes their jobs. */
    QUEUE_PREFIX: z.string().regex(/^[\w-]+$/).default('bull'),

    JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
    /** e.g. "8h", "30m", "1d", or plain seconds. */
    JWT_EXPIRES_IN: z.string().regex(/^\d+[smhd]?$/, 'Use e.g. 8h, 30m, 1d or seconds').default('8h'),
    COOKIE_SECURE: z
      .enum(['true', 'false'])
      .default('false')
      .transform((v) => v === 'true'),

    LLM_BASE_URL: z.string().url(),
    LLM_API_KEY: z.string().default('none'),
    LLM_MODEL: z.string().min(1),
    LLM_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),
    /**
     * JSON merged into every chat request, for server-specific switches. Keeps model quirks in config,
     * not code (AI-11). Qwen3 thinking off: Ollama {"think":false}; vLLM {"chat_template_kwargs":{"enable_thinking":false}}.
     */
    LLM_EXTRA_BODY: z
      .string()
      .default('{}')
      .transform((raw, ctx) => {
        try {
          const value: unknown = JSON.parse(raw);
          if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
        } catch {
          /* reported below */
        }
        ctx.addIssue({ code: 'custom', message: 'LLM_EXTRA_BODY must be a JSON object' });
        return z.NEVER;
      }),

    EMBEDDING_BASE_URL: z.string().url(),
    EMBEDDING_API_KEY: z.string().default('none'),
    EMBEDDING_MODEL: z.string().min(1),
    EMBEDDING_DIM: z.coerce.number().int().positive().default(1024),

    RERANKER_PROVIDER: z.enum(['transformers', 'passthrough']).default('transformers'),
    RERANKER_MODEL: z.string().default('Xenova/bge-reranker-base'),
    /** How long a request waits for the reranker model before falling back to search order. */
    RERANKER_MAX_WAIT_MS: z.coerce.number().int().nonnegative().default(5_000),

    /** Uploaded source files. Relative paths resolve from the app's working directory (apps/api). */
    STORAGE_DIR: z.string().default('../../storage'),
    UPLOAD_MAX_MB: z.coerce.number().int().positive().max(100).default(20),
    OCR_ENABLED: z
      .enum(['true', 'false'])
      .default('true')
      .transform((v) => v === 'true'),
    PDF_PARSE_TIMEOUT_MS: z.coerce.number().int().positive().default(180_000),

    /** The release gate's eval set. Relative paths resolve from the app's working directory (apps/api). */
    EVAL_DATASETS_DIR: z.string().default('../../eval/datasets'),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== 'production') return;
    if (env.JWT_SECRET === PLACEHOLDER_SECRET) {
      ctx.addIssue({ code: 'custom', path: ['JWT_SECRET'], message: 'Set a real JWT_SECRET in production' });
    }
    if (!env.COOKIE_SECURE) {
      ctx.addIssue({ code: 'custom', path: ['COOKIE_SECURE'], message: 'COOKIE_SECURE must be true in production' });
    }
  });

export type Env = z.infer<typeof EnvSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  const result = EnvSchema.safeParse(raw);
  if (!result.success) {
    const lines = result.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  return result.data;
}

/** "8h" -> 28800. Plain numbers are seconds. */
export function durationToSeconds(value: string): number {
  const match = /^(\d+)([smhd]?)$/.exec(value);
  if (!match) throw new Error(`Invalid duration: ${value}`);
  const n = Number(match[1]);
  const unit = match[2] || 's';
  const factor = { s: 1, m: 60, h: 3600, d: 86400 }[unit as 's' | 'm' | 'h' | 'd'];
  return n * factor;
}
