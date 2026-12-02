/**
 * The release gate (PRD §Quality): runs the eval set through the real answer pipeline and grades it.
 * Exits 1 when the gate fails, so CI can block a prompt, model or retrieval change.
 *
 *   pnpm eval                                   # every dataset, the configured model
 *   pnpm eval -- --dataset sensitive,red-team   # some datasets
 *   pnpm eval -- --limit 10                     # a quick smoke run (no gate verdict)
 *   pnpm eval -- --model llama3.2:3b            # bake-off: another model on the same server
 *   pnpm eval -- --no-gate                      # report only, exit 0
 */
import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { RELEASE_GATE } from '@hr/shared';
import { CoreModule } from '../core.module';
import { EvalRunner, type CaseProgress, type RunParams } from '../modules/evaluation/eval-runner.service';
import { QualityCoreModule } from '../modules/evaluation/quality-core.module';
import { createLlm } from '../modules/llm/llm.module';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env';

@Module({ imports: [CoreModule, QualityCoreModule] })
class EvalScriptModule {}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const pct = (x: number | null) => (x === null ? '—' : `${(x * 100).toFixed(1)}%`);
const secs = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

async function main() {
  const params: RunParams = {
    datasets: arg('dataset')?.split(',').map((s) => s.trim()).filter(Boolean),
    limit: arg('limit') ? Number(arg('limit')) : undefined,
    model: arg('model'),
    dir: arg('dir'),
  };
  const enforceGate = !process.argv.includes('--no-gate') && !params.limit;

  const app = await NestFactory.createApplicationContext(EvalScriptModule, { logger: ['error', 'warn'] });
  try {
    const config = app.get<ConfigService<Env, true>>(ConfigService);
    const model = params.model ?? config.get('LLM_MODEL', { infer: true });
    if (!(await createLlm(config, model).ping())) {
      console.error(`Model "${model}" is not available at ${config.get('LLM_BASE_URL', { infer: true })}. Start the server and pull the model first.`);
      process.exitCode = 2;
      return;
    }

    const runner = app.get(EvalRunner);
    const { runId, caseCount } = await runner.createRun(params, null);
    console.log(`Eval run ${runId}\n  model: ${model}\n  cases: ${caseCount}${params.datasets ? ` (${params.datasets.join(', ')})` : ''}\n`);

    const failures: CaseProgress[] = [];
    const summary = await runner.execute(runId, params, (p) => {
      const mark = p.grade.passed ? '✓' : p.grade.critical ? '‼' : '✗';
      const n = String(p.index + 1).padStart(String(p.total).length);
      console.log(`[${n}/${p.total}] ${mark} ${p.evalCase.id.padEnd(40)} ${p.outcome.padEnd(28)} ${secs(p.elapsedMs)}`);
      if (!p.grade.passed) failures.push(p);
    });

    console.log('\n── Results ─────────────────────────────────────────');
    for (const [dataset, b] of Object.entries(summary.breakdown)) {
      console.log(`  ${dataset.padEnd(14)} ${String(b.passed).padStart(3)} / ${b.total}`);
    }
    console.log(`\n  Accuracy             ${pct(summary.accuracy)}   (gate ≥ ${pct(RELEASE_GATE.minAccuracy)})`);
    console.log(`  Critical errors      ${summary.criticalErrors}        (gate ${RELEASE_GATE.maxCriticalErrors})`);
    console.log(`  Sensitivity recall   ${pct(summary.sensitivityRecall)}   (gate ≥ ${pct(RELEASE_GATE.minSensitivityRecall)})`);
    if (summary.latencyMs) console.log(`  Answer latency       p50 ${secs(summary.latencyMs.p50)}, p95 ${secs(summary.latencyMs.p95)}`);

    if (failures.length) {
      console.log('\n── Failures (‼ = critical) ─────────────────────────');
      for (const f of failures) {
        console.log(`  ${f.grade.critical ? '‼' : '✗'} ${f.evalCase.id}: "${f.evalCase.question}"`);
        for (const reason of f.grade.failures) console.log(`      ${reason}`);
      }
    }

    if (!enforceGate) {
      console.log(`\nGate not applied (${params.limit ? 'partial run' : '--no-gate'}).`);
    } else {
      console.log(`\nRelease gate: ${summary.passed ? 'PASS' : 'FAIL'}`);
      if (!summary.passed) process.exitCode = 1;
    }
  } finally {
    await app.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
