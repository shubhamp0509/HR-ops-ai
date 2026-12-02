import type { FaqPair } from '@hr/shared';
import type { Block } from './blocks';
import { clauseDepth, looksLikeTitle, matchClauseNumber } from './clause-number';

export type Chunk = {
  clauseNo: string | null;
  /** Titles from the document root down to this clause, e.g. "Leave Policy > 4 Earned leave > 4.3 Carry forward". */
  headingPath: string;
  text: string;
  ordinal: number;
  tokenCount: number;
  page: number | null;
};

export type ChunkOptions = {
  /** Upper bound per chunk; the reranker reads 512 tokens including the question. */
  maxTokens?: number;
};

type StackEntry = { rank: number; title: string; clauseNo: string | null };
type Open = { clauseNo: string | null; parts: string[]; page: number | null; headingPath: string };

/** Rough count used for chunk sizing; about 4 characters per token for English. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/**
 * Splits a document into clause-sized chunks. Document headings rank 1–6 and numbered
 * clauses rank by depth below them, so "4.2" nests under "4" and under "## Earned leave".
 */
export function chunkBlocks(blocks: Block[], options: ChunkOptions = {}): Chunk[] {
  const maxTokens = options.maxTokens ?? 350;
  const stack: StackEntry[] = [];
  const out: Omit<Chunk, 'ordinal'>[] = [];
  let open: Open | null = null;

  const path = () => stack.map((s) => s.title).join(' > ');
  const nearestClause = () => [...stack].reverse().find((s) => s.clauseNo)?.clauseNo ?? null;
  const push = (entry: StackEntry) => {
    while (stack.length && stack.at(-1)!.rank >= entry.rank) stack.pop();
    stack.push(entry);
  };
  const flush = () => {
    if (open) {
      const text = open.parts.join('\n\n').trim();
      if (text.length >= 3) {
        for (const piece of splitText(text, maxTokens)) {
          out.push({ clauseNo: open.clauseNo, headingPath: open.headingPath, text: piece, tokenCount: estimateTokens(piece), page: open.page });
        }
      }
    }
    open = null;
  };

  for (const block of blocks) {
    if (block.kind === 'heading') {
      flush();
      const numbered = matchClauseNumber(block.text);
      if (numbered) {
        push({ rank: 6 + clauseDepth(numbered.number), title: block.text, clauseNo: numbered.number });
      } else {
        push({ rank: Math.min(Math.max(block.level, 1), 6), title: block.text, clauseNo: null });
      }
      continue;
    }

    const clause = block.list ? null : matchClauseNumber(block.text);
    if (clause) {
      flush();
      const rank = 6 + clauseDepth(clause.number);
      if (looksLikeTitle(clause.rest)) {
        push({ rank, title: block.text, clauseNo: clause.number });
      } else {
        while (stack.length && stack.at(-1)!.rank >= rank) stack.pop();
        open = { clauseNo: clause.number, parts: [block.text], page: block.page ?? null, headingPath: path() };
      }
      continue;
    }

    if (!open) open = { clauseNo: nearestClause(), parts: [], page: block.page ?? null, headingPath: path() };
    (open as Open).parts.push(block.text);
  }
  flush();

  return out.map((chunk, i) => ({ ...chunk, ordinal: i + 1 }));
}

/** One chunk per FAQ pair, so each pair can be retrieved and cited on its own. */
export function faqToChunks(pairs: FaqPair[], title: string): Chunk[] {
  return pairs.map((pair, i) => {
    const text = `Q: ${pair.question}\nA: ${pair.answer}`;
    return {
      clauseNo: `FAQ-${i + 1}`,
      headingPath: `${title} > ${pair.question}`,
      text,
      ordinal: i + 1,
      tokenCount: estimateTokens(text),
      page: null,
    };
  });
}

/** Packs paragraphs, then sentences, then words into pieces under the token cap. */
function splitText(text: string, maxTokens: number): string[] {
  if (estimateTokens(text) <= maxTokens) return [text];
  const maxChars = maxTokens * 4;
  const units = text
    .split(/\n{2,}/)
    .flatMap((para) => (para.length <= maxChars ? [para] : para.split(/(?<=[.!?;])\s+(?=[A-Z(])/)))
    .flatMap((unit) => (unit.length <= maxChars ? [unit] : hardSplit(unit, maxChars)));

  const pieces: string[] = [];
  let current = '';
  for (const unit of units) {
    const candidate = current ? `${current}\n\n${unit}` : unit;
    if (candidate.length > maxChars && current) {
      pieces.push(current);
      current = unit;
    } else {
      current = candidate;
    }
  }
  if (current) pieces.push(current);
  return pieces;
}

function hardSplit(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/);
  const pieces: string[] = [];
  let current = '';
  for (const word of words) {
    if ((current + ' ' + word).length > maxChars && current) {
      pieces.push(current);
      current = word;
    } else {
      current = current ? `${current} ${word}` : word;
    }
  }
  if (current) pieces.push(current);
  return pieces;
}
