import type { EmbeddingProvider, LlmProvider } from '../../src/modules/llm/llm.types';

const STOP = new Set(['the', 'a', 'an', 'of', 'to', 'in', 'for', 'and', 'or', 'is', 'are', 'do', 'i', 'my', 'can', 'how', 'what', 'many', 'get', 'be', 'at', 'on', 'it']);

/**
 * Deterministic bag-of-words embeddings: texts that share words point the same way.
 * Good enough to exercise the vector path end to end without a model server.
 */
export class FakeEmbeddings implements EmbeddingProvider {
  readonly modelId = 'fake-embeddings';
  readonly dimensions = 1024;

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((t) => this.vector(t));
  }

  async ping(): Promise<boolean> {
    return true;
  }

  private vector(text: string): number[] {
    const v = new Array<number>(this.dimensions).fill(0);
    for (const raw of text.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
      const word = raw.replace(/s$/, '');
      if (STOP.has(word)) continue;
      let h = 2166136261;
      for (const ch of word) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
      v[(h >>> 0) % this.dimensions]! += 1;
    }
    const norm = Math.hypot(...v);
    if (norm === 0) v[0] = 1; // no content words: any fixed unit vector will do
    return v.map((x) => x / (norm || 1));
  }
}

/** An LLM that is always down, so features must fall back gracefully. */
export const offlineLlm: LlmProvider = {
  modelId: 'offline',
  complete: async () => {
    throw new Error('LLM offline');
  },
  // eslint-disable-next-line require-yield
  stream: async function* () {
    throw new Error('LLM offline');
  },
  json: async () => {
    throw new Error('LLM offline');
  },
  ping: async () => false,
};

const CONTENT_WORD = /[a-z0-9]+/g;
const words = (text: string) =>
  new Set((text.toLowerCase().match(CONTENT_WORD) ?? []).map((w) => w.replace(/s$/, '')).filter((w) => !STOP.has(w) && w.length > 2));

/** Scores a document by the share of the query's content words it contains: a crude but honest relevance. */
export class OverlapReranker {
  readonly modelId = 'overlap-reranker';

  async rerank(query: string, documents: string[]): Promise<number[]> {
    const q = words(query);
    return documents.map((d) => {
      if (q.size === 0) return 0;
      const doc = words(d);
      return [...q].filter((w) => doc.has(w)).length / q.size;
    });
  }
}
