import { Inject, Injectable, Logger } from '@nestjs/common';
import { EMPLOYMENT_TYPES, STATE_CODES, type EmploymentType, type TagSuggestion } from '@hr/shared';
import { z } from 'zod';
import { buildTagSuggestionMessages } from '../../../prompts/tag-suggestion';
import { LLM_PROVIDER, type LlmProvider } from '../../llm/llm.types';
import { suggestFromText } from './tag-heuristics';

/** What the model returns. Lenient on values; sanitised below so a bad value can't reach the form. */
const ModelTagsSchema = z.object({
  versionLabel: z.string().nullable(),
  effectiveFrom: z.string().nullable(),
  states: z.array(z.string()),
  grades: z.array(z.string()),
  employmentTypes: z.array(z.string()),
  minTenureMonths: z.number().int().nullable(),
  notes: z.string().nullable(),
});
type ModelTags = z.infer<typeof ModelTagsSchema>;

/**
 * Suggests a version label, effective date and scope for a new policy version (PRD ingestion step 3).
 * Falls back to text heuristics when the model is unavailable. The owner always confirms.
 */
@Injectable()
export class TagSuggester {
  private readonly logger = new Logger(TagSuggester.name);

  constructor(@Inject(LLM_PROVIDER) private readonly llm: LlmProvider) {}

  async suggest(input: { policyName: string; text: string }): Promise<TagSuggestion> {
    const heuristic = suggestFromText(input);
    try {
      const tags = await this.llm.json(buildTagSuggestionMessages(input), ModelTagsSchema, {
        schemaName: 'policy_tags',
        maxTokens: 400,
        temperature: 0,
      });
      return fromModel(tags, heuristic);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      this.logger.warn(`AI tag suggestion failed, using heuristics: ${reason}`);
      return { ...heuristic, notes: `${heuristic.notes} (The AI tagger was unavailable.)` };
    }
  }
}

export function fromModel(tags: ModelTags, heuristic: TagSuggestion): TagSuggestion {
  const date = tags.effectiveFrom && /^\d{4}-\d{2}-\d{2}$/.test(tags.effectiveFrom) && !Number.isNaN(Date.parse(tags.effectiveFrom))
    ? tags.effectiveFrom
    : null;
  return {
    source: 'ai',
    versionLabel: tags.versionLabel?.trim().slice(0, 40) || heuristic.versionLabel,
    effectiveFrom: date ?? heuristic.effectiveFrom,
    appliesTo: {
      states: unique(tags.states.map((s) => s.trim().toUpperCase()).filter((s) => STATE_CODES.includes(s))),
      grades: unique(tags.grades.map((g) => g.trim().toUpperCase()).filter((g) => /^G\d{1,2}$/.test(g))),
      employmentTypes: unique(
        tags.employmentTypes.map((t) => t.trim().toLowerCase().replace('-', '_')).filter((t): t is EmploymentType =>
          (EMPLOYMENT_TYPES as readonly string[]).includes(t),
        ),
      ),
      minTenureMonths: tags.minTenureMonths !== null && tags.minTenureMonths >= 0 ? tags.minTenureMonths : null,
    },
    notes: tags.notes?.trim().slice(0, 300) || null,
  };
}

function unique<T extends string>(values: T[]): T[] {
  return [...new Set(values)].sort();
}
