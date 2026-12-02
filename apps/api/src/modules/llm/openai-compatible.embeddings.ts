import type OpenAI from 'openai';
import type { EmbeddingProvider } from './llm.types';

export class OpenAiCompatibleEmbeddings implements EmbeddingProvider {
  constructor(
    private readonly client: OpenAI,
    readonly modelId: string,
    readonly dimensions: number,
    private readonly batchSize = 32,
  ) {}

  async embed(texts: string[]): Promise<number[][]> {
    const vectors: number[][] = [];
    for (let i = 0; i < texts.length; i += this.batchSize) {
      const res = await this.client.embeddings.create({
        model: this.modelId,
        input: texts.slice(i, i + this.batchSize),
        encoding_format: 'float',
      });
      for (const item of [...res.data].sort((a, b) => a.index - b.index)) {
        if (item.embedding.length !== this.dimensions) {
          throw new Error(
            `Embedding model "${this.modelId}" returned ${item.embedding.length} dimensions, expected ${this.dimensions}. ` +
              'Check EMBEDDING_DIM and the vector column size.',
          );
        }
        vectors.push(item.embedding);
      }
    }
    return vectors;
  }

  async ping(): Promise<boolean> {
    try {
      await this.embed(['ping']);
      return true;
    } catch {
      return false;
    }
  }
}
