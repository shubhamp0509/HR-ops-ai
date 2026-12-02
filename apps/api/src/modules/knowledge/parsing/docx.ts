import mammoth from 'mammoth';
import { HTMLElement, NodeType, parse } from 'node-html-parser';
import { DocumentParseError, type Block } from './blocks';

/**
 * DOCX via mammoth's semantic HTML (headings, paragraphs, lists, tables).
 * Word's automatic list numbering is not part of the text, so clause numbers only survive
 * when they are typed into the paragraph.
 */
export async function docxToBlocks(buffer: Buffer): Promise<Block[]> {
  let html: string;
  try {
    ({ value: html } = await mammoth.convertToHtml({ buffer }));
  } catch {
    throw new DocumentParseError('This Word file could not be read. Check that it opens in Word, then upload it again.');
  }
  return htmlToBlocks(html);
}

export function htmlToBlocks(html: string): Block[] {
  const blocks: Block[] = [];

  const walk = (el: HTMLElement) => {
    for (const child of el.childNodes) {
      if (child.nodeType !== NodeType.ELEMENT_NODE) continue;
      const node = child as HTMLElement;
      const tag = node.rawTagName?.toLowerCase();

      if (tag && /^h[1-6]$/.test(tag)) {
        const text = clean(node.text);
        if (text) blocks.push({ kind: 'heading', level: Number(tag[1]), text });
      } else if (tag === 'p') {
        const text = clean(node.text);
        if (text) blocks.push({ kind: 'para', text });
      } else if (tag === 'ul' || tag === 'ol') {
        listItems(node);
      } else if (tag === 'table') {
        const rows = node
          .querySelectorAll('tr')
          .map((tr) =>
            tr
              .querySelectorAll('td, th')
              .map((cell) => clean(cell.text))
              .join(' | '),
          )
          .filter((row) => row.replace(/[|\s]/g, ''));
        if (rows.length) blocks.push({ kind: 'para', text: rows.join('\n'), list: true });
      } else {
        walk(node);
      }
    }
  };

  const listItems = (list: HTMLElement) => {
    for (const li of list.childNodes) {
      if (li.nodeType !== NodeType.ELEMENT_NODE || (li as HTMLElement).rawTagName?.toLowerCase() !== 'li') continue;
      const item = li as HTMLElement;
      const own = item.childNodes
        .filter((n) => !(n instanceof HTMLElement && ['ul', 'ol'].includes(n.rawTagName?.toLowerCase() ?? '')))
        .map((n) => n.text)
        .join('');
      const text = clean(own);
      if (text) blocks.push({ kind: 'para', text, list: true });
      for (const nested of item.childNodes) {
        if (nested instanceof HTMLElement && ['ul', 'ol'].includes(nested.rawTagName?.toLowerCase() ?? '')) listItems(nested);
      }
    }
  };

  walk(parse(html));
  return blocks;
}

function clean(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}
