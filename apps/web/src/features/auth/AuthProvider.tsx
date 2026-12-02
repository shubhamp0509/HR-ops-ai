import { useCallback, useMemo, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { MeResponse } from '@hr/shared';
import { api, ApiError } from '@/lib/api';
import { AuthContext, type AuthState } from './auth-context';

const ME_KEY = ['auth', 'me'] as const;

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();

  const me = useQuery({
    queryKey: ME_KEY,
    queryFn: async (): Promise<MeResponse | null> => {
      try {
        return await api<MeResponse>('/auth/me');
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return null;
        throw err;
      }
    },
    staleTime: 5 * 60_000,
    retry: false,
  });

  const login = useCallback(
    async (email: string, password: string) => {
      const result = await api<MeResponse>('/auth/login', { method: 'POST', json: { email, password } });
      queryClient.setQueryData(ME_KEY, result);
    },
    [queryClient],
  );

  const logout = useCallback(async () => {
    await api<void>('/auth/logout', { method: 'POST' });
    // Update the signed-in user first so mounted observers see it. (clear() would detach them
    // and leave the old user on screen.) Then drop everything else cached for that user.
    queryClient.setQueryData(ME_KEY, null);
    queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== ME_KEY[0] });
  }, [queryClient]);

  const value = useMemo<AuthState>(
    () => ({
      user: me.data?.user ?? null,
      profile: me.data?.profile ?? null,
      isLoading: me.isPending,
      login,
      logout,
    }),
    [me.data, me.isPending, login, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
