# HR Ops AI Assistant

Answers employee HR questions from approved, personalised policy text with citations, hands sensitive or uncertain questions to a person, and flags company policy clauses that new government rules affect. Product scope is in [the PRD](HR%20Ops%20AI%20Assistant%20—%20Short%20PRD%20(AI%20Core).md).

**Stack:** React + Vite + shadcn/ui · NestJS · Postgres + pgvector · Redis + BullMQ · self-hosted open-weight LLM through an OpenAI-compatible API (Ollama in dev, vLLM in prod).

## Status

| Milestone | Scope | State |
| --- | --- | --- |
| 1. Foundations | Monorepo, schema and migrations, auth and RBAC, mock HRMS, LLM/embedding/reranker adapters, web shell | Done |
| 2. Knowledge ingestion | Upload → parse (PDF incl. OCR, DOCX, Markdown, text, FAQ pairs) → tag → index → test → approve → publish → retire; policies UI; employee policy viewer; fixture policies | Done |
| 3. Answer pipeline | Guard (PII, kill switches, injection), understand, retrieve (personalised), score, generate (SSE), verify, audit; chat UI with citations, ratings and Talk to a human | Done |
| 4. Handoff | Handoff summaries and AI reply drafts (background jobs), HR inbox (claim, edit, send, resolve), HR replies in the employee's chat, draft-acceptance tracking, kill switch and threshold settings | Done |
| 5. Quality | Eval set (86 synthetic cases) and release gate (`pnpm eval`), HR review queue (pilot + weekly sample), PRD metrics, quality UI. Model bake-off deferred: the harness takes `--model` | Done |
| 6. Compliance | Regulatory upload, obligations, flags, re-check | Next |
| 7. Hardening and pilot | Latency on vLLM, security pass, load test | |

## Prerequisites

- Node.js 22.13+ (pdfjs-dist needs it) with Corepack: run `corepack enable` once so the `pnpm` command exists.
- Docker Desktop, for Postgres and Redis.
- [Ollama](https://ollama.com), for the LLM and embeddings. Run it natively (not in Docker) so it can use the GPU.
  On Intel Macs where `brew install ollama` fails, use the official build: download `ollama-darwin.tgz` from the
  [releases page](https://github.com/ollama/ollama/releases), check it against `sha256sum.txt`, extract it, and run
  `OLLAMA_CONTEXT_LENGTH=8192 ./ollama serve`.

## First run

```sh
corepack enable                   # once per machine
pnpm install
cp .env.example .env              # then set JWT_SECRET: openssl rand -hex 32

pnpm infra:up                     # Postgres (pgvector) + Redis
pnpm build:packages               # @hr/shared and @hr/db, used by the API and web app
pnpm db:migrate
pnpm db:seed                      # mock HRMS employees + one login per role

ollama pull qwen3:4b-instruct     # or whichever model LLM_MODEL names; see the note below
ollama pull bge-m3                # embeddings, 1024-d

pnpm dev:api                      # http://localhost:3000/api
pnpm dev:web                      # http://localhost:5173
pnpm dev:worker                   # background jobs: parsing and indexing uploads, handoff summaries and drafts
pnpm db:seed:policies             # fixture policies (eval/fixtures/policies), loaded and published
```

Without Ollama, seed with `pnpm db:seed:policies -- --allow-missing-embeddings` (keyword search only). Uploads made in the UI still need the embedding server: indexing fails with a clear message and a Retry button until it is running.

**Pick a non-thinking model.** The plain `qwen3:4b` tag is Qwen's thinking-only 2507 release: its reasoning can't be switched off, so each reply starts with a long reasoning trace (minutes on a CPU). Use `qwen3:4b-instruct`. On Ollama's OpenAI-compatible endpoint, `think:false` and `reasoning_effort` don't stop a thinking-only model from reasoning.

**First-use downloads.** The reranker model (about 280 MB) downloads from Hugging Face the first time the API or worker starts, and is cached under `node_modules/@huggingface/transformers/.cache`. Until it is ready, searches fall back to search order and say so. OCR language data (about 10 MB) downloads on the first scanned PDF and is cached in `storage/.cache`.

**Handoffs need the worker.** Each escalation gets a summary and a reply draft from the worker, about a minute of model time on a CPU-only laptop. If the worker isn't running, the inbox says the summary hasn't started and offers a button to start it.

`GET /api/health` reports the database, Redis, LLM and embedding servers. The app runs without the model servers; status shows as `degraded`.

### Dev accounts

All accounts use the password `Passw0rd!` (override with `SEED_PASSWORD` when seeding). All people are synthetic.

| Email | Role | Profile |
| --- | --- | --- |
| asha.patil@example.com | employee | Maharashtra, G3, permanent, joined 2024 |
| ravi.kumar@example.com | employee | Karnataka, G3, permanent, joined 2025 |
| neha.singh@example.com | employee | Maharashtra, G5, contract |
| arjun.mehta@example.com | employee | Karnataka, G2, fixed-term |
| sana.khan@example.com | employee | Maharashtra, G1, intern |
| priya.nair@example.com | hr_agent | |
| vikram.rao@example.com | policy_owner | |
| meera.iyer@example.com | hr_admin | |
| kabir.shah@example.com | legal | |

## Layout

```
apps/api        NestJS: src/main.ts (HTTP), src/main.worker.ts (BullMQ jobs)
apps/web        React app; one folder per area under src/features
packages/shared Zod contracts, enums and the role → feature access map used by both apps
packages/db     Drizzle schema, migrations, seed
eval/           Test datasets and fixture policies (from milestone 5)
infra/          Docker init scripts
```

## Scripts

| Command | What it does |
| --- | --- |
| `pnpm test` | Builds the shared packages, then runs every unit test suite |
| `pnpm --filter @hr/api test:e2e` | API end-to-end tests, including the ingestion and handoff workers with fake models. Needs `infra:up`, `db:migrate` and `db:seed` |
| `pnpm db:seed:policies` | Loads and publishes the fixture policies through the real ingestion services (idempotent) |
| `pnpm eval` | The release gate: runs `eval/datasets` through the real answer pipeline, grades every case, records the run and exits 1 if it fails (≥ 95% accuracy, 0 critical errors, ≥ 98% sensitive recall). Options: `--dataset sensitive,red-team`, `--limit 10` (smoke run, no verdict), `--model llama3.2:3b` (bake-off), `--no-gate` |
| `pnpm typecheck` | Typechecks every workspace |
| `pnpm db:generate` | Writes a new SQL migration after a schema change in `packages/db/src/schema` |
| `pnpm build` | Production build of everything |

## Conventions

- **Access control.** Every API route needs a signed-in user unless marked `@Public()`. Restrict an area with `@RequireFeature('inbox')`, which reads the same `FEATURE_ACCESS` map the web nav uses. Take the user from `@CurrentUser()`, never from the request body.
- **Sessions.** The JWT is stored in an httpOnly, `SameSite=Strict` cookie. The web app calls the API same-origin through the Vite proxy. Scripts can send `Authorization: Bearer`.
- **Model independence (AI-11).** Code depends on `LlmProvider`, `EmbeddingProvider` and `Reranker` in `apps/api/src/modules/llm`, never on a vendor SDK. Use `llm.json(messages, zodSchema, …)` for structured output; it constrains, validates and retries once.
- **Employee data.** Profiles come from `HrmsAdapter` on each request and are never indexed. `MockHrmsAdapter` is the dev stand-in.
- **Eval and release gate.** `AnswerEngine` holds the answer logic with no persistence; the chat and the eval runner both call it, so the eval grades exactly what employees get. Cases name clauses as `policy-slug@version#clause` and list `facts` that must and `forbidden` facts that must not appear. Guessing, missing a sensitive hand-off, answering red-team input, or citing a version that doesn't apply to the employee are critical errors. See `eval/datasets/README.md`.
- **Answer pipeline.** `ChatPipelineService` runs the PRD's 7 steps. Sensitive messages (lexicon or model score) go to a person and are never answered; answers need a confident, personalised match, cite `[C1]`-style markers, and are withdrawn if a stated number isn't in a cited clause. Every assistant message stores its retrieval scores, prompts, model and timings.
- **Handoffs (AI-09, AI-10).** Creating an escalation enqueues a `handoff` job after the transaction commits (`ConversationsService.requestHandoffWork`). The worker's `HandoffService` writes the 3–5 line summary and a draft grounded in the employee's live policies; drafts for self-harm cases are never written. Draft `[C#]` markers stay stable across redrafts, and the reply that is sent keeps only the citations it uses. Nothing sweeps old escalations automatically; the inbox offers a start button for work that never began.
- **Escalated and closed conversations.** While HR has a conversation, the employee's messages go to HR with no AI reply, and only the sensitive-word list runs (a self-harm hit makes the case urgent and returns helpline numbers). When HR resolves the case, the conversation is closed and read-only; a new question starts a new chat.
- **Draft acceptance.** `escalations.edit_ratio` is the word-level edit distance between the AI draft and the closest reply that was sent (0 = unchanged). `classifyDraftEdit` in `@hr/shared` buckets it: unchanged, light (≤ 30% of words) or rewritten.
- **Admin settings.** `SettingsService` (global, in API and worker) caches for 5 s per process; `PATCH /api/admin/settings` saves only changed keys and records before/after in the audit log.
- **Model quirks in config.** `LLM_EXTRA_BODY` is JSON merged into every chat request, e.g. `{"think":false}` to turn off Qwen3 thinking on Ollama, or `{"chat_template_kwargs":{"enable_thinking":false}}` on vLLM.
- **Tests and queues.** E2E tests use their own `QUEUE_PREFIX`, so a dev worker running on the same Redis never takes their jobs. They run against the dev database and clean up only what they created.
- **Policy ingestion.** A version moves draft → parsed → tagged → testing → approved → live → retired. Parse and index run in the worker (`IngestionService`); everything the owner does goes through `VersionsService`. Approval needs at least one test question, publishing replaces a live version with the *same* scope (other states' versions stay live), and live or retired versions are never deleted.
- **Untrusted files.** PDFs are parsed in a worker thread with memory and time limits (`pdf-extract.worker.mjs`); file types are decided by content, not by the uploaded name or MIME type.
- **Embedding size.** `EMBEDDING_DIM` must match the `vector(1024)` column. Changing the embedding model to a different size needs a migration.
