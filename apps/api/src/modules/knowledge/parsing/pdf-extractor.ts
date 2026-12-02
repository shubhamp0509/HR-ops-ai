import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { DocumentParseError } from './blocks';
import type { PdfPage } from './pdf-layout';

export type PdfExtractOptions = {
  ocrEnabled: boolean;
  ocrCachePath: string;
  timeoutMs: number;
  /** Render scale for OCR. 2.5 ≈ 180 DPI: readable for Tesseract without huge images. */
  ocrScale?: number;
  ocrMaxPages?: number;
  maxMemoryMb?: number;
};

export type PdfExtractResult = {
  pageCount: number;
  pages: PdfPage[];
  /** Pages with no usable text layer. */
  scannedPages: number[];
  /** Scanned pages that were read with OCR (may be fewer than scannedPages if OCR is off or capped). */
  ocrPages: number[];
};

type WorkerReply = { ok: true; result: PdfExtractResult } | { ok: false; name: string; error: string };

/**
 * Runs pdfjs (and Tesseract for scanned pages) in a worker thread: pdfjs is ESM-only, and a
 * separate thread with memory and time limits keeps a hostile or huge PDF from taking down the process.
 */
export function extractPdf(buffer: Buffer, options: PdfExtractOptions): Promise<PdfExtractResult> {
  const data = new Uint8Array(buffer.byteLength);
  data.set(buffer);

  return new Promise((resolve, reject) => {
    const worker = new Worker(join(__dirname, 'pdf-extract.worker.mjs'), {
      workerData: {
        data,
        ocr: {
          enabled: options.ocrEnabled,
          cachePath: options.ocrCachePath,
          scale: options.ocrScale ?? 2.5,
          maxPages: options.ocrMaxPages ?? 50,
        },
      },
      transferList: [data.buffer],
      resourceLimits: { maxOldGenerationSizeMb: options.maxMemoryMb ?? 768 },
    });

    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
      void worker.terminate();
    };

    const timer = setTimeout(
      () => finish(() => reject(new DocumentParseError('Reading the PDF took too long. Try a smaller file.'))),
      options.timeoutMs,
    );

    worker.once('message', (reply: WorkerReply) =>
      finish(() => (reply.ok ? resolve(reply.result) : reject(new DocumentParseError(friendlyPdfError(reply.name, reply.error))))),
    );
    worker.once('error', (err) => finish(() => reject(new DocumentParseError(friendlyPdfError(err.name, err.message)))));
    worker.once('exit', (code) =>
      finish(() => reject(new DocumentParseError(`The PDF reader stopped unexpectedly (exit code ${code}).`))),
    );
  });
}

function friendlyPdfError(name: string, message: string): string {
  if (name === 'PasswordException' || /password/i.test(message)) {
    return 'This PDF is password-protected. Upload an unprotected copy.';
  }
  if (name === 'InvalidPDFException' || /invalid pdf/i.test(message)) return 'This file is not a valid PDF.';
  if (/ERR_WORKER_OUT_OF_MEMORY|heap/i.test(name + message)) return 'This PDF is too large to read.';
  return `The PDF could not be read (${message}).`;
}
