import { useState } from 'react';
import { FileText, Star, UserRound } from 'lucide-react';
import { Link } from 'react-router-dom';
import { OFFER_HUMAN_OUTCOMES, type ChatMessageView, type Citation } from '@hr/shared';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { AnswerText, citationHref } from './AnswerText';

export function EmployeeBubble({ message }: { message: ChatMessageView }) {
  return (
    <div className="flex justify-end">
      <p className="max-w-[80%] whitespace-pre-line rounded-2xl rounded-br-sm bg-primary px-4 py-2 text-sm text-primary-foreground">{message.content}</p>
    </div>
  );
}

/**
 * An assistant, HR or system message. Read-only mode (the HR inbox transcript) hides the employee's
 * actions and shows `note` above the bubble instead.
 */
export function AssistantBubble({
  message,
  onRequestHuman,
  onRate,
  escalated,
  readOnly = false,
  note,
}: {
  message: ChatMessageView;
  onRequestHuman?: () => void;
  onRate?: (rating: number) => void;
  escalated: boolean;
  readOnly?: boolean;
  note?: string;
}) {
  const isAnswer = message.outcome === 'answer';
  const offersHuman = !readOnly && !escalated && message.outcome !== null && OFFER_HUMAN_OUTCOMES.includes(message.outcome);
  const fromHr = message.role === 'hr';

  return (
    <div className="flex max-w-[85%] flex-col gap-2">
      {fromHr ? (
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          <UserRound className="size-3" aria-hidden /> {message.authorName ?? 'HR team'}
        </p>
      ) : (
        note && <p className="text-xs text-muted-foreground">{note}</p>
      )}
      <div
        className={cn(
          'rounded-2xl rounded-bl-sm border px-4 py-3 text-sm',
          message.role === 'system' ? 'border-dashed bg-muted/40 text-muted-foreground' : 'bg-card',
          message.outcome === 'handoff_sensitive' && 'border-primary/30 bg-accent/40',
        )}
      >
        <AnswerText text={message.content} citations={message.citations} />
        {message.citations.length > 0 && <Sources citations={message.citations} cited={isAnswer} />}
      </div>
      {offersHuman && (
        <Button variant="outline" size="sm" className="w-fit" onClick={onRequestHuman}>
          <UserRound /> Ask the HR team
        </Button>
      )}
      {isAnswer && !readOnly && onRate && <Rating value={message.rating} onRate={onRate} />}
      {isAnswer && readOnly && message.rating !== null && <p className="text-xs text-muted-foreground">Employee rated this {message.rating}/5</p>}
    </div>
  );
}

function Sources({ citations, cited }: { citations: Citation[]; cited: boolean }) {
  return (
    <div className="mt-3 border-t pt-2">
      <p className="mb-1 text-xs font-medium text-muted-foreground">{cited ? 'Sources' : 'Relevant policy sections'}</p>
      <ul className="space-y-1">
        {citations.map((c) => (
          <li key={c.clauseId}>
            <Link to={citationHref(c)} target="_blank" rel="noopener" className="inline-flex items-start gap-1.5 text-xs text-primary hover:underline">
              <FileText className="mt-0.5 size-3 shrink-0" aria-hidden />
              <span>
                {cited && <span className="font-semibold">{c.marker.slice(1)}. </span>}
                {c.policyName} · {c.clauseNo ? `Clause ${c.clauseNo}` : c.heading}
                <span className="text-muted-foreground"> (v{c.versionLabel})</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Rating({ value, onRate }: { value: number | null; onRate: (rating: number) => void }) {
  const [hover, setHover] = useState<number | null>(null);
  const shown = hover ?? value ?? 0;
  return (
    <div className="flex items-center gap-2 text-xs text-muted-foreground" onMouseLeave={() => setHover(null)}>
      <span>{value ? 'Thanks for rating' : 'Was this helpful?'}</span>
      <div role="radiogroup" aria-label="Rate this answer" className="flex">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={`${n} star${n > 1 ? 's' : ''}`}
            className="p-0.5"
            onMouseEnter={() => setHover(n)}
            onFocus={() => setHover(n)}
            onBlur={() => setHover(null)}
            onClick={() => onRate(n)}
          >
            <Star className={cn('size-4', n <= shown ? 'fill-warning text-warning' : 'text-muted-foreground/50')} />
          </button>
        ))}
      </div>
    </div>
  );
}
