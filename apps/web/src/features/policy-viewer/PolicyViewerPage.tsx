import { useEffect } from 'react';
import { Info } from 'lucide-react';
import { useLocation, useParams } from 'react-router-dom';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { ApiError } from '@/lib/api';
import { errorText, formatDate } from '@/lib/format';
import { usePolicyDocument } from '@/features/policies/api';
import { ScopeSummary } from '@/features/policies/components/ScopeSummary';

/** Read-only policy text. Answer citations link here as /policy/:versionId#clause-4.3. */
export function PolicyViewerPage() {
  const { versionId = '' } = useParams();
  const { hash } = useLocation();
  const doc = usePolicyDocument(versionId);

  useEffect(() => {
    if (!doc.data || !hash) return;
    const el = document.getElementById(decodeURIComponent(hash.slice(1)));
    el?.scrollIntoView({ block: 'start' });
    el?.focus({ preventScroll: true });
  }, [doc.data, hash]);

  if (doc.isPending) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (doc.isError) {
    return (
      <p className="text-sm text-destructive">
        {doc.error instanceof ApiError && doc.error.status === 404 ? 'This policy is not available.' : errorText(doc.error)}
      </p>
    );
  }

  const { policy, version, clauses } = doc.data;
  return (
    <article className="mx-auto max-w-3xl space-y-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">{policy.name}</h1>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          <span>Version {version.versionLabel}</span>
          {version.status !== 'live' && <Badge variant="outline">{version.status}</Badge>}
          <span>
            Effective {formatDate(version.effectiveFrom)}
            {version.effectiveTo ? ` – ${formatDate(version.effectiveTo)}` : ' onwards'}
          </span>
        </p>
        <p className="text-sm text-muted-foreground">
          Applies to: <ScopeSummary scope={version.appliesTo} />
        </p>
      </header>

      {version.status === 'retired' && (
        <Alert variant="warning">
          <Info />
          <AlertTitle>This version is no longer in force</AlertTitle>
          <AlertDescription>It's kept so earlier answers that cited it can still be checked.</AlertDescription>
        </Alert>
      )}
      {version.status !== 'live' && version.status !== 'retired' && (
        <Alert>
          <Info />
          <AlertTitle>Draft preview</AlertTitle>
          <AlertDescription>Employees can't see this version until it is published.</AlertDescription>
        </Alert>
      )}

      <div className="space-y-4">
        {clauses.map((c, i) => {
          // Print only the heading levels that change from the previous clause, so a section
          // heading isn't repeated when a sub-clause ends. Level 0 is the document title, shown above.
          const path = c.headingPath.split(' > ').slice(1);
          const previous = clauses[i - 1]?.headingPath.split(' > ').slice(1) ?? [];
          let same = 0;
          while (same < path.length && path[same] === previous[same]) same++;
          // A clause split into several chunks keeps one anchor, on its first part.
          const firstOfClause = c.clauseNo !== null && clauses[i - 1]?.clauseNo !== c.clauseNo;
          return (
            <section
              key={c.id}
              id={firstOfClause ? `clause-${c.clauseNo}` : undefined}
              tabIndex={-1}
              className="scroll-mt-20 rounded-md outline-none target:bg-warning-soft focus:bg-warning-soft"
            >
              {path.slice(same).map((title, depth) =>
                same + depth === 0 ? (
                  <h2 key={title} className="mb-1 mt-6 font-semibold">
                    {title}
                  </h2>
                ) : (
                  <h3 key={title} className="mb-1 mt-3 text-sm font-semibold">
                    {title}
                  </h3>
                ),
              )}
              <p className="whitespace-pre-line text-sm leading-relaxed">{c.text}</p>
            </section>
          );
        })}
      </div>
    </article>
  );
}
