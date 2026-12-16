import test from 'node:test';
import assert from 'node:assert/strict';

import { SCENARIOS, getScenarioById } from '../engine/scenarios.js';
import { parseProductionLogs, analyzeGitDiff } from '../engine/forensics.js';
import {
  assertSafeSandboxCode,
  generateUnifiedDiff,
  applyUnifiedPatch,
  runSandboxSuite,
  verifyPatchCandidate
} from '../engine/sandbox-verifier.js';
import {
  buildIncidentFingerprint,
  lookupIncidentMemory,
  recordIncidentMemory,
  clearServerMemoryForTests
} from '../engine/memory.js';
import { runInvestigation } from '../engine/orchestrator.js';
import { validatePublicUrl } from '../api/probe-url.js';

test('parseProductionLogs extracts RED telemetry, stack frames, and error signatures', () => {
  const sc = getScenarioById('pg-pool-exhaustion');
  const rep = parseProductionLogs(sc.logs);
  assert.equal(rep.totalEvents, 11);
  assert.ok(rep.errorEvents >= 6);
  assert.ok(rep.errorRatePct > 50);
  assert.equal(rep.peakLatencyMs, 5011);
  assert.ok(rep.stackFrames.length >= 6);
  assert.equal(rep.stackFrames[0].file, 'services/checkout-service.js');
  assert.ok(rep.correlationIds.includes('req_8a106'));
});

test('analyzeGitDiff maps stack frames onto diff hunks and detects critical anti-patterns', () => {
  for (const sc of SCENARIOS) {
    const logs = parseProductionLogs(sc.logs);
    const diff = analyzeGitDiff(sc.gitDiff, logs.stackFrames, sc.sourceCode);
    assert.ok(diff.changedFiles.includes(sc.filePath), `${sc.id}: should detect changed file`);
    assert.ok(diff.antiPatterns.length >= 1, `${sc.id}: should detect at least one anti-pattern`);
    assert.ok(diff.blastRadiusScore >= 60 && diff.blastRadiusScore <= 99, `${sc.id}: valid blast radius`);
  }
});

test('generateUnifiedDiff and applyUnifiedPatch round-trip accurately across all 6 scenarios', () => {
  for (const sc of SCENARIOS) {
    const patch = generateUnifiedDiff(sc.filePath, sc.sourceCode, sc.goldenFixedCode);
    assert.match(patch, /^diff --git /);
    assert.match(patch, /@@ -\d+/);
    const applied = applyUnifiedPatch(sc.sourceCode, patch);
    assert.equal(applied.ok, true, `${sc.id}: patch should apply cleanly (${applied.error})`);
    assert.equal(applied.patchedCode, sc.goldenFixedCode, `${sc.id}: round-trip code must match exactly`);
  }
});

test('Real VM sandbox reproduces outage BEFORE patch and passes 100% AFTER golden patch across all 6 scenarios', async () => {
  for (const sc of SCENARIOS) {
    const before = await runSandboxSuite(sc.sourceCode, sc.testCode, sc.filePath);
    assert.equal(before.ok, false, `${sc.id}: broken code MUST fail reproduction harness`);
    assert.ok(before.failedTests >= 1, `${sc.id}: must have >= 1 failing test before fix`);

    const verification = await verifyPatchCandidate({
      originalCode: sc.sourceCode,
      candidateFixedCode: sc.goldenFixedCode,
      testCode: sc.testCode,
      filePath: sc.filePath
    });
    assert.equal(verification.verified, true, `${sc.id}: golden patch MUST verify PASS`);
    assert.equal(verification.after.failedTests, 0, `${sc.id}: zero failing tests after patch`);
    assert.equal(verification.after.passedTests, verification.after.totalTests);
  }
});

test('Real VM sandbox catches all 3 flagship flawed Attempt-1 candidates for self-healing', async () => {
  for (const id of ['pg-pool-exhaustion', 'stripe-webhook-cascade', 'jwt-key-rotation']) {
    const sc = getScenarioById(id);
    const attempt1 = await verifyPatchCandidate({
      originalCode: sc.sourceCode,
      candidateFixedCode: sc.flawedFixedCode,
      testCode: sc.testCode,
      filePath: sc.filePath
    });
    assert.equal(attempt1.verified, false, `${id}: flawed Attempt-1 MUST be caught by sandbox`);
    assert.ok(attempt1.failureDiagnostics.length >= 1, `${id}: must return actionable failure diagnostics`);
  }
});

test('Sandbox security guard strictly blocks dangerous escape/IO vectors', async () => {
  const maliciousSamples = [
    'const fs = require("fs"); module.exports = {};',
    'const env = process.env; module.exports = {};',
    'const x = eval("1+1"); module.exports = {};',
    'const fn = new Function("return 1"); module.exports = {};',
    'const r = ({}).constructor.constructor("return process")(); module.exports = {};',
    'fetch("https://evil.example"); module.exports = {};'
  ];

  for (const sample of maliciousSamples) {
    const check = assertSafeSandboxCode(sample, 'malicious.js');
    assert.equal(check.safe, false, `Must block: ${sample}`);
    const run = await runSandboxSuite(sample, 'async function runTests(){ return []; }', 'malicious.js');
    assert.equal(run.ok, false);
    assert.equal(run.compiled, false);
  }
});

test('Persistent incident memory fingerprints and recalls recurring outages', () => {
  clearServerMemoryForTests();
  const fp = buildIncidentFingerprint({
    service: 'checkout-api',
    primaryErrorCode: 'POOL_EXHAUSTED',
    filePath: 'services/checkout-service.js',
    antiPatterns: [{ id: 'RESOURCE_LEAK_NO_FINALLY' }]
  });

  const miss = lookupIncidentMemory(fp, []);
  assert.equal(miss.hit, false);

  const saved = recordIncidentMemory({
    id: 'inc_test1',
    fingerprint: fp,
    rootCause: 'Missing finally block leaked connections',
    fixSummary: 'Wrap query in try/catch ROLLBACK/finally release()',
    verified: true
  });

  const hit = lookupIncidentMemory(fp, [saved]);
  assert.equal(hit.hit, true);
  assert.ok(hit.similarityPct >= 90);
  assert.equal(hit.matchedIncident.signature, 'checkout-api::POOL_EXHAUSTED');
});

test('Full 4-agent DAG orchestrator runs self-healing retry loop and emits ordered trace events', async () => {
  clearServerMemoryForTests();
  const events = [];
  const state = await runInvestigation(
    {
      scenarioId: 'pg-pool-exhaustion',
      simulateSelfHeal: true,
      demoMode: true,
      entryPoint: 'unit_test'
    },
    (evt) => events.push(evt)
  );

  assert.equal(state.patchVerification.verified, true);
  assert.equal(state.metrics.selfHealRetries, 1);
  assert.equal(state.patchVerification.attemptsCount, 2);
  assert.equal(state.citationAudit.groundingPct, 100);
  assert.ok(events.some((e) => e.type === 'run_started'));
  assert.ok(events.some((e) => e.type === 'verification_fail'));
  assert.ok(events.some((e) => e.type === 'self_heal_retry'));
  assert.ok(events.some((e) => e.type === 'run_complete'));

  // Re-running with saved memory record should yield a MEMORY HIT
  const run2 = await runInvestigation({
    scenarioId: 'pg-pool-exhaustion',
    simulateSelfHeal: false,
    demoMode: true,
    memoryBank: [state.savedMemoryRecord],
    entryPoint: 'unit_test_recall'
  });
  assert.equal(run2.memoryLookup.hit, true);
  assert.ok(run2.memoryLookup.similarityPct >= 90);
});

test('Custom Mode synthesizes canonical git diff, verifies JS syntax in node:vm, and rejects broken syntax', async () => {
  const original = 'function reserve(cat, sku) {\n  return cat[sku].qty;\n}\nmodule.exports = { reserve };';
  const fixed = 'function reserve(cat, sku) {\n  if (!cat || !cat[sku]) return 0;\n  return cat[sku].qty;\n}\nmodule.exports = { reserve };';

  const passRes = await verifyPatchCandidate({
    originalCode: original,
    candidateFixedCode: fixed,
    candidatePatch: '',
    testCode: '',
    filePath: 'services/stock-sync.js'
  });
  assert.equal(passRes.verified, true);
  assert.equal(passRes.after.passedTests, 3);
  assert.match(passRes.unifiedPatch, /^diff --git a\/services\/stock-sync\.js b\/services\/stock-sync\.js/);

  const brokenSyntax = 'function reserve(cat, sku) {\n  if (!cat return 0;\n}';
  const failRes = await verifyPatchCandidate({
    originalCode: original,
    candidateFixedCode: brokenSyntax,
    candidatePatch: '',
    testCode: '',
    filePath: 'services/stock-sync.js'
  });
  assert.equal(failRes.verified, false);
  assert.ok(failRes.failureDiagnostics.some((d) => d.includes('Syntax error')));
});

test('Custom Mode supports non-JS files without false JS compilation errors', async () => {
  const pyOrig = 'def get_qty(cat, sku):\n    return cat[sku]\n';
  const pyFixed = 'def get_qty(cat, sku):\n    return cat.get(sku, 0)\n';
  const res = await verifyPatchCandidate({
    originalCode: pyOrig,
    candidateFixedCode: pyFixed,
    candidatePatch: '',
    testCode: '',
    filePath: 'services/stock_sync.py'
  });
  assert.equal(res.verified, true);
  assert.equal(res.after.passedTests, 2);
});

test('Custom Mode supports ES Module (import/export) files cleanly in node:vm syntax verification', async () => {
  const esmOrig = "import { BEATS } from '../data/presets.js';\nexport function calc(w, wpm) {\n  return (w / wpm) * 60;\n}\n";
  const esmFixed = "import { BEATS } from '../data/presets.js';\nexport function calc(w, wpm) {\n  const safeWpm = wpm > 0 ? wpm : 140;\n  return (w / safeWpm) * 60;\n}\n";
  const res = await verifyPatchCandidate({
    originalCode: esmOrig,
    candidateFixedCode: esmFixed,
    candidatePatch: '',
    testCode: '',
    filePath: 'src/engine/analyzer.js'
  });
  assert.equal(res.verified, true);
  assert.equal(res.after.passedTests, 3);
  assert.match(res.unifiedPatch, /^diff --git a\/src\/engine\/analyzer\.js/);
});

test('Live URL Probe SSRF guard blocks loopback, private LAN, metadata IPs, and non-http schemes', () => {
  assert.equal(validatePublicUrl('https://binlens.vercel.app').ok, true);
  assert.equal(validatePublicUrl('binlens.vercel.app').ok, true);
  for (const bad of [
    'http://localhost:3000',
    'http://127.0.0.1/admin',
    'http://169.254.169.254/latest/meta-data',
    'http://10.0.0.1',
    'http://192.168.1.1',
    'file:///etc/passwd',
    'javascript:alert(1)'
  ]) {
    assert.equal(validatePublicUrl(bad).ok, false, `Must block SSRF target: ${bad}`);
  }
});
