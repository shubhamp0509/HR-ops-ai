import { describe, expect, it } from 'vitest';
import { currentStep, stepStates } from './steps';

describe('version steps', () => {
  it('moves from Test to Approve once a test has run', () => {
    expect(currentStep('testing', 0)).toBe('Test');
    expect(currentStep('testing', 2)).toBe('Approve');
  });

  it('marks everything done for live and retired versions', () => {
    expect(Object.values(stepStates('live', 1, false)).every((s) => s === 'done')).toBe(true);
    expect(currentStep('retired', 1)).toBeNull();
  });

  it('flags the current step when a background job failed', () => {
    expect(stepStates('draft', 0, true)).toMatchObject({ Upload: 'done', Parse: 'error', Tags: 'todo' });
  });
});
