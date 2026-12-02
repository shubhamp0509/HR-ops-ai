import { useEffect, useState, type ReactNode } from 'react';
import { AlertTriangle, ArrowLeft, CheckCircle2, FileText, Loader2, RefreshCw, Sparkles } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { classifyDraftEdit, stateName, type EscalationDetail, type HandoffTask } from '@hr/shared';
import { EMPLOYMENT_TYPE_LABELS } from '@/app/labels';
import { ConfirmButton } from '@/components/ConfirmButton';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/features/auth/auth-context';
import { citationHref } from '@/features/chat/AnswerText';
import { AssistantBubble, EmployeeBubble } from '@/features/chat/MessageBubble';
import { errorText, formatAgo, formatDate, formatDateTime, formatTenure } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useClaim, useEscalation, useRegenerate, useResolve, useSendReply } from './api';
import { CATEGORY_LABELS, ESCALATION_STATUS_LABELS, OUTCOME_NOTES, REASON_LABELS } from './labels';

/** A requested summary or draft that hasn't appeared in this long probably has no worker behind it. */
const STALE_MS = 2 * 60_000;

/** Pending tasks that never started or have waited too long, so the agent can start them again. */
export function staleTasks(c: EscalationDetail, now = Date.now()): HandoffTask[] {
  if (c.status === 'resolved') return [];
  const stale = !c.aiRequestedAt || now - new Date(c.aiRequestedAt).getTime() > STALE_MS;
  if (!stale) return [];
  const tasks: HandoffTask[] = [];
  if (c.summaryStatus === 'pending') tasks.push('summary');
  if (c.draft.status === 'pending') tasks.push('draft');
  return tasks;
}

export function EscalationPage() {
  const { escalationId = '' } = useParams();
  const query = useEscalation(escalationId);

  if (query.isPending) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (query.isError) return <p className="text-sm text-destructive">{errorText(query.error)}</p>;
  const c = query.data;
  const resolved = c.status === 'resolved';

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link to="/inbox">
          <ArrowLeft /> Inbox
        </Link>
      </Button>
      <CaseHeader c={c} />
      {c.sensitiveCategory === 'self_harm' && !resolved && (
        <Alert variant="destructive">
          <AlertTriangle />
          <AlertTitle>The employee may be at risk</AlertTitle>
          <AlertDescription>
            Contact them directly now, by phone if you can. The assistant has already given them the emergency number (112) and Tele-MANAS (14416).
          </AlertDescription>
        </Alert>
      )}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_420px] lg:items-start">
        <div className="min-w-0 space-y-4">
          <SummaryCard c={c} />
          <TranscriptCard c={c} />
        </div>
        <div className="space-y-4">
          <EmployeeCard c={c} />
          {resolved ? <ResolutionCard c={c} /> : <ReplyCard c={c} />}
        </div>
      </div>
    </div>
  );
}

function CaseHeader({ c }: { c: EscalationDetail }) {
  const { user } = useAuth();
  const claim = useClaim(c.id);
  const mine = c.assignee?.id === user?.id;

  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">{c.employee.name}</h1>
        <div className="flex flex-wrap items-center gap-1.5">
          {c.priority === 'urgent' && c.status !== 'resolved' && <Badge variant="destructive">Urgent</Badge>}
          <Badge variant={c.reason === 'handoff_sensitive' ? 'warning' : 'secondary'}>{REASON_LABELS[c.reason]}</Badge>
          {c.sensitiveCategory && <Badge variant="outline">{CATEGORY_LABELS[c.sensitiveCategory]}</Badge>}
          <Badge variant={c.status === 'resolved' ? 'success' : 'outline'}>{ESCALATION_STATUS_LABELS[c.status]}</Badge>
          <span className="text-sm text-muted-foreground" title={formatDateTime(c.createdAt)}>
            Handed over {formatAgo(c.createdAt)} ago
          </span>
        </div>
      </div>
      {c.status !== 'resolved' && (
        <div className="flex items-center gap-3 text-sm">
          <span className="text-muted-foreground">{mine ? 'Assigned to you' : c.assignee ? `Assigned to ${c.assignee.name}` : 'Unassigned'}</span>
          {!mine && (
            <Button size="sm" variant={c.assignee ? 'outline' : 'default'} disabled={claim.isPending} onClick={() => claim.mutate()}>
              {c.assignee ? 'Take over' : 'Pick up'}
            </Button>
          )}
          {claim.isError && <span className="text-destructive">{errorText(claim.error)}</span>}
        </div>
      )}
    </div>
  );
}

function SummaryCard({ c }: { c: EscalationDetail }) {
  const regenerate = useRegenerate(c.id);
  const stale = staleTasks(c);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Sparkles className="size-4 text-primary" aria-hidden /> Handoff summary
        </CardTitle>
        <CardDescription>Written by AI from the conversation. The transcript below is the record.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {c.summaryStatus === 'ready' && (
          <ul className="list-disc space-y-1.5 pl-5 leading-relaxed">
            {c.summary.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        )}
        {c.summaryStatus === 'pending' &&
          (stale.includes('summary') ? (
            <StartTasks tasks={stale} onStart={(tasks) => regenerate.mutate(tasks)} pending={regenerate.isPending} />
          ) : (
            <Working>Writing a summary of the conversation…</Working>
          ))}
        {c.summaryStatus === 'failed' && (
          <Failure message={`Couldn't write a summary. ${c.aiError ?? ''}`} onRetry={() => regenerate.mutate(['summary'])} pending={regenerate.isPending} />
        )}
        {regenerate.isError && <p className="text-destructive">{errorText(regenerate.error)}</p>}
      </CardContent>
    </Card>
  );
}

function TranscriptCard({ c }: { c: EscalationDetail }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Conversation</CardTitle>
        <CardDescription>{c.conversationTitle}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {c.messages.length === 0 && <p className="text-sm text-muted-foreground">No messages.</p>}
        {c.messages.map((m) =>
          m.role === 'employee' ? (
            <EmployeeBubble key={m.id} message={m} />
          ) : (
            <AssistantBubble
              key={m.id}
              message={m}
              escalated
              readOnly
              note={m.role === 'assistant' && m.outcome ? `Assistant · ${OUTCOME_NOTES[m.outcome] ?? ''}` : undefined}
            />
          ),
        )}
      </CardContent>
    </Card>
  );
}

function EmployeeCard({ c }: { c: EscalationDetail }) {
  const p = c.profile;
  return (
    <Card className="gap-4">
      <CardHeader>
        <CardTitle>Employee</CardTitle>
        <CardDescription>{c.employeeEmail}</CardDescription>
      </CardHeader>
      <CardContent>
        {p ? (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-muted-foreground">Location</dt>
            <dd>
              {p.city}, {stateName(p.state)}
            </dd>
            <dt className="text-muted-foreground">Grade</dt>
            <dd>{p.grade}</dd>
            <dt className="text-muted-foreground">Employment</dt>
            <dd>{EMPLOYMENT_TYPE_LABELS[p.employmentType]}</dd>
            <dt className="text-muted-foreground">Service</dt>
            <dd>
              {formatTenure(p.tenureMonths)} <span className="text-muted-foreground">(joined {formatDate(p.joinedOn)})</span>
            </dd>
          </dl>
        ) : (
          <p className="text-sm text-muted-foreground">No HRMS record found for this employee.</p>
        )}
      </CardContent>
    </Card>
  );
}

function ReplyCard({ c }: { c: EscalationDetail }) {
  const draft = c.draft;
  const send = useSendReply(c.id);
  const resolve = useResolve(c.id);
  const regenerate = useRegenerate(c.id);
  const stale = staleTasks(c);

  const readyDraft = draft.status === 'ready' && draft.text ? { text: draft.text, at: draft.generatedAt } : null;
  const [text, setText] = useState(readyDraft?.text ?? '');
  /** The draft currently in the editor (null once sent or when the agent writes their own). */
  const [loaded, setLoaded] = useState<string | null>(readyDraft?.text ?? null);
  /** generatedAt of the last draft offered to the editor, so the same draft isn't loaded twice. */
  const [seenDraftAt, setSeenDraftAt] = useState<string | null>(readyDraft?.at ?? null);

  const edited = loaded !== null ? text !== loaded : text.trim() !== '';
  const newDraft = readyDraft && readyDraft.at !== seenDraftAt ? readyDraft : null;

  // A new draft arrived (first one, or the agent asked for another): load it unless they've typed.
  useEffect(() => {
    if (newDraft && !edited) {
      setText(newDraft.text);
      setLoaded(newDraft.text);
      setSeenDraftAt(newDraft.at);
    }
  }, [newDraft?.at, newDraft?.text, edited]); // eslint-disable-line react-hooks/exhaustive-deps

  const useNewDraft = () => {
    if (!newDraft) return;
    setText(newDraft.text);
    setLoaded(newDraft.text);
    setSeenDraftAt(newDraft.at);
  };

  const submit = (resolveCase: boolean) =>
    send.mutate(
      { text: text.trim(), resolve: resolveCase },
      {
        onSuccess: () => {
          setText('');
          setLoaded(null);
        },
      },
    );

  const busy = send.isPending || resolve.isPending;
  const usedMarkers = new Set([...text.matchAll(/\[(C\d+)\]/g)].map((m) => m[1]));

  return (
    <Card className="gap-4">
      <CardHeader>
        <CardTitle>Reply to {c.employee.name.split(' ')[0]}</CardTitle>
        <CardDescription>Appears in the employee's chat under your name.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {draft.status === 'pending' &&
          (stale.includes('draft') ? (
            <StartTasks tasks={stale} onStart={(tasks) => regenerate.mutate(tasks)} pending={regenerate.isPending} />
          ) : (
            <Working>Drafting a reply from the policy and the conversation. You can start writing your own.</Working>
          ))}
        {draft.status === 'failed' && (
          <Failure message={`Couldn't draft a reply. ${c.aiError ?? ''}`} onRetry={() => regenerate.mutate(['draft'])} pending={regenerate.isPending} />
        )}
        {draft.status === 'skipped' && (
          <Alert variant="warning">
            <AlertTriangle />
            <AlertDescription>No AI draft for self-harm cases. Write to the employee yourself, and call them if you can.</AlertDescription>
          </Alert>
        )}
        {newDraft && edited && (
          <Alert>
            <Sparkles />
            <AlertDescription className="flex flex-wrap items-center gap-2">
              A new AI draft is ready.
              <Button size="sm" variant="outline" onClick={useNewDraft}>
                Replace my text
              </Button>
            </AlertDescription>
          </Alert>
        )}

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="reply">Message</Label>
            {loaded !== null && (
              <Badge variant="outline" className="gap-1">
                <Sparkles className="size-3 text-primary" aria-hidden />
                {edited ? 'AI draft, edited' : 'AI-drafted: review before sending'}
              </Badge>
            )}
          </div>
          <Textarea id="reply" rows={10} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a reply…" />
        </div>

        {loaded !== null && draft.warnings.length > 0 && (
          <Alert variant="warning">
            <AlertTriangle />
            <AlertTitle>Check before sending</AlertTitle>
            <AlertDescription>
              <ul className="list-disc pl-4">
                {draft.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        )}

        {draft.citations.length > 0 && (
          <div>
            <p className="mb-1 text-xs font-medium text-muted-foreground">Policy clauses you can cite as [C1]…</p>
            <ul className="space-y-1">
              {draft.citations.map((cite) => (
                <li key={cite.clauseId} className={cn('text-xs', !usedMarkers.has(cite.marker) && 'opacity-60')}>
                  <Link to={citationHref(cite)} target="_blank" rel="noopener" className="inline-flex items-start gap-1.5 text-primary hover:underline">
                    <FileText className="mt-0.5 size-3 shrink-0" aria-hidden />
                    <span>
                      <span className="font-semibold">[{cite.marker}]</span> {cite.policyName} · {cite.clauseNo ? `Clause ${cite.clauseNo}` : cite.heading}
                      <span className="text-muted-foreground"> (v{cite.versionLabel})</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}

        {(send.isError || resolve.isError) && <p className="text-destructive">{errorText(send.error ?? resolve.error)}</p>}

        <div className="flex flex-wrap gap-2 pt-1">
          <Button disabled={!text.trim() || busy} onClick={() => submit(true)}>
            {send.isPending ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} Send and resolve
          </Button>
          <Button variant="outline" disabled={!text.trim() || busy} onClick={() => submit(false)}>
            Send, keep open
          </Button>
        </div>
        <div className="flex flex-wrap gap-2 border-t pt-3">
          {draft.status !== 'skipped' && (
            <Button variant="ghost" size="sm" disabled={draft.status === 'pending' || regenerate.isPending} onClick={() => regenerate.mutate(['draft'])}>
              <RefreshCw /> New draft
            </Button>
          )}
          <ConfirmButton variant="ghost" size="sm" disabled={busy} confirmLabel="Click again to resolve" onConfirm={() => resolve.mutate()}>
            Resolve without reply
          </ConfirmButton>
        </div>
      </CardContent>
    </Card>
  );
}

const DRAFT_EDIT_TEXT = {
  unchanged: 'sent as the AI drafted it',
  light: 'sent with light edits to the AI draft',
  rewritten: 'rewritten from the AI draft',
} as const;

function ResolutionCard({ c }: { c: EscalationDetail }) {
  return (
    <Card className="gap-4">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CheckCircle2 className="size-4 text-success" aria-hidden /> Resolved
        </CardTitle>
        <CardDescription>
          {c.resolvedBy ? `By ${c.resolvedBy.name}` : 'Resolved'}
          {c.resolvedAt ? ` on ${formatDateTime(c.resolvedAt)}` : ''}. The employee's conversation is closed.
        </CardDescription>
      </CardHeader>
      {c.editRatio !== null && (
        <CardContent className="text-sm text-muted-foreground">
          First reply {DRAFT_EDIT_TEXT[classifyDraftEdit(c.editRatio)]} ({Math.round(c.editRatio * 100)}% of words changed).
        </CardContent>
      )}
    </Card>
  );
}

function Working({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-center gap-2 text-muted-foreground">
      <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden /> {children}
    </p>
  );
}

function Failure({ message, onRetry, pending }: { message: string; onRetry: () => void; pending: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p className="text-destructive">{message.trim()}</p>
      <Button size="sm" variant="outline" disabled={pending} onClick={onRetry}>
        <RefreshCw /> Try again
      </Button>
    </div>
  );
}

function StartTasks({ tasks, onStart, pending }: { tasks: HandoffTask[]; onStart: (tasks: HandoffTask[]) => void; pending: boolean }) {
  const what = tasks.length === 2 ? 'summary and draft' : tasks[0] === 'summary' ? 'summary' : 'draft';
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p className="text-muted-foreground">The {what} hasn't started. The background worker may not be running.</p>
      <Button size="sm" variant="outline" disabled={pending} onClick={() => onStart(tasks)}>
        <Sparkles /> Write {what}
      </Button>
    </div>
  );
}
