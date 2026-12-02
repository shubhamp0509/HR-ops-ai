// Runs in a worker thread (see pdf-extractor.ts). Plain ESM because pdfjs-dist ships ESM only,
// and a thread keeps untrusted PDFs away from the API process with memory and time limits.
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';

const require = createRequire(import.meta.url);

/** A page with less extractable text than this is treated as scanned and sent to OCR. */
const MIN_CHARS_PER_PAGE = 20;

/**
 * @param {{ data: Uint8Array, ocr: { enabled: boolean, cachePath: string, scale: number, maxPages: number } }} input
 */
async function extract({ data, ocr }) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const standardFontDataUrl = join(dirname(require.resolve('pdfjs-dist/package.json')), 'standard_fonts') + '/';

  const doc = await pdfjs.getDocument({
    data,
    standardFontDataUrl,
    isEvalSupported: false, // never evaluate code embedded in an uploaded PDF
    disableFontFace: true,
    verbosity: 0,
  }).promise;

  try {
    const pages = [];
    const scanned = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      const items = [];
      for (const item of content.items) {
        if (!('str' in item)) continue;
        const [, , c, d, x, y] = item.transform;
        items.push({ str: item.str, x, y, w: item.width, size: Math.hypot(c, d) || item.height });
      }
      const chars = items.reduce((sum, i) => sum + i.str.trim().length, 0);
      if (chars < MIN_CHARS_PER_PAGE) scanned.push(n);
      pages.push({ page: n, kind: 'text', items, height: page.getViewport({ scale: 1 }).height });
      page.cleanup();
    }

    const ocrPages = [];
    if (ocr.enabled && scanned.length > 0) {
      const { createCanvas } = require('@napi-rs/canvas');
      const { createWorker } = require('tesseract.js');
      const worker = await createWorker('eng', 1, { cachePath: ocr.cachePath, logger: () => {}, errorHandler: () => {} });
      try {
        for (const n of scanned.slice(0, ocr.maxPages)) {
          const page = await doc.getPage(n);
          const viewport = page.getViewport({ scale: ocr.scale });
          const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvasContext: ctx, viewport }).promise;
          const { data: result } = await worker.recognize(canvas.toBuffer('image/png'));
          pages[n - 1] = { page: n, kind: 'ocr', text: result.text, confidence: result.confidence };
          ocrPages.push(n);
          page.cleanup();
        }
      } finally {
        await worker.terminate();
      }
    }

    return { pageCount: doc.numPages, pages, scannedPages: scanned, ocrPages };
  } finally {
    await doc.destroy();
  }
}

extract(workerData).then(
  (result) => parentPort.postMessage({ ok: true, result }),
  (err) => parentPort.postMessage({ ok: false, name: err?.name ?? 'Error', error: err instanceof Error ? err.message : String(err) }),
);
