import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Bot, CheckCircle2, Loader2, MessageSquarePlus, SendHorizontal, UserRound } from 'lucide-react';
import { Link, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import type { ConversationDetail } from '@hr/shared';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { errorText } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useConversation, useConversations, useNewConversation, useRate, useRequestHuman } from './api';
import { AnswerText } from './AnswerText';
import { AssistantBubble, EmployeeBubble } from './MessageBubble';
import { useChatStream, type PendingTurn } from './useChatStream';

const SUGGESTIONS = [
  'How many days of earned leave can I carry forward?',
  'When is salary credited?',
  'What is my notice period?',
  'Am I eligible for LTA?',
];

const STAGE_LABELS: Record<PendingTurn['stage'], string> = {
  sending: 'Sending…',
  understanding: 'Reading your question…',
  searching: 'Checking the policies that apply to you…',
  writing: 'Writing an answer…',
};

export function ChatPage() {
  return (
    <Routes>
      <Route index element={<ChatView />} />
      <Route path=":conversationId" element={<ChatView />} />
    </Routes>
  );
}

function ChatView() {
  const { conversationId } = useParams();
  const navigate = useNavigate();
  const conversation = useConversation(conversationId);
  const create = useNewConversation();
  const stream = useChatStream();
  const handoff = useRequestHuman(conversationId ?? '');
  const rate = useRate(conversationId ?? '');
  const [draft, setDraft] = useState('');

  /** A new chat is created on its first message, so empty conversations don't pile up. */
  const ensureConversation = async (): Promise<string> => {
    if (conversationId) return conversationId;
    const created = await create.mutateAsync();
    navigate(created.id);
    return created.id;
  };

  const send = async (text: string) => {
    const question = text.trim();
    if (!question || stream.busy) return;
    setDraft('');
    await stream.send(await ensureConversation(), question);
  };

  const requestHuman = async () => {
    if (conversationId) return handoff.mutate();
    const id = await ensureConversation();
    // The hook above is bound to the old id; call the endpoint for the new one.
    await fetch(`/api/chat/conversations/${id}/handoff`, { method: 'POST', credentials: 'same-origin' });
    void conversation.refetch();
  };

  const detail = conversation.data;
  const escalated = detail?.status === 'escalated';
  /** HR resolved it: the thread is read-only and a new question starts a new chat. */
  const closed = detail?.status === 'closed';

  return (
    <div className="mx-auto flex h-[calc(100svh-8rem)] min-h-[520px] max-w-6xl gap-4">
      <ConversationList activeId={conversationId} />

      <section className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border bg-card" aria-label="Chat">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Bot className="size-4" aria-hidden /> You're chatting with an AI assistant. Answers come from company policy.
          </p>
          <Button
            variant={escalated ? 'secondary' : 'outline'}
            size="sm"
            disabled={escalated || closed || handoff.isPending || stream.busy}
            onClick={requestHuman}
          >
            <UserRound /> {escalated ? 'With the HR team' : closed ? 'Resolved by HR' : 'Talk to a human'}
          </Button>
        </header>

        <Thread
          detail={detail}
          loading={!!conversationId && conversation.isPending}
          pending={stream.pending}
          escalated={escalated}
          onSuggestion={(s) => void send(s)}
          onRequestHuman={() => void requestHuman()}
          onRate={(messageId, rating) => rate.mutate({ messageId, rating })}
        />

        {(stream.error || conversation.isError || handoff.isError) && (
          <p role="alert" className="px-4 pb-2 text-sm text-destructive">
            {stream.error ?? errorText(conversation.error ?? handoff.error)}
          </p>
        )}

        {closed ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t p-3 text-sm text-muted-foreground">
            <p className="flex items-center gap-2">
              <CheckCircle2 className="size-4 text-success" aria-hidden /> The HR team resolved this conversation. For anything else, start a new chat.
            </p>
            <Button asChild size="sm">
              <Link to="/chat">
                <MessageSquarePlus /> New chat
              </Link>
            </Button>
          </div>
        ) : (
        <form
          className="flex items-end gap-2 border-t p-3"
          onSubmit={(e) => {
            e.preventDefault();
            void send(draft);
          }}
        >
          <Textarea
            aria-label="Your question"
            placeholder={escalated ? 'The HR team will reply here. You can add details.' : 'Ask about leave, pay, benefits, travel…'}
            rows={1}
            maxLength={2000}
            className="max-h-40 min-h-10 resize-none"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e: KeyboardEvent<HTMLTextAreaElement>) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void send(draft);
              }
            }}
          />
          <Button type="submit" size="icon" aria-label="Send" disabled={!draft.trim() || stream.busy}>
            {stream.busy ? <Loader2 className="animate-spin" /> : <SendHorizontal />}
          </Button>
        </form>
        )}
      </section>
    </div>
  );
}

function Thread({
  detail,
  loading,
  pending,
  escalated,
  onSuggestion,
  onRequestHuman,
  onRate,
}: {
  detail: ConversationDetail | undefined;
  loading: boolean;
  pending: PendingTurn | null;
  escalated: boolean;
  onSuggestion: (text: string) => void;
  onRequestHuman: () => void;
  onRate: (messageId: string, rating: number) => void;
}) {
  const end = useRef<HTMLDivElement>(null);
  const messages = detail?.messages ?? [];
  // Block body on purpose: current Chrome's scrollIntoView returns a Promise, and an effect must
  // return nothing or a cleanup function, or React crashes on unmount ("destroy is not a function").
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, pending?.text, pending?.stage]);

  if (loading) return <div className="flex-1 p-6 text-sm text-muted-foreground">Loading…</div>;

  return (
    <div className="flex-1 space-y-4 overflow-y-auto p-4" aria-live="polite">
      {messages.length === 0 && !pending && (
        <div className="mx-auto max-w-md space-y-4 py-10 text-center">
          <h1 className="text-lg font-semibold">Ask HR</h1>
          <p className="text-sm text-muted-foreground">
            Answers use only the policies that apply to you, with a link to each clause. Anything sensitive goes straight to a person.
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            {SUGGESTIONS.map((s) => (
              <Button key={s} variant="outline" size="sm" className="h-auto whitespace-normal py-1.5 text-left" onClick={() => onSuggestion(s)}>
                {s}
              </Button>
            ))}
          </div>
        </div>
      )}

      {escalated && detail?.escalation && (
        <Alert>
          <UserRound />
          <AlertTitle>The HR team has this conversation</AlertTitle>
          <AlertDescription>Someone will reply here. You don't need to repeat yourself.</AlertDescription>
        </Alert>
      )}

      {messages.map((m) =>
        m.role === 'employee' ? (
          <EmployeeBubble key={m.id} message={m} />
        ) : (
          <AssistantBubble key={m.id} message={m} escalated={escalated} onRequestHuman={onRequestHuman} onRate={(r) => onRate(m.id, r)} />
        ),
      )}

      {pending && (
        <>
          {!messages.some((m) => m.id === pending.accepted?.id) && (
            <EmployeeBubble
              message={pending.accepted ?? { id: 'pending', role: 'employee', content: pending.question, outcome: null, citations: [], createdAt: '', rating: null, authorName: null }}
            />
          )}
          <div className="max-w-[85%] rounded-2xl rounded-bl-sm border bg-card px-4 py-3 text-sm">
            {pending.text ? (
              <AnswerText text={pending.text} citations={pending.sources} />
            ) : (
              <p className="flex items-center gap-2 text-muted-foreground">
                <Loader2 className="size-4 animate-spin" aria-hidden />
                {pending.retracted ? 'Checking the answer against the policy…' : STAGE_LABELS[pending.stage]}
              </p>
            )}
          </div>
        </>
      )}
      <div ref={end} />
    </div>
  );
}

function ConversationList({ activeId }: { activeId: string | undefined }) {
  const list = useConversations();
  return (
    <nav aria-label="Conversations" className="hidden w-60 shrink-0 flex-col gap-2 md:flex">
      <Button asChild variant="outline" className="justify-start">
        <Link to="/chat">
          <MessageSquarePlus /> New chat
        </Link>
      </Button>
      <ul className="flex-1 space-y-1 overflow-y-auto">
        {(list.data ?? []).map((c) => (
          <li key={c.id}>
            <Link
              to={`/chat/${c.id}`}
              className={cn(
                'block truncate rounded-md px-3 py-2 text-sm hover:bg-accent',
                c.id === activeId ? 'bg-accent font-medium text-accent-foreground' : 'text-muted-foreground',
              )}
              title={c.title}
            >
              {c.status === 'escalated' && <UserRound className="mr-1 inline size-3" aria-label="With HR" />}
              {c.status === 'closed' && <CheckCircle2 className="mr-1 inline size-3" aria-label="Resolved by HR" />}
              {c.title}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
