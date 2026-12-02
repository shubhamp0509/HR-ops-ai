import type { Block } from './blocks';
import { endsAtClauseTitle, matchClauseNumber } from './clause-number';

const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const BULLET = /^(?:[-*+•▪◦]|\(?[a-z]\)|\([ivx]+\))\s+/i;
const ORDERED_LIST_ITEM = /^\d{1,2}\.\s+/;
const RULE = /^(?:-{3,}|\*{3,}|_{3,})$/;

/**
 * Markdown (and, with allCapsHeadings, plain text) to blocks.
 * Markdown "1. Step" lines are list items; numbered clauses are written as "4.2 ..." or as headings.
 */
export function markdownToBlocks(
  source: string,
  options: { page?: number; allCapsHeadings?: boolean; markdown?: boolean } = {},
): Block[] {
  const markdown = options.markdown ?? true;
  const page = options.page !== undefined ? { page: options.page } : {};
  const blocks: Block[] = [];
  let lines: string[] = [];
  let mode: 'para' | 'list' | 'table' = 'para';

  const flush = () => {
    const joined = mode === 'table' ? lines.join('\n') : lines.join(' ');
    const text = cleanInline(joined).trim();
    if (text) blocks.push({ kind: 'para', text, ...page, ...(mode !== 'para' ? { list: true } : {}) });
    lines = [];
    mode = 'para';
  };

  for (const raw of source.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (!line || RULE.test(line)) {
      flush();
      continue;
    }

    const heading = markdown ? HEADING.exec(line) : null;
    if (heading) {
      flush();
      blocks.push({ kind: 'heading', level: heading[1]!.length, text: cleanInline(heading[2]!), ...page });
      continue;
    }

    if (markdown && line.startsWith('|')) {
      if (mode !== 'table') flush();
      mode = 'table';
      if (/^\|?\s*:?-{2,}/.test(line)) continue; // header separator row
      lines.push(
        line
          .replace(/^\||\|$/g, '')
          .split('|')
          .map((cell) => cell.trim())
          .join(' | '),
      );
      continue;
    }
    if (mode === 'table') flush();

    if (options.allCapsHeadings && isAllCapsTitle(line)) {
      flush();
      blocks.push({ kind: 'heading', level: 2, text: line, ...page });
      continue;
    }

    const isListItem = BULLET.test(line) || (markdown && ORDERED_LIST_ITEM.test(line) && !/^\d+\.\d/.test(line));
    const afterClauseTitle = mode === 'para' && lines.length === 1 && endsAtClauseTitle(lines[0]!, line);
    if (isListItem || matchClauseNumber(line) || afterClauseTitle) {
      flush();
      if (isListItem) mode = 'list';
    }
    lines.push(line);
  }
  flush();
  return blocks;
}

export function plainTextToBlocks(source: string, page?: number): Block[] {
  return markdownToBlocks(source, { page, allCapsHeadings: true, markdown: false });
}

function isAllCapsTitle(line: string): boolean {
  const letters = line.replace(/[^A-Za-z]/g, '');
  return (
    letters.length >= 3 &&
    line.length <= 80 &&
    letters === letters.toUpperCase() &&
    !/[.;,]$/.test(line) &&
    line.split(/\s+/).length <= 10
  );
}

function cleanInline(text: string): string {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[^\w*])\*(?!\s)(.+?)\*(?=[^\w*]|$)/g, '$1$2')
    .replace(/(^|[^\w])_(?!\s)(.+?)_(?=[^\w]|$)/g, '$1$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/[ \t]+/g, ' ');
}
