import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { EscalationDetail, HandoffTask, InboxList, InboxView, SendReplyRequest } from '@hr/shared';
import { api } from '@/lib/api';

export const inboxKeys = {
  all: ['inbox'] as const,
  list: (view: InboxView) => ['inbox', 'list', view] as const,
  detail: (id: string) => ['inbox', 'case', id] as const,
};

/** New cases arrive while the agent is looking at the queue. */
const LIST_POLL_MS = 15_000;
/** Summaries and drafts are written in the background; the employee may also add messages. */
const AI_POLL_MS = 3_000;
const CASE_POLL_MS = 10_000;

export function useInbox(view: InboxView) {
  return useQuery({
    queryKey: inboxKeys.list(view),
    queryFn: () => api<InboxList>(`/escalations?view=${view}`),
    refetchInterval: LIST_POLL_MS,
  });
}

export function aiWorking(c: Pick<EscalationDetail, 'status' | 'summaryStatus' | 'draft'>): boolean {
  return c.status !== 'resolved' && (c.summaryStatus === 'pending' || c.draft.status === 'pending');
}

export function useEscalation(id: string) {
  return useQuery({
    queryKey: inboxKeys.detail(id),
    queryFn: () => api<EscalationDetail>(`/escalations/${id}`),
    refetchInterval: (q) => {
      const c = q.state.data;
      if (!c || c.status === 'resolved') return false;
      return aiWorking(c) ? AI_POLL_MS : CASE_POLL_MS;
    },
  });
}

/** Writes the updated case into the cache and refreshes the queue tabs. */
function useCaseMutation<TVars>(id: string, request: (vars: TVars) => Promise<EscalationDetail>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSuccess: (detail) => {
      qc.setQueryData(inboxKeys.detail(id), detail);
      void qc.invalidateQueries({ queryKey: [...inboxKeys.all, 'list'] });
    },
  });
}

export function useClaim(id: string) {
  return useCaseMutation<void>(id, () => api<EscalationDetail>(`/escalations/${id}/claim`, { method: 'POST' }));
}

export function useRegenerate(id: string) {
  return useCaseMutation<HandoffTask[]>(id, (tasks) => api<EscalationDetail>(`/escalations/${id}/regenerate`, { method: 'POST', json: { tasks } }));
}

export function useSendReply(id: string) {
  return useCaseMutation<SendReplyRequest>(id, (body) => api<EscalationDetail>(`/escalations/${id}/reply`, { method: 'POST', json: body }));
}

export function useResolve(id: string) {
  return useCaseMutation<void>(id, () => api<EscalationDetail>(`/escalations/${id}/resolve`, { method: 'POST' }));
}
