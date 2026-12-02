import { useState, type FormEvent } from 'react';
import { AlertTriangle, Search } from 'lucide-react';
import type { VersionDetail } from '@hr/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { errorText, formatDateTime } from '@/lib/format';
import { useRunTest } from '../api';

/** PRD ingestion step 4: try sample questions against this version before approving it. */
export function TestPanel({ version, canTest }: { version: VersionDetail; canTest: boolean }) {
  const [question, setQuestion] = useState('');
  const run = useRunTest(version.id);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (question.trim().length < 3) return;
    run.mutate(question.trim(), { onSuccess: () => setQuestion('') });
  }

  return (
    <div className="space-y-4">
      {canTest && (
        <form onSubmit={submit} className="flex gap-2">
          <Input
            aria-label="Test question"
            placeholder="Ask what an employee would ask, e.g. How many days of leave can I carry forward?"
            value={question}
            maxLength={500}
            onChange={(e) => setQuestion(e.target.value)}
          />
          <Button type="submit" disabled={run.isPending || question.trim().length < 3}>
            <Search />
            {run.isPending ? 'Searching…' : 'Run test'}
          </Button>
        </form>
      )}
      {run.isError && <p className="text-sm text-destructive">{errorText(run.error)}</p>}
      <p className="text-xs text-muted-foreground">
        Shows the clauses the assistant would ground its answer in. Generated answers appear here once the answer pipeline is live.
      </p>

      {version.tests.length === 0 ? (
        <p className="text-sm text-muted-foreground">No test questions yet. Run at least one before approving.</p>
      ) : (
        <ul className="space-y-4">
          {version.tests.map((test) => (
            <li key={test.id} className="rounded-lg border p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-medium">“{test.question}”</p>
                <p className="text-xs text-muted-foreground">
                  {test.createdBy.name} · {formatDateTime(test.createdAt)}
                </p>
              </div>
              {test.warnings.map((w) => (
                <p key={w} className="mt-2 flex items-center gap-1.5 text-xs text-warning">
                  <AlertTriangle className="size-3.5" aria-hidden /> {w}
                </p>
              ))}
              <ol className="mt-3 space-y-2">
                {test.results.map((r, i) => (
                  // Raw reranker scores aren't calibrated (a correct match can score 0.03), so they
                  // are only in the tooltip; the order is what matters here.
                  <li key={r.clauseId} className="grid grid-cols-[auto_1fr] gap-x-3 text-sm" title={`Score ${r.score.toFixed(3)}`}>
                    <span className="text-muted-foreground">{i + 1}.</span>
                    <div>
                      <p className="font-medium">
                        {r.clauseNo ? `Clause ${r.clauseNo}` : 'Unnumbered'}
                        <span className="font-normal text-muted-foreground"> · {r.headingPath.split(' > ').slice(1).join(' › ') || r.headingPath}</span>
                      </p>
                      <p className="text-muted-foreground">{r.excerpt}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
