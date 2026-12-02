import { useState } from 'react';
import type { ClauseView } from '@hr/shared';
import { Button } from '@/components/ui/button';

/** Clauses as parsed, so the owner can spot extraction problems before tagging. */
export function ClauseList({ clauses, initial = 15 }: { clauses: ClauseView[]; initial?: number }) {
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? clauses : clauses.slice(0, initial);
  return (
    <div className="space-y-3">
      <ol className="divide-y rounded-lg border">
        {shown.map((c) => (
          <li key={c.id} className="space-y-1 p-3 text-sm">
            <p className="text-xs text-muted-foreground">
              <span className="font-medium text-foreground">{c.clauseNo ? `Clause ${c.clauseNo}` : 'Unnumbered'}</span>
              {c.headingPath && ` · ${c.headingPath}`}
              {c.page !== null && ` · page ${c.page}`}
            </p>
            <p className="whitespace-pre-line">{c.text}</p>
          </li>
        ))}
      </ol>
      {clauses.length > initial && (
        <Button variant="outline" size="sm" onClick={() => setShowAll((v) => !v)}>
          {showAll ? 'Show fewer' : `Show all ${clauses.length} clauses`}
        </Button>
      )}
    </div>
  );
}
