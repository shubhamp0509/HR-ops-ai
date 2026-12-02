import type { PolicyVersionStatus } from '@hr/shared';

export const STEPS = ['Upload', 'Parse', 'Tags', 'Index', 'Test', 'Approve', 'Live'] as const;
export type Step = (typeof STEPS)[number];
export type StepState = 'done' | 'current' | 'todo' | 'error';

/** Which step a version is on. The owner acts on Tags, Test, Approve and Live; Parse and Index run in the background. */
export function currentStep(status: PolicyVersionStatus, testCount: number): Step | null {
  switch (status) {
    case 'draft':
      return 'Parse';
    case 'parsed':
      return 'Tags';
    case 'tagged':
      return 'Index';
    case 'testing':
      return testCount > 0 ? 'Approve' : 'Test';
    case 'approved':
      return 'Live';
    case 'live':
    case 'retired':
      return null;
  }
}

export function stepStates(status: PolicyVersionStatus, testCount: number, hasError: boolean): Record<Step, StepState> {
  const current = currentStep(status, testCount);
  const index = current ? STEPS.indexOf(current) : STEPS.length;
  return Object.fromEntries(
    STEPS.map((step, i) => [step, i < index ? 'done' : i === index ? (hasError ? 'error' : 'current') : 'todo']),
  ) as Record<Step, StepState>;
}
