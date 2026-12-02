import { describe, expect, it } from 'vitest';
import { classifyDraftEdit, draftEditRatio } from './escalation';

describe('draftEditRatio', () => {
  it('is 0 for a reply sent as drafted, ignoring whitespace', () => {
    expect(draftEditRatio('You can carry forward 45 days [C1].', '  You can carry forward\n45 days [C1]. ')).toBe(0);
  });

  it('counts changed words against the longer text', () => {
    // One word of ten replaced.
    expect(draftEditRatio('a b c d e f g h i j', 'a b c d e f g h i k')).toBe(0.1);
    // Two words added to eight.
    expect(draftEditRatio('a b c d e f g h', 'a b c d e f g h i j')).toBe(0.2);
  });

  it('is 1 when nothing of the draft survives', () => {
    expect(draftEditRatio('one two three', 'four five six')).toBe(1);
    expect(draftEditRatio('one two three', '')).toBe(1);
  });

  it('is 0 when both are empty', () => {
    expect(draftEditRatio('', '  ')).toBe(0);
  });
});

describe('classifyDraftEdit', () => {
  it('buckets ratios for the draft-acceptance metric', () => {
    expect(classifyDraftEdit(0)).toBe('unchanged');
    expect(classifyDraftEdit(0.05)).toBe('light');
    expect(classifyDraftEdit(0.3)).toBe('light');
    expect(classifyDraftEdit(0.31)).toBe('rewritten');
  });
});
