import { Logger } from '@nestjs/common';
import type { Reranker } from './llm.types';

type LoadedModel = {
  tokenizer: (
    text: string[],
    options: { text_pair: string[]; padding: boolean; truncation: boolean; max_length: number },
  ) => unknown;
  model: (inputs: unknown) => Promise<{ logits: { sigmoid(): { tolist(): number[][] } } }>;
};

export class RerankerNotReadyError extends Error {
  constructor(modelId: string) {
    super(`Reranker model ${modelId} is still loading`);
    this.name = 'RerankerNotReadyError';
  }
}

/**
 * Cross-encoder reranker run in-process with ONNX (transformers.js). The model (about 280 MB)
 * downloads on first use and is cached. Requests wait at most `maxWaitMs` for it, then fail fast
 * so the caller can fall back to search order while loading carries on in the background.
 * In production this can move to a TEI server behind the same Reranker interface.
 */
export class TransformersReranker implements Reranker {
  private readonly logger = new Logger(TransformersReranker.name);
  private model?: LoadedModel;
  private loading?: Promise<LoadedModel>;

  constructor(
    readonly modelId: string,
    private readonly maxWaitMs = 5_000,
  ) {}

  /** Starts loading without waiting, so the first real request doesn't pay for the download. */
  warmUp(): void {
    this.load().catch(() => undefined);
  }

  async rerank(query: string, documents: string[]): Promise<number[]> {
    if (documents.length === 0) return [];
    const { tokenizer, model } = this.model ?? (await this.waitForModel());
    const inputs = tokenizer(new Array<string>(documents.length).fill(query), {
      text_pair: documents,
      padding: true,
      truncation: true,
      max_length: 512,
    });
    const { logits } = await model(inputs);
    return logits.sigmoid().tolist().map((row) => row[0] ?? 0);
  }

  private async waitForModel(): Promise<LoadedModel> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new RerankerNotReadyError(this.modelId)), this.maxWaitMs);
    });
    try {
      return await Promise.race([this.load(), timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  private load(): Promise<LoadedModel> {
    this.loading ??= (async () => {
      const started = Date.now();
      this.logger.log(`Loading reranker ${this.modelId} (downloads on first use)…`);
      const { AutoTokenizer, AutoModelForSequenceClassification } = await import('@huggingface/transformers');
      const tokenizer = await AutoTokenizer.from_pretrained(this.modelId);
      const model = await AutoModelForSequenceClassification.from_pretrained(this.modelId, { dtype: 'q8' });
      this.logger.log(`Loaded reranker ${this.modelId} in ${Date.now() - started} ms`);
      this.model = { tokenizer, model } as unknown as LoadedModel;
      return this.model;
    })().catch((err: unknown) => {
      this.logger.warn(`Reranker failed to load: ${(err as Error).message}`);
      this.loading = undefined; // try again on the next call
      throw err;
    });
    return this.loading;
  }
}

/**
 * Keeps the retrieval order and returns evenly spaced scores. For tests and machines that
 * can't load the ONNX model. Its scores are not real relevance, so confidence thresholds
 * are meaningless while it is active.
 */
export class PassthroughReranker implements Reranker {
  readonly modelId = 'passthrough';

  async rerank(_query: string, documents: string[]): Promise<number[]> {
    return documents.map((_, i) => 1 - i / documents.length);
  }
}
