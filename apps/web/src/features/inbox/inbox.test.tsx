import { fireEvent, screen, waitFor } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { EscalationDetail } from '@hr/shared';
import { renderWithAuth, userWithRole } from '@/test/render';
import { EscalationPage, staleTasks } from './EscalationPage';

const NOW = Date.parse('2026-12-02T10:00:00Z');

function makeCase(overrides: Partial<EscalationDetail> = {}): EscalationDetail {
  return {
    id: 'c0a8012e-0000-4000-8000-000000000001',
    conversationId: 'c0a8012e-0000-4000-8000-000000000002',
    employee: { id: 'c0a8012e-0000-4000-8000-000000000003', name: 'Asha Patil' },
    reason: 'handoff_requested',
    sensitiveCategory: null,
    priority: 'normal',
    status: 'open',
    summaryStatus: 'ready',
    summaryPreview: 'Asked how long a sabbatical can be.',
    assignee: null,
    createdAt: '2026-12-02T09:00:00Z',
    lastMessageAt: '2026-12-02T09:00:00Z',
    resolvedAt: null,
    awaitingReply: false,
    conversationTitle: 'How long a sabbatical can I take?',
    employeeEmail: 'asha.patil@example.com',
    profile: { employeeId: 'E1001', state: 'MH', city: 'Pune', grade: 'G3', employmentType: 'permanent', joinedOn: '2024-06-01', tenureMonths: 30 },
    summary: ['Asked how long a sabbatical can be.', 'Asked for a person.'],
    draft: {
      status: 'ready',
      text: 'Hello, you can take up to 90 days [C1].',
      citations: [
        {
          marker: 'C1',
          clauseId: 'c0a8012e-0000-4000-8000-000000000004',
          versionId: 'c0a8012e-0000-4000-8000-000000000005',
          policyName: 'Sabbatical Policy',
          versionLabel: 'mh',
          clauseNo: '1.1',
          heading: '1. Sabbatical leave',
        },
      ],
      warnings: ['Numbers not found in the cited excerpts: 90.'],
      generatedAt: '2026-12-02T09:01:00Z',
    },
    aiError: null,
    aiRequestedAt: '2026-12-02T09:00:00Z',
    messages: [],
    editRatio: null,
    resolvedBy: null,
    ...overrides,
  };
}

describe('staleTasks', () => {
  it('offers to start pending work that never started or has waited too long', () => {
    const pending = { summaryStatus: 'pending' as const, draft: { ...makeCase().draft, status: 'pending' as const } };
    expect(staleTasks(makeCase({ ...pending, aiRequestedAt: null }), NOW)).toEqual(['summary', 'draft']);
    expect(staleTasks(makeCase({ ...pending, aiRequestedAt: '2026-12-02T09:59:00Z' }), NOW)).toEqual([]);
    expect(staleTasks(makeCase({ ...pending, aiRequestedAt: '2026-12-02T09:50:00Z' }), NOW)).toEqual(['summary', 'draft']);
    expect(staleTasks(makeCase({ aiRequestedAt: null }), NOW)).toEqual([]);
  });
});

describe('EscalationPage', () => {
  const renderCase = (c: EscalationDetail) => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.method === 'POST' ? { ...c, status: 'resolved' } : c;
      return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderWithAuth(
      <Routes>
        <Route path="/inbox/:escalationId" element={<EscalationPage />} />
      </Routes>,
      userWithRole('hr_agent'),
      `/inbox/${c.id}`,
    );
    return fetchMock;
  };

  it('loads the AI draft into the editor, labelled, with its grounding warnings', async () => {
    renderCase(makeCase());
    expect(await screen.findByLabelText('Message')).toHaveValue('Hello, you can take up to 90 days [C1].');
    expect(screen.getByText('AI-drafted: review before sending')).toBeInTheDocument();
    expect(screen.getByText('Numbers not found in the cited excerpts: 90.')).toBeInTheDocument();
    expect(screen.getByText('Asked for a person.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Hello, you can take up to 90 days [C1]. Happy to help.' } });
    expect(screen.getByText('AI draft, edited')).toBeInTheDocument();
  });

  it('sends the edited reply and resolves the case', async () => {
    const fetchMock = renderCase(makeCase());
    fireEvent.change(await screen.findByLabelText('Message'), { target: { value: 'Hello, up to 90 days [C1].' } });
    fireEvent.click(screen.getByRole('button', { name: /send and resolve/i }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/escalations/c0a8012e-0000-4000-8000-000000000001/reply', expect.anything()));
    const call = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/reply'))!;
    expect(JSON.parse(String(call[1]?.body))).toEqual({ text: 'Hello, up to 90 days [C1].', resolve: true });
  });

  it('never offers an AI draft for self-harm cases', async () => {
    renderCase(makeCase({ sensitiveCategory: 'self_harm', priority: 'urgent', reason: 'handoff_sensitive', draft: { ...makeCase().draft, status: 'skipped', text: null, warnings: [] } }));
    expect(await screen.findByText(/No AI draft for self-harm cases/)).toBeInTheDocument();
    expect(screen.getByText('The employee may be at risk')).toBeInTheDocument();
    expect(screen.getByLabelText('Message')).toHaveValue('');
    expect(screen.queryByRole('button', { name: /new draft/i })).not.toBeInTheDocument();
  });
});
