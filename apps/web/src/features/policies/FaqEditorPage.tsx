import { useEffect, useState } from 'react';
import { ChevronLeft, Plus, Trash2 } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { FaqPair } from '@hr/shared';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { errorText } from '@/lib/format';
import { useClauses, useCreateFaqVersion, usePolicy } from './api';

/** Edits start from the latest version's pairs; saving creates a new version to tag, test and approve. */
export function FaqEditorPage() {
  const { policyId = '' } = useParams();
  const policy = usePolicy(policyId);
  const latest = policy.data?.versions[0];
  const clauses = useClauses(latest?.id ?? '', !!latest);
  const create = useCreateFaqVersion(policyId);
  const navigate = useNavigate();
  const [pairs, setPairs] = useState<FaqPair[] | null>(null);

  useEffect(() => {
    if (pairs !== null || policy.isPending) return;
    if (!latest) return setPairs([{ question: '', answer: '' }]);
    if (clauses.data) setPairs(clauses.data.map((c) => parsePair(c.text)));
  }, [pairs, policy.isPending, latest, clauses.data]);

  if (policy.isError) return <p className="text-sm text-destructive">{errorText(policy.error)}</p>;
  if (!pairs) return <p className="text-sm text-muted-foreground">Loading…</p>;

  const update = (i: number, patch: Partial<FaqPair>) => setPairs(pairs.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const valid = pairs.length > 0 && pairs.every((p) => p.question.trim().length >= 5 && p.answer.trim().length >= 2);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link to=".." relative="path" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" /> {policy.data?.name}
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight">Edit FAQs</h1>

      <Card>
        <CardHeader>
          <CardTitle>{pairs.length} question{pairs.length === 1 ? '' : 's'}</CardTitle>
          <CardDescription>Write answers in plain language. Each pair can be cited on its own.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {pairs.map((pair, i) => (
            <div key={i} className="space-y-2 rounded-lg border p-3">
              <div className="flex gap-2">
                <Input aria-label={`Question ${i + 1}`} placeholder="Question" value={pair.question} onChange={(e) => update(i, { question: e.target.value })} />
                <Button variant="ghost" size="icon" aria-label={`Remove question ${i + 1}`} onClick={() => setPairs(pairs.filter((_, j) => j !== i))}>
                  <Trash2 />
                </Button>
              </div>
              <Textarea aria-label={`Answer ${i + 1}`} placeholder="Answer" value={pair.answer} onChange={(e) => update(i, { answer: e.target.value })} />
            </div>
          ))}
          <Button variant="outline" onClick={() => setPairs([...pairs, { question: '', answer: '' }])}>
            <Plus /> Add question
          </Button>
        </CardContent>
      </Card>

      {create.isError && <p className="text-sm text-destructive">{errorText(create.error)}</p>}
      <Button
        disabled={!valid || create.isPending}
        onClick={() =>
          create.mutate(
            pairs.map((p) => ({ question: p.question.trim(), answer: p.answer.trim() })),
            { onSuccess: (v) => navigate(`../versions/${v.id}`, { relative: 'path' }) },
          )
        }
      >
        {create.isPending ? 'Saving…' : 'Save as new version'}
      </Button>
    </div>
  );
}

function parsePair(text: string): FaqPair {
  const m = /^Q: ([\s\S]*?)\nA: ([\s\S]*)$/.exec(text);
  return m ? { question: m[1]!, answer: m[2]! } : { question: '', answer: text };
}
