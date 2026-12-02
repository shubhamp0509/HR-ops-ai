import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { join } from 'node:path';
import type { Env } from '../../../config/env';
import { resolveStorageRoot } from '../../../storage/storage.module';
import type { ParsedDocument } from './blocks';
import { docxToBlocks } from './docx';
import { decodeUtf8, type SourceType } from './file-type';
import { markdownToBlocks, plainTextToBlocks } from './markdown';
import { extractPdf } from './pdf-extractor';
import { pdfPagesToBlocks } from './pdf-layout';

@Injectable()
export class DocumentParser {
  constructor(private readonly config: ConfigService<Env, true>) {}

  async parse(buffer: Buffer, type: SourceType): Promise<ParsedDocument> {
    switch (type) {
      case 'markdown':
        return { blocks: markdownToBlocks(decodeUtf8(buffer)), pageCount: null, ocrPages: [], warnings: [] };
      case 'text':
        return { blocks: plainTextToBlocks(decodeUtf8(buffer)), pageCount: null, ocrPages: [], warnings: [] };
      case 'docx':
        return { blocks: await docxToBlocks(buffer), pageCount: null, ocrPages: [], warnings: [] };
      case 'pdf':
        return this.parsePdf(buffer);
    }
  }

  private async parsePdf(buffer: Buffer): Promise<ParsedDocument> {
    const result = await extractPdf(buffer, {
      ocrEnabled: this.config.get('OCR_ENABLED', { infer: true }),
      ocrCachePath: join(resolveStorageRoot(this.config.get('STORAGE_DIR', { infer: true })), '.cache', 'tesseract'),
      timeoutMs: this.config.get('PDF_PARSE_TIMEOUT_MS', { infer: true }),
    });

    const warnings: string[] = [];
    const skipped = result.scannedPages.filter((p) => !result.ocrPages.includes(p));
    if (skipped.length) {
      warnings.push(`Page${skipped.length > 1 ? 's' : ''} ${skipped.join(', ')} had no text layer and could not be read.`);
    }
    if (result.ocrPages.length) {
      warnings.push(
        `Page${result.ocrPages.length > 1 ? 's' : ''} ${result.ocrPages.join(', ')} were scanned images and were read with OCR. Check the clauses below for recognition errors.`,
      );
    }

    // OCR pages are placed where they occur; text-layer pages keep their positions.
    const pages = result.pages.map((p) =>
      result.ocrPages.includes(p.page) || p.kind === 'ocr' ? p : skipped.includes(p.page) ? { ...p, items: [] } : p,
    );
    return { blocks: pdfPagesToBlocks(pages), pageCount: result.pageCount, ocrPages: result.ocrPages, warnings };
  }
}
