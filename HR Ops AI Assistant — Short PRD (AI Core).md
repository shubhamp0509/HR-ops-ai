# HR Ops AI Assistant — Short PRD (AI Core)

Dec 1, 2026 · @shubham

## Overview

The HR Ops AI Assistant answers employee HR questions in seconds, grounded in company policy, and hands off to a human whenever it is unsure or the topic is sensitive.

**Problem.** HR ops spends most of its time answering repetitive questions on leave, payroll, benefits and policy. Employees wait hours or days, and answers vary by who replies.

**What the AI does.** It understands the question, finds the policy that applies to that employee, writes a short cited answer, and decides when a human should take over. For HR staff, it drafts replies and summarises conversations they inherit. For HR and Legal, it reads new government rules and flags company policy clauses that need updating.

## Goals and success metrics

The AI succeeds if it resolves at least 60% of HR questions on its own while staying at least 95% accurate, six months after launch.

| Metric | Target | How measured |
| --- | --- | --- |
| Self-resolution rate | ≥ 60% | Answered with no human handoff and no repeat question within 48 h |
| Answer accuracy | ≥ 95% | Weekly HR review of 200 random answers |
| Critical wrong answers | 0 per month | Review plus employee flags |
| Correct handoff rate | ≥ 98% of sensitive topics routed to a human | Labelled test set |
| Citation coverage | 100% of policy answers cite a source | Automated check |
| First response time | < 2 s to first words, < 8 s full answer (p95) | System traces |
| Employee rating | ≥ 4.2 / 5 | In-chat feedback |
| HR draft acceptance | ≥ 70% of AI drafts sent with light or no edits | HR console logs |

## AI capabilities

The MVP ships six AI capabilities, all built around one job: give a correct, cited answer or hand off cleanly.

| Capability | What the AI does | Phase |
| --- | --- | --- |
| Policy Q&A | Answers natural-language questions from approved policy documents, with a link to the exact clause | MVP |
| Personalised answers | Applies only the policy version that fits the employee's location, grade, employment type and tenure | MVP |
| Intent and sensitivity detection | Classifies each message by topic and flags sensitive ones (harassment, POSH, health, grievance, legal) | MVP |
| Confidence-based handoff | Declines to answer when the source is missing or confidence is low, and offers a human instead | MVP |
| Handoff summary | Writes a 3–5 line summary of the conversation so HR never has to ask the employee to repeat themselves | MVP |
| HR reply drafting | Drafts replies for HR staff on escalated questions; a person approves before sending | MVP |
| Knowledge gap detection | Groups unanswered and low-rated questions by topic so policy owners can fill gaps | Later |
| Document understanding | Reads uploaded documents (ID proofs, certificates) and extracts fields for HR to verify | Later |
| Regulatory change monitoring | Reads new government documents and extracts each obligation with its effective date and applicable states | Later |
| Policy impact flagging | Compares each new obligation with current policies and flags clauses that conflict, are missing or need review | Later |
| Policy update drafting | Drafts suggested policy wording for each flag, for HR and Legal to edit and approve | Later |
| Internal conflict detection | Finds company policies that contradict each other, such as two notice periods for the same grade | Later |

**Out of scope for this PRD:** non-AI functionality (ticketing, workflow automation, letter generation, system integrations beyond what the AI needs to read) and any AI decision on hiring, termination, pay, ratings or discipline.

## How the AI works

Every message follows one fixed pipeline: check it, classify it, find the right policy, then answer or hand off.

&#91;embedded content: AI answer pipeline · 7 steps, 2 decisions\]

Two decisions protect employees: sensitive topics never reach answer generation, and the model writes an answer only when it finds a matching policy with enough confidence.

## Knowledge sources and ingestion

The AI knows only what HR publishes into its knowledge base, and nothing reaches employees until the policy owner approves it.

| Source | Examples | How it gets in | Refresh |
| --- | --- | --- | --- |
| Company policies | Leave, travel, benefits, code of conduct, handbook (PDF, DOCX) | Upload in the admin console, or sync from SharePoint, Google Drive or Confluence | On every change |
| Approved HR FAQs | Question-and-answer pairs written by HR ops | Admin console | Weekly |
| Government rules | Gazette notifications, Labour Code central and state rules, DPDP Rules, EPFO and ESIC circulars | Uploaded by Legal or fetched from approved official sites | Weekly check |
| Employee attributes | Location, grade, employment type, tenure | Read live from the HRMS at question time; never indexed | Live |

### Ingestion steps

1. **Add:** the owner uploads a document or a connector picks up a change.
2. **Parse:** the system extracts text (OCR for scanned PDFs) and splits it into sections by heading and clause number.
3. **Tag:** the AI suggests metadata (policy name, version, effective date, owner, applies-to locations, grades and employee types); the owner confirms it.
4. **Test and approve:** the owner sees sample questions answered from the new version and approves before it goes live.
5. **Index:** clauses are stored in a keyword index and a vector index, each carrying its tags so retrieval can filter by employee.
6. **Retire:** the old version gets an end date and is archived, never deleted, so past answers can be audited.

Every policy has one named owner and is reviewed at least every 12 months; the knowledge gap report shows owners what employees asked that no document answers.

## Regulatory compliance check

When the government issues a new rule, the AI reads it, compares it with current company policies and flags the exact clauses that need updating; HR and Legal decide what changes.

### How it works

1. **Collect:** Legal uploads a notification, or the system picks it up from approved official sources (Gazette of India, Ministry of Labour, MeitY, EPFO, ESIC, state labour departments).
2. **Extract:** the AI lists each obligation — what is required, who it applies to, which states, and from what date — citing the paragraph it came from.
3. **Compare:** for each obligation, the AI retrieves the matching company policy clauses and labels the result Compliant, Conflict, Missing or Needs review.
4. **Flag:** a compliance dashboard lists every flag with severity, the rule text, the current clause and a suggested update.
5. **Review:** HR or Legal accepts, edits or dismisses each flag; accepted changes go through normal policy approval.
6. **Close:** once the policy is updated, the AI re-runs the check and closes the flag.

### Example flags

Company clauses below are illustrative; the rules come from the cited sources.

| New rule | Current company clause (illustrative) | Flag | Suggested action |
| --- | --- | --- | --- |
| Code on Wages: full-and-final settlement within two working days of exit | Exit policy: settled within 45 days | Conflict · High | Change to 2 working days; update the payroll calendar |
| OSH Code: paid leave eligibility after 180 days worked (was 240) | Leave policy: eligible after 240 days | Conflict · High | Lower threshold to 180 days; confirm state rules |
| IR Code: gratuity for fixed-term employees after one year of service | Gratuity policy: 5 years for all staff | Needs review · High | Add a fixed-term employee clause |
| DPDP Rules: core obligations apply from 13 May 2027 | No employee privacy notice | Missing · Medium | Draft an employee privacy notice |

Sources: [DLA Piper on the Labour Codes](https://knowledge.dlapiper.com/dlapiperknowledge/globalemploymentlatestdevelopments/2025/government-of-india-notifies-the-labour-codes-ushers-a-new-era-of-compliances) (updated Feb 2026); [Mondaq on DPDP milestones](https://www.mondaq.com/india/data-protection/1830402/dpdp-act-and-rules-2025-the-2026-compliance-milestones-businesses-cant-afford-to-miss) (Aug 2026).

Guardrail: the AI flags and drafts, it does not give legal advice or change a live policy; every flag needs a named reviewer.

## AI requirements

Eight P0 requirements gate the MVP launch; P1 ship with or soon after it, P2 later.

| ID | Requirement | Priority |
| --- | --- | --- |
| AI-01 | Answer only from retrieved, approved sources; every policy answer cites at least one source | P0 Must |
| AI-02 | Filter retrieval by the employee's location, grade, employment type and the policy's effective date before ranking | P0 Must |
| AI-03 | Use hybrid retrieval (keyword plus semantic) with re-ranking, so exact terms like "earned leave" or "LTA" match | P0 Must |
| AI-04 | When retrieval or answer confidence is below a threshold tuned on the test set, say so and offer a human | P0 Must |
| AI-05 | Detect sensitive topics with ≥ 98% recall; sensitive messages skip answer generation and go straight to a human | P0 Must |
| AI-06 | Keep context across follow-up questions within a session; never carry memory across employees | P0 Must |
| AI-07 | Redact personal data before it reaches the model unless the answer needs it; never send a full Aadhaar number | P0 Must |
| AI-08 | Keep answers under 120 words by default, in plain language, with a link to the full policy | P1 Should |
| AI-09 | Generate a handoff summary for every escalation | P0 Must |
| AI-10 | Draft HR replies grounded in policy and the case history, clearly labelled as AI-drafted | P1 Should |
| AI-11 | Keep prompts, retrieval and evaluation independent of the model provider so the model can be swapped | P1 Should |
| AI-12 | Cluster unanswered and low-rated questions weekly into a knowledge gap report | P2 Could |
| AI-14 | Extract obligations, effective dates and applicable states from government documents, citing the source paragraph | P1 Should |
| AI-15 | Map each obligation to company policy clauses and label it Compliant, Conflict, Missing or Needs review, with severity | P1 Should |
| AI-16 | Route every flag to a named HR or Legal reviewer; the AI never edits a live policy | P1 Should |
| AI-17 | Re-check a policy after it is updated and close the flag automatically when it passes | P2 Could |

## Quality, safety and evaluation

No prompt, model or knowledge change ships unless it passes the full test set at ≥ 95% accuracy with zero critical errors.

### Evaluation

- **Test set:** at least 500 real, anonymised employee questions with HR-approved answers, including 50+ sensitive and 50+ "no answer exists" cases.
- **Graded on:** correctness, correct citation, correct personalisation, correct refusal or handoff, tone.
- **When it runs:** on every change before release, and weekly on live samples reviewed by HR.
- **Red teaming:** prompt injection, attempts to see another employee's data, jailbreaks and off-topic misuse, before launch and each major change.

### Safety rules

- The AI never decides on hiring, termination, pay, ratings or discipline.
- No legal, medical or tax-filing advice beyond what policy documents say.
- Employees always know they are talking to an AI, and "Talk to a human" is one tap away.
- No protected attributes (gender, religion, caste, age, disability) influence any answer.
- HR admins can switch off any topic or the whole assistant instantly.

### Model and data

- Small open-weight language model, self-hosted in our own environment: no per-use cost, and no employee data leaves our infrastructure.
- Only policy content is indexed; personal data is read live, per request, with the employee's own permissions.

## Risks and open questions

The biggest risk is the source content, not the model: outdated or conflicting policies produce confident wrong answers.

| Risk | Mitigation |
| --- | --- |
| Policies are outdated or contradict each other | Clean up the top 30 policies before build; named owner per policy; weekly gap report |
| Confident wrong answers erode trust | Citations on every answer, confidence threshold, HR reviews every answer in the first 2 weeks of pilot |
| Sensitive case answered by the AI | High-recall classifier, conservative threshold, direct human routing |
| One employee sees another's data | Permission check before retrieval, no shared memory, red-team tests |
| Small model is weaker on complex or multi-part questions | Tight retrieval, short cited answers and handoff instead of guessing; the 95% test-set gate decides if it is good enough |

### Decisions

- **Model:** a small open-weight language model, self-hosted, with no per-use API or licence cost.
- **First channel:** web chat.
- **Language:** English only; multilingual answers are out of scope.

### Open questions

- [ ] Is India-only hosting required for the model and the policy index?
- [ ] Which small model? Shortlist 2–3 and pick the one that passes the 95% accuracy gate on our test set.
- [ ] Is GPU capacity available in our own cloud account or data centre to host it?
- [ ] Who on the HR team owns answer quality and the test set?
