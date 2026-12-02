/** Format-independent document structure produced by every parser and consumed by the chunker. */
export type Block =
  | { kind: 'heading'; level: number; text: string; page?: number }
  | {
      kind: 'para';
      text: string;
      page?: number;
      /** List item or table: never treated as the start of a numbered clause. */
      list?: boolean;
    };

export type ParsedDocument = {
  blocks: Block[];
  pageCount: number | null;
  ocrPages: number[];
  warnings: string[];
};

export class DocumentParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DocumentParseError';
  }
}

export function blocksToText(blocks: Block[]): string {
  return blocks.map((b) => b.text).join('\n\n');
}
