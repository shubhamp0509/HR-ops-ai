import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AdminSettingsView, UpdateAdminSettingsRequest } from '@hr/shared';
import { api } from '@/lib/api';

export const adminKeys = { settings: ['admin', 'settings'] as const };

export function useAdminSettings() {
  return useQuery({ queryKey: adminKeys.settings, queryFn: () => api<AdminSettingsView>('/admin/settings') });
}

export function useUpdateSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: UpdateAdminSettingsRequest) => api<AdminSettingsView>('/admin/settings', { method: 'PATCH', json: patch }),
    onSuccess: (view) => qc.setQueryData(adminKeys.settings, view),
  });
}
