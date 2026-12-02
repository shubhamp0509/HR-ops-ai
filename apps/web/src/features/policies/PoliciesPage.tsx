import { Route, Routes } from 'react-router-dom';
import { FaqEditorPage } from './FaqEditorPage';
import { PolicyDetailPage } from './PolicyDetailPage';
import { PolicyListPage } from './PolicyListPage';
import { VersionPage } from './VersionPage';

export function PoliciesPage() {
  return (
    <Routes>
      <Route index element={<PolicyListPage />} />
      <Route path=":policyId" element={<PolicyDetailPage />} />
      <Route path=":policyId/faq" element={<FaqEditorPage />} />
      <Route path=":policyId/versions/:versionId" element={<VersionPage />} />
    </Routes>
  );
}
