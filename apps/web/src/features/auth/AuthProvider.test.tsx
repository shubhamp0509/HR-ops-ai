import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MeResponse } from '@hr/shared';
import { App } from '@/App';
import { AuthProvider } from './AuthProvider';

const me: MeResponse = {
  user: { id: '6f1c1e2a-6d0e-4a8e-9a33-0d3b8f1a2b4c', email: 'asha.patil@example.com', name: 'Asha Patil', role: 'employee', employeeId: 'E1001' },
  profile: null,
};

afterEach(() => vi.unstubAllGlobals());

describe('AuthProvider (real query cache)', () => {
  it('signs out and lands on the login page', async () => {
    let signedIn = true;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === '/api/auth/logout' && init?.method === 'POST') {
          signedIn = false;
          return new Response(null, { status: 204 });
        }
        if (url === '/api/auth/me') {
          return signedIn
            ? new Response(JSON.stringify(me), { status: 200 })
            : new Response(JSON.stringify({ message: 'Unauthorized' }), { status: 401 });
        }
        return new Response('{}', { status: 404 });
      }),
    );

    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/chat']}>
          <AuthProvider>
            <App />
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Asha Patil')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.queryByText('Asha Patil')).not.toBeInTheDocument();
  });
});
