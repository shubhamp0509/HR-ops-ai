import { screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Route, Routes } from 'react-router-dom';
import type { VersionDetail } from '@hr/shared';
import { renderWithAuth, userWithRole } from '@/test/render';
import { VersionPage } from './VersionPage';

const testing: VersionDetail = {
  id: '11111111-1111-4111-8111-111111111111',
  policyId: 'p1',
  versionLabel: '2026.1',
  status: 'testing',
  effectiveFrom: '2026-04-01',
  effectiveTo: null,
  appliesTo: { states: ['MH'], grades: [], employmentTypes: [], minTenureMonths: null },
  sourceFileName: 'leave.md',
  createdAt: '2026-12-01T10:00:00Z',
  createdBy: { id: 'u1', name: 'Vikram Rao' },
  approvedBy: null,
  approvedAt: null,
  ingestionError: null,
  processing: false,
  policy: { id: 'p1', name: 'Leave Policy', topic: 'leave', kind: 'document' },
  tagSuggestion: null,
  parseStats: { sourceType: 'markdown', pageCount: null, clauseCount: 1, characters: 100, ocrPages: [], warnings: [] },
  clauseCount: 1,
  tests: [],
  canManage: true,
};

function mockApi(version: VersionDetail) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const body = url.endsWith('/clauses')
        ? [{ id: 'c1', clauseNo: '4.3', headingPath: 'Leave Policy > 4. Earned leave', text: 'Carry forward up to 45 days.', ordinal: 1, kind: 'policy', page: null }]
        : version;
      return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }),
  );
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderWithAuth(
    <QueryClientProvider client={client}>
      <Routes>
        <Route path="/policies/:policyId/versions/:versionId" element={<VersionPage />} />
      </Routes>
    </QueryClientProvider>,
    userWithRole('policy_owner'),
    `/policies/p1/versions/${testing.id}`,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('VersionPage', () => {
  it('keeps Approve disabled until a test question has been run', async () => {
    mockApi(testing);
    renderPage();
    expect(await screen.findByRole('button', { name: 'Approve this version' })).toBeDisabled();
    expect(screen.getByText('Run a test question first.')).toBeInTheDocument();
    expect(await screen.findByText('Carry forward up to 45 days.')).toBeInTheDocument();
  });

  it('enables Approve once a test exists', async () => {
    mockApi({
      ...testing,
      tests: [{ id: 't1', question: 'Carry forward?', createdAt: '2026-12-01T10:05:00Z', createdBy: { id: 'u1', name: 'Vikram Rao' }, results: [], warnings: [] }],
    });
    renderPage();
    expect(await screen.findByRole('button', { name: 'Approve this version' })).toBeEnabled();
    expect(screen.getByText('“Carry forward?”')).toBeInTheDocument();
  });
});
