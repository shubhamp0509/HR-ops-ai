import { resolve } from 'node:path';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createDb, createPool } from './client';
import { databaseUrl } from './env';

async function main() {
  const pool = createPool(databaseUrl(), { max: 1 });
  const db = createDb(pool);
  try {
    // The docker init script creates this too; repeat it for databases created another way.
    await db.execute(sql`CREATE EXTENSION IF NOT EXISTS vector`);
    await migrate(db, { migrationsFolder: resolve(__dirname, '../migrations') });
    console.log('Migrations applied.');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
