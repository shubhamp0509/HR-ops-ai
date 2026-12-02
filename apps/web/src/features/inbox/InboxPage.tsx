import { Route, Routes } from 'react-router-dom';
import { EscalationPage } from './EscalationPage';
import { InboxListPage } from './InboxListPage';

export function InboxPage() {
  return (
    <Routes>
      <Route index element={<InboxListPage />} />
      <Route path=":escalationId" element={<EscalationPage />} />
    </Routes>
  );
}
