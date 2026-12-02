import type { Block } from './blocks';
import { chunkBlocks, faqToChunks } from './chunker';
import { markdownToBlocks } from './markdown';

const policy = markdownToBlocks(
  [
    '# Leave Policy (Maharashtra)',
    '## 4. Earned leave',
    '4.1 Employees become eligible after 240 days worked in a calendar year.',
    '4.2 Earned leave accrues at 1.5 days per month, up to 18 days a year.',
    '4.3 Carry forward',
    'Unused earned leave of up to 45 days carries forward to the next year.',
    'Leave above 45 days lapses on 31 December.',
    '## 5. Casual leave',
    'Employees get 8 days of casual leave a year.',
    '- No more than 3 days in a row.',
  ].join('\n'),
);

describe('chunkBlocks', () => {
  const chunks = chunkBlocks(policy);

  it('creates one chunk per clause with its heading path', () => {
    expect(chunks.map((c) => [c.clauseNo, c.headingPath])).toEqual([
      ['4.1', 'Leave Policy (Maharashtra) > 4. Earned leave'],
      ['4.2', 'Leave Policy (Maharashtra) > 4. Earned leave'],
      ['4.3', 'Leave Policy (Maharashtra) > 4. Earned leave > 4.3 Carry forward'],
      ['5', 'Leave Policy (Maharashtra) > 5. Casual leave'],
    ]);
    expect(chunks.map((c) => c.ordinal)).toEqual([1, 2, 3, 4]);
  });

  it('keeps text under a titled clause together, bullets included', () => {
    expect(chunks[2]!.text).toBe(
      'Unused earned leave of up to 45 days carries forward to the next year. Leave above 45 days lapses on 31 December.',
    );
    expect(chunks[3]!.text).toBe('Employees get 8 days of casual leave a year.\n\n- No more than 3 days in a row.');
  });

  it('pops deeper clauses when a shallower one starts', () => {
    const blocks: Block[] = [
      { kind: 'para', text: '4.3.1 Carry forward is capped at 45 days.' },
      { kind: 'para', text: '5 ) ignored' },
      { kind: 'para', text: '5. Casual leave' },
      { kind: 'para', text: 'Eight days a year.' },
    ];
    expect(chunkBlocks(blocks).map((c) => [c.clauseNo, c.headingPath, c.text])).toEqual([
      ['4.3.1', '', '4.3.1 Carry forward is capped at 45 days.\n\n5 ) ignored'],
      ['5', '5. Casual leave', 'Eight days a year.'],
    ]);
  });

  it('splits long clauses under the token cap and keeps the clause number', () => {
    const sentence = 'Employees must apply for leave in the HRMS at least three working days before it starts. ';
    const long: Block[] = [{ kind: 'para', text: `7.1 ${sentence.repeat(40)}`.trim(), page: 3 }];
    const pieces = chunkBlocks(long, { maxTokens: 200 });
    expect(pieces.length).toBeGreaterThan(1);
    for (const piece of pieces) {
      expect(piece.clauseNo).toBe('7.1');
      expect(piece.page).toBe(3);
      expect(piece.tokenCount).toBeLessThanOrEqual(200);
    }
  });

  it('chunks a document with no numbering by heading', () => {
    const chunks = chunkBlocks(markdownToBlocks('# Travel\n## Per diem\nTier 1 cities: ₹3,000 a day.\n## Claims\nFile within 30 days.'));
    expect(chunks.map((c) => [c.clauseNo, c.headingPath, c.text])).toEqual([
      [null, 'Travel > Per diem', 'Tier 1 cities: ₹3,000 a day.'],
      [null, 'Travel > Claims', 'File within 30 days.'],
    ]);
  });
});

describe('faqToChunks', () => {
  it('makes one citable chunk per pair', () => {
    const chunks = faqToChunks([{ question: 'How do I download my payslip?', answer: 'Open HRMS > Payroll > Payslips.' }], 'HR FAQs');
    expect(chunks).toEqual([
      {
        clauseNo: 'FAQ-1',
        headingPath: 'HR FAQs > How do I download my payslip?',
        text: 'Q: How do I download my payslip?\nA: Open HRMS > Payroll > Payslips.',
        ordinal: 1,
        tokenCount: 17,
        page: null,
      },
    ]);
  });
});
