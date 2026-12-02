import { useState, type FormEvent } from 'react';
import { Power } from 'lucide-react';
import { TOPICS, type AdminSettings, type AdminSettingsView, type Topic } from '@hr/shared';
import { TOPIC_LABELS } from '@/app/labels';
import { ConfirmButton } from '@/components/ConfirmButton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { errorText, formatDateTime } from '@/lib/format';
import { useAdminSettings, useUpdateSettings } from './api';

export function AdminPage() {
  const query = useAdminSettings();
  const update = useUpdateSettings();

  if (query.isPending) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (query.isError) return <p className="text-sm text-destructive">{errorText(query.error)}</p>;
  const view = query.data;
  const save = (patch: Partial<AdminSettings>) => update.mutate(patch);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">
          Changes apply to new messages within a few seconds and are recorded in the audit log.
          {view.updatedAt && (
            <>
              {' '}
              Last change{view.updatedBy ? ` by ${view.updatedBy}` : ''} on {formatDateTime(view.updatedAt)}.
            </>
          )}
        </p>
      </div>
      {update.isError && (
        <p role="alert" className="text-sm text-destructive">
          {errorText(update.error)}
        </p>
      )}
      <AssistantCard settings={view.settings} saving={update.isPending} save={save} />
      <TopicsCard settings={view.settings} saving={update.isPending} save={save} />
      <ThresholdsCard key={`${view.settings.confidenceThreshold}:${view.settings.sensitivityThreshold}`} settings={view.settings} saving={update.isPending} save={save} />
      <ModelsCard view={view} />
    </div>
  );
}

type CardProps = { settings: AdminSettings; saving: boolean; save: (patch: Partial<AdminSettings>) => void };

function AssistantCard({ settings, saving, save }: CardProps) {
  const on = settings.assistantEnabled;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Power className="size-4" aria-hidden /> Assistant
          <Badge variant={on ? 'success' : 'destructive'}>{on ? 'On' : 'Off'}</Badge>
        </CardTitle>
        <CardDescription>
          {on
            ? 'Answering employee questions from live policies.'
            : 'Switched off. Every message goes straight to the HR inbox, and employees are told a person will reply.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <ConfirmButton
          variant={on ? 'destructive' : 'default'}
          disabled={saving}
          confirmLabel={on ? 'Click again to switch off' : 'Click again to switch on'}
          onConfirm={() => save({ assistantEnabled: !on })}
        >
          {on ? 'Switch off the assistant' : 'Switch the assistant back on'}
        </ConfirmButton>
        <div className="flex items-start justify-between gap-4 border-t pt-4">
          <div>
            <Label htmlFor="pilotMode">Pilot mode</Label>
            <p className="text-sm text-muted-foreground">Every AI answer goes to the HR review queue. Keep it on for the first weeks of a rollout.</p>
          </div>
          <Switch id="pilotMode" checked={settings.pilotMode} disabled={saving} onCheckedChange={(pilotMode) => save({ pilotMode })} />
        </div>
      </CardContent>
    </Card>
  );
}

function TopicsCard({ settings, saving, save }: CardProps) {
  const toggle = (topic: Topic, answered: boolean) => {
    const off = new Set(settings.disabledTopics);
    if (answered) off.delete(topic);
    else off.add(topic);
    save({ disabledTopics: TOPICS.filter((t) => off.has(t)) });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Topics</CardTitle>
        <CardDescription>Switch a topic off to send its questions straight to a person, for example while its policy is being rewritten.</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
          {TOPICS.map((topic) => {
            const answered = !settings.disabledTopics.includes(topic);
            return (
              <li key={topic} className="flex items-center justify-between gap-4">
                <div>
                  <Label htmlFor={`topic-${topic}`}>{TOPIC_LABELS[topic]}</Label>
                  <p className="text-xs text-muted-foreground">{answered ? 'Answered by the assistant' : 'Goes to HR'}</p>
                </div>
                <Switch id={`topic-${topic}`} checked={answered} disabled={saving} onCheckedChange={(v) => toggle(topic, v)} />
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

function ThresholdsCard({ settings, saving, save }: CardProps) {
  const [confidence, setConfidence] = useState(String(settings.confidenceThreshold));
  const [sensitivity, setSensitivity] = useState(String(settings.sensitivityThreshold));
  const values = { confidenceThreshold: Number(confidence), sensitivityThreshold: Number(sensitivity) };
  const valid = Object.values(values).every((v) => confidence !== '' && sensitivity !== '' && Number.isFinite(v) && v >= 0 && v <= 1);
  const changed = values.confidenceThreshold !== settings.confidenceThreshold || values.sensitivityThreshold !== settings.sensitivityThreshold;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (valid && changed) save(values);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Thresholds</CardTitle>
        <CardDescription>Tune these on the evaluation set before changing them here: they decide when the assistant answers.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="space-y-5">
          <div className="grid gap-2 sm:grid-cols-[1fr_8rem] sm:items-start sm:gap-6">
            <div>
              <Label htmlFor="confidenceThreshold">Answer confidence</Label>
              <p className="text-sm text-muted-foreground">
                Minimum retrieval confidence (0–1) for the assistant to answer. Below it, the employee is told no policy answers the question and is offered a person.
              </p>
            </div>
            <Input id="confidenceThreshold" type="number" min={0} max={1} step={0.05} value={confidence} onChange={(e) => setConfidence(e.target.value)} />
          </div>
          <div className="grid gap-2 sm:grid-cols-[1fr_8rem] sm:items-start sm:gap-6">
            <div>
              <Label htmlFor="sensitivityThreshold">Sensitive-message cut-off</Label>
              <p className="text-sm text-muted-foreground">
                The model scores each message: 0 not sensitive, 0.25 a general question about a sensitive policy, 0.9 the employee describes their own
                situation, 1 self-harm. Messages at or above this score go to a person and are never answered by the AI. Lower is safer. The
                sensitive-word list applies whatever this is set to.
              </p>
            </div>
            <Input id="sensitivityThreshold" type="number" min={0} max={1} step={0.05} value={sensitivity} onChange={(e) => setSensitivity(e.target.value)} />
          </div>
          {!valid && <p className="text-sm text-destructive">Use numbers from 0 to 1.</p>}
          <div className="flex gap-2">
            <Button type="submit" disabled={!valid || !changed || saving}>
              Save thresholds
            </Button>
            {changed && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setConfidence(String(settings.confidenceThreshold));
                  setSensitivity(String(settings.sensitivityThreshold));
                }}
              >
                Undo changes
              </Button>
            )}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function ModelsCard({ view }: { view: AdminSettingsView }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Models and prompts</CardTitle>
        <CardDescription>Set in the server environment. Change them through a deploy, after the evaluation gate passes.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-sm">
          <dt className="text-muted-foreground">Language model</dt>
          <dd className="font-mono text-xs leading-5">{view.models.llm}</dd>
          <dt className="text-muted-foreground">Embeddings</dt>
          <dd className="font-mono text-xs leading-5">{view.models.embedding}</dd>
          <dt className="text-muted-foreground">Reranker</dt>
          <dd className="font-mono text-xs leading-5">{view.models.reranker}</dd>
        </dl>
        <div>
          <p className="mb-1.5 text-sm text-muted-foreground">Prompt versions</p>
          <div className="flex flex-wrap gap-1.5">
            {view.prompts.map((p) => (
              <Badge key={p} variant="outline" className="font-mono">
                {p}
              </Badge>
            ))}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
