/**
 * OutageZero — Live Reproducible Multi-Agent ML Evaluation Benchmark (`npm run eval`)
 * Runs the EXACT production 4-agent orchestrator across all 6 real outage scenarios
 * against live Gemini API + isolated VM sandbox verifier, and persists `eval/results.json`.
 */

import fs from 'node:fs';
import path from 'node:path';
import { SCENARIOS } from '../engine/scenarios.js';
import { runInvestigation } from '../engine/orchestrator.js';
import { clearServerMemoryForTests } from '../engine/memory.js';

// Load .env.local cleanly without logging secrets
const envPath = path.resolve(process.cwd(), '.env.local');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (!(key in process.env)) process.env[key] = val;
  }
}

function scoreRootCauseMatch(state, groundTruth) {
  const haystack = [
    state.rootCause?.rootCauseSummary || '',
    state.rootCause?.fixStrategy || '',
    state.rootCause?.culpritFile || '',
    ...(state.rootCause?.failureChain || [])
  ]
    .join(' ')
    .toLowerCase();

  const fileHit =
    (state.rootCause?.culpritFile || '').toLowerCase().includes(groundTruth.culpritFile.toLowerCase()) ||
    haystack.includes(groundTruth.culpritFile.toLowerCase());

  const keywordHits = groundTruth.rootCauseKeywords.filter((kw) => haystack.includes(kw.toLowerCase())).length;
  return fileHit && keywordHits >= 2;
}

async function main() {
  clearServerMemoryForTests();
  console.log(`\nRunning OutageZero Live Multi-Agent Eval across ${SCENARIOS.length} real outage scenarios...\n`);

  const cases = [];
  for (let idx = 0; idx < SCENARIOS.length; idx++) {
    const sc = SCENARIOS[idx];
    // Run Scenario #1 with simulateSelfHeal: true to prove live closed-loop self-healing recovery
    const simulateSelfHeal = sc.id === 'pg-pool-exhaustion';
    const state = await runInvestigation({
      scenarioId: sc.id,
      simulateSelfHeal,
      demoMode: false,
      entryPoint: 'eval_benchmark'
    });

    const rcMatch = scoreRootCauseMatch(state, sc.groundTruth);
    const pv = state.patchVerification;
    const beforeFailed = Boolean(pv.before && !pv.before.ok);
    const sandboxVerified = Boolean(pv.verified && beforeFailed);

    const record = {
      scenarioId: sc.id,
      service: sc.service,
      mode: state.mode,
      modelsUsed: state.metrics.modelsUsed,
      rootCauseMatch: rcMatch,
      beforeReproduced: beforeFailed,
      sandboxVerified,
      passedTests: pv.after?.passedTests ?? 0,
      totalTests: pv.after?.totalTests ?? 0,
      attemptsCount: pv.attemptsCount,
      selfHealRetries: state.metrics.selfHealRetries,
      groundingPct: state.citationAudit?.groundingPct ?? 0,
      totalMs: state.metrics.totalMs,
      deterministicToolMs: state.metrics.deterministicToolMs,
      llmMs: state.metrics.llmMs,
      patchModel: pv.modelUsed
    };

    cases.push(record);
    console.log(
      `[${idx + 1}/${SCENARIOS.length}] ${sc.id.padEnd(24)} | RC: ${rcMatch ? 'PASS' : 'MISS'} | VM: ${record.passedTests}/${record.totalTests} (${sandboxVerified ? 'PASS' : 'FAIL'}) | Retries: ${record.selfHealRetries} | Cite: ${record.groundingPct}% | ${record.totalMs}ms (${record.mode})`
    );
  }

  const totalScenarios = cases.length;
  const rcPassed = cases.filter((c) => c.rootCauseMatch).length;
  const vmPassed = cases.filter((c) => c.sandboxVerified).length;
  const liveCount = cases.filter((c) => c.mode === 'live-multi-agent').length;
  const meanGroundingPct = Math.round(cases.reduce((s, c) => s + c.groundingPct, 0) / totalScenarios);
  const meanTotalMs = Math.round(cases.reduce((s, c) => s + c.totalMs, 0) / totalScenarios);
  const meanToolMs = Number((cases.reduce((s, c) => s + c.deterministicToolMs, 0) / totalScenarios).toFixed(2));
  const primaryModel = cases.find((c) => c.modelsUsed.length > 0)?.modelsUsed[0] || 'deterministic-engine';

  const output = {
    generatedAt: new Date().toISOString(),
    summary: {
      totalScenarios,
      liveScenarios: liveCount,
      primaryModel,
      rootCauseAccuracyPct: Math.round((rcPassed / totalScenarios) * 100),
      sandboxPassRatePct: Math.round((vmPassed / totalScenarios) * 100),
      meanGroundingPct,
      meanTotalMs,
      meanToolMs,
      selfHealVerified: cases.some((c) => c.selfHealRetries > 0 && c.sandboxVerified)
    },
    cases
  };

  const outPath = path.resolve(process.cwd(), 'eval', 'results.json');
  fs.writeFileSync(outPath, JSON.stringify(output, null, 2) + '\n', 'utf8');

  console.log('\n=== OutageZero Eval Summary ===');
  console.log(`Root-Cause Accuracy : ${output.summary.rootCauseAccuracyPct}% (${rcPassed}/${totalScenarios})`);
  console.log(`VM Sandbox Pass Rate: ${output.summary.sandboxPassRatePct}% (${vmPassed}/${totalScenarios})`);
  console.log(`Citation Grounding  : ${output.summary.meanGroundingPct}%`);
  console.log(`Self-Heal Recovery  : ${output.summary.selfHealVerified ? 'VERIFIED' : 'NOT TRIGGERED'}`);
  console.log(`Mean Total Latency  : ${output.summary.meanTotalMs} ms (Tools: ${output.summary.meanToolMs} ms)`);
  console.log(`Primary Model       : ${output.summary.primaryModel} (${liveCount}/${totalScenarios} live runs)`);
  console.log(`Saved -> eval/results.json\n`);

  if (vmPassed < totalScenarios) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('Eval benchmark failed:', err);
  process.exitCode = 1;
});
