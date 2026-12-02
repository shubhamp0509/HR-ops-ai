import { htmlToBlocks } from './docx';

describe('htmlToBlocks (mammoth output)', () => {
  it('maps headings, paragraphs, nested lists and tables', () => {
    const html =
      '<h1>Travel Policy</h1><p>3.1 Claims must be filed within 30 days.</p>' +
      '<ul><li>Hotel bills<ul><li>Original receipts</li></ul></li><li>Taxi &amp; fuel</li></ul>' +
      '<table><tr><th>Grade</th><th>Class</th></tr><tr><td>G1–G4</td><td>Economy</td></tr></table>';
    expect(htmlToBlocks(html)).toEqual([
      { kind: 'heading', level: 1, text: 'Travel Policy' },
      { kind: 'para', text: '3.1 Claims must be filed within 30 days.' },
      { kind: 'para', text: 'Hotel bills', list: true },
      { kind: 'para', text: 'Original receipts', list: true },
      { kind: 'para', text: 'Taxi & fuel', list: true },
      { kind: 'para', text: 'Grade | Class\nG1–G4 | Economy', list: true },
    ]);
  });
});
