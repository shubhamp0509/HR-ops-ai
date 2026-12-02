import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  ClauseView,
  ConfirmTagsRequest,
  CreatePolicyRequest,
  FaqPair,
  OwnerCandidate,
  PolicyDetail,
  PolicyDocument,
  PolicySummary,
  VersionDetail,
  VersionTest,
} from '@hr/shared';
import { api } from '@/lib/api';

export const keys = {
  list: ['policies'] as const,
  detail: (id: string) => ['policies', id] as const,
  owners: ['policies', 'owner-candidates'] as const,
  version: (id: string) => ['policy-versions', id] as const,
  clauses: (id: string) => ['policy-versions', id, 'clauses'] as const,
  document: (id: string) => ['policy-documents', id] as const,
};

/** Poll while a background parse or index job is running. */
const POLL_MS = 1500;

export function usePolicies() {
  return useQuery({
    queryKey: keys.list,
    queryFn: () => api<PolicySummary[]>('/policies'),
    refetchInterval: (q) => (q.state.data?.some((p) => p.latestVersion?.processing) ? POLL_MS : false),
  });
}

export function usePolicy(id: string) {
  return useQuery({
    queryKey: keys.detail(id),
    queryFn: () => api<PolicyDetail>(`/policies/${id}`),
    refetchInterval: (q) => (q.state.data?.versions.some((v) => v.processing) ? POLL_MS : false),
  });
}

export function useVersion(id: string) {
  return useQuery({
    queryKey: keys.version(id),
    queryFn: () => api<VersionDetail>(`/policy-versions/${id}`),
    refetchInterval: (q) => (q.state.data?.processing ? POLL_MS : false),
  });
}

export function useClauses(versionId: string, enabled: boolean) {
  return useQuery({
    queryKey: keys.clauses(versionId),
    queryFn: () => api<ClauseView[]>(`/policy-versions/${versionId}/clauses`),
    enabled,
  });
}

export function useOwnerCandidates(enabled: boolean) {
  return useQuery({ queryKey: keys.owners, queryFn: () => api<OwnerCandidate[]>('/policies/owner-candidates'), enabled });
}

export function usePolicyDocument(versionId: string) {
  return useQuery({ queryKey: keys.document(versionId), queryFn: () => api<PolicyDocument>(`/policy-documents/${versionId}`), retry: false });
}

export function useCreatePolicy() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreatePolicyRequest) => api<PolicyDetail>('/policies', { method: 'POST', json: body }),
    onSuccess: (policy) => {
      qc.setQueryData(keys.detail(policy.id), policy);
      void qc.invalidateQueries({ queryKey: keys.list, exact: true });
    },
  });
}

export function useUpdateOwner(policyId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ownerUserId: string) => api<PolicyDetail>(`/policies/${policyId}`, { method: 'PATCH', json: { ownerUserId } }),
    onSuccess: (policy) => {
      qc.setQueryData(keys.detail(policyId), policy);
      void qc.invalidateQueries({ queryKey: keys.list, exact: true });
    },
  });
}

/** Writes a fresh version into the cache and refreshes the lists that show it. */
function useVersionWrite() {
  const qc = useQueryClient();
  return (version: VersionDetail) => {
    qc.setQueryData(keys.version(version.id), version);
    void qc.invalidateQueries({ queryKey: keys.detail(version.policyId) });
    void qc.invalidateQueries({ queryKey: keys.list, exact: true });
  };
}

export function useUploadVersion(policyId: string) {
  const write = useVersionWrite();
  return useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append('file', file);
      return api<VersionDetail>(`/policies/${policyId}/versions`, { method: 'POST', form });
    },
    onSuccess: write,
  });
}

export function useCreateFaqVersion(policyId: string) {
  const write = useVersionWrite();
  return useMutation({
    mutationFn: (pairs: FaqPair[]) => api<VersionDetail>(`/policies/${policyId}/faq-versions`, { method: 'POST', json: { pairs } }),
    onSuccess: write,
  });
}

export function useConfirmTags(versionId: string) {
  const write = useVersionWrite();
  return useMutation({
    mutationFn: (body: ConfirmTagsRequest) => api<VersionDetail>(`/policy-versions/${versionId}/tags`, { method: 'PUT', json: body }),
    onSuccess: write,
  });
}

export function useRunTest(versionId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (question: string) => api<VersionTest>(`/policy-versions/${versionId}/tests`, { method: 'POST', json: { question } }),
    onSuccess: (test) =>
      qc.setQueryData<VersionDetail>(keys.version(versionId), (v) => (v ? { ...v, tests: [test, ...v.tests] } : v)),
  });
}

export type VersionAction = 'approve' | 'publish' | 'retire' | 'retry';

export function useVersionAction(versionId: string) {
  const write = useVersionWrite();
  return useMutation({
    mutationFn: (action: VersionAction) => api<VersionDetail>(`/policy-versions/${versionId}/${action}`, { method: 'POST' }),
    onSuccess: write,
  });
}

export function useDiscardVersion(versionId: string, policyId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>(`/policy-versions/${versionId}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.removeQueries({ queryKey: keys.version(versionId) });
      void qc.invalidateQueries({ queryKey: keys.detail(policyId) });
      void qc.invalidateQueries({ queryKey: keys.list, exact: true });
    },
  });
}
