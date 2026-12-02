import { useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { TOPICS, type PolicyKind, type Topic } from '@hr/shared';
import { TOPIC_LABELS } from '@/app/labels';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { errorText, formatDate } from '@/lib/format';
import { useCreatePolicy, usePolicies } from './api';
import { StatusBadge } from './components/StatusBadge';

export function PolicyListPage() {
  const policies = usePolicies();
  const [creating, setCreating] = useState(false);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Policies</h1>
          <p className="text-sm text-muted-foreground">Employees only get answers from versions that are live.</p>
        </div>
        {!creating && (
          <Button onClick={() => setCreating(true)}>
            <Plus /> New policy
          </Button>
        )}
      </div>

      {creating && <NewPolicyForm onCancel={() => setCreating(false)} />}

      {policies.isPending ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : policies.isError ? (
        <p className="text-sm text-destructive">{errorText(policies.error)}</p>
      ) : policies.data.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>No policies yet</CardTitle>
            <CardDescription>Create a policy, then upload its document to start.</CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <Card className="py-2">
          <CardContent className="px-2">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Policy</TableHead>
                  <TableHead>Topic</TableHead>
                  <TableHead>Owner</TableHead>
                  <TableHead>Live versions</TableHead>
                  <TableHead>Latest version</TableHead>
                  <TableHead>Next review</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {policies.data.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="font-medium">
                      <Link to={p.id} className="hover:underline">
                        {p.name}
                      </Link>
                      {p.kind === 'faq' && (
                        <Badge variant="outline" className="ml-2">
                          FAQ
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell>{TOPIC_LABELS[p.topic]}</TableCell>
                    <TableCell>{p.owner.name}</TableCell>
                    <TableCell className="tabular-nums">{p.liveVersionCount}</TableCell>
                    <TableCell>
                      {p.latestVersion ? (
                        <span className="flex items-center gap-2">
                          {p.latestVersion.versionLabel}
                          <StatusBadge
                            status={p.latestVersion.status}
                            processing={p.latestVersion.processing}
                            error={!!p.latestVersion.ingestionError}
                          />
                        </span>
                      ) : (
                        <span className="text-muted-foreground">None</span>
                      )}
                    </TableCell>
                    <TableCell>{formatDate(p.nextReviewOn)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function NewPolicyForm({ onCancel }: { onCancel: () => void }) {
  const create = useCreatePolicy();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [topic, setTopic] = useState<Topic>('leave');
  const [kind, setKind] = useState<PolicyKind>('document');

  function submit(event: FormEvent) {
    event.preventDefault();
    create.mutate({ name: name.trim(), topic, kind }, { onSuccess: (policy) => navigate(policy.id) });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>New policy</CardTitle>
        <CardDescription>You'll be its named owner. You can upload the document next.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
            <div className="space-y-2">
              <Label htmlFor="policyName">Name</Label>
              <Input id="policyName" required minLength={3} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="policyTopic">Topic</Label>
              <NativeSelect id="policyTopic" value={topic} onChange={(e) => setTopic(e.target.value as Topic)}>
                {TOPICS.map((t) => (
                  <option key={t} value={t}>
                    {TOPIC_LABELS[t]}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Source</legend>
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input type="radio" name="kind" className="accent-[var(--primary)]" checked={kind === 'document'} onChange={() => setKind('document')} />
                Uploaded document (PDF, Word, Markdown, text)
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" name="kind" className="accent-[var(--primary)]" checked={kind === 'faq'} onChange={() => setKind('faq')} />
                FAQ set (questions and answers written here)
              </label>
            </div>
          </fieldset>
          {create.isError && <p className="text-sm text-destructive">{errorText(create.error)}</p>}
          <div className="flex gap-2">
            <Button type="submit" disabled={create.isPending || name.trim().length < 3}>
              {create.isPending ? 'Creating…' : 'Create policy'}
            </Button>
            <Button type="button" variant="ghost" onClick={onCancel}>
              Cancel
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
