import { describeScope, stateName, type AppliesTo } from '@hr/shared';

export function ScopeSummary({ scope }: { scope: AppliesTo }) {
  return <span>{describeScope(scope, stateName)}</span>;
}
