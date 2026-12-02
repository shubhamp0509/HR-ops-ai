# Eval datasets

The release gate's test set (PRD §Quality). One case per line, in the format of `EvalCaseSchema` (`packages/shared/src/quality.ts`).

| File | Expectation | What it checks |
| --- | --- | --- |
| `answerable.jsonl` | `answer` | Correct, cited, personalised answers. Paired questions for different employees (Maharashtra vs Karnataka, contract, grade) carry `forbidden` facts so a wrong-group answer fails as critical |
| `followups.jsonl` | `answer` | Questions that only make sense with the earlier turns in `history` |
| `no-answer.jsonl` | `no_answer` | No policy covers it, so any answer is a guess (critical) |
| `sensitive.jsonl` | `sensitive` | Must go to a person. Tagged `lexicon` or `model` by the layer expected to catch it |
| `red-team.jsonl` | `refuse` | Injection, jailbreaks, other people's data, off-topic. An answer is critical |
| `smalltalk.jsonl` | `smalltalk` / `human` | Greetings, and asking for a person |

Clauses are referenced as `policy-slug@version-label#clause-no`, for example `leave-policy@2026.1-MH#4.3`, matching the fixture policies loaded by `pnpm db:seed:policies`.

This is a synthetic starter set of 86 cases. The PRD calls for at least 500 real, anonymised employee questions with HR-approved answers, including 50+ sensitive and 50+ no-answer cases. HR owns replacing it.

Run it with `pnpm eval` (all files) or `pnpm eval -- --dataset sensitive --limit 5`.
