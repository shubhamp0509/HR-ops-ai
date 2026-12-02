import { describe, expect, it } from 'vitest';
import type { ChatStreamEvent } from '@hr/shared';
import { splitMarkers } from './AnswerText';
import { createSseParser } from './stream';

describe('splitMarkers', () => {
  it('separates text from citation markers, absorbing the space before a marker', () => {
    expect(splitMarkers('You can carry forward 45 days [C1]. Extra leave lapses [C1][C2].')).toEqual([
      { kind: 'text', value: 'You can carry forward 45 days' },
      { kind: 'marker', marker: 'C1' },
      { kind: 'text', value: '. Extra leave lapses' },
      { kind: 'marker', marker: 'C1' },
      { kind: 'marker', marker: 'C2' },
      { kind: 'text', value: '.' },
    ]);
  });
});

describe('createSseParser', () => {
  it('handles events split across chunks and skips keep-alive comments', () => {
    const events: ChatStreamEvent[] = [];
    const parse = createSseParser((e) => events.push(e));
    parse('data: {"type":"status","sta');
    parse('ge":"searching"}\n\n: keep-alive\n\ndata: {"type":"token","text":"Hi"}\n');
    parse('\n');
    expect(events).toEqual([
      { type: 'status', stage: 'searching' },
      { type: 'token', text: 'Hi' },
    ]);
  });
});
