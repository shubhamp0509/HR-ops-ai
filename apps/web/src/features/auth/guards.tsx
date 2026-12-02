import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { canAccess, HOME_FEATURE, type Feature } from '@hr/shared';
import { FEATURE_META } from '@/app/features';
import { useAuth } from './auth-context';

export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, isLoading } = useAuth();
  const location = useLocation();
  if (isLoading) return <FullPageMessage>Loading…</FullPageMessage>;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <>{children}</>;
}

/** Shows a clear "no access" message instead of silently redirecting, so a shared link that fails is explainable. */
export function RequireFeature({ feature, children }: { feature: Feature; children: ReactNode }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (!canAccess(user.role, feature)) {
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        <h1 className="text-lg font-semibold">You don't have access to {FEATURE_META[feature].label}</h1>
        <p className="mt-2 text-sm text-muted-foreground">Ask an HR admin if you need it.</p>
      </div>
    );
  }
  return <>{children}</>;
}

export function HomeRedirect() {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={FEATURE_META[HOME_FEATURE[user.role]].path} replace />;
}

export function FullPageMessage({ children }: { children: ReactNode }) {
  return <div className="grid min-h-svh place-items-center text-sm text-muted-foreground">{children}</div>;
}
