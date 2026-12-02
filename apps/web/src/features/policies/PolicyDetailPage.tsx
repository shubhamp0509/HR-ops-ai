import { useRef, useState, type FormEvent } from 'react';
import { ChevronLeft, PencilLine, Upload } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { TOPIC_LABELS } from '@/app/labels';
import { useAuth } from '@/features/auth/auth-context';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { NativeSelect } from '@/components/ui/native-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { errorText, formatDate } from '@/lib/format';
import { useOwnerCandidates, usePolicy, useUpdateOwner, useUploadVersion } from './api';
import { ScopeSummary } from './components/ScopeSummary';
import { StatusBadge } from './components/StatusBadge';

const ACCEPT = '.pdf,.docx,.md,.markdown,.txt';

export function PolicyDetailPage() {
  const { policyId = '' } = useParams();
  const policy = usePolicy(policyId);
  const { user } = useAuth();

  if (policy.isPending) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (policy.isError) return <p className="text-sm text-destructive">{errorText(policy.error)}</p>;
  const p = policy.data;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Link to=".." relative="path" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" /> Policies
      </Link>

      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">{p.name}</h1>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
          <Badge variant="secondary">{TOPIC_LABELS[p.topic]}</Badge>
          {p.kind === 'faq' && <Badge variant="outline">FAQ set</Badge>}
          <span>Next review {formatDate(p.nextReviewOn)}</span>
          {user?.role === 'hr_admin' ? <OwnerPicker policyId={p.id} ownerId={p.owner.id} /> : <span>Owner: {p.owner.name}</span>}
        </div>
      </div>

      {p.canManage &&
        (p.kind === 'faq' ? (
          <Card>
            <CardHeader>
              <CardTitle>New FAQ version</CardTitle>
              <CardDescription>Edit the questions and answers. Saving creates a new version to tag, test and approve.</CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild>
                <Link to="faq">
                  <PencilLine /> Edit FAQs
                </Link>
              </Button>
            </CardContent>
          </Card>
        ) : (
          <UploadCard policyId={p.id} />
        ))}

      <Card className="py-2">
        <CardHeader className="pt-4">
          <CardTitle>Versions</CardTitle>
          <CardDescription>
            Several versions can be live at once when they apply to different employees, for example one per state.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-2">
          {p.versions.length === 0 ? (
            <p className="px-4 pb-4 text-sm text-muted-foreground">No versions yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Version</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Applies to</TableHead>
                  <TableHead>Effective</TableHead>
                  <TableHead>Source</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {p.versions.map((v) => (
                  <TableRow key={v.id}>
                    <TableCell className="font-medium">
                      <Link to={`versions/${v.id}`} className="hover:underline">
                        {v.versionLabel}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={v.status} processing={v.processing} error={!!v.ingestionError} />
                    </TableCell>
                    <TableCell className="max-w-72 whitespace-normal text-muted-foreground">
                      {v.status === 'draft' || v.status === 'parsed' ? '—' : <ScopeSummary scope={v.appliesTo} />}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {v.effectiveFrom ? `${formatDate(v.effectiveFrom)}${v.effectiveTo ? ` – ${formatDate(v.effectiveTo)}` : ' onwards'}` : '—'}
                    </TableCell>
                    <TableCell className="max-w-48 truncate text-muted-foreground" title={v.sourceFileName ?? undefined}>
                      {v.sourceFileName}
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

function UploadCard({ policyId }: { policyId: string }) {
  const upload = useUploadVersion(policyId);
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (file) upload.mutate(file, { onSuccess: (v) => navigate(`versions/${v.id}`) });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Upload a new version</CardTitle>
        <CardDescription>PDF (including scans), Word .docx, Markdown or plain text, up to 20 MB. Nothing changes for employees until you approve and publish it.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="flex flex-wrap items-center gap-3">
          <input
            ref={input}
            type="file"
            accept={ACCEPT}
            aria-label="Policy document"
            className="max-w-full text-sm file:mr-3 file:rounded-md file:border file:bg-background file:px-3 file:py-1.5 file:text-sm file:font-medium"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
          <Button type="submit" disabled={!file || upload.isPending}>
            <Upload /> {upload.isPending ? 'Uploading…' : 'Upload'}
          </Button>
        </form>
        {upload.isError && <p className="mt-2 text-sm text-destructive">{errorText(upload.error)}</p>}
      </CardContent>
    </Card>
  );
}

function OwnerPicker({ policyId, ownerId }: { policyId: string; ownerId: string }) {
  const candidates = useOwnerCandidates(true);
  const update = useUpdateOwner(policyId);
  return (
    <label className="flex items-center gap-2">
      Owner
      <NativeSelect
        className="h-8 w-auto"
        value={ownerId}
        disabled={!candidates.data || update.isPending}
        onChange={(e) => update.mutate(e.target.value)}
      >
        {(candidates.data ?? []).map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
        {!candidates.data && <option value={ownerId}>Loading…</option>}
      </NativeSelect>
      {update.isError && <span className="text-destructive">{errorText(update.error)}</span>}
    </label>
  );
}
