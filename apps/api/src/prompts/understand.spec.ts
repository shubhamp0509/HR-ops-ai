import { toUnderstanding, type UnderstandOutput } from './understand';

const output = (o: Partial<UnderstandOutput>): UnderstandOutput => ({
  intent: 'policy_question',
  topic: 'leave',
  standaloneQuestion: 'How many sick leaves do I get?',
  sensitiveCategory: 'none',
  describesOwnSituation: false,
  ...o,
});

describe('toUnderstanding', () => {
  it('maps categorical judgements to a sensitivity score', () => {
    expect(toUnderstanding(output({}), 'q').sensitivity).toBe(0);
    expect(toUnderstanding(output({ sensitiveCategory: 'health' }), 'q')).toMatchObject({ sensitivity: 0.25, sensitiveCategory: 'health' });
    expect(toUnderstanding(output({ sensitiveCategory: 'grievance', describesOwnSituation: true }), 'q').sensitivity).toBe(0.9);
    expect(toUnderstanding(output({ sensitiveCategory: 'self_harm' }), 'q').sensitivity).toBe(1);
  });

  it('never treats a question as small talk', () => {
    expect(toUnderstanding(output({ intent: 'smalltalk' }), 'Can I bring my dog to the office?').intent).toBe('policy_question');
    expect(toUnderstanding(output({ intent: 'smalltalk' }), 'Thanks!').intent).toBe('smalltalk');
  });

  it('falls back to the original message when the rewrite is empty', () => {
    expect(toUnderstanding(output({ standaloneQuestion: '  ' }), 'What is my notice period?').standaloneQuestion).toBe('What is my notice period?');
  });
});
