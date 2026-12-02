/**
 * Knowledge ingestion end to end: HTTP API + the real ingestion worker (in-process) + Postgres + Redis.
 * Models are faked so the test is deterministic and needs no model server.
 * Requires: docker compose services up, `pnpm db:migrate` and `pnpm db:seed`.
 */
// Own queue namespace: a dev worker running on this machine must not take this test's jobs.
process.env.QUEUE_PREFIX = `e2e-${process.pid}-${Date.now()}`;

import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createCanvas } from '@napi-rs/canvas';
import cookieParser from 'cookie-parser';
import { inArray, like, sql } from 'drizzle-orm';
import { rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import request from 'supertest';
import { auditLog, clauses, policies, policyVersions, policyVersionTests, type Db } from '@hr/db';
import type { VersionDetail } from '@hr/shared';
import { AppModule } from '../src/app.module';
import { DB } from '../src/db/db.module';
import { IngestionService, KEYWORD_ONLY_WARNING } from '../src/modules/knowledge/ingestion.service';
import { KnowledgeWorkerModule } from '../src/modules/knowledge/knowledge-worker.module';
import { EMBEDDING_PROVIDER, LLM_PROVIDER, RERANKER } from '../src/modules/llm/llm.types';
import { PassthroughReranker } from '../src/modules/llm/rerankers';
import { FakeEmbeddings, offlineLlm } from './support/fake-models';

const PASSWORD = process.env.SEED_PASSWORD ?? 'Passw0rd!';
const RUN = `E2E ${Date.now()}`;

const LEAVE_MD = `# Leave Policy — Maharashtra (e2e)

Version: 7.0
Effective from 1 April 2026.

## 2. Scope
This policy applies to permanent employees working in Maharashtra.

## 4. Earned leave
4.1 Employees become eligible for earned leave after working 240 days in a calendar year.
4.2 Earned leave accrues at 1.5 days for each completed month.
4.3 Carry forward
Unused earned leave of up to 45 days carries forward to the next leave year.

## 5. Casual leave
5.1 Employees get 8 days of casual leave a year.
`;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('Knowledge base (e2e)', () => {
  let app: INestApplication;
  let db: Db;
  let owner: ReturnType<typeof request.agent>;
  let admin: ReturnType<typeof request.agent>;
  let employee: ReturnType<typeof request.agent>;
  let hrAgent: ReturnType<typeof request.agent>;

  const login = async (email: string) => {
    const agent = request.agent(app.getHttpServer());
    await agent.post('/api/auth/login').send({ email, password: PASSWORD }).expect(200);
    return agent;
  };

  const waitFor = async (versionId: string, status: string, timeoutMs = 60_000): Promise<VersionDetail> => {
    const started = Date.now();
    for (;;) {
      const { body } = await owner.get(`/api/policy-versions/${versionId}`).expect(200);
      if (body.ingestionError) throw new Error(`Ingestion failed: ${body.ingestionError}`);
      if (body.status === status && !body.processing) return body;
      if (Date.now() - started > timeoutMs) throw new Error(`Timed out waiting for ${status}; still ${body.status}`);
      await sleep(200);
    }
  };

  const createPolicy = async (agent: typeof owner, name: string, kind: 'document' | 'faq' = 'document') =>
    (await agent.post('/api/policies').send({ name: `${RUN} ${name}`, topic: 'leave', kind }).expect(201)).body;

  const upload = (agent: typeof owner, policyId: string, content: Buffer | string, fileName: string) =>
    agent.post(`/api/policies/${policyId}/versions`).attach('file', Buffer.from(content), fileName);

  const confirm = (versionId: string, overrides: Record<string, unknown> = {}) =>
    owner.put(`/api/policy-versions/${versionId}/tags`).send({
      versionLabel: '7.0',
      effectiveFrom: '2026-04-01',
      appliesTo: { states: ['MH'], grades: [], employmentTypes: ['permanent'], minTenureMonths: null },
      ...overrides,
    });

  /** Upload → parsed → tagged → testing → tested → approved → live. */
  const publishVersion = async (policyId: string, label: string, effectiveFrom: string, states: string[]) => {
    const { body: draft } = await upload(owner, policyId, LEAVE_MD, 'leave.md').expect(201);
    await waitFor(draft.id, 'parsed');
    await confirm(draft.id, { versionLabel: label, effectiveFrom, appliesTo: { states, employmentTypes: ['permanent'] } }).expect(200);
    await waitFor(draft.id, 'testing');
    await owner.post(`/api/policy-versions/${draft.id}/tests`).send({ question: 'carry forward' }).expect(201);
    await owner.post(`/api/policy-versions/${draft.id}/approve`).expect(200);
    return (await owner.post(`/api/policy-versions/${draft.id}/publish`).expect(200)).body as VersionDetail;
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule, KnowledgeWorkerModule] })
      .overrideProvider(EMBEDDING_PROVIDER)
      .useValue(new FakeEmbeddings())
      .overrideProvider(LLM_PROVIDER)
      .useValue(offlineLlm)
      .overrideProvider(RERANKER)
      .useValue(new PassthroughReranker())
      .compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.use(cookieParser());
    await app.init();
    db = app.get<Db>(DB);

    owner = await login('vikram.rao@example.com');
    admin = await login('meera.iyer@example.com');
    employee = await login('asha.patil@example.com');
    hrAgent = await login('priya.nair@example.com');
  });

  afterAll(async () => {
    if (db) {
      const created = await db.select({ id: policies.id }).from(policies).where(like(policies.name, `${RUN}%`));
      const policyIds = created.map((p) => p.id);
      if (policyIds.length) {
        const versions = await db.select({ id: policyVersions.id }).from(policyVersions).where(inArray(policyVersions.policyId, policyIds));
        const versionIds = versions.map((v) => v.id);
        if (versionIds.length) {
          await db.delete(policyVersionTests).where(inArray(policyVersionTests.versionId, versionIds));
          await db.delete(clauses).where(inArray(clauses.versionId, versionIds));
          await db.delete(policyVersions).where(inArray(policyVersions.id, versionIds));
        }
        await db.delete(auditLog).where(inArray(auditLog.entityId, [...policyIds, ...versionIds]));
        await db.delete(policies).where(inArray(policies.id, policyIds));
        for (const id of policyIds) await rm(resolve(process.cwd(), '../../storage/policies', id), { recursive: true, force: true });
      }
    }
    await app?.close();
  });

  it('keeps the policies area to policy owners and HR admins', async () => {
    await employee.get('/api/policies').expect(403);
    await hrAgent.get('/api/policies').expect(403);
    await owner.get('/api/policies').expect(200);
    await admin.get('/api/policies').expect(200);
  });

  it('runs the full workflow: upload, parse, suggest tags, confirm, index, test, approve, publish', async () => {
    const policy = await createPolicy(owner, 'Leave Policy');
    expect(policy).toMatchObject({ kind: 'document', canManage: true, versions: [], owner: { name: 'Vikram Rao' } });

    const { body: draft } = await upload(owner, policy.id, LEAVE_MD, 'leave-mh.md').expect(201);
    expect(draft).toMatchObject({ status: 'draft', versionLabel: 'v1', processing: true, sourceFileName: 'leave-mh.md' });

    const parsed = await waitFor(draft.id, 'parsed');
    // The LLM is offline, so the suggestion comes from the text heuristics.
    expect(parsed.tagSuggestion).toMatchObject({
      source: 'heuristic',
      versionLabel: '7.0',
      effectiveFrom: '2026-04-01',
      appliesTo: { states: ['MH'], employmentTypes: ['permanent'] },
    });
    expect(parsed.parseStats).toMatchObject({ sourceType: 'markdown', clauseCount: parsed.clauseCount });

    const { body: clauseList } = await owner.get(`/api/policy-versions/${draft.id}/clauses`).expect(200);
    expect(clauseList.map((c: { clauseNo: string }) => c.clauseNo)).toEqual([null, '2', '4.1', '4.2', '4.3', '5.1']);
    expect(clauseList[4].headingPath).toMatch(/4\. Earned leave > 4\.3 Carry forward$/);

    // Order is enforced: no approval before testing.
    await owner.post(`/api/policy-versions/${draft.id}/approve`).expect(409);
    await confirm(draft.id, { appliesTo: { states: ['XX'] } }).expect(400);
    await confirm(draft.id).expect(200);

    const testing = await waitFor(draft.id, 'testing');
    const [{ count: unembedded }] = (
      await db.execute<{ count: number }>(sql`SELECT count(*)::int AS count FROM clauses WHERE version_id = ${draft.id} AND (embedding IS NULL OR NOT ('MH' = ANY(states)))`)
    ).rows as [{ count: number }];
    expect(unembedded).toBe(0); // every clause embedded and carrying the confirmed scope

    await owner.post(`/api/policy-versions/${testing.id}/approve`).expect(409); // no test run yet
    const { body: test } = await owner
      .post(`/api/policy-versions/${testing.id}/tests`)
      .send({ question: 'How many days of earned leave carry forward?' })
      .expect(201);
    expect(test.results[0]).toMatchObject({ clauseNo: '4.3' });
    expect(test.warnings).toEqual([]);

    const approved = (await owner.post(`/api/policy-versions/${testing.id}/approve`).expect(200)).body;
    expect(approved).toMatchObject({ status: 'approved', approvedBy: { name: 'Vikram Rao' } });

    const live = (await owner.post(`/api/policy-versions/${testing.id}/publish`).expect(200)).body;
    expect(live).toMatchObject({ status: 'live', versionLabel: '7.0', tests: [expect.objectContaining({ question: test.question })] });
    const { body: detail } = await owner.get(`/api/policies/${policy.id}`).expect(200);
    expect(detail.nextReviewOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(detail.liveVersionCount).toBe(1);

    const audit = await db.select({ action: auditLog.action }).from(auditLog).where(inArray(auditLog.entityId, [draft.id]));
    expect(audit.map((a) => a.action)).toEqual(
      expect.arrayContaining(['version.uploaded', 'version.parsed', 'version.tagged', 'version.indexed', 'version.approved', 'version.published']),
    );
  });

  it('supersedes a live version with the same scope, but not one for another state', async () => {
    const policy = await createPolicy(owner, 'Supersede');
    const v1 = await publishVersion(policy.id, 'MH-1', '2026-04-01', ['MH']);
    const ka = await publishVersion(policy.id, 'KA-1', '2026-04-01', ['KA']);
    const v2 = await publishVersion(policy.id, 'MH-2', '2026-06-01', ['MH']);

    const { body: detail } = await owner.get(`/api/policies/${policy.id}`).expect(200);
    const byLabel = Object.fromEntries(detail.versions.map((v: VersionDetail) => [v.versionLabel, v]));
    expect(byLabel['MH-1']).toMatchObject({ id: v1.id, status: 'retired', effectiveTo: '2026-05-31' });
    expect(byLabel['MH-2']).toMatchObject({ id: v2.id, status: 'live', effectiveTo: null });
    expect(byLabel['KA-1']).toMatchObject({ id: ka.id, status: 'live' });

    // Retiring is manual too, and never deletes.
    await owner.post(`/api/policy-versions/${ka.id}/retire`).expect(200);
    await owner.delete(`/api/policy-versions/${ka.id}`).expect(409);
  });

  it('shows employees live policy text but never drafts', async () => {
    const policy = await createPolicy(owner, 'Viewer');
    const live = await publishVersion(policy.id, 'v-live', '2026-04-01', ['MH']);
    const { body: doc } = await employee.get(`/api/policy-documents/${live.id}`).expect(200);
    expect(doc.version).toMatchObject({ status: 'live', versionLabel: 'v-live' });
    expect(doc.clauses.length).toBeGreaterThan(3);

    const { body: draft } = await upload(owner, policy.id, LEAVE_MD, 'draft.md').expect(201);
    await employee.get(`/api/policy-documents/${draft.id}`).expect(404);
    await owner.get(`/api/policy-documents/${draft.id}`).expect(200);
  });

  it('lets only the owner or an HR admin change a policy', async () => {
    const adminPolicy = await createPolicy(admin, 'Admin owned');
    await upload(owner, adminPolicy.id, LEAVE_MD, 'x.md').expect(403);
    const { body: ownerView } = await owner.get(`/api/policies/${adminPolicy.id}`).expect(200);
    expect(ownerView.canManage).toBe(false);

    // HR admins can reassign ownership; policy owners can't.
    const { body: candidates } = await admin.get('/api/policies/owner-candidates').expect(200);
    const vikram = candidates.find((c: { name: string }) => c.name === 'Vikram Rao');
    await owner.patch(`/api/policies/${adminPolicy.id}`).send({ ownerUserId: vikram.id }).expect(403);
    await admin.patch(`/api/policies/${adminPolicy.id}`).send({ ownerUserId: vikram.id }).expect(200);
    await upload(owner, adminPolicy.id, LEAVE_MD, 'x.md').expect(201);
  });

  it('rejects unsupported files with a clear message and discards drafts', async () => {
    const policy = await createPolicy(owner, 'Files');
    const bad = await upload(owner, policy.id, Buffer.from([0x89, 0x50, 0x4e, 0x47]), 'scan.png').expect(400);
    expect(bad.body.message).toMatch(/PDF, Word/);
    await owner.post(`/api/policies/${policy.id}/versions`).expect(400); // no file attached

    const { body: draft } = await upload(owner, policy.id, LEAVE_MD, 'leave.md').expect(201);
    await waitFor(draft.id, 'parsed');
    await owner.delete(`/api/policy-versions/${draft.id}`).expect(204);
    await owner.get(`/api/policy-versions/${draft.id}`).expect(404);
  });

  it('parses a PDF, reading clause structure from font sizes', async () => {
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const page = pdf.addPage([595, 842]);
    page.drawText('Travel Policy', { x: 50, y: 780, size: 20, font: bold });
    page.drawText('3. Claims', { x: 50, y: 740, size: 14, font: bold });
    page.drawText('3.1 Submit expense claims within 30 days of returning.', { x: 50, y: 715, size: 11, font });
    page.drawText('3.2 Claims after 30 days need finance approval.', { x: 50, y: 700, size: 11, font });

    const policy = await createPolicy(owner, 'PDF');
    const { body: draft } = await upload(owner, policy.id, Buffer.from(await pdf.save()), 'travel.pdf').expect(201);
    const parsed = await waitFor(draft.id, 'parsed');
    expect(parsed.parseStats).toMatchObject({ sourceType: 'pdf', pageCount: 1, ocrPages: [] });
    const { body: list } = await owner.get(`/api/policy-versions/${draft.id}/clauses`).expect(200);
    expect(list.map((c: { clauseNo: string; headingPath: string }) => [c.clauseNo, c.headingPath])).toEqual([
      ['3.1', 'Travel Policy > 3. Claims'],
      ['3.2', 'Travel Policy > 3. Claims'],
    ]);
    expect(list[0].page).toBe(1);
  });

  it('reads a scanned PDF with OCR and says so', async () => {
    const canvas = createCanvas(1240, 1754);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 1240, 1754);
    ctx.fillStyle = '#000';
    ctx.font = '40px sans-serif';
    ctx.fillText('3.1 Claims must be submitted within 30 days of travel.', 100, 300);
    const pdf = await PDFDocument.create();
    const image = await pdf.embedPng(canvas.toBuffer('image/png'));
    pdf.addPage([595, 842]).drawImage(image, { x: 0, y: 0, width: 595, height: 842 });

    const policy = await createPolicy(owner, 'Scanned');
    const { body: draft } = await upload(owner, policy.id, Buffer.from(await pdf.save()), 'scan.pdf').expect(201);
    const parsed = await waitFor(draft.id, 'parsed', 120_000);
    expect(parsed.parseStats?.ocrPages).toEqual([1]);
    expect(parsed.parseStats?.warnings.join(' ')).toMatch(/read with OCR/);
    const { body: list } = await owner.get(`/api/policy-versions/${draft.id}/clauses`).expect(200);
    expect(list[0]).toMatchObject({ clauseNo: '3.1', page: 1 });
    expect(list[0].text).toMatch(/30 days/);
  });

  it('backfills embeddings for keyword-only versions without changing their status', async () => {
    const policy = await createPolicy(owner, 'Backfill');
    const live = await publishVersion(policy.id, 'kw-1', '2026-04-01', ['MH']);
    // Simulate a version indexed while the embedding server was down.
    await db.execute(sql`UPDATE clauses SET embedding = NULL WHERE version_id = ${live.id}`);
    await db.execute(sql`
      UPDATE policy_versions SET parse_stats = jsonb_set(parse_stats, '{warnings}', ${JSON.stringify([KEYWORD_ONLY_WARNING])}::jsonb)
      WHERE id = ${live.id}`);

    // Scoped to this version: e2e runs against the dev database, so never touch seeded data.
    const result = await app.get(IngestionService).embedMissingClauses([live.id]);
    expect(result).toEqual({ clauses: live.clauseCount, versions: 1 });

    const { body } = await owner.get(`/api/policy-versions/${live.id}`).expect(200);
    expect(body.status).toBe('live');
    expect(body.parseStats.warnings).toEqual([]);
    const [{ missing }] = (
      await db.execute<{ missing: number }>(sql`SELECT count(*)::int AS missing FROM clauses WHERE version_id = ${live.id} AND embedding IS NULL`)
    ).rows as [{ missing: number }];
    expect(missing).toBe(0);
  });

  it('builds FAQ versions from question and answer pairs', async () => {
    const policy = await createPolicy(owner, 'FAQs', 'faq');
    await upload(owner, policy.id, LEAVE_MD, 'x.md').expect(400); // FAQ sets don't take files
    const { body: draft } = await owner
      .post(`/api/policies/${policy.id}/faq-versions`)
      .send({ pairs: [{ question: 'How do I download my payslip?', answer: 'HRMS > Payroll > Payslips.' }] })
      .expect(201);
    await waitFor(draft.id, 'parsed');
    const { body: list } = await owner.get(`/api/policy-versions/${draft.id}/clauses`).expect(200);
    expect(list).toEqual([expect.objectContaining({ kind: 'faq', clauseNo: 'FAQ-1', text: 'Q: How do I download my payslip?\nA: HRMS > Payroll > Payslips.' })]);
  });
});
