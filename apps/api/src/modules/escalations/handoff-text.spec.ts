import type { Citation } from '@hr/shared';
import type { Source } from '../chat/answer-checks';
import { buildTranscript, citationsUsed, draftQuery, draftWarnings, handoffReasonText, summaryLines, tidyDraft, withStableMarkers } from './handoff-text';

const citation = (marker: string, clauseId: string): Citation => ({
  marker,
  clauseId,
  versionId: '00000000-0000-4000-8000-000000000001',
  policyName: 'Leave Policy',
  versionLabel: '1',
  clauseNo: '4.3',
  heading: '4.3 Carry forward',
});

const source = (marker: string, clauseId: string, text: string): Source => ({
  marker,
  policyName: 'Leave Policy',
  versionLabel: '1',
  heading: '4.3 Carry forward',
  text,
  citation: citation(marker, clauseId),
});

describe('handoffReasonText', () => {
  it('describes the reason and the sensitive topic', () => {
    expect(handoffReasonText('handoff_sensitive', 'posh')).toBe('the message was flagged as sensitive (sexual harassment (POSH))');
    expect(handoffReasonText('handoff_requested', null)).toBe('the employee asked to talk to a person');
  });
});

describe('buildTranscript', () => {
  it('labels speakers, drops system notes and old citation markers, and redacts HR replies', () => {
    const lines = buildTranscript([
      { role: 'employee', content: 'How much leave do I have?', standaloneQuestion: null },
      { role: 'assistant', content: 'You get 21 days [C1].', standaloneQuestion: 'How much earned leave do I get?' },
      { role: 'system', content: 'The HR team has this conversation.', standaloneQuestion: null },
      { role: 'hr', content: 'Call me on 9876543210.', standaloneQuestion: null },
    ]);
    expect(lines.map((l) => l.speaker)).toEqual(['Employee', 'Assistant', 'HR']);
    expect(lines[1]!.text).toBe('You get 21 days.');
    expect(lines[2]!.text).not.toContain('9876543210');
  });
});

describe('draftQuery', () => {
  it("uses the assistant's last rewritten question plus what the employee added after it", () => {
    expect(
      draftQuery([
        { role: 'employee', content: 'leave carry forward?', standaloneQuestion: null },
        { role: 'assistant', content: '…', standaloneQuestion: 'How many days of earned leave can I carry forward?' },
        { role: 'employee', content: 'I have 50 days now.', standaloneQuestion: null },
      ]),
    ).toBe('How many days of earned leave can I carry forward? I have 50 days now.');
  });

  it("falls back to the employee's own messages", () => {
    expect(
      draftQuery([
        { role: 'employee', content: 'My manager shouts at me', standaloneQuestion: null },
        { role: 'assistant', content: 'Passed to HR.', standaloneQuestion: null },
      ]),
    ).toBe('My manager shouts at me');
  });
});

describe('draftWarnings', () => {
  const sources = [source('C1', 'a', 'You can carry forward up to 45 days.')];

  it('passes a grounded draft', () => {
    expect(draftWarnings('Hello, you can carry forward up to 45 days [C1].', sources)).toEqual([]);
  });

  it('flags uncited drafts, unknown markers and numbers not in the cited clauses', () => {
    expect(draftWarnings('Hello, you can carry forward 50 days.', sources)).toEqual([
      'The draft cites no policy clause. Check any policy facts in it before sending.',
      'Numbers not found in the cited excerpts: 50.',
    ]);
    expect(draftWarnings('See [C3].', sources)).toEqual(['The draft cites excerpts it was not given: C3.']);
    expect(draftWarnings('HR will get back to you.', [])).toEqual([
      'No policy matched this case, so the draft should state no policy facts. Check before sending.',
    ]);
  });
});

describe('citationsUsed', () => {
  it('keeps only citations whose marker appears in the sent text', () => {
    const all = [citation('C1', 'a'), citation('C2', 'b')];
    expect(citationsUsed('As per [C2].', all).map((c) => c.marker)).toEqual(['C2']);
  });
});

describe('tidyDraft', () => {
  it('drops a closing sign-off and the name after it, and extra whitespace', () => {
    const draft = 'Hi,  \n\nYou can carry forward up to 45 days [C1].  \n\n\nBest regards,  \nHR Team';
    expect(tidyDraft(draft)).toBe('Hi,\n\nYou can carry forward up to 45 days [C1].');
    expect(tidyDraft('Hello, see [C1].\n\nThanks,\nPriya')).toBe('Hello, see [C1].');
  });

  it('keeps closing sentences that say something', () => {
    const draft = 'Hello, see [C1].\n\nThank you for reaching out about this.';
    expect(tidyDraft(draft)).toBe(draft);
  });
});

describe('summaryLines', () => {
  it('strips list markers but keeps a leading number, and keeps five lines', () => {
    expect(summaryLines(['- First', '2. Second', '45 days were requested.', ' ', 'Four', 'Five', 'Six'])).toEqual([
      'First',
      'Second',
      '45 days were requested.',
      'Four',
      'Five',
    ]);
  });
});

describe('withStableMarkers', () => {
  it('keeps a clause on its old marker and numbers new clauses after the last one', () => {
    const previous = [citation('C1', 'a'), citation('C2', 'b')];
    const fresh = [source('C1', 'b', 'B'), source('C2', 'c', 'C'), source('C3', 'a', 'A')];
    const { sources, citations } = withStableMarkers(fresh, previous);
    expect(sources.map((s) => [s.citation.clauseId, s.marker, s.citation.marker])).toEqual([
      ['b', 'C2', 'C2'],
      ['c', 'C3', 'C3'],
      ['a', 'C1', 'C1'],
    ]);
    expect(citations.map((c) => [c.marker, c.clauseId])).toEqual([
      ['C1', 'a'],
      ['C2', 'b'],
      ['C3', 'c'],
    ]);
  });
});
