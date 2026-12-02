import { stripThinking, ThinkTagFilter } from './think-filter';

describe('stripThinking', () => {
  it('removes complete and unterminated reasoning blocks', () => {
    expect(stripThinking('<think>reasoning</think>\n\nAnswer.')).toBe('Answer.');
    expect(stripThinking('Answer.<think>cut off')).toBe('Answer.');
    expect(stripThinking('No tags here.')).toBe('No tags here.');
  });
});

describe('ThinkTagFilter', () => {
  const run = (chunks: string[]) => {
    const f = new ThinkTagFilter();
    return chunks.map((c) => f.push(c)).join('') + f.flush();
  };

  it('drops a reasoning block split across chunks', () => {
    expect(run(['<thi', 'nk>let me ', 'think</th', 'ink>\n\nYou get ', '18 days.'])).toBe('You get 18 days.');
  });

  it('passes plain text through unchanged', () => {
    expect(run(['You get ', '18 ', 'days <of> leave.'])).toBe('You get 18 days <of> leave.');
  });

  it('emits nothing for an unterminated block', () => {
    expect(run(['<think>still thinking'])).toBe('');
  });
});
