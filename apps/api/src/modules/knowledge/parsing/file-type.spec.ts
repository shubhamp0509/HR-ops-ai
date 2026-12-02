import { detectSourceType } from './file-type';

describe('detectSourceType', () => {
  const pdf = Buffer.from('%PDF-1.7\n...');
  const zip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0]);

  it('trusts content over the file name', () => {
    expect(detectSourceType(pdf, 'policy.docx')).toBe('pdf');
    expect(detectSourceType(zip, 'policy.docx')).toBe('docx');
    expect(detectSourceType(Buffer.from('# Leave'), 'leave.md')).toBe('markdown');
    expect(detectSourceType(Buffer.from('LEAVE'), 'leave.txt')).toBe('text');
  });

  it('rejects other zip formats, legacy .doc, binaries and unknown types with a helpful message', () => {
    expect(() => detectSourceType(zip, 'sheet.xlsx')).toThrow(/\.xlsx/);
    expect(() => detectSourceType(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]), 'old.doc')).toThrow(/\.docx/);
    expect(() => detectSourceType(Buffer.from([0x68, 0x00, 0x69]), 'note.txt')).toThrow(/binary/);
    expect(() => detectSourceType(Buffer.from([0xff, 0xfe, 0xfd]), 'note.md')).toThrow(/UTF-8/);
    expect(() => detectSourceType(Buffer.from('x'), 'image.png')).toThrow(/PDF, Word/);
    expect(() => detectSourceType(Buffer.alloc(0), 'empty.pdf')).toThrow(/empty/);
  });
});
