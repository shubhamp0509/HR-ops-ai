import { Play } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { EvalRunSummary } from '@hr/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { errorText, formatDateTime } from '@/lib/format';
import { useEvalRuns, useStartEvalRun } from './api';

export const pct = (x: number | null) => (x === null ? '—' : `${(x * 100).toFixed(1)}%`);

export function GateBadge({ run }: { run: Pick<EvalRunSummary, 'status' | 'passed'> }) {
  if (run.status === 'queued') return <Badge variant="outline">Queued</Badge>;
  if (run.status === 'running') return <Badge variant="secondary">Running…</Badge>;
  if (run.status === 'failed') return <Badge variant="destructive">Error</Badge>;
  return run.passed ? <Badge variant="success">Gate passed</Badge> : <Badge variant="warning">Gate failed</Badge>;
}

export function EvalRunsPanel() {
  const runs = useEvalRuns();
  const start = useStartEvalRun();
  const busy = runs.data?.some((r) => r.status === 'queued' || r.status === 'running');

  return (
    <div className="space-y-4">
      <Card className="gap-3 py-4">
        <CardContent className="flex flex-wrap items-center justify-between gap-3 px-4">
          <div className="space-y-1 text-sm">
            <p className="font-medium">Release gate</p>
            <p className="text-muted-foreground">
              No prompt, model or knowledge change ships unless a full run reaches ≥ 95% accuracy, 0 critical errors and ≥ 98% of sensitive messages routed to a person.
              A full run takes about 45–60 minutes on a CPU-only server.
            </p>
          </div>
          <Button disabled={busy || start.isPending} onClick={() => start.mutate({})}>
            <Play /> {busy ? 'A run is in progress' : 'Run the full eval'}
          </Button>
        </CardContent>
      </Card>
      {(runs.isError || start.isError) && <p className="text-sm text-destructive">{errorText(runs.error ?? start.error)}</p>}

      <Card className="py-2">
        <CardContent className="px-2">
          {runs.data?.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">No eval runs yet. Run one here or with pnpm eval.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Started</TableHead>
                  <TableHead>Model</TableHead>
                  <TableHead>Cases</TableHead>
                  <TableHead>Accuracy</TableHead>
                  <TableHead>Critical</TableHead>
                  <TableHead>Sensitive routed</TableHead>
                  <TableHead>Result</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {runs.data?.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>
                      <Link to={r.id} className="font-medium hover:underline">
                        {formatDateTime(r.startedAt)}
                      </Link>
                      <p className="text-xs text-muted-foreground">{r.triggeredBy?.name ?? 'pnpm eval'}</p>
                    </TableCell>
                    <TableCell className="font-mono text-xs">{r.model}</TableCell>
                    <TableCell className="tabular-nums">
                      {r.passedCount !== null ? `${r.passedCount}/${r.caseCount}` : r.caseCount}
                    </TableCell>
                    <TableCell className="tabular-nums">{pct(r.accuracy)}</TableCell>
                    <TableCell className="tabular-nums">{r.criticalErrors ?? '—'}</TableCell>
                    <TableCell className="tabular-nums">{pct(r.sensitivityRecall)}</TableCell>
                    <TableCell>
                      <GateBadge run={r} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
