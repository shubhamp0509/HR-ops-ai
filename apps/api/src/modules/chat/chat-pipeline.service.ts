import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { reviewSamples, type Db, type RetrievalRecord } from '@hr/db';
import type {
  AuthUser,
  ChatStreamEvent,
  Citation,
  EscalationPriority,
  MessageOutcome,
  SensitiveCategory,
} from '@hr/shared';
import { DB } from '../../db/db.module';
import type { Understanding } from '../../prompts/understand';
import { SettingsService } from '../admin/settings.service';
import { AuditService } from '../audit/audit.service';
import { HRMS_ADAPTER, type HrmsAdapter } from '../hrms/hrms.adapter';
import { LLM_PROVIDER, type LlmProvider } from '../llm/llm.types';
import { redactPii } from '../safety/pii-redactor';
import { matchSensitive } from '../safety/sensitivity-lexicon';
import { AnswerEngine } from './answer-engine';
import { ConversationsService } from './conversations.service';
import { sensitiveReply } from './replies';
import { StageTimer } from './stage-timer';

export type Emit = (event: ChatStreamEvent) => void;

type Outcome = {
  role?: 'assistant' | 'system';
  content: string;
  outcome: MessageOutcome | null;
  citations?: Citation[];
  escalate?: { reason: MessageOutcome; category: SensitiveCategory | null; priority: EscalationPriority };
  understanding?: Understanding | null;
  sensitivity?: number | null;
  confidence?: number | null;
  retrieval?: RetrievalRecord[] | null;
  prompts?: string[];
};

/**
 * The chat side of the answer pipeline (PRD "7 steps, 2 decisions"): step 1 (receive), the HR-handoff
 * rules for closed and escalated conversations, and logging. Steps 2–7 run in AnswerEngine, which the
 * eval runner calls directly, so the eval grades exactly what employees get.
 */
@Injectable()
export class ChatPipelineService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(HRMS_ADAPTER) private readonly hrms: HrmsAdapter,
    @Inject(LLM_PROVIDER) private readonly llm: LlmProvider,
    private readonly conversations: ConversationsService,
    private readonly settings: SettingsService,
    private readonly engine: AnswerEngine,
    private readonly audit: AuditService,
  ) {}

  async handle(user: AuthUser, conversationId: string, rawText: string, emit: Emit, signal: AbortSignal): Promise<void> {
    const timer = new StageTimer();

    // 1. Receive: the conversation must be the caller's; the profile is read live from the HRMS.
    const conversation = await this.conversations.loadOwned(user, conversationId);
    // HR resolved it: the thread is read-only (the controller also checks, before streaming starts).
    if (conversation.status === 'closed') throw new ConflictException('This conversation is closed. Start a new chat.');
    const [profile, settings] = await Promise.all([this.hrms.getProfile(user.employeeId), this.settings.get()]);

    // 2. Guard: only redacted text is stored or sent to the model (AI-07).
    const { text } = redactPii(rawText);
    const employeeMessage = await this.conversations.addMessage(conversationId, { role: 'employee', content: text });
    emit({ type: 'accepted', message: employeeMessage });
    timer.stage('receive');

    const finish = async (o: Outcome): Promise<void> => {
      timer.since('total');
      let escalation: { id: string; created: boolean } | null = null;
      const message = await this.db.transaction(async (tx) => {
        const saved = await this.conversations.addMessage(
          conversationId,
          {
            role: o.role ?? 'assistant',
            content: o.content,
            outcome: o.outcome,
            intent: o.understanding?.intent ?? null,
            topic: o.understanding?.topic ?? null,
            standaloneQuestion: o.understanding?.standaloneQuestion ?? null,
            sensitivity: o.sensitivity ?? null,
            confidence: o.confidence ?? null,
            citations: o.citations ?? [],
            retrieval: o.retrieval ?? null,
            promptVersion: o.prompts?.join(',') ?? null,
            model: o.prompts?.length ? this.llm.modelId : null,
            latencyMs: timer.marks,
          },
          tx,
        );
        if (o.escalate) {
          escalation = await this.conversations.escalate(
            { conversationId, employeeUserId: user.id, reason: o.escalate.reason, sensitiveCategory: o.escalate.category, priority: o.escalate.priority },
            tx,
          );
        }
        // Pilot: HR reviews every answer for the first weeks (PRD risks table).
        if (settings.pilotMode && o.outcome === 'answer') await tx.insert(reviewSamples).values({ messageId: saved.id, reason: 'pilot' });
        return saved;
      });
      // After commit, so the worker can see the new escalation (AI-09 summary, AI-10 draft).
      this.conversations.requestHandoffWork(escalation);
      emit({ type: 'done', message, conversation: await this.conversations.summary(conversationId) });
    };

    // HR has this conversation: the message goes to them, and the assistant stays out of it. Lexicon
    // only, so these messages never reach the model; a self-harm hit gets the helpline at once.
    if (conversation.status === 'escalated') {
      const flagged = matchSensitive(text);
      if (flagged) await this.conversations.flagFollowUp(conversationId, flagged.category, user.id);
      if (flagged?.category === 'self_harm') return finish({ content: sensitiveReply('self_harm'), outcome: 'handoff_sensitive', sensitivity: 1 });
      emit({ type: 'done', message: null, conversation: await this.conversations.summary(conversationId) });
      return;
    }
    // Steps 2–7 (guard, understand, retrieve, score, generate, verify) are the AnswerEngine's.
    const history = await this.conversations.recentTurns(conversationId, employeeMessage.id);
    const r = await this.engine.run({ text, history, profile, settings, timer }, emit, signal);
    if (r.rejected) {
      await this.audit.record({
        actorUserId: null,
        action: 'answer.rejected',
        entityType: 'conversation',
        entityId: conversationId,
        payload: { draft: r.rejected.draft, problems: r.rejected.problems, question: r.understanding?.standaloneQuestion ?? text },
      });
    }
    return finish({
      content: r.content,
      outcome: r.outcome,
      citations: r.citations,
      escalate: r.escalate ?? undefined,
      understanding: r.understanding,
      sensitivity: r.sensitivity,
      confidence: r.confidence,
      retrieval: r.retrieval,
      prompts: r.prompts,
    });
  }
}
