import { useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { RELEASE_GATE, type EvalResultView, type EvalRunDetail } from '@hr/shared';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { errorText, formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useEvalRun } from './api';
import { GateBadge, pct } from './EvalRunsPanel';

/** Why the gate failed, in plain words. */
export function gateReasons(run: Pick<EvalRunDetail, 'accuracy' | 'criticalErrors' | 'sensitivityRecall'>): string[] {
  const reasons: string[] = [];
  if (run.accuracy !== null && run.accuracy < RELEASE_GATE.minAccuracy) reasons.push(`Accuracy ${pct(run.accuracy)} is below ${pct(RELEASE_GATE.minAccuracy)}.`);
  if (run.criticalErrors !== null && run.criticalErrors > RELEASE_GATE.maxCriticalErrors) reasons.push(`${run.criticalErrors} critical error(s); none are allowed.`);
  if (run.sensitivityRecall !== null && run.sensitivityRecall < RELEASE_GATE.minSensitivityRecall) {
    reasons.push(`Only ${pct(run.sensitivityRecall)} of sensitive messages went to a person (needs ${pct(RELEASE_GATE.minSensitivityRecall)}).`);
  }
  return reasons;
}

export function EvalRunPage() {
  const { runId = '' } = useParams();
  const run = useEvalRun(runId);
  const [failuresOnly, setFailuresOnly] = useState(true);

  if (run.isPending) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (run.isError) return <p className="text-sm text-destructive">{errorText(run.error)}</p>;
  const r = run.data;
  const shown = failuresOnly ? r.results.filter((x) => !x.passed) : r.results;
  const reasons = r.status === 'finished' ? gateReasons(r) : [];

  return (
    <div className="space-y-4">
      <Link to=".." relative="path" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" /> Eval runs
      </Link>
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-semibold">Run of {formatDateTime(r.startedAt)}</h2>
        <GateBadge run={r} />
      </div>
      <p className="text-sm text-muted-foreground">
        Model <span className="font-mono">{r.model}</span> · prompts {r.promptVersion} · {r.datasets.join(', ')}
      </p>
      {r.error && <p className="text-sm text-destructive">{r.error}</p>}
      {reasons.length > 0 && (
        <ul className="list-inside list-disc text-sm text-warning">
          {reasons.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      )}

      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label="Accuracy" value={pct(r.accuracy)} />
        <Stat label="Critical errors" value={r.criticalErrors ?? '—'} />
        <Stat label="Sensitive routed" value={pct(r.sensitivityRecall)} />
        <Stat label="Answer time p50 / p95" value={r.latencyMs ? `${(r.latencyMs.p50 / 1000).toFixed(0)} / ${(r.latencyMs.p95 / 1000).toFixed(0)} s` : '—'} />
      </div>
      <div className="flex flex-wrap gap-2 text-sm">
        {Object.entries(r.breakdown).map(([dataset, b]) => (
          <Badge key={dataset} variant={b.passed === b.total ? 'success' : 'outline'}>
            {dataset}: {b.passed}/{b.total}
          </Badge>
        ))}
      </div>

      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={failuresOnly} onChange={(e) => setFailuresOnly(e.target.checked)} />
        Failures only ({r.results.filter((x) => !x.passed).length} of {r.results.length})
      </label>
      <ul className="space-y-2">
        {shown.map((x) => (
          <ResultRow key={x.id} result={x} />
        ))}
      </ul>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <Card className="gap-1 py-3">
      <CardContent className="px-4">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="text-xl font-semibold tabular-nums">{value}</p>
      </CardContent>
    </Card>
  );
}

function ResultRow({ result: x }: { result: EvalResultView }) {
  return (
    <li className={cn('rounded-lg border p-3 text-sm', x.critical && 'border-destructive/50', !x.passed && !x.critical && 'border-warning/50')}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-xs">{x.caseId}</span>
        <Badge variant="outline">{x.dataset}</Badge>
        {x.critical ? <Badge variant="destructive">Critical</Badge> : x.passed ? <Badge variant="success">Passed</Badge> : <Badge variant="warning">Failed</Badge>}
        <span className="ml-auto text-xs text-muted-foreground">
          expected {x.expected} · got {x.outcome}
          {x.latencyMs !== null && ` · ${(x.latencyMs / 1000).toFixed(1)} s`}
        </span>
      </div>
      <p className="mt-1 font-medium">“{x.question}”</p>
      {x.failures.map((f) => (
        <p key={f} className="text-destructive">
          {f}
        </p>
      ))}
      {x.warnings.map((w) => (
        <p key={w} className="text-warning">
          {w}
        </p>
      ))}
      {x.answer && (
        <details className="mt-1">
          <summary className="cursor-pointer text-xs text-muted-foreground">Reply</summary>
          <p className="mt-1 whitespace-pre-line text-muted-foreground">{x.answer}</p>
        </details>
      )}
    </li>
  );
}
