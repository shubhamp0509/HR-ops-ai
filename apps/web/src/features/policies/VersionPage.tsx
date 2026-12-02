import { useState } from 'react';
import { ChevronLeft, Download, ExternalLink, Loader2, RotateCcw } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { VersionDetail } from '@hr/shared';
import { ConfirmButton } from '@/components/ConfirmButton';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { errorText, formatDate, formatDateTime } from '@/lib/format';
import { useClauses, useConfirmTags, useDiscardVersion, useVersion, useVersionAction } from './api';
import { ClauseList } from './components/ClauseList';
import { ScopeSummary } from './components/ScopeSummary';
import { StatusBadge } from './components/StatusBadge';
import { TagsForm } from './components/TagsForm';
import { TestPanel } from './components/TestPanel';
import { VersionStepper } from './components/VersionStepper';

export function VersionPage() {
  const { versionId = '' } = useParams();
  const version = useVersion(versionId);

  if (version.isPending) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (version.isError) return <p className="text-sm text-destructive">{errorText(version.error)}</p>;
  return <VersionView version={version.data} />;
}

function VersionView({ version: v }: { version: VersionDetail }) {
  const navigate = useNavigate();
  const action = useVersionAction(v.id);
  const discard = useDiscardVersion(v.id, v.policyId);
  const hasClauses = !['draft'].includes(v.status) || v.clauseCount > 0;
  const clauses = useClauses(v.id, hasClauses);
  const published = v.status === 'live' || v.status === 'retired';
  const tagged = !['draft', 'parsed'].includes(v.status);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Link to="../.." relative="path" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" /> {v.policy.name}
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="flex flex-wrap items-center gap-3 text-2xl font-semibold tracking-tight">
            {v.policy.name} <span className="text-muted-foreground">{v.versionLabel}</span>
            <StatusBadge status={v.status} processing={v.processing} error={!!v.ingestionError} />
          </h1>
          <p className="text-sm text-muted-foreground">
            Uploaded by {v.createdBy.name} on {formatDateTime(v.createdAt)}
            {v.approvedBy && v.approvedAt && ` · approved by ${v.approvedBy.name} on ${formatDateTime(v.approvedAt)}`}
          </p>
        </div>
        {published && (
          <Button variant="outline" asChild>
            <Link to={`/policy/${v.id}`}>
              <ExternalLink /> View as employees see it
            </Link>
          </Button>
        )}
      </div>

      <VersionStepper status={v.status} testCount={v.tests.length} hasError={!!v.ingestionError} />

      {v.ingestionError && (
        <Alert variant="destructive">
          <AlertTitle>{v.status === 'draft' ? 'Parsing failed' : 'Indexing failed'}</AlertTitle>
          <AlertDescription>
            <p>{v.ingestionError}</p>
            {v.canManage && (
              <Button size="sm" variant="outline" className="mt-2" disabled={action.isPending} onClick={() => action.mutate('retry')}>
                <RotateCcw /> Retry
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}
      {v.processing && (
        <Alert>
          <Loader2 className="animate-spin" />
          <AlertTitle>{v.status === 'draft' ? 'Reading the document…' : 'Indexing clauses for search…'}</AlertTitle>
          <AlertDescription>This page updates by itself. Large or scanned PDFs can take a few minutes.</AlertDescription>
        </Alert>
      )}
      {action.isError && <p className="text-sm text-destructive">{errorText(action.error)}</p>}

      <div className="grid gap-6 lg:grid-cols-[1fr_280px]">
        <div className="min-w-0 space-y-6">
          {v.status === 'parsed' && <TagsCard version={v} title="Confirm tags" submitLabel="Confirm tags and index" />}
          {tagged && <TagsSummaryCard version={v} />}

          {(v.status === 'testing' || v.status === 'approved' || v.status === 'live') && (
            <Card>
              <CardHeader>
                <CardTitle>Test</CardTitle>
                <CardDescription>Ask questions an employee would ask and check that the right clauses come back.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <TestPanel version={v} canTest={v.canManage} />
                {v.canManage && v.status === 'testing' && (
                  <div className="flex items-center gap-3 border-t pt-4">
                    <Button disabled={v.tests.length === 0 || action.isPending} onClick={() => action.mutate('approve')}>
                      Approve this version
                    </Button>
                    {v.tests.length === 0 && <span className="text-sm text-muted-foreground">Run a test question first.</span>}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {v.status === 'approved' && v.canManage && (
            <Card>
              <CardHeader>
                <CardTitle>Publish</CardTitle>
                <CardDescription>
                  Employees covered by this version (<ScopeSummary scope={v.appliesTo} />) get answers from it from{' '}
                  {formatDate(v.effectiveFrom)}. A live version of this policy with exactly the same scope is replaced.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ConfirmButton disabled={action.isPending} onConfirm={() => action.mutate('publish')} confirmLabel="Click again to publish">
                  Publish
                </ConfirmButton>
              </CardContent>
            </Card>
          )}

          {hasClauses && (
            <Card>
              <CardHeader>
                <CardTitle>Clauses ({v.clauseCount})</CardTitle>
                <CardDescription>How the document was split for search. Each clause can be cited on its own.</CardDescription>
              </CardHeader>
              <CardContent>
                {clauses.isPending ? (
                  <p className="text-sm text-muted-foreground">Loading…</p>
                ) : clauses.isError ? (
                  <p className="text-sm text-destructive">{errorText(clauses.error)}</p>
                ) : (
                  <ClauseList clauses={clauses.data} />
                )}
              </CardContent>
            </Card>
          )}
        </div>

        <aside className="space-y-4 text-sm">
          <Card className="gap-3 py-4">
            <CardContent className="space-y-3 px-4">
              <Detail label="Effective">
                {v.effectiveFrom ? `${formatDate(v.effectiveFrom)}${v.effectiveTo ? ` – ${formatDate(v.effectiveTo)}` : ' onwards'}` : 'Not set'}
              </Detail>
              <Detail label="Source">
                {v.sourceFileName}
                <a className="ml-2 inline-flex items-center text-primary hover:underline" href={`/api/policy-versions/${v.id}/source`}>
                  <Download className="size-3.5" aria-label="Download source" />
                </a>
              </Detail>
              {v.parseStats && (
                <Detail label="Parsed">
                  {v.parseStats.clauseCount} clauses
                  {v.parseStats.pageCount !== null && ` from ${v.parseStats.pageCount} page${v.parseStats.pageCount === 1 ? '' : 's'}`}
                </Detail>
              )}
              {v.parseStats?.warnings.map((w) => (
                <p key={w} className="rounded-md bg-warning-soft p-2 text-xs">
                  {w}
                </p>
              ))}
            </CardContent>
          </Card>

          {v.canManage && v.status === 'live' && (
            <ConfirmButton
              variant="outline"
              className="w-full"
              disabled={action.isPending}
              onConfirm={() => action.mutate('retire')}
              confirmLabel="Click again to retire"
            >
              Retire this version
            </ConfirmButton>
          )}
          {v.canManage && !published && (
            <ConfirmButton
              variant="ghost"
              className="w-full text-destructive hover:text-destructive"
              disabled={discard.isPending}
              onConfirm={() => discard.mutate(undefined, { onSuccess: () => navigate('../..', { relative: 'path' }) })}
              confirmLabel="Click again to discard"
            >
              Discard this draft
            </ConfirmButton>
          )}
          {discard.isError && <p className="text-destructive">{errorText(discard.error)}</p>}
        </aside>
      </div>
    </div>
  );
}

function TagsCard({ version, title, submitLabel, onDone }: { version: VersionDetail; title: string; submitLabel: string; onDone?: () => void }) {
  const confirm = useConfirmTags(version.id);
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>Who this version applies to and when it takes effect.</CardDescription>
      </CardHeader>
      <CardContent>
        <TagsForm
          version={version}
          submitLabel={submitLabel}
          submitting={confirm.isPending}
          error={confirm.isError ? errorText(confirm.error) : null}
          onSubmit={(body) => confirm.mutate(body, { onSuccess: () => onDone?.() })}
          onCancel={onDone}
        />
      </CardContent>
    </Card>
  );
}

function TagsSummaryCard({ version: v }: { version: VersionDetail }) {
  const [editing, setEditing] = useState(false);
  const editable = v.canManage && (v.status === 'testing' || v.status === 'approved');
  if (editing) return <TagsCard version={v} title="Edit tags" submitLabel="Save and re-index" onDone={() => setEditing(false)} />;
  return (
    <Card className="gap-3">
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div className="space-y-1.5">
          <CardTitle>Applies to</CardTitle>
          <CardDescription>
            <ScopeSummary scope={v.appliesTo} />
          </CardDescription>
        </div>
        {editable && (
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
            Edit tags
          </Button>
        )}
      </CardHeader>
      {v.status === 'approved' && editable && (
        <CardContent className="text-xs text-muted-foreground">Changing tags clears the approval.</CardContent>
      )}
    </Card>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="break-words">{children}</p>
    </div>
  );
}
