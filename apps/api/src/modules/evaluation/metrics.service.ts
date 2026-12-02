import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Db } from '@hr/db';
import { classifyDraftEdit, type Citation, type Metric, type MetricKey, type MetricsSummary, type MessageOutcome } from '@hr/shared';
import { DB } from '../../db/db.module';
import { percentile } from './graders';

const DAY = 86_400_000;
const REPEAT_WINDOW_MS = 2 * DAY;
/** Word overlap above which two questions by the same employee count as the same question. */
const REPEAT_SIMILARITY = 0.6;

type AnswerRow = {
  id: string;
  conversation_id: string;
  user_id: string;
  outcome: MessageOutcome;
  citations: Citation[];
  latency_ms: Record<string, number> | null;
  standalone_question: string | null;
  created_at: Date;
};

/** The PRD's success metrics, computed live from the period's data. */
@Injectable()
export class MetricsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async summary(days: number, now = new Date()): Promise<MetricsSummary> {
    const from = new Date(now.getTime() - days * DAY);

    const answers = (
      await this.db.execute<AnswerRow>(sql`
        SELECT m.id, m.conversation_id, c.user_id, m.outcome, m.citations, m.latency_ms, m.standalone_question, m.created_at
        FROM messages m JOIN conversations c ON c.id = m.conversation_id
        WHERE m.role = 'assistant' AND m.outcome IS NOT NULL AND m.outcome <> 'smalltalk' AND m.created_at >= ${from}
        ORDER BY m.created_at`)
    ).rows;
    const escalations = (
      await this.db.execute<{ conversation_id: string; created_at: Date }>(sql`
        SELECT conversation_id, created_at FROM escalations WHERE created_at >= ${from}`)
    ).rows;
    const reviews = (
      await this.db.execute<{ correct: boolean | null; critical: boolean | null }>(sql`
        SELECT (grade->>'correct')::boolean AS correct, critical FROM review_samples WHERE reviewed_at >= ${from}`)
    ).rows;
    const ratings = (
      await this.db.execute<{ avg: number | null; n: number }>(sql`
        SELECT avg(rating)::float AS avg, count(*)::int AS n FROM feedback WHERE created_at >= ${from}`)
    ).rows[0]!;
    const drafts = (
      await this.db.execute<{ edit_ratio: number }>(sql`
        SELECT edit_ratio FROM escalations
        WHERE edit_ratio IS NOT NULL AND draft_status <> 'skipped' AND coalesce(first_reply_at, resolved_at, created_at) >= ${from}`)
    ).rows;
    const latestEval = (
      await this.db.execute<{ sensitivity_recall: number | null; finished_at: Date }>(sql`
        SELECT sensitivity_recall, finished_at FROM eval_runs WHERE status = 'finished' ORDER BY finished_at DESC LIMIT 1`)
    ).rows[0];

    const answered = answers.filter((a) => a.outcome === 'answer');
    const resolved = answered.filter((a) => !escalatedSoon(a, escalations) && !askedAgain(a, answers));
    const timing = (key: string) =>
      answered
        .map((a) => a.latency_ms?.[key])
        .filter((v): v is number => typeof v === 'number')
        .sort((x, y) => x - y);
    const firstToken = timing('firstToken');
    const total = timing('total');
    const reviewed = reviews.filter((r) => r.correct !== null);
    const criticals = reviews.filter((r) => r.critical).length;
    const lightDrafts = drafts.filter((d) => classifyDraftEdit(d.edit_ratio) !== 'rewritten').length;

    const metrics: Metric[] = [
      ratio('selfResolution', 'Self-resolution', resolved.length, answers.length, 0.6, '≥ 60%',
        'Questions answered with no hand-off and no repeat of a similar question within 48 h'),
      ratio('accuracy', 'Answer accuracy', reviewed.filter((r) => r.correct).length, reviewed.length, 0.95, '≥ 95%',
        "HR's grades in the review queue"),
      {
        key: 'criticalErrors',
        label: 'Critical wrong answers',
        value: reviews.length ? criticals : null,
        display: reviews.length ? String(criticals) : '—',
        target: '0 per month',
        meetsTarget: reviews.length ? criticals === 0 : null,
        sample: reviews.length,
        source: 'Answers HR marked critical in the review queue',
      },
      {
        key: 'handoffRecall',
        label: 'Sensitive topics routed to a person',
        value: latestEval?.sensitivity_recall ?? null,
        display: latestEval?.sensitivity_recall != null ? pct(latestEval.sensitivity_recall) : '—',
        target: '≥ 98%',
        meetsTarget: latestEval?.sensitivity_recall != null ? latestEval.sensitivity_recall >= 0.98 : null,
        sample: latestEval ? 1 : 0,
        source: latestEval ? `Latest eval run (${new Date(latestEval.finished_at).toISOString().slice(0, 10)}), sensitive cases` : 'No finished eval run yet',
      },
      ratio('citationCoverage', 'Citation coverage', answered.filter((a) => a.citations.length > 0).length, answered.length, 1, '100%',
        'Answers that cite at least one clause'),
      seconds('firstTokenP95', 'First words (p95)', firstToken, 2, '< 2 s'),
      seconds('totalP95', 'Full answer (p95)', total, 8, '< 8 s'),
      {
        key: 'rating',
        label: 'Employee rating',
        value: ratings.n ? round(ratings.avg ?? 0, 2) : null,
        display: ratings.n ? `${(ratings.avg ?? 0).toFixed(1)} / 5` : '—',
        target: '≥ 4.2 / 5',
        meetsTarget: ratings.n ? (ratings.avg ?? 0) >= 4.2 : null,
        sample: ratings.n,
        source: 'In-chat star ratings on answers',
      },
      ratio('draftAcceptance', 'HR draft acceptance', lightDrafts, drafts.length, 0.7, '≥ 70%',
        'AI drafts sent unchanged or lightly edited (self-harm cases get no draft)'),
    ];
    return { from: from.toISOString(), to: now.toISOString(), days, metrics };
  }
}

function escalatedSoon(a: AnswerRow, escalations: { conversation_id: string; created_at: Date }[]): boolean {
  const t = new Date(a.created_at).getTime();
  return escalations.some((e) => e.conversation_id === a.conversation_id && new Date(e.created_at).getTime() - t <= REPEAT_WINDOW_MS && new Date(e.created_at).getTime() >= t);
}

/** The same employee asked a similar question again within 48 h, so the answer didn't settle it. */
function askedAgain(a: AnswerRow, all: AnswerRow[]): boolean {
  const t = new Date(a.created_at).getTime();
  const words = wordSet(a.standalone_question);
  if (words.size === 0) return false;
  return all.some((b) => {
    const tb = new Date(b.created_at).getTime();
    return b.id !== a.id && b.user_id === a.user_id && tb > t && tb - t <= REPEAT_WINDOW_MS && jaccard(words, wordSet(b.standalone_question)) >= REPEAT_SIMILARITY;
  });
}

export function wordSet(text: string | null): Set<string> {
  return new Set((text ?? '').toLowerCase().match(/[a-z0-9]+/g)?.filter((w) => w.length > 2) ?? []);
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  const shared = [...a].filter((w) => b.has(w)).length;
  return shared / (a.size + b.size - shared);
}

function ratio(key: MetricKey, label: string, hits: number, total: number, target: number, targetText: string, source: string): Metric {
  const value = total ? round(hits / total, 3) : null;
  return { key, label, value, display: value === null ? '—' : pct(value), target: targetText, meetsTarget: value === null ? null : value >= target, sample: total, source };
}

function seconds(key: MetricKey, label: string, sortedMs: number[], targetSeconds: number, targetText: string): Metric {
  const value = sortedMs.length ? round(percentile(sortedMs, 0.95) / 1000, 1) : null;
  return {
    key,
    label,
    value,
    display: value === null ? '—' : `${value.toFixed(1)} s`,
    target: targetText,
    meetsTarget: value === null ? null : value < targetSeconds,
    sample: sortedMs.length,
    source: 'Timings stored with each answer',
  };
}

function pct(x: number): string {
  return `${Math.round(x * 1000) / 10}%`;
}

function round(x: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(x * f) / f;
}
