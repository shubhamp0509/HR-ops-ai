import { config } from 'dotenv';
import { resolve } from 'node:path';
import { defineConfig } from 'drizzle-kit';

config({ path: resolve(__dirname, '../../.env') });

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema/index.ts',
  out: './migrations',
  schemaFilter: ['public', 'mock_hrms'],
  dbCredentials: {
    url: process.env.DATABASE_URL ?? 'postgres://hrops:hrops@localhost:5433/hrops',
  },
});
