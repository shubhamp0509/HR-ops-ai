import { Navigate, Route, Routes } from 'react-router-dom';
import type { Feature } from '@hr/shared';
import { FEATURE_META } from '@/app/features';
import { AppShell } from '@/components/AppShell';
import { AdminPage } from '@/features/admin/AdminPage';
import { HomeRedirect, RequireAuth, RequireFeature } from '@/features/auth/guards';
import { LoginPage } from '@/features/auth/LoginPage';
import { ChatPage } from '@/features/chat/ChatPage';
import { CompliancePage } from '@/features/compliance/CompliancePage';
import { InboxPage } from '@/features/inbox/InboxPage';
import { PoliciesPage } from '@/features/policies/PoliciesPage';
import { PolicyViewerPage } from '@/features/policy-viewer/PolicyViewerPage';
import { QualityPage } from '@/features/quality/QualityPage';

const PAGES: Record<Feature, () => JSX.Element> = {
  chat: ChatPage,
  inbox: InboxPage,
  policies: PoliciesPage,
  compliance: CompliancePage,
  quality: QualityPage,
  admin: AdminPage,
};

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        element={
          <RequireAuth>
            <AppShell />
          </RequireAuth>
        }
      >
        <Route index element={<HomeRedirect />} />
        {(Object.keys(PAGES) as Feature[]).map((feature) => {
          const Page = PAGES[feature];
          return (
            <Route
              key={feature}
              path={`${FEATURE_META[feature].path}/*`}
              element={
                <RequireFeature feature={feature}>
                  <Page />
                </RequireFeature>
              }
            />
          );
        })}
        {/* Policy text for everyone signed in: answer citations link here. */}
        <Route path="/policy/:versionId" element={<PolicyViewerPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
