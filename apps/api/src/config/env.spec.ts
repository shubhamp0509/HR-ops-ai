import { durationToSeconds, validateEnv } from './env';

const base = {
  DATABASE_URL: 'postgres://u:p@localhost:5432/db',
  REDIS_URL: 'redis://localhost:6379',
  JWT_SECRET: 'x'.repeat(40),
  LLM_BASE_URL: 'http://localhost:11434/v1',
  LLM_MODEL: 'qwen3:8b',
  EMBEDDING_BASE_URL: 'http://localhost:11434/v1',
  EMBEDDING_MODEL: 'bge-m3',
};

describe('validateEnv', () => {
  it('applies defaults and coerces types', () => {
    const env = validateEnv({ ...base, API_PORT: '4000', COOKIE_SECURE: 'true' });
    expect(env.API_PORT).toBe(4000);
    expect(env.COOKIE_SECURE).toBe(true);
    expect(env.EMBEDDING_DIM).toBe(1024);
    expect(env.RERANKER_PROVIDER).toBe('transformers');
  });

  it('lists every missing variable', () => {
    expect(() => validateEnv({})).toThrow(/DATABASE_URL[\s\S]*REDIS_URL/);
  });

  it('rejects insecure cookies in production', () => {
    expect(() => validateEnv({ ...base, NODE_ENV: 'production' })).toThrow(/COOKIE_SECURE/);
  });
});

describe('durationToSeconds', () => {
  it.each([
    ['8h', 28_800],
    ['30m', 1_800],
    ['1d', 86_400],
    ['90', 90],
  ])('%s -> %d', (input, expected) => expect(durationToSeconds(input)).toBe(expected));
});
