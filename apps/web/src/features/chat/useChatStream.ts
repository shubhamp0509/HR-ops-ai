import { useCallback, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { ChatMessageView, ChatStreamEvent, Citation, ConversationDetail } from '@hr/shared';
import { errorText } from '@/lib/format';
import { chatKeys } from './api';
import { streamMessage } from './stream';

export type PendingTurn = {
  question: string;
  accepted: ChatMessageView | null;
  stage: 'sending' | 'understanding' | 'searching' | 'writing';
  text: string;
  sources: Citation[];
  retracted: boolean;
};

/** Sends one message and tracks its streamed reply until the final message lands in the query cache. */
export function useChatStream() {
  const qc = useQueryClient();
  const [pending, setPending] = useState<PendingTurn | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  const send = useCallback(
    async (conversationId: string, question: string) => {
      abort.current?.abort();
      const controller = new AbortController();
      abort.current = controller;
      setError(null);
      setPending({ question, accepted: null, stage: 'sending', text: '', sources: [], retracted: false });

      const apply = (event: ChatStreamEvent) => {
        switch (event.type) {
          case 'accepted':
            return setPending((p) => p && { ...p, accepted: event.message });
          case 'status':
            return setPending((p) => p && { ...p, stage: event.stage });
          case 'sources':
            return setPending((p) => p && { ...p, sources: event.sources });
          case 'token':
            return setPending((p) => p && { ...p, text: p.text + event.text });
          case 'retract':
            return setPending((p) => p && { ...p, text: '', retracted: true });
          case 'error':
            return setError(event.message);
          case 'done':
            qc.setQueryData<ConversationDetail>(chatKeys.detail(conversationId), (c) => {
              if (!c) return c;
              const employee = (pendingRef.current?.accepted ?? null) as ChatMessageView | null;
              // message is null when nothing replies (the employee added details to a case HR already has).
              const added = [employee, event.message].filter((m): m is ChatMessageView => !!m && !c.messages.some((x) => x.id === m.id));
              return { ...c, ...event.conversation, messages: [...c.messages, ...added] };
            });
            void qc.invalidateQueries({ queryKey: chatKeys.list, exact: true });
            // Escalation details (if any) come from the full conversation.
            if (event.message?.outcome?.startsWith('handoff')) void qc.invalidateQueries({ queryKey: chatKeys.detail(conversationId) });
            return;
        }
      };

      // Keep the latest accepted message reachable from the "done" handler.
      const pendingRef = { current: null as PendingTurn | null };
      const track = (event: ChatStreamEvent) => {
        if (event.type === 'accepted') pendingRef.current = { ...(pendingRef.current ?? ({} as PendingTurn)), accepted: event.message };
        apply(event);
      };

      try {
        await streamMessage(conversationId, question, track, controller.signal);
      } catch (err) {
        if (!controller.signal.aborted) setError(errorText(err));
      } finally {
        if (abort.current === controller) {
          setPending(null);
          void qc.invalidateQueries({ queryKey: chatKeys.detail(conversationId) });
        }
      }
    },
    [qc],
  );

  return { pending, error, send, busy: pending !== null };
}
