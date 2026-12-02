/**
 * Reasoning models (e.g. Qwen3) may wrap hidden reasoning in <think>...</think>.
 * Employees must only ever see the final answer, so strip it from every output.
 */
const OPEN = '<think>';
const CLOSE = '</think>';

export function stripThinking(text: string): string {
  return text
    .replace(/<think>[\s\S]*?<\/think>/g, '')
    .replace(/<think>[\s\S]*$/, '') // unterminated block (output was cut off)
    .trim();
}

/** Streaming version: tags may be split across chunks. */
export class ThinkTagFilter {
  private buffer = '';
  private inThink = false;
  private emittedAny = false;

  push(chunk: string): string {
    this.buffer += chunk;
    let out = '';
    for (;;) {
      if (this.inThink) {
        const end = this.buffer.indexOf(CLOSE);
        if (end === -1) {
          // Discard reasoning, but keep a tail that might be the start of </think>.
          this.buffer = this.buffer.slice(-(CLOSE.length - 1));
          break;
        }
        this.buffer = this.buffer.slice(end + CLOSE.length);
        this.inThink = false;
      } else {
        const start = this.buffer.indexOf(OPEN);
        if (start === -1) {
          const keep = partialSuffixLength(this.buffer, OPEN);
          out += this.buffer.slice(0, this.buffer.length - keep);
          this.buffer = this.buffer.slice(this.buffer.length - keep);
          break;
        }
        out += this.buffer.slice(0, start);
        this.buffer = this.buffer.slice(start + OPEN.length);
        this.inThink = true;
      }
    }
    return this.trimLeading(out);
  }

  flush(): string {
    const rest = this.inThink ? '' : this.buffer;
    this.buffer = '';
    return this.trimLeading(rest);
  }

  private trimLeading(text: string): string {
    if (this.emittedAny) return text;
    const trimmed = text.trimStart();
    if (trimmed) this.emittedAny = true;
    return trimmed;
  }
}

function partialSuffixLength(s: string, tag: string): number {
  for (let k = Math.min(tag.length - 1, s.length); k > 0; k--) {
    if (tag.startsWith(s.slice(-k))) return k;
  }
  return 0;
}
