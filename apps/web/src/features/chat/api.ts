import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ConversationDetail, ConversationSummary } from '@hr/shared';
import { api } from '@/lib/api';

export const chatKeys = {
  list: ['chat', 'conversations'] as const,
  detail: (id: string) => ['chat', 'conversations', id] as const,
};

export function useConversations() {
  return useQuery({ queryKey: chatKeys.list, queryFn: () => api<ConversationSummary[]>('/chat/conversations') });
}

/** While HR has the conversation, check for their replies. */
const HR_REPLY_POLL_MS = 10_000;

export function useConversation(id: string | undefined) {
  return useQuery({
    queryKey: chatKeys.detail(id ?? ''),
    queryFn: () => api<ConversationDetail>(`/chat/conversations/${id}`),
    enabled: !!id,
    refetchInterval: (q) => (q.state.data?.status === 'escalated' ? HR_REPLY_POLL_MS : false),
  });
}

export function useNewConversation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<ConversationDetail>('/chat/conversations', { method: 'POST' }),
    onSuccess: (conversation) => {
      qc.setQueryData(chatKeys.detail(conversation.id), conversation);
      void qc.invalidateQueries({ queryKey: chatKeys.list, exact: true });
    },
  });
}

export function useRequestHuman(conversationId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<ConversationDetail>(`/chat/conversations/${conversationId}/handoff`, { method: 'POST' }),
    onSuccess: (conversation) => {
      qc.setQueryData(chatKeys.detail(conversationId), conversation);
      void qc.invalidateQueries({ queryKey: chatKeys.list, exact: true });
    },
  });
}

export function useRate(conversationId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ messageId, rating }: { messageId: string; rating: number }) =>
      api<void>(`/chat/messages/${messageId}/feedback`, { method: 'POST', json: { rating } }),
    onSuccess: (_void, { messageId, rating }) =>
      qc.setQueryData<ConversationDetail>(chatKeys.detail(conversationId), (c) =>
        c ? { ...c, messages: c.messages.map((m) => (m.id === messageId ? { ...m, rating } : m)) } : c,
      ),
  });
}
