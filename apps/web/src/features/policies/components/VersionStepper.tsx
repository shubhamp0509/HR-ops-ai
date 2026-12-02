import { AlertCircle, Check } from 'lucide-react';
import type { PolicyVersionStatus } from '@hr/shared';
import { cn } from '@/lib/utils';
import { STEPS, stepStates } from '../steps';

export function VersionStepper({ status, testCount, hasError }: { status: PolicyVersionStatus; testCount: number; hasError: boolean }) {
  const states = stepStates(status, testCount, hasError);
  return (
    <ol className="flex flex-wrap items-center gap-x-2 gap-y-2 text-sm" aria-label="Progress">
      {STEPS.map((step, i) => {
        const state = states[step];
        return (
          <li key={step} className="flex items-center gap-2" aria-current={state === 'current' ? 'step' : undefined}>
            <span
              className={cn(
                'grid size-6 place-items-center rounded-full border text-xs font-medium',
                state === 'done' && 'border-success bg-success text-white',
                state === 'current' && 'border-primary text-primary',
                state === 'error' && 'border-destructive bg-destructive text-white',
                state === 'todo' && 'text-muted-foreground',
              )}
            >
              {state === 'done' ? <Check className="size-3.5" /> : state === 'error' ? <AlertCircle className="size-3.5" /> : i + 1}
            </span>
            <span className={cn(state === 'todo' ? 'text-muted-foreground' : 'font-medium')}>{step}</span>
            {i < STEPS.length - 1 && <span className="hidden h-px w-6 bg-border sm:block" aria-hidden />}
          </li>
        );
      })}
    </ol>
  );
}
