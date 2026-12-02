import type { ReactElement } from 'react';
import { render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { AuthUser, Role } from '@hr/shared';
import { AuthContext, type AuthState } from '@/features/auth/auth-context';

export function userWithRole(role: Role): AuthUser {
  return {
    id: '6f1c1e2a-6d0e-4a8e-9a33-0d3b8f1a2b4c',
    email: 'test.user@example.com',
    name: 'Test User',
    role,
    employeeId: 'E9999',
  };
}

export function renderWithAuth(ui: ReactElement, user: AuthUser | null, path = '/') {
  const auth: AuthState = { user, profile: null, isLoading: false, login: async () => {}, logout: async () => {} };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={auth}>
        <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
}
