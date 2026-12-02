import { customType } from 'drizzle-orm/pg-core';

/** Postgres full-text search vector. Only ever written by a generated column. */
export const tsvector = customType<{ data: string }>({
  dataType() {
    return 'tsvector';
  },
});

/** Must match EMBEDDING_DIM in .env and the embedding model (bge-m3 = 1024). */
export const EMBEDDING_DIMENSIONS = 1024;
