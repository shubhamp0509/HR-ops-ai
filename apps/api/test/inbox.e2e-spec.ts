/**
 * Handoffs end to end: escalation → background summary and draft → HR inbox → reply in the
 * employee's chat; plus the admin kill switches. Runs the handoff worker in-process with a
 * scripted model. Requires: docker compose services up, `pnpm db:migrate` and `pnpm db:seed`.
 * Creates its own policy and conversations and removes everything it created afterwards; admin
 * settings are restored exactly as they were.
 */
// Own queue namespace: a dev worker running on this machine must not take this test's jobs.
process.env.QUEUE_PREFIX = `e2e-inbox-${process.pid}-${Date.now()}`;

import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { and, eq, gte, inArray, like, notInArray } from 'drizzle-orm';
import { rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import request from 'supertest';
import {
  adminSettings,
  auditLog,
  clauses,
  conversations,
  escalations,
  feedback,
  messages,
  policies,
  policyVersions,
  policyVersionTests,
  reviewSamples,
  users,
  type Db,
} from '@hr/db';
import type { ChatStreamEvent, ConversationDetail, EscalationDetail, InboxList } from '@hr/shared';
import { AppModule } from '../src/app.module';
import { DB } from '../src/db/db.module';
import { EscalationsWorkerModule } from '../src/modules/escalations/escalations-worker.module';
import { KnowledgeWorkerModule } from '../src/modules/knowledge/knowledge-worker.module';
import { EMBEDDING_PROVIDER, LLM_PROVIDER, RERANKER } from '../src/modules/llm/llm.types';
import { verhoeffCheckDigit } from '../src/modules/safety/verhoeff';
import { FakeEmbeddings, OverlapReranker } from './support/fake-models';
import { HandoffLlm } from './support/handoff-llm';

const PASSWORD = process.env.SEED_PASSWORD ?? 'Passw0rd!';
const RUN = `E2E-INBOX ${Date.now()}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const policyDoc = (state: string, days: number, years: number) => `# Sabbatical Policy — ${state}

Version: 1
Effective from 1 April 2026.

## 1. Sabbatical leave
1.1 Employees can take a sabbatical of up to ${days} days after ${years} years of service.
1.2 Sabbatical leave is unpaid and needs approval from the department head.
`;

type Agent = ReturnType<typeof request.agent>;

describe('HR inbox and handoffs (e2e)', () => {
  let app: INestApplication;
  let db: Db;
  const llm = new HandoffLlm();
  const startedAt = new Date();
  let owner: Agent;
  let asha: Agent; // Maharashtra, permanent
  let priya: Agent; // hr_agent
  let meera: Agent; // hr_admin
  let priyaId: string;
  let meeraId: string;
  let mhVersion: string;
  let settingsSnapshot: (typeof adminSettings.$inferSelect)[] = [];
  const conversationIds: string[] = [];

  const login = async (email: string) => {
    const agent = request.agent(app.getHttpServer());
    await agent.post('/api/auth/login').send({ email, password: PASSWORD }).expect(200);
    return agent;
  };

  const newConversation = async (agent: Agent): Promise<string> => {
    const { body } = await agent.post('/api/chat/conversations').expect(201);
    conversationIds.push(body.id);
    return body.id;
  };

  const send = async (agent: Agent, conversationId: string, text: string): Promise<ChatStreamEvent[]> => {
    const res = await agent
      .post(`/api/chat/conversations/${conversationId}/messages`)
      .send({ text })
      .buffer(true)
      .parse((r, cb) => {
        let data = '';
        r.setEncoding('utf8');
        r.on('data', (chunk: string) => (data += chunk));
        r.on('end', () => cb(null, data));
      })
      .expect(200);
    return (res.body as string)
      .split('\n\n')
      .filter((block) => block.startsWith('data: '))
      .map((block) => JSON.parse(block.slice(6)) as ChatStreamEvent);
  };

  const done = (events: ChatStreamEvent[]) => {
    const last = events.at(-1);
    if (last?.type !== 'done') throw new Error(`Expected a done event, got ${JSON.stringify(last)}`);
    return last;
  };

  const escalationOf = async (conversationId: string): Promise<string> => {
    const [row] = await db.select({ id: escalations.id }).from(escalations).where(eq(escalations.conversationId, conversationId));
    if (!row) throw new Error(`No escalation for conversation ${conversationId}`);
    return row.id;
  };

  /** Polls the inbox until the background worker has finished with the case. */
  const waitForCase = async (id: string, ready: (c: EscalationDetail) => boolean, timeoutMs = 40_000): Promise<EscalationDetail> => {
    const until = Date.now() + timeoutMs;
    for (;;) {
      const { body } = await priya.get(`/api/escalations/${id}`).expect(200);
      if (ready(body)) return body;
      if (Date.now() > until) throw new Error(`Case ${id} not ready: ${JSON.stringify({ summary: body.summaryStatus, draft: body.draft.status, error: body.aiError })}`);
      await sleep(200);
    }
  };
  const prepared = (c: EscalationDetail) => c.summaryStatus !== 'pending' && c.draft.status !== 'pending';

  const publish = async (policyId: string, label: string, content: string, states: string[]) => {
    const { body: draft } = await owner.post(`/api/policies/${policyId}/versions`).attach('file', Buffer.from(content), `${label}.md`).expect(201);
    for (let status = draft.status; status !== 'parsed'; await sleep(150)) status = (await owner.get(`/api/policy-versions/${draft.id}`)).body.status;
    await owner
      .put(`/api/policy-versions/${draft.id}/tags`)
      .send({ versionLabel: label, effectiveFrom: '2026-04-01', appliesTo: { states } })
      .expect(200);
    for (let status = 'tagged'; status !== 'testing'; await sleep(150)) status = (await owner.get(`/api/policy-versions/${draft.id}`)).body.status;
    await owner.post(`/api/policy-versions/${draft.id}/tests`).send({ question: 'sabbatical' }).expect(201);
    await owner.post(`/api/policy-versions/${draft.id}/approve`).expect(200);
    await owner.post(`/api/policy-versions/${draft.id}/publish`).expect(200);
    return draft.id as string;
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule, KnowledgeWorkerModule, EscalationsWorkerModule] })
      .overrideProvider(EMBEDDING_PROVIDER)
      .useValue(new FakeEmbeddings())
      .overrideProvider(LLM_PROVIDER)
      .useValue(llm)
      .overrideProvider(RERANKER)
      .useValue(new OverlapReranker())
      .compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.use(cookieParser());
    await app.init();
    db = app.get<Db>(DB);
    settingsSnapshot = await db.select().from(adminSettings);

    owner = await login('vikram.rao@example.com');
    asha = await login('asha.patil@example.com');
    priya = await login('priya.nair@example.com');
    meera = await login('meera.iyer@example.com');
    const staff = await db.select({ id: users.id, email: users.email }).from(users).where(inArray(users.email, ['priya.nair@example.com', 'meera.iyer@example.com']));
    priyaId = staff.find((u) => u.email.startsWith('priya'))!.id;
    meeraId = staff.find((u) => u.email.startsWith('meera'))!.id;

    const { body: policy } = await owner.post('/api/policies').send({ name: `${RUN} Sabbatical Policy`, topic: 'leave' }).expect(201);
    await publish(policy.id, 'national', policyDoc('All locations', 30, 5), []);
    mhVersion = await publish(policy.id, 'mh', policyDoc('Maharashtra', 90, 3), ['MH']);
  });

  afterAll(async () => {
    if (db) {
      const escalationIds = conversationIds.length
        ? (await db.select({ id: escalations.id }).from(escalations).where(inArray(escalations.conversationId, conversationIds))).map((e) => e.id)
        : [];
      const messageIds = conversationIds.length
        ? (await db.select({ id: messages.id }).from(messages).where(inArray(messages.conversationId, conversationIds))).map((m) => m.id)
        : [];
      if (messageIds.length) {
        await db.delete(reviewSamples).where(inArray(reviewSamples.messageId, messageIds));
        await db.delete(feedback).where(inArray(feedback.messageId, messageIds));
      }
      if (conversationIds.length) {
        await db.delete(escalations).where(inArray(escalations.conversationId, conversationIds));
        await db.delete(messages).where(inArray(messages.conversationId, conversationIds));
        await db.delete(auditLog).where(inArray(auditLog.entityId, [...conversationIds, ...escalationIds]));
        await db.delete(conversations).where(inArray(conversations.id, conversationIds));
      }

      // Put admin settings back exactly as they were, and drop this run's settings audit rows.
      for (const row of settingsSnapshot) {
        await db
          .insert(adminSettings)
          .values(row)
          .onConflictDoUpdate({ target: adminSettings.key, set: { value: row.value, updatedByUserId: row.updatedByUserId, updatedAt: row.updatedAt } });
      }
      const keys = settingsSnapshot.map((r) => r.key);
      if (keys.length) await db.delete(adminSettings).where(notInArray(adminSettings.key, keys));
      if (meeraId) {
        await db
          .delete(auditLog)
          .where(and(eq(auditLog.action, 'settings.updated'), eq(auditLog.actorUserId, meeraId), gte(auditLog.createdAt, startedAt)));
      }

      const created = await db.select({ id: policies.id }).from(policies).where(like(policies.name, `${RUN}%`));
      const policyIds = created.map((p) => p.id);
      if (policyIds.length) {
        const versionIds = (await db.select({ id: policyVersions.id }).from(policyVersions).where(inArray(policyVersions.policyId, policyIds))).map((v) => v.id);
        await db.delete(policyVersionTests).where(inArray(policyVersionTests.versionId, versionIds));
        await db.delete(clauses).where(inArray(clauses.versionId, versionIds));
        await db.delete(policyVersions).where(inArray(policyVersions.id, versionIds));
        await db.delete(auditLog).where(inArray(auditLog.entityId, [...policyIds, ...versionIds]));
        await db.delete(policies).where(inArray(policies.id, policyIds));
        for (const id of policyIds) await rm(resolve(process.cwd(), '../../storage/policies', id), { recursive: true, force: true });
      }
    }
    await app?.close();
  });

  beforeEach(() => {
    llm.failing = false;
  });

  it('summarises a handoff and drafts a reply grounded in the policy that applies to the employee', async () => {
    const conversation = await newConversation(asha);
    expect(done(await send(asha, conversation, 'How long a sabbatical can I take?')).message?.outcome).toBe('answer');
    await asha.post(`/api/chat/conversations/${conversation}/handoff`).expect(200);
    const id = await escalationOf(conversation);

    const c = await waitForCase(id, prepared);
    expect(c).toMatchObject({ reason: 'handoff_requested', status: 'open', summaryStatus: 'ready', employee: { name: 'Asha Patil' }, profile: { state: 'MH' } });
    expect(c.summary).toEqual([
      'The employee wrote: How long a sabbatical can I take?',
      'Handed over because the employee asked to talk to a person.',
      'HR needs to reply in the chat.',
    ]);
    expect(c.draft).toMatchObject({ status: 'ready', warnings: [] });
    expect(c.draft.text).toMatch(/^Hello, .*up to 90 days after 3 years of service\. \[C1\]$/);
    expect(c.draft.citations[0]).toMatchObject({ marker: 'C1', versionId: mhVersion, clauseNo: '1.1' });
    expect(c.messages.map((m) => m.role)).toEqual(['employee', 'assistant', 'assistant']);

    // The draft prompt carries the conversation and the employee's profile.
    const draftPrompt = llm.handoffCalls.filter((h) => h.task === 'draft').at(-1)!.prompt;
    expect(draftPrompt).toContain('Employee: How long a sabbatical can I take?');
    expect(draftPrompt).toContain('works in Maharashtra');

    const { body: list } = await priya.get('/api/escalations').expect(200);
    expect((list as InboxList).items.find((i) => i.id === id)).toMatchObject({ summaryPreview: 'The employee wrote: How long a sabbatical can I take?', awaitingReply: false });

    // Employees and policy owners have no inbox.
    await asha.get('/api/escalations').expect(403);
    await owner.get(`/api/escalations/${id}`).expect(403);
  });

  it("sends the approved reply into the employee's chat, closes it, and records draft acceptance", async () => {
    const conversation = await newConversation(asha);
    await send(asha, conversation, 'How long a sabbatical can I take?');
    await asha.post(`/api/chat/conversations/${conversation}/handoff`).expect(200);
    const id = await escalationOf(conversation);
    const c = await waitForCase(id, prepared);

    const { body: claimed } = await priya.post(`/api/escalations/${id}/claim`).expect(200);
    expect(claimed).toMatchObject({ status: 'in_progress', assignee: { id: priyaId } });
    const { body: mine } = await priya.get('/api/escalations?view=mine').expect(200);
    expect((mine as InboxList).items.map((i) => i.id)).toContain(id);

    // A light edit: three words added to a draft of about twenty.
    const text = `${c.draft.text} Happy to help.`;
    const { body: resolved } = await priya.post(`/api/escalations/${id}/reply`).send({ text, resolve: true }).expect(200);
    expect(resolved).toMatchObject({ status: 'resolved', resolvedBy: { id: priyaId } });
    expect(resolved.editRatio).toBeGreaterThan(0);
    expect(resolved.editRatio).toBeLessThanOrEqual(0.3);

    const { body: chat } = await asha.get(`/api/chat/conversations/${conversation}`).expect(200);
    const hrMessage = (chat as ConversationDetail).messages.find((m) => m.role === 'hr')!;
    expect(chat.status).toBe('closed');
    expect(hrMessage).toMatchObject({ content: text, authorName: 'Priya Nair', citations: [expect.objectContaining({ marker: 'C1', versionId: mhVersion })] });
    expect(chat.messages.at(-1)).toMatchObject({ role: 'system' });

    // A closed conversation takes no more messages, and a resolved case no more replies.
    await asha.post(`/api/chat/conversations/${conversation}/messages`).send({ text: 'Thanks!' }).expect(409);
    await priya.post(`/api/escalations/${id}/reply`).send({ text: 'One more thing' }).expect(409);

    const audit = await db.select().from(auditLog).where(and(eq(auditLog.entityId, id), eq(auditLog.action, 'escalation.replied')));
    expect(audit[0]?.payload).toMatchObject({ draftEdit: 'light', draftPromptVersion: 'hr-draft@1' });
  });

  it('keeps a sensitive case with HR: follow-ups get no AI reply and show up as new messages', async () => {
    const conversation = await newConversation(asha);
    const before = llm.calls.length;
    expect(done(await send(asha, conversation, 'My manager keeps sending me inappropriate messages')).message?.outcome).toBe('handoff_sensitive');
    const followUp = await send(asha, conversation, 'It happened again in today’s team meeting.');
    expect(done(followUp).message).toBeNull();
    expect(llm.calls.length).toBe(before); // the answer path never saw either message

    const id = await escalationOf(conversation);
    const c = await waitForCase(id, prepared);
    expect(c).toMatchObject({ reason: 'handoff_sensitive', sensitiveCategory: 'harassment', awaitingReply: true });
    const draftPrompt = llm.handoffCalls.filter((h) => h.task === 'draft').at(-1)!.prompt;
    expect(draftPrompt).toContain('The employee raised something sensitive (harassment)');

    // "Send, keep open": the case stays with HR and the employee can answer.
    await priya.post(`/api/escalations/${id}/reply`).send({ text: 'Thank you for telling us. Can we call you this afternoon?', resolve: false }).expect(200);
    const { body: after } = await priya.get(`/api/escalations/${id}`).expect(200);
    expect(after).toMatchObject({ status: 'in_progress', awaitingReply: false, editRatio: expect.any(Number) });
    const { body: chat } = await asha.get(`/api/chat/conversations/${conversation}`).expect(200);
    expect(chat.status).toBe('escalated');
  });

  it('never drafts for self-harm, and a self-harm follow-up makes the case urgent', async () => {
    const conversation = await newConversation(asha);
    await asha.post(`/api/chat/conversations/${conversation}/handoff`).expect(200);
    const reply = done(await send(asha, conversation, "I don't want to live anymore")).message;
    expect(reply?.content).toMatch(/112[\s\S]*Tele-MANAS at 14416/);

    const id = await escalationOf(conversation);
    const c = await waitForCase(id, (x) => x.draft.status === 'skipped' && x.summaryStatus === 'ready');
    expect(c).toMatchObject({ priority: 'urgent', sensitiveCategory: 'self_harm', draft: { text: null } });
    await priya.post(`/api/escalations/${id}/regenerate`).send({ tasks: ['draft'] }).expect(400);

    // Urgent cases lead the queue.
    const { body: list } = await priya.get('/api/escalations').expect(200);
    const items = (list as InboxList).items;
    const position = items.findIndex((i) => i.id === id);
    expect(position).toBeGreaterThanOrEqual(0);
    expect(items.slice(0, position).every((i) => i.priority === 'urgent')).toBe(true);
  });

  it('marks work failed when the model is down, and retries on request', async () => {
    llm.failing = true;
    const conversation = await newConversation(asha);
    await send(asha, conversation, 'My manager keeps sending me inappropriate messages');
    const id = await escalationOf(conversation);
    // One retry after 10 s, then the failure is recorded.
    const failed = await waitForCase(id, prepared, 60_000);
    expect(failed).toMatchObject({ summaryStatus: 'failed', draft: { status: 'failed' }, aiError: expect.stringContaining('model offline') });

    llm.failing = false;
    const { body: retrying } = await priya.post(`/api/escalations/${id}/regenerate`).send({ tasks: ['summary', 'draft'] }).expect(200);
    expect(retrying).toMatchObject({ summaryStatus: 'pending', draft: { status: 'pending' }, aiError: null });
    expect(await waitForCase(id, prepared)).toMatchObject({ summaryStatus: 'ready', draft: { status: 'ready' } });
  }, 120_000);

  it('keeps redrafted citation markers pointing at the same clauses', async () => {
    const conversation = await newConversation(asha);
    await send(asha, conversation, 'How long a sabbatical can I take?');
    await asha.post(`/api/chat/conversations/${conversation}/handoff`).expect(200);
    const id = await escalationOf(conversation);
    const first = await waitForCase(id, prepared);

    // The employee adds a different question; the new draft searches for it too.
    await send(asha, conversation, 'Is sabbatical leave paid, and who approves it?');
    await priya.post(`/api/escalations/${id}/regenerate`).send({ tasks: ['draft'] }).expect(200);
    const second = await waitForCase(id, (c) => c.draft.status === 'ready' && c.draft.generatedAt !== first.draft.generatedAt);
    for (const cite of first.draft.citations) {
      expect(second.draft.citations.find((c) => c.marker === cite.marker)?.clauseId).toBe(cite.clauseId);
    }
  });

  it('redacts personal identifiers in HR replies before they reach the model', async () => {
    const body = '23456789012';
    const aadhaar = `${body}${verhoeffCheckDigit(body)}`;
    const conversation = await newConversation(asha);
    await send(asha, conversation, 'How long a sabbatical can I take?');
    await asha.post(`/api/chat/conversations/${conversation}/handoff`).expect(200);
    const id = await escalationOf(conversation);
    await waitForCase(id, prepared);
    await priya.post(`/api/escalations/${id}/reply`).send({ text: `We have your Aadhaar ${aadhaar} on file.`, resolve: false }).expect(200);

    const mark = llm.handoffCalls.length;
    await priya.post(`/api/escalations/${id}/regenerate`).send({ tasks: ['summary', 'draft'] }).expect(200);
    await waitForCase(id, prepared);
    const prompts = llm.handoffCalls.slice(mark).map((h) => h.prompt);
    expect(prompts).toHaveLength(2); // summary and draft
    expect(prompts.some((p) => p.includes(aadhaar))).toBe(false);
    expect(prompts.every((p) => p.includes('HR: We have your Aadhaar [AADHAAR] on file.'))).toBe(true);
  });

  describe('admin settings', () => {
    it('is for HR admins only, and reports models and prompt versions', async () => {
      await priya.get('/api/admin/settings').expect(403);
      const { body } = await meera.get('/api/admin/settings').expect(200);
      expect(body.models.llm).toBe('scripted');
      expect(body.prompts).toEqual(expect.arrayContaining(['answer@1', 'handoff-summary@1', 'hr-draft@1']));
    });

    it('validates changes', async () => {
      await meera.patch('/api/admin/settings').send({ confidenceThreshold: 2 }).expect(400);
      await meera.patch('/api/admin/settings').send({}).expect(400);
      await meera.patch('/api/admin/settings').send({ answerEverything: true }).expect(400);
      await meera.patch('/api/admin/settings').send({ disabledTopics: ['weather'] }).expect(400);
    });

    it('switches a topic off for the assistant, sending it to a person, and logs the change', async () => {
      const { body } = await meera.patch('/api/admin/settings').send({ disabledTopics: ['leave'] }).expect(200);
      expect(body.settings.disabledTopics).toEqual(['leave']);
      expect(body.updatedBy).toBe('Meera Iyer');

      const conversation = await newConversation(asha);
      const reply = done(await send(asha, conversation, 'How long a sabbatical can I take?')).message;
      expect(reply?.outcome).toBe('handoff_topic_disabled');
      expect(await escalationOf(conversation)).toEqual(expect.any(String));

      const [audit] = await db
        .select()
        .from(auditLog)
        .where(and(eq(auditLog.action, 'settings.updated'), eq(auditLog.actorUserId, meeraId), gte(auditLog.createdAt, startedAt)));
      expect(audit?.payload).toMatchObject({ changes: { disabledTopics: { to: ['leave'] } } });

      const { body: restored } = await meera.patch('/api/admin/settings').send({ disabledTopics: [] }).expect(200);
      expect(restored.settings.disabledTopics).toEqual([]);
    });
  });
});
