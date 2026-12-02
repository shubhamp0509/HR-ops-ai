import { groupLines, pdfPagesToBlocks, type PdfTextItem } from './pdf-layout';

const item = (str: string, x: number, y: number, size = 11, w = str.length * size * 0.5): PdfTextItem => ({ str, x, y, size, w });

describe('groupLines', () => {
  it('joins items on one baseline in x order, adding spaces at gaps', () => {
    const lines = groupLines(1, [item('leave', 120, 700.4), item('Earned', 50, 700), item('Next line', 50, 685)]);
    expect(lines.map((l) => l.text)).toEqual(['Earned leave', 'Next line']);
  });
});

describe('pdfPagesToBlocks', () => {
  it('finds headings by font size and clauses by number', () => {
    const blocks = pdfPagesToBlocks([
      {
        page: 1,
        kind: 'text',
        items: [
          item('Leave Policy', 50, 780, 20),
          item('4. Earned leave', 50, 740, 14),
          item('4.1 Employees become eligible after 240 days worked in a', 50, 715),
          item('calendar year.', 50, 701),
          item('4.2 Earned leave accrues at 1.5 days per month.', 50, 687),
        ],
      },
    ]);
    expect(blocks).toEqual([
      { kind: 'heading', level: 1, text: 'Leave Policy', page: 1 },
      { kind: 'heading', level: 2, text: '4. Earned leave', page: 1 },
      { kind: 'para', text: '4.1 Employees become eligible after 240 days worked in a calendar year.', page: 1 },
      { kind: 'para', text: '4.2 Earned leave accrues at 1.5 days per month.', page: 1 },
    ]);
  });

  it('drops repeated headers, footers and page numbers', () => {
    const page = (n: number) => ({
      page: n,
      kind: 'text' as const,
      height: 842,
      items: [
        item('Company Confidential', 50, 820, 9),
        item('Leave Policy v2', 50, 805, 9),
        item(`Clause text on page ${n} is here.`, 50, 700),
        item('Same body sentence on every page.', 50, 686),
        item('More body text.', 50, 672),
        item(`Page ${n} of 3`, 50, 30, 9),
      ],
    });
    const blocks = pdfPagesToBlocks([page(1), page(2), page(3)]);
    expect(blocks.map((b) => b.text)).toEqual([1, 2, 3].map((n) => `Clause text on page ${n} is here. Same body sentence on every page. More body text.`));
  });

  it('de-hyphenates words split across lines and splits paragraphs at large gaps', () => {
    const blocks = pdfPagesToBlocks([
      { page: 1, kind: 'text', items: [item('Leave must be ap-', 50, 700), item('proved in advance.', 50, 686), item('A new paragraph.', 50, 640)] },
    ]);
    expect(blocks.map((b) => b.text)).toEqual(['Leave must be approved in advance.', 'A new paragraph.']);
  });

  it('includes OCR pages in order', () => {
    const blocks = pdfPagesToBlocks([
      { page: 1, kind: 'text', items: [item('Intro text on the first page.', 50, 700)] },
      { page: 2, kind: 'ocr', text: 'TRAVEL\n3.1 Claims within 30 days.' },
    ]);
    expect(blocks).toEqual([
      { kind: 'para', text: 'Intro text on the first page.', page: 1 },
      { kind: 'heading', level: 2, text: 'TRAVEL', page: 2 },
      { kind: 'para', text: '3.1 Claims within 30 days.', page: 2 },
    ]);
  });
});
