import { PassthroughReranker, RerankerNotReadyError, TransformersReranker } from './rerankers';

describe('TransformersReranker', () => {
  it('fails fast while the model is still loading, instead of blocking the request', async () => {
    const reranker = new TransformersReranker('test/model', 50);
    // Simulate a download that never finishes.
    (reranker as unknown as { load: () => Promise<never> }).load = () => new Promise<never>(() => undefined);
    const started = Date.now();
    await expect(reranker.rerank('q', ['doc'])).rejects.toBeInstanceOf(RerankerNotReadyError);
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it('returns no scores for no documents without loading anything', async () => {
    await expect(new TransformersReranker('test/model', 50).rerank('q', [])).resolves.toEqual([]);
  });
});

describe('PassthroughReranker', () => {
  it('keeps input order', async () => {
    await expect(new PassthroughReranker().rerank('q', ['a', 'b', 'c', 'd'])).resolves.toEqual([1, 0.75, 0.5, 0.25]);
  });
});
