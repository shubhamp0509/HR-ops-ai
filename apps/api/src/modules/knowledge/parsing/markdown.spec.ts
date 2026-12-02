import { markdownToBlocks, plainTextToBlocks } from './markdown';

describe('markdownToBlocks', () => {
  it('reads headings, joins wrapped lines and starts a paragraph at each clause', () => {
    const md = [
      '# Leave Policy',
      '',
      '## 4. Earned leave',
      '4.1 Employees become eligible after 240 days',
      'worked in a calendar year.',
      '4.2 Leave accrues at **1.5 days** per month.',
    ].join('\n');
    expect(markdownToBlocks(md)).toEqual([
      { kind: 'heading', level: 1, text: 'Leave Policy' },
      { kind: 'heading', level: 2, text: '4. Earned leave' },
      { kind: 'para', text: '4.1 Employees become eligible after 240 days worked in a calendar year.' },
      { kind: 'para', text: '4.2 Leave accrues at 1.5 days per month.' },
    ]);
  });

  it('marks bullets, ordered lists and tables so they are never read as clauses', () => {
    const md = ['1. Apply in the HRMS.', '2. Your manager approves.', '', '| Grade | Class |', '|---|---|', '| G1–G4 | Economy |'].join('\n');
    expect(markdownToBlocks(md)).toEqual([
      { kind: 'para', text: '1. Apply in the HRMS.', list: true },
      { kind: 'para', text: '2. Your manager approves.', list: true },
      { kind: 'para', text: 'Grade | Class\nG1–G4 | Economy', list: true },
    ]);
  });

  it('strips links and emphasis', () => {
    expect(markdownToBlocks('See [the form](https://x.test/f) and _note_ `this`.')).toEqual([
      { kind: 'para', text: 'See the form and note this.' },
    ]);
  });
});

describe('plainTextToBlocks', () => {
  it('treats short all-caps lines as headings and keeps the page', () => {
    expect(plainTextToBlocks('TRAVEL POLICY\n3.1 Claims must be filed within 30 days.', 2)).toEqual([
      { kind: 'heading', level: 2, text: 'TRAVEL POLICY', page: 2 },
      { kind: 'para', text: '3.1 Claims must be filed within 30 days.', page: 2 },
    ]);
  });
});
