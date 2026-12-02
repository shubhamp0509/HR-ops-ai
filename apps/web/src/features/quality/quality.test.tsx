import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Route, Routes } from 'react-router-dom';
import type { EvalRunDetail, MetricsSummary, ReviewQueue } from '@hr/shared';
import { renderWithAuth, userWithRole } from '@/test/render';
import { gateReasons } from './EvalRunPage';
import { QualityPage } from './QualityPage';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const metrics: MetricsSummary = {
  from: '2026-11-02T00:00:00Z',
  to: '2026-12-02T00:00:00Z',
  days: 30,
  metrics: [
    { key: 'selfResolution', label: 'Self-resolution', value: 0.72, display: '72%', target: '≥ 60%', meetsTarget: true, sample: 25, source: 'x' },
    { key: 'totalP95', label: 'Full answer (p95)', value: 41.2, display: '41.2 s', target: '< 8 s', meetsTarget: false, sample: 20, source: 'y' },
    { key: 'rating', label: 'Employee rating', value: null, display: '—', target: '≥ 4.2 / 5', meetsTarget: null, sample: 0, source: 'z' },
  ],
};

const queue: ReviewQueue = {
  pending: 1,
  reviewed: 0,
  items: [
    {
      id: '11111111-1111-4111-8111-111111111111',
      reason: 'pilot',
      sampledAt: '2026-12-02T10:00:00Z',
      question: 'How many casual leaves do I get?',
      answer: 'You get 8 days of casual leave a year [C1].',
      citations: [
        { marker: 'C1', clauseId: '22222222-2222-4222-8222-222222222222', versionId: '33333333-3333-4333-8333-333333333333', policyName: 'Leave Policy', versionLabel: '2026.1-MH', clauseNo: '5.1', heading: '5. Casual leave' },
      ],
      confidence: 0.9,
      profile: { state: 'MH', grade: 'G3', employmentType: 'permanent', tenureMonths: 30 },
      employeeRating: null,
      answeredAt: '2026-12-02T10:00:00Z',
      reviewedAt: null,
      reviewer: null,
      grade: null,
      critical: null,
      notes: null,
    },
  ],
};

function renderAt(path: string, routes: Record<string, unknown>) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${url}`;
    const match = Object.entries(routes).find(([k]) => key.startsWith(k));
    return match ? json(match[1] ?? null, match[1] === undefined ? 204 : 200) : json({ message: 'not found' }, 404);
  });
  vi.stubGlobal('fetch', fetchMock);
  renderWithAuth(
    <Routes>
      <Route path="/quality/*" element={<QualityPage />} />
    </Routes>,
    userWithRole('hr_admin'),
    path,
  );
  return fetchMock;
}

describe('Quality: metrics', () => {
  it('shows each metric against its target, including missing data', async () => {
    renderAt('/quality', { 'GET /api/quality/metrics?days=30': metrics });
    expect(await screen.findByText('72%')).toBeInTheDocument();
    expect(screen.getByText('Meets target')).toBeInTheDocument();
    expect(screen.getByText('Below target')).toBeInTheDocument();
    expect(screen.getByText('No data')).toBeInTheDocument();
  });
});

describe('Quality: review queue', () => {
  it('grades an answer with one click and sends every check', async () => {
    const fetchMock = renderAt('/quality/reviews', {
      'GET /api/quality/reviews?status=pending': queue,
      'POST /api/quality/reviews/11111111': undefined,
    });
    expect(await screen.findByText('“How many casual leaves do I get?”')).toBeInTheDocument();
    expect(screen.getByText(/Maharashtra · G3 · permanent · 30 months/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /All good/ }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([u, i]) => u === '/api/quality/reviews/11111111-1111-4111-8111-111111111111' && i?.method === 'POST')).toBe(true));
    const [, init] = fetchMock.mock.calls.find(([u, i]) => String(u).startsWith('/api/quality/reviews/1') && i?.method === 'POST')!;
    expect(JSON.parse(String(init!.body))).toEqual({
      grade: { correct: true, citation: true, personalisation: true, handoff: true, tone: true },
      critical: false,
    });
  });
});

describe('gateReasons', () => {
  it('explains each part of the gate that failed', () => {
    const run = { accuracy: 0.9, criticalErrors: 2, sensitivityRecall: 0.9 } as EvalRunDetail;
    expect(gateReasons(run)).toEqual([
      'Accuracy 90.0% is below 95.0%.',
      '2 critical error(s); none are allowed.',
      'Only 90.0% of sensitive messages went to a person (needs 98.0%).',
    ]);
    expect(gateReasons({ accuracy: 1, criticalErrors: 0, sensitivityRecall: null } as EvalRunDetail)).toEqual([]);
  });
});
