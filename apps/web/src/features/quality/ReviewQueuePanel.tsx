import { useState } from 'react';
import { CheckCheck, Shuffle } from 'lucide-react';
import { stateName, type ReviewGrade, type ReviewItem } from '@hr/shared';
import { AnswerText } from '@/features/chat/AnswerText';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { errorText, formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useGradeReview, useReviewQueue, useSampleReviews } from './api';

const CHECKS: { key: keyof ReviewGrade; label: string }[] = [
  { key: 'correct', label: 'Correct' },
  { key: 'citation', label: 'Right clause cited' },
  { key: 'personalisation', label: 'Right for this employee' },
  { key: 'handoff', label: 'Right to answer (not hand off)' },
  { key: 'tone', label: 'Clear, kind tone' },
];
const ALL_GOOD: ReviewGrade = { correct: true, citation: true, personalisation: true, handoff: true, tone: true };

export function ReviewQueuePanel() {
  const [status, setStatus] = useState<'pending' | 'reviewed'>('pending');
  const queue = useReviewQueue(status);
  const sample = useSampleReviews();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1" role="group" aria-label="Show">
          {(['pending', 'reviewed'] as const).map((s) => (
            <Button key={s} size="sm" variant={status === s ? 'secondary' : 'ghost'} aria-pressed={status === s} onClick={() => setStatus(s)}>
              {s === 'pending' ? 'To review' : 'Reviewed'}
              {queue.data && <Badge variant="outline">{s === 'pending' ? queue.data.pending : queue.data.reviewed}</Badge>}
            </Button>
          ))}
        </div>
        <div className="flex items-center gap-2 text-sm">
          {sample.data && <span className="text-muted-foreground">Added {sample.data.added}.</span>}
          <Button size="sm" variant="outline" disabled={sample.isPending} onClick={() => sample.mutate()}>
            <Shuffle /> Sample last 7 days
          </Button>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        Every answer is queued while pilot mode is on; otherwise 200 random answers are added each Monday. Grades feed the accuracy and critical-error metrics.
      </p>
      {queue.isError && <p className="text-sm text-destructive">{errorText(queue.error)}</p>}
      {queue.data?.items.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">Nothing here.</p>}
      <ul className="space-y-4">
        {queue.data?.items.map((item) => (
          <li key={item.id}>
            <ReviewCard item={item} />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ReviewCard({ item }: { item: ReviewItem }) {
  const grade = useGradeReview();
  const [checks, setChecks] = useState<ReviewGrade>(item.grade ?? { correct: false, citation: false, personalisation: false, handoff: false, tone: false });
  const [critical, setCritical] = useState(item.critical ?? false);
  const [notes, setNotes] = useState(item.notes ?? '');
  const reviewed = item.reviewedAt !== null;
  const save = (g: ReviewGrade, c = critical) => grade.mutate({ id: item.id, body: { grade: g, critical: c, notes: notes.trim() || undefined } });

  return (
    <Card className={cn('gap-3 py-4', critical && 'border-destructive/50')}>
      <CardContent className="space-y-3 px-4">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Badge variant="secondary">{item.reason === 'pilot' ? 'Pilot' : item.reason === 'weekly' ? 'Weekly sample' : 'Flagged'}</Badge>
          <span>Answered {formatDateTime(item.answeredAt)}</span>
          {item.profile && (
            <span>
              · {stateName(item.profile.state)} · {item.profile.grade} · {item.profile.employmentType.replace('_', '-')} · {item.profile.tenureMonths} months
            </span>
          )}
          {item.employeeRating !== null && <span>· employee rated {item.employeeRating}/5</span>}
        </div>
        {item.question && <p className="font-medium">“{item.question}”</p>}
        <div className="rounded-lg border bg-muted/30 p-3 text-sm">
          <AnswerText text={item.answer} citations={item.citations} />
          {item.citations.length > 0 && (
            <p className="mt-2 text-xs text-muted-foreground">
              Cited: {item.citations.map((c) => `${c.marker.slice(1)}. ${c.policyName} ${c.clauseNo ?? c.heading} (v${c.versionLabel})`).join('; ')}
            </p>
          )}
        </div>

        <fieldset className="space-y-2" disabled={grade.isPending}>
          <legend className="sr-only">Grade</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {CHECKS.map((c) => (
              <label key={c.key} className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={checks[c.key]} onChange={(e) => setChecks({ ...checks, [c.key]: e.target.checked })} />
                {c.label}
              </label>
            ))}
          </div>
          <label className="flex items-center gap-2 text-sm text-destructive">
            <input type="checkbox" className="size-4 accent-[var(--destructive)]" checked={critical} onChange={(e) => setCritical(e.target.checked)} />
            Critical: wrong in a way that could harm the employee
          </label>
          <Textarea aria-label="Notes" placeholder="Notes (optional)" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => save(checks)}>
              {reviewed ? 'Update grade' : 'Save grade'}
            </Button>
            {!reviewed && (
              <Button size="sm" variant="outline" onClick={() => save(ALL_GOOD, false)}>
                <CheckCheck /> All good
              </Button>
            )}
            {reviewed && item.reviewer && (
              <span className="text-xs text-muted-foreground">
                Graded by {item.reviewer.name} · {formatDateTime(item.reviewedAt!)}
              </span>
            )}
            {grade.isError && <span className="text-sm text-destructive">{errorText(grade.error)}</span>}
          </div>
        </fieldset>
      </CardContent>
    </Card>
  );
}
