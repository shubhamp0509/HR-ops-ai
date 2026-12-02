import { Fragment } from 'react';
import { Link } from 'react-router-dom';
import type { Citation } from '@hr/shared';

/** Where a citation points: the clause in the read-only policy viewer. */
export function citationHref(c: Citation): string {
  return `/policy/${c.versionId}${c.clauseNo ? `#clause-${c.clauseNo}` : ''}`;
}

/** Splits answer text into plain text and citation markers. Exported for tests. */
export function splitMarkers(text: string): ({ kind: 'text'; value: string } | { kind: 'marker'; marker: string })[] {
  const parts: ({ kind: 'text'; value: string } | { kind: 'marker'; marker: string })[] = [];
  let last = 0;
  for (const m of text.matchAll(/\s*\[(C\d+)\]/g)) {
    if (m.index! > last) parts.push({ kind: 'text', value: text.slice(last, m.index) });
    parts.push({ kind: 'marker', marker: m[1]! });
    last = m.index! + m[0].length;
  }
  if (last < text.length) parts.push({ kind: 'text', value: text.slice(last) });
  return parts;
}

/** Answer text with [C1] markers rendered as numbered links to the cited clause. */
export function AnswerText({ text, citations }: { text: string; citations: Citation[] }) {
  return (
    <p className="whitespace-pre-line leading-relaxed">
      {splitMarkers(text).map((part, i) => {
        if (part.kind === 'text') return <Fragment key={i}>{part.value}</Fragment>;
        const citation = citations.find((c) => c.marker === part.marker);
        const n = part.marker.slice(1);
        if (!citation) return null;
        return (
          <Link
            key={i}
            to={citationHref(citation)}
            target="_blank"
            rel="noopener"
            title={`${citation.policyName} · ${citation.heading}`}
            className="ml-0.5 inline-grid size-4 -translate-y-1 place-items-center rounded-full bg-primary/10 align-baseline text-[10px] font-semibold text-primary hover:bg-primary hover:text-primary-foreground"
          >
            {n}
          </Link>
        );
      })}
    </p>
  );
}
