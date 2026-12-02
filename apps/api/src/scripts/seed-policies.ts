/**
 * Loads the fixture policies through the same services the UI uses:
 * upload → parse → confirm tags → index → test → approve → publish.
 * Idempotent: versions whose label already exists are skipped.
 *
 *   pnpm db:seed:policies                               # needs the embedding server
 *   pnpm db:seed:policies -- --allow-missing-embeddings # keyword search only
 *
 * When the embedding server is up, it also embeds any clause still missing a vector, so
 * re-running it after a keyword-only seed upgrades those versions to hybrid search.
 *   pnpm db:seed:policies -- --dir path/to/fixtures
 */
import 'reflect-metadata';
import { Logger, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { policyVersions, users, type Db } from '@hr/db';
import {
  AuthUserSchema,
  CreateFaqVersionRequestSchema,
  PolicyKindSchema,
  ScopeInputSchema,
  TopicSchema,
  type AuthUser,
} from '@hr/shared';
import { CoreModule } from '../core.module';
import { DB } from '../db/db.module';
import { slugify } from '../modules/knowledge/domain';
import { IngestionService } from '../modules/knowledge/ingestion.service';
import { KnowledgeCoreModule } from '../modules/knowledge/knowledge-core.module';
import { KnowledgeModule } from '../modules/knowledge/knowledge.module';
import { PoliciesService } from '../modules/knowledge/policies.service';
import { VersionsService } from '../modules/knowledge/versions.service';
import { EMBEDDING_PROVIDER, type EmbeddingProvider } from '../modules/llm/llm.types';

const ManifestSchema = z.object({
  owner: z.string().email(),
  policies: z.array(
    z.object({
      name: z.string(),
      topic: TopicSchema,
      kind: PolicyKindSchema,
      versions: z.array(
        z.object({
          file: z.string(),
          versionLabel: z.string(),
          effectiveFrom: z.string().date(),
          appliesTo: ScopeInputSchema,
          testQuestion: z.string(),
        }),
      ),
    }),
  ),
});

@Module({ imports: [CoreModule, KnowledgeModule, KnowledgeCoreModule] })
class SeedPoliciesModule {}

const log = new Logger('SeedPolicies');

async function main() {
  const args = process.argv.slice(2);
  const allowMissingEmbeddings = args.includes('--allow-missing-embeddings');
  const dirArg = args[args.indexOf('--dir') + 1];
  const dir = resolve(process.cwd(), args.includes('--dir') && dirArg ? dirArg : '../../eval/fixtures/policies');
  const manifest = ManifestSchema.parse(JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8')));

  const app = await NestFactory.createApplicationContext(SeedPoliciesModule, { logger: ['error', 'warn', 'log'] });
  try {
    const db = app.get<Db>(DB);
    const policiesService = app.get(PoliciesService);
    const versionsService = app.get(VersionsService);
    const ingestion = app.get(IngestionService);

    const embeddingsUp = await app.get<EmbeddingProvider>(EMBEDDING_PROVIDER).ping();
    if (!embeddingsUp) {
      if (!allowMissingEmbeddings) {
        log.error('The embedding server is not reachable (EMBEDDING_BASE_URL). Start it, or re-run with --allow-missing-embeddings for keyword-only search.');
        process.exitCode = 1;
        return;
      }
      log.warn('Embedding server unreachable: versions will be indexed for keyword search only.');
    }

    const owner = await loadUser(db, manifest.owner);
    let created = 0;
    let skipped = 0;

    for (const entry of manifest.policies) {
      const slugMatch = await policiesService.findBySlug(slugify(entry.name));
      const policyId = slugMatch?.id ?? (await policiesService.create(owner, { name: entry.name, topic: entry.topic, kind: entry.kind })).id;

      for (const v of entry.versions) {
        const [existing] = await db
          .select({ id: policyVersions.id })
          .from(policyVersions)
          .where(and(eq(policyVersions.policyId, policyId), eq(policyVersions.versionLabel, v.versionLabel)));
        if (existing) {
          skipped++;
          log.log(`skip   ${entry.name} ${v.versionLabel} (already loaded)`);
          continue;
        }

        const buffer = await readFile(join(dir, v.file));
        const draft =
          entry.kind === 'faq'
            ? await versionsService.createFaqVersion(owner, policyId, CreateFaqVersionRequestSchema.shape.pairs.parse(JSON.parse(buffer.toString('utf8'))), { enqueue: false })
            : await versionsService.uploadDocument(owner, policyId, { buffer, originalname: v.file }, { enqueue: false });

        const parsed = await ingestion.parseVersion(draft.id);
        await versionsService.confirmTags(owner, draft.id, { versionLabel: v.versionLabel, effectiveFrom: v.effectiveFrom, appliesTo: v.appliesTo }, { enqueue: false });
        await ingestion.indexVersion(draft.id, { requireEmbeddings: !allowMissingEmbeddings });
        const test = await versionsService.runTest(owner, draft.id, v.testQuestion);
        await versionsService.approve(owner, draft.id);
        await versionsService.publish(owner, draft.id);
        created++;

        const top = test.results[0];
        log.log(
          `loaded ${entry.name} ${v.versionLabel}: ${parsed?.clauseCount ?? 0} clauses; ` +
            `test "${v.testQuestion}" → ${top ? `${top.clauseNo ?? '(no number)'} ${top.headingPath.split(' > ').at(-1)}` : 'no match'}` +
            (test.warnings.length ? ` [${test.warnings.join(' ')}]` : ''),
        );
      }
    }
    if (embeddingsUp) {
      const backfill = await ingestion.embedMissingClauses();
      if (backfill.clauses) log.log(`Embedded ${backfill.clauses} clause(s) in ${backfill.versions} version(s) that were keyword-only.`);
    }
    log.log(`Done: ${created} version(s) loaded, ${skipped} skipped.`);
  } finally {
    await app.close();
  }
}

async function loadUser(db: Db, email: string): Promise<AuthUser> {
  const [row] = await db.select().from(users).where(eq(users.email, email));
  if (!row) throw new Error(`Owner ${email} not found. Run pnpm db:seed first.`);
  return AuthUserSchema.parse({ id: row.id, email: row.email, name: row.name, role: row.role, employeeId: row.employeeId });
}

main().catch((err) => {
  log.error(err instanceof Error ? (err.stack ?? err.message) : String(err));
  process.exit(1);
});
