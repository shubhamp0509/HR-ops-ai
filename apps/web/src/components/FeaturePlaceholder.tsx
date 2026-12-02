import type { ReactNode } from 'react';
import type { Feature } from '@hr/shared';
import { FEATURE_META } from '@/app/features';
import { Card, CardDescription, CardHeader, CardTitle } from './ui/card';

/** Holds a screen's place until its milestone lands. */
export function FeaturePlaceholder({ feature, children }: { feature: Feature; children?: ReactNode }) {
  const meta = FEATURE_META[feature];
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">{meta.label}</h1>
      {children}
      <Card>
        <CardHeader>
          <CardTitle>Arrives in milestone {meta.milestone}</CardTitle>
          <CardDescription>{meta.description}</CardDescription>
        </CardHeader>
      </Card>
    </div>
  );
}
