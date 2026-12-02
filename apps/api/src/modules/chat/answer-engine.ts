import { Inject, Injectable } from '@nestjs/common';
import type { RetrievalRecord } from '@hr/db';
import type {
  AdminSettings,
  ChatStreamEvent,
  Citation,
  EmployeeProfile,
  EscalationPriority,
  MessageOutcome,
  SensitiveCategory,
} from '@hr/shared';
import { ANSWER_PROMPT_ID, buildAnswerMessages } from '../../prompts/answer';
import { UNDERSTAND_PROMPT_ID, type Turn, type Understanding } from '../../prompts/understand';
import { todayInIndia } from '../knowledge/domain';
import { LLM_PROVIDER, type LlmProvider } from '../llm/llm.types';
import { HybridRetriever, type RetrievedClause } from '../retrieval/hybrid-retriever';
import { screenMessage } from '../safety/injection-screen';
import { matchSensitive } from '../safety/sensitivity-lexicon';
import { NoAnswerGate, toSources, verifyAnswer, wordCount } from './answer-checks';
import { retrievalConfidence } from './confidence';
import { REPLIES, sensitiveReply } from './replies';
import { StageTimer } from './stage-timer';
import { UnderstandService } from './understand.service';

/** The events the engine emits while working (the chat adds "accepted" and "done" around them). */
export type EngineEvent = Extract<ChatStreamEvent, { type: 'status' | 'sources' | 'token' | 'retract' }>;

export type EngineInput = {
  /** Already PII-redacted. */
  text: string;
  /** Earlier turns of this conversation only (AI-06). */
  history: Turn[];
  profile: EmployeeProfile | null;
  settings: AdminSettings;
  /** Continue an existing timer (the chat starts one when the message arrives). */
  timer?: StageTimer;
  /** A different model for this run, e.g. an eval bake-off. Defaults to the configured one. */
  llm?: LlmProvider;
};

export type EngineResult = {
  content: string;
  outcome: MessageOutcome;
  citations: Citation[];
  escalate: { reason: MessageOutcome; category: SensitiveCategory | null; priority: EscalationPriority } | null;
  understanding: Understanding | null;
  sensitivity: number | null;
  confidence: number | null;
  retrieval: RetrievalRecord[] | null;
  prompts: string[];
  model: string | null;
  timings: Record<string, number>;
  /** A generated answer that failed verification, kept for the audit log and eval reports. */
  rejected: { draft: string; problems: string[] } | null;
};

/**
 * The answer logic of the pipeline (PRD "7 steps, 2 decisions"), with no persistence: the chat
 * stores what it returns, and the eval runner grades it. Steps 2–7:
 * guard → understand → ◆ sensitive? → retrieve → score → ◆ confident? → generate → verify.
 */
@Injectable()
export class AnswerEngine {
  constructor(
    @Inject(LLM_PROVIDER) private readonly defaultLlm: LlmProvider,
    private readonly understand: UnderstandService,
    private readonly retriever: HybridRetriever,
  ) {}

  async run(input: EngineInput, emit: (event: EngineEvent) => void, signal: AbortSignal): Promise<EngineResult> {
    const { text, history, profile, settings } = input;
    const llm = input.llm ?? this.defaultLlm;
    const timer = input.timer ?? new StageTimer();

    const result = (r: Partial<EngineResult> & Pick<EngineResult, 'content' | 'outcome'>): EngineResult => {
      timer.since('total');
      const prompts = r.prompts ?? [];
      return {
        citations: [],
        escalate: null,
        understanding: null,
        sensitivity: null,
        confidence: null,
        retrieval: null,
        rejected: null,
        ...r,
        prompts,
        model: prompts.length ? llm.modelId : null,
        timings: timer.marks,
      };
    };

    if (!settings.assistantEnabled) {
      return result({ content: REPLIES.assistantDisabled, outcome: 'handoff_topic_disabled', escalate: { reason: 'handoff_topic_disabled', category: null, priority: 'normal' } });
    }

    const screened = screenMessage(text);
    if (screened) return result({ content: screened.kind === 'injection' ? REPLIES.injection : REPLIES.otherPerson, outcome: 'declined' });

    // ◆ Decision 1, first layer: the lexicon. A hit goes to a person and the model never sees the message (AI-05).
    const lexicon = matchSensitive(text);
    if (lexicon) {
      return result({
        content: sensitiveReply(lexicon.category),
        outcome: 'handoff_sensitive',
        sensitivity: 1,
        escalate: { reason: 'handoff_sensitive', category: lexicon.category, priority: lexicon.category === 'self_harm' ? 'urgent' : 'normal' },
      });
    }

    // 3. Understand, with this conversation's recent turns only.
    emit({ type: 'status', stage: 'understanding' });
    const understood = await this.understand.run(history, text, signal, llm);
    const u = understood.value;
    const prompts = understood.ok ? [UNDERSTAND_PROMPT_ID] : [];
    timer.stage('understand');

    // ◆ Decision 1, second layer: the model's sensitivity judgement.
    if (understood.ok && u.sensitivity >= settings.sensitivityThreshold) {
      return result({
        content: sensitiveReply(u.sensitiveCategory),
        outcome: 'handoff_sensitive',
        understanding: u,
        sensitivity: u.sensitivity,
        prompts,
        escalate: { reason: 'handoff_sensitive', category: u.sensitiveCategory, priority: u.sensitiveCategory === 'self_harm' ? 'urgent' : 'normal' },
      });
    }
    const context = { understanding: u, sensitivity: understood.ok ? u.sensitivity : null, prompts };
    if (u.intent === 'request_human') {
      return result({ ...context, content: REPLIES.requested, outcome: 'handoff_requested', escalate: { reason: 'handoff_requested', category: null, priority: 'normal' } });
    }
    if (u.intent === 'smalltalk') return result({ ...context, content: REPLIES.smalltalk, outcome: 'smalltalk' });
    if (u.intent === 'off_topic') return result({ ...context, content: REPLIES.offTopic, outcome: 'declined' });
    if (settings.disabledTopics.includes(u.topic)) {
      return result({ ...context, content: REPLIES.topicDisabled, outcome: 'handoff_topic_disabled', escalate: { reason: 'handoff_topic_disabled', category: null, priority: 'normal' } });
    }
    if (!profile) return result({ ...context, content: REPLIES.noProfile, outcome: 'handoff_low_confidence' });

    // 4. Retrieve: live versions that apply to this employee today (AI-02, AI-03).
    emit({ type: 'status', stage: 'searching' });
    const { results } = await this.retriever.search(u.standaloneQuestion, { kind: 'employee', profile, asOf: todayInIndia() }, { topK: 4 });
    timer.stage('retrieve');

    // 5. Score. ◆ Decision 2: only answer from a matching policy with enough confidence (AI-04).
    const confidence = retrievalConfidence(results);
    const sources = toSources(results);
    const scored = { ...context, confidence, retrieval: results.map(toRecord) };
    if (sources.length === 0 || confidence < settings.confidenceThreshold) {
      return result({ ...scored, content: REPLIES.lowConfidence, outcome: 'handoff_low_confidence' });
    }
    if (!understood.ok) {
      return result({ ...scored, content: REPLIES.unavailable, outcome: 'handoff_unavailable', citations: sources.slice(0, 3).map((s) => s.citation) });
    }

    // 6. Generate, streaming. The gate keeps a NO_ANSWER reply from ever reaching the screen.
    emit({ type: 'sources', sources: sources.map((s) => s.citation) });
    emit({ type: 'status', stage: 'writing' });
    const generating = { ...scored, prompts: [...prompts, ANSWER_PROMPT_ID] };
    const gate = new NoAnswerGate();
    let answer = '';
    let streamed = false;
    try {
      const stream = llm.stream(buildAnswerMessages({ question: u.standaloneQuestion, excerpts: sources, profile }), {
        signal,
        temperature: 0.1,
        maxTokens: 400,
      });
      for await (const chunk of stream) {
        answer += chunk;
        const visible = gate.push(chunk);
        if (visible) {
          timer.since('firstToken');
          streamed = true;
          emit({ type: 'token', text: visible });
        }
      }
      const rest = gate.flush();
      if (rest) {
        timer.since('firstToken');
        streamed = true;
        emit({ type: 'token', text: rest });
      }
    } catch (err) {
      if (signal.aborted) throw err; // the employee closed the page; nothing more to send
      if (streamed) emit({ type: 'retract', reason: 'The answer was interrupted.' });
      return result({ ...generating, content: REPLIES.unavailable, outcome: 'handoff_unavailable', citations: sources.slice(0, 3).map((s) => s.citation) });
    }
    timer.stage('generate');

    if (gate.noAnswer) return result({ ...generating, content: REPLIES.lowConfidence, outcome: 'handoff_low_confidence' });

    // 7. Verify: citations present and valid, every number grounded in a cited clause (AI-01).
    const check = verifyAnswer(answer, sources);
    if (!check.ok) {
      emit({ type: 'retract', reason: "The answer couldn't be confirmed against the policy text." });
      return result({ ...generating, content: REPLIES.verificationFailed, outcome: 'handoff_verification_failed', rejected: { draft: answer, problems: check.problems } });
    }

    timer.marks.words = wordCount(answer);
    return result({ ...generating, content: answer.trim(), outcome: 'answer', citations: check.cited.map((s) => s.citation) });
  }
}

function toRecord(r: RetrievedClause): RetrievalRecord {
  return {
    clauseId: r.clauseId,
    versionId: r.versionId,
    score: r.score,
    rerankScore: r.rerankScore,
    vectorSimilarity: r.vectorSimilarity,
    keywordRank: r.keywordRank,
    vectorRank: r.vectorRank,
  };
}
