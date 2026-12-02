import type { Block } from './blocks';
import { endsAtClauseTitle, matchClauseNumber } from './clause-number';
import { plainTextToBlocks } from './markdown';

export type PdfTextItem = { str: string; x: number; y: number; w: number; size: number };
export type PdfPage =
  /** height: page height in PDF units (origin at the bottom), used to find header and footer bands. */
  | { page: number; kind: 'text'; items: PdfTextItem[]; height?: number }
  | { page: number; kind: 'ocr'; text: string; confidence?: number };

type Line = { page: number; y: number; size: number; text: string };

const BULLET = /^(?:[-*•▪◦]|\(?[a-z]\)|\([ivx]+\))\s+/i;
const PAGE_NUMBER = /^(?:page\s*)?\d+(?:\s*(?:of|\/)\s*\d+)?$/i;

/** Rebuilds headings and paragraphs from positioned PDF text, page by page. */
export function pdfPagesToBlocks(pages: PdfPage[]): Block[] {
  const linesByPage = new Map<number, Line[]>();
  const heights = new Map<number, number | undefined>();
  for (const p of pages) {
    if (p.kind !== 'text') continue;
    linesByPage.set(p.page, groupLines(p.page, p.items));
    heights.set(p.page, p.height);
  }

  const repeated = repeatedLines([...linesByPage.entries()].map(([page, lines]) => edgeLines(lines, heights.get(page))));
  const kept = (line: Line) => !PAGE_NUMBER.test(line.text) && !repeated.has(normalise(line.text));

  const allLines = [...linesByPage.values()].flat().filter(kept);
  const body = bodySize(allLines);
  const headingLevels = headingSizes(allLines, body);

  const blocks: Block[] = [];
  let para: { text: string; page: number; lastY: number; lastSize: number; lines: number } | null = null;
  const flush = () => {
    if (para) blocks.push({ kind: 'para', text: para.text, page: para.page });
    para = null;
  };

  for (const p of pages) {
    if (p.kind === 'ocr') {
      flush();
      blocks.push(...plainTextToBlocks(p.text, p.page));
      continue;
    }
    for (const line of (linesByPage.get(p.page) ?? []).filter(kept)) {
      const level = headingLevels.get(round(line.size));
      if (level !== undefined && line.text.length <= 120 && !/[.;,]$/.test(line.text)) {
        flush();
        const last = blocks.at(-1);
        // Titles that wrap onto a second line arrive as two lines of the same size.
        if (last?.kind === 'heading' && last.level === level && last.page === line.page) {
          last.text = `${last.text} ${line.text}`;
        } else {
          blocks.push({ kind: 'heading', level, text: line.text, page: line.page });
        }
        continue;
      }

      const current = para as { text: string; page: number; lastY: number; lastSize: number; lines: number } | null;
      const startsNew =
        !current ||
        current.page !== line.page ||
        (current.lines === 1 && endsAtClauseTitle(current.text, line.text)) ||
        current.lastY - line.y > current.lastSize * 1.8 ||
        matchClauseNumber(line.text) !== null ||
        BULLET.test(line.text);
      if (startsNew) {
        flush();
        para = { text: line.text, page: line.page, lastY: line.y, lastSize: line.size, lines: 1 };
      } else if (current) {
        current.text = joinLines(current.text, line.text);
        current.lastY = line.y;
        current.lastSize = line.size;
        current.lines += 1;
      }
    }
    flush();
  }
  flush();
  return blocks;
}

export function groupLines(page: number, items: PdfTextItem[]): Line[] {
  const sorted = items.filter((i) => i.str.trim() !== '').sort((a, b) => b.y - a.y || a.x - b.x);
  const groups: PdfTextItem[][] = [];
  for (const item of sorted) {
    const group = groups.at(-1);
    const anchor = group?.[0];
    if (group && anchor && Math.abs(anchor.y - item.y) <= Math.max(1.5, item.size * 0.35)) group.push(item);
    else groups.push([item]);
  }
  return groups.map((group) => {
    const parts = group.sort((a, b) => a.x - b.x);
    let text = '';
    let prev: PdfTextItem | undefined;
    for (const part of parts) {
      if (prev) {
        const gap = part.x - (prev.x + prev.w);
        if (gap > prev.size * 0.2 && !text.endsWith(' ') && !part.str.startsWith(' ')) text += ' ';
      }
      text += part.str;
      prev = part;
    }
    return {
      page,
      y: parts[0]!.y,
      size: Math.max(...parts.map((p) => p.size)),
      text: text.replace(/\s+/g, ' ').trim(),
    };
  });
}

function joinLines(previous: string, next: string): string {
  if (/[a-z]-$/.test(previous) && /^[a-z]/.test(next)) return previous.slice(0, -1) + next; // de-hyphenate
  return `${previous} ${next}`;
}

/** Lines in the top or bottom 8% of the page, where headers and footers live. */
function edgeLines(lines: Line[], height: number | undefined): Line[] {
  if (lines.length === 0) return lines;
  const top = height ?? Math.max(...lines.map((l) => l.y));
  const bottom = height !== undefined ? 0 : Math.min(...lines.map((l) => l.y));
  const band = (top - bottom) * 0.08;
  return lines.filter((l) => l.y >= top - band || l.y <= bottom + band);
}

/**
 * Headers and footers: the same edge line (ignoring digits) on most pages.
 * Only page edges are considered, so repeated body text is never dropped.
 */
function repeatedLines(pages: Line[][]): Set<string> {
  const result = new Set<string>();
  if (pages.length < 3) return result;
  const counts = new Map<string, number>();
  for (const edges of pages) {
    for (const key of new Set(edges.map((l) => normalise(l.text)))) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const threshold = Math.ceil(pages.length * 0.6);
  for (const [key, count] of counts) if (count >= threshold) result.add(key);
  return result;
}

/** The font size that carries the most characters. */
function bodySize(lines: Line[]): number {
  const weight = new Map<number, number>();
  for (const l of lines) weight.set(round(l.size), (weight.get(round(l.size)) ?? 0) + l.text.length);
  let best = 0;
  let bestWeight = -1;
  for (const [size, w] of weight) {
    if (w > bestWeight) {
      best = size;
      bestWeight = w;
    }
  }
  return best;
}

/** Sizes clearly larger than body text, largest first, mapped to heading levels 1..6. */
function headingSizes(lines: Line[], body: number): Map<number, number> {
  const sizes = [...new Set(lines.map((l) => round(l.size)))].filter((s) => s >= body * 1.15).sort((a, b) => b - a);
  return new Map(sizes.slice(0, 6).map((size, i) => [size, i + 1]));
}

function round(size: number): number {
  return Math.round(size * 2) / 2;
}

function normalise(text: string): string {
  return text.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
}
