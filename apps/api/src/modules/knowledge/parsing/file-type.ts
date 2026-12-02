import { extname } from 'node:path';
import { DocumentParseError } from './blocks';

export type SourceType = 'pdf' | 'docx' | 'markdown' | 'text';

export const SOURCE_MIME: Record<SourceType, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  markdown: 'text/markdown',
  text: 'text/plain',
};

export const SOURCE_EXTENSION: Record<SourceType, string> = { pdf: 'pdf', docx: 'docx', markdown: 'md', text: 'txt' };

const SUPPORTED = 'Upload a PDF, Word (.docx), Markdown (.md) or plain-text (.txt) file.';

/**
 * Decides the type from the file's bytes, not the client's MIME type. The extension is only
 * used where content can't tell (Markdown vs plain text, .docx vs other zip formats).
 */
export function detectSourceType(buffer: Buffer, fileName: string): SourceType {
  if (buffer.length === 0) throw new DocumentParseError('The file is empty.');
  const ext = extname(fileName).toLowerCase();

  if (buffer.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';

  if (buffer.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) {
    if (ext === '.docx') return 'docx';
    throw new DocumentParseError(`This looks like a ${ext || 'zip'} file. ${SUPPORTED}`);
  }

  if (ext === '.doc') throw new DocumentParseError('Old .doc files are not supported. Save it as .docx and upload again.');

  if (ext === '.md' || ext === '.markdown' || ext === '.txt') {
    decodeUtf8(buffer); // throws if this isn't really text
    return ext === '.txt' ? 'text' : 'markdown';
  }

  throw new DocumentParseError(SUPPORTED);
}

export function decodeUtf8(buffer: Buffer): string {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    throw new DocumentParseError('The file is not valid UTF-8 text.');
  }
  if (text.includes('\u0000')) throw new DocumentParseError('The file contains binary data, not text.');
  return text.replace(/^﻿/, '');
}
