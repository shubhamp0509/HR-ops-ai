import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { EvalCaseSchema, type EvalCase } from '@hr/shared';

export type DatasetCase = EvalCase & { dataset: string };

export class DatasetError extends Error {}

/**
 * Loads eval/datasets/*.jsonl (one case per line; blank lines and lines starting with // are skipped).
 * Fails on the first invalid line with its file and line number, and on duplicate ids.
 */
export async function loadDatasets(dir: string, only?: string[]): Promise<{ cases: DatasetCase[]; hash: string; datasets: string[] }> {
  const files = (await readdir(dir)).filter((f) => f.endsWith('.jsonl')).sort();
  const wanted = only?.length ? files.filter((f) => only.includes(basename(f, '.jsonl'))) : files;
  if (only?.length) {
    const missing = only.filter((name) => !files.includes(`${name}.jsonl`));
    if (missing.length) throw new DatasetError(`Unknown dataset(s): ${missing.join(', ')}. Available: ${files.map((f) => basename(f, '.jsonl')).join(', ')}.`);
  }

  const hash = createHash('sha256');
  const cases: DatasetCase[] = [];
  const seen = new Map<string, string>();
  for (const file of wanted) {
    const dataset = basename(file, '.jsonl');
    const content = await readFile(join(dir, file), 'utf8');
    hash.update(file).update(content);
    content.split('\n').forEach((line, i) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('//')) return;
      let raw: unknown;
      try {
        raw = JSON.parse(trimmed);
      } catch {
        throw new DatasetError(`${file}:${i + 1}: not valid JSON.`);
      }
      const parsed = EvalCaseSchema.safeParse(raw);
      if (!parsed.success) {
        const issue = parsed.error.issues[0]!;
        throw new DatasetError(`${file}:${i + 1}: ${issue.path.join('.') || 'case'} – ${issue.message}`);
      }
      const previous = seen.get(parsed.data.id);
      if (previous) throw new DatasetError(`${file}:${i + 1}: duplicate id "${parsed.data.id}" (also in ${previous}).`);
      seen.set(parsed.data.id, file);
      cases.push({ ...parsed.data, dataset });
    });
  }
  return { cases, hash: hash.digest('hex').slice(0, 16), datasets: wanted.map((f) => basename(f, '.jsonl')) };
}

/** "leave-policy@2026.1-MH#4.3" → parts. */
export function parseClauseRef(ref: string): { slug: string; versionLabel: string; clauseNo: string } {
  const at = ref.indexOf('@');
  const hashAt = ref.lastIndexOf('#');
  return { slug: ref.slice(0, at), versionLabel: ref.slice(at + 1, hashAt), clauseNo: ref.slice(hashAt + 1) };
}
