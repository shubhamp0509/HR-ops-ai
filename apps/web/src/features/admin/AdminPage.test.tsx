import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AdminSettingsView } from '@hr/shared';
import { renderWithAuth, userWithRole } from '@/test/render';
import { AdminPage } from './AdminPage';

const VIEW: AdminSettingsView = {
  settings: { assistantEnabled: true, disabledTopics: ['payroll'], confidenceThreshold: 0.5, sensitivityThreshold: 0.5, pilotMode: true },
  updatedAt: '2026-12-02T09:00:00Z',
  updatedBy: 'Meera Iyer',
  models: { llm: 'qwen3:4b-instruct', embedding: 'bge-m3', reranker: 'Xenova/bge-reranker-base' },
  prompts: ['understand@2', 'answer@1'],
};

function setup() {
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    const patch = init?.method === 'PATCH' ? JSON.parse(String(init.body)) : {};
    const view = { ...VIEW, settings: { ...VIEW.settings, ...patch } };
    return new Response(JSON.stringify(view), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fetchMock);
  renderWithAuth(<AdminPage />, userWithRole('hr_admin'));
  return fetchMock;
}

const patches = (fetchMock: ReturnType<typeof setup>) =>
  fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH').map(([, init]) => JSON.parse(String(init?.body)));

describe('AdminPage', () => {
  it('shows each topic as answered or sent to HR, and switches one off at once', async () => {
    const fetchMock = setup();
    const leave = await screen.findByRole('switch', { name: 'Leave' });
    expect(leave).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('switch', { name: 'Payroll' })).toHaveAttribute('aria-checked', 'false');

    fireEvent.click(leave);
    await waitFor(() => expect(patches(fetchMock)).toEqual([{ disabledTopics: ['leave', 'payroll'] }]));
  });

  it('asks for a second click before switching the whole assistant off', async () => {
    const fetchMock = setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Switch off the assistant' }));
    expect(patches(fetchMock)).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Click again to switch off' }));
    await waitFor(() => expect(patches(fetchMock)).toEqual([{ assistantEnabled: false }]));
  });

  it('saves thresholds only when they are valid and changed', async () => {
    const fetchMock = setup();
    const save = await screen.findByRole('button', { name: 'Save thresholds' });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Sensitive-message cut-off'), { target: { value: '1.5' } });
    expect(save).toBeDisabled();
    expect(screen.getByText('Use numbers from 0 to 1.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Sensitive-message cut-off'), { target: { value: '0.4' } });
    fireEvent.click(save);
    await waitFor(() => expect(patches(fetchMock)).toEqual([{ confidenceThreshold: 0.5, sensitivityThreshold: 0.4 }]));
  });
});
