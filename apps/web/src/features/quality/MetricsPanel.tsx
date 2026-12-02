import { useState } from 'react';
import type { Metric } from '@hr/shared';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { NativeSelect } from '@/components/ui/native-select';
import { errorText, formatDate } from '@/lib/format';
import { useMetrics } from './api';

export function MetricsPanel() {
  const [days, setDays] = useState(30);
  const metrics = useMetrics(days);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {metrics.data ? `${formatDate(metrics.data.from)} – ${formatDate(metrics.data.to)}` : 'Loading…'}
        </p>
        <label className="flex items-center gap-2 text-sm">
          Period
          <NativeSelect className="h-8 w-auto" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
          </NativeSelect>
        </label>
      </div>
      {metrics.isError && <p className="text-sm text-destructive">{errorText(metrics.error)}</p>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {metrics.data?.metrics.map((m) => <MetricCard key={m.key} metric={m} />)}
      </div>
    </div>
  );
}

export function MetricCard({ metric: m }: { metric: Metric }) {
  return (
    <Card className="gap-2 py-4">
      <CardContent className="space-y-2 px-4">
        <div className="flex items-start justify-between gap-2">
          <p className="text-sm font-medium">{m.label}</p>
          {m.meetsTarget === null ? (
            <Badge variant="outline">No data</Badge>
          ) : m.meetsTarget ? (
            <Badge variant="success">Meets target</Badge>
          ) : (
            <Badge variant="warning">Below target</Badge>
          )}
        </div>
        <p className="text-3xl font-semibold tabular-nums">{m.display}</p>
        <p className="text-xs text-muted-foreground">
          Target {m.target} · based on {m.sample} {m.sample === 1 ? 'item' : 'items'}
        </p>
        <p className="text-xs text-muted-foreground">{m.source}</p>
      </CardContent>
    </Card>
  );
}
