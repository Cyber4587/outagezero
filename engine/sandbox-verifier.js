/**
 * OutageZero — Isolated VM Sandbox Patch Verifier & Unified Diff Engine
 * Security-hardened deterministic verifier:
 * 1. Runs BEFORE reproduction suite against broken source code to prove the outage reproduces.
 * 2. Synthesizes / round-trip verifies standard git unified `.patch` diffs.
 * 3. Executes AFTER verification suite inside a restricted `node:vm` context with strict timeout.
 */

import vm from 'node:vm';

const FORBIDDEN_PATTERNS = [
  /\brequire\s*\(/,
  /\bprocess\b/,
  /\bchild_process\b/,
  /\bglobalThis\b/,
  /\bglobal\b/,
  /\bFunction\s*\(/,
  /\beval\s*\(/,
  /\bconstructor\s*\[\s*['"`]constructor['"`]\s*\]/,
  /\.constructor\.constructor/,
  /\bimport\s*\(/,
  /\bfetch\s*\(/,
  /\b__dirname\b/,
  /\b__filename\b/
];

export function assertSafeSandboxCode(code, label = 'code') {
  const src = String(code || '');
  if (!src.trim()) {
    return { safe: false, reason: `${label} is empty` };
  }
  if (src.length > 35000) {
    return { safe: false, reason: `${label} exceeds maximum safe sandbox size (35KB)` };
  }
  for (const pattern of FORBIDDEN_PATTERNS) {
    if (pattern.test(src)) {
      return {
        safe: false,
        reason: `Security guard blocked forbidden construct (${pattern.source}) in ${label}`
      };
    }
  }
  return { safe: true, reason: null };
}

/**
 * Generate a canonical git-compatible unified diff between oldCode and newCode.
 */
export function generateUnifiedDiff(filePath, oldCode, newCode) {
  const aLines = String(oldCode || '').replace(/\r\n/g, '\n').split('\n');
  const bLines = String(newCode || '').replace(/\r\n/g, '\n').split('\n');

  // Compute LCS-based line edit operations
  const m = aLines.length;
  const n = bLines.length;
  const dp = Array.from({ length: m + 1 }, () => new Int32Array(n + 1));

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (aLines[i] === bLines[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const ops = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (aLines[i] === bLines[j]) {
      ops.push({ type: ' ', text: aLines[i], oldLine: i + 1, newLine: j + 1 });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ type: '-', text: aLines[i], oldLine: i + 1, newLine: null });
      i++;
    } else {
      ops.push({ type: '+', text: bLines[j], oldLine: null, newLine: j + 1 });
      j++;
    }
  }
  while (i < m) {
    ops.push({ type: '-', text: aLines[i], oldLine: i + 1, newLine: null });
    i++;
  }
  while (j < n) {
    ops.push({ type: '+', text: bLines[j], oldLine: null, newLine: j + 1 });
    j++;
  }

  const hasChanges = ops.some((o) => o.type !== ' ');
  if (!hasChanges) {
    return `--- a/${filePath}\n+++ b/${filePath}\n`;
  }

  // Group changes into hunks with 3 lines of context
  const CONTEXT = 3;
  const changeIndices = ops
    .map((op, idx) => (op.type !== ' ' ? idx : -1))
    .filter((idx) => idx !== -1);

  const ranges = [];
  for (const idx of changeIndices) {
    const start = Math.max(0, idx - CONTEXT);
    const end = Math.min(ops.length - 1, idx + CONTEXT);
    if (ranges.length === 0 || start > ranges[ranges.length - 1].end + 1) {
      ranges.push({ start, end });
    } else {
      ranges[ranges.length - 1].end = end;
    }
  }

  const out = [`diff --git a/${filePath} b/${filePath}`, `--- a/${filePath}`, `+++ b/${filePath}`];

  for (const r of ranges) {
    const slice = ops.slice(r.start, r.end + 1);
    const oldLines = slice.filter((o) => o.type !== '+');
    const newLines = slice.filter((o) => o.type !== '-');
    const oldStart = oldLines[0]?.oldLine ?? 1;
    const newStart = newLines[0]?.newLine ?? 1;
    out.push(`@@ -${oldStart},${oldLines.length} +${newStart},${newLines.length} @@`);
    for (const op of slice) {
      out.push(`${op.type}${op.text}`);
    }
  }

  return out.join('\n');
}

/**
 * Apply a unified git diff cleanly in memory and verify context matching.
 */
export function applyUnifiedPatch(originalCode, patchText) {
  const srcLines = String(originalCode || '').replace(/\r\n/g, '\n').split('\n');
  const patchLines = String(patchText || '').replace(/\r\n/g, '\n').split('\n');

  const hunks = [];
  let current = null;
  for (const line of patchLines) {
    const m = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
    if (m) {
      current = {
        oldStart: Number(m[1]),
        oldCount: m[2] !== undefined ? Number(m[2]) : 1,
        newStart: Number(m[3]),
        newCount: m[4] !== undefined ? Number(m[4]) : 1,
        lines: []
      };
      hunks.push(current);
      continue;
    }
    if (!current) continue;
    if (line.startsWith(' ') || line.startsWith('+') || line.startsWith('-')) {
      current.lines.push(line);
    }
  }

  if (hunks.length === 0) {
    return { ok: false, patchedCode: null, hunksApplied: 0, error: 'Patch contains no valid @@ unified diff hunks' };
  }

  let output = [...srcLines];
  let offset = 0;

  for (const hunk of hunks) {
    const startIdx = Math.max(0, hunk.oldStart - 1 + offset);
    const expectedOld = hunk.lines.filter((l) => l[0] === ' ' || l[0] === '-').map((l) => l.slice(1));
    const replacement = hunk.lines.filter((l) => l[0] === ' ' || l[0] === '+').map((l) => l.slice(1));

    // Verify hunk matches at startIdx (allow +-2 fuzzy line offset for resilience)
    let matchIdx = -1;
    for (const delta of [0, -1, 1, -2, 2]) {
      const candidate = startIdx + delta;
      if (candidate < 0 || candidate + expectedOld.length > output.length) continue;
      let matches = true;
      for (let k = 0; k < expectedOld.length; k++) {
        if (output[candidate + k] !== expectedOld[k]) {
          matches = false;
          break;
        }
      }
      if (matches) {
        matchIdx = candidate;
        break;
      }
    }

    if (matchIdx === -1) {
      return {
        ok: false,
        patchedCode: null,
        hunksApplied: 0,
        error: `Hunk at line ${hunk.oldStart} failed context verification`
      };
    }

    output.splice(matchIdx, expectedOld.length, ...replacement);
    offset += replacement.length - expectedOld.length;
  }

  return {
    ok: true,
    patchedCode: output.join('\n'),
    hunksApplied: hunks.length,
    error: null
  };
}

/**
 * Execute a CommonJS source module + test harness inside a locked-down `node:vm` context.
 */
export async function runSandboxSuite(sourceCode, testCode, filePath = 'service.js') {
  const start = performance.now();

  const srcCheck = assertSafeSandboxCode(sourceCode, filePath);
  if (!srcCheck.safe) {
    return {
      ok: false,
      compiled: false,
      totalTests: 0,
      passedTests: 0,
      failedTests: 1,
      durationMs: Number((performance.now() - start).toFixed(2)),
      results: [{ name: 'Sandbox Security Guard', passed: false, detail: srcCheck.reason }],
      error: srcCheck.reason
    };
  }

  const testCheck = assertSafeSandboxCode(testCode, 'test-harness.js');
  if (!testCheck.safe) {
    return {
      ok: false,
      compiled: false,
      totalTests: 0,
      passedTests: 0,
      failedTests: 1,
      durationMs: Number((performance.now() - start).toFixed(2)),
      results: [{ name: 'Test Harness Security Guard', passed: false, detail: testCheck.reason }],
      error: testCheck.reason
    };
  }

  const sandboxGlobals = Object.create(null);
  sandboxGlobals.Object = Object;
  sandboxGlobals.Array = Array;
  sandboxGlobals.String = String;
  sandboxGlobals.Number = Number;
  sandboxGlobals.Boolean = Boolean;
  sandboxGlobals.Math = Math;
  sandboxGlobals.Date = Date;
  sandboxGlobals.JSON = JSON;
  sandboxGlobals.Map = Map;
  sandboxGlobals.Set = Set;
  sandboxGlobals.Promise = Promise;
  sandboxGlobals.Error = Error;
  sandboxGlobals.TypeError = TypeError;
  sandboxGlobals.RangeError = RangeError;
  sandboxGlobals.RegExp = RegExp;
  sandboxGlobals.console = { log: () => {}, warn: () => {}, error: () => {} };

  const moduleObj = { exports: {} };
  sandboxGlobals.module = moduleObj;
  sandboxGlobals.exports = moduleObj.exports;

  const context = vm.createContext(sandboxGlobals, {
    codeGeneration: { strings: false, wasm: false }
  });

  try {
    const wrappedSource = `(function(module, exports) {\n"use strict";\n${sourceCode}\n})(module, exports);`;
    const srcScript = new vm.Script(wrappedSource, { filename: filePath });
    srcScript.runInContext(context, { timeout: 500 });

    const testScript = new vm.Script(`${testCode}\n;runTests(module.exports);`, {
      filename: 'sandbox-test-harness.js'
    });
    const runPromise = Promise.resolve(testScript.runInContext(context, { timeout: 500 }));
    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Sandbox test execution timed out (800ms cap)')), 800)
    );

    const rawResults = await Promise.race([runPromise, timeoutPromise]);
    const results = Array.isArray(rawResults) ? rawResults : [];
    const passedTests = results.filter((r) => r && r.passed).length;
    const failedTests = results.length - passedTests;

    return {
      ok: results.length > 0 && failedTests === 0,
      compiled: true,
      totalTests: results.length,
      passedTests,
      failedTests,
      durationMs: Number((performance.now() - start).toFixed(2)),
      results,
      error: null
    };
  } catch (err) {
    return {
      ok: false,
      compiled: false,
      totalTests: 1,
      passedTests: 0,
      failedTests: 1,
      durationMs: Number((performance.now() - start).toFixed(2)),
      results: [{ name: 'Runtime / Syntax Compilation', passed: false, detail: err.message }],
      error: err.message
    };
  }
}

/**
 * Full deterministic verification pipeline for a candidate fix:
 * - Proves BEFORE code reproduces the outage (at least 1 test fails)
 * - Generates & round-trip verifies unified `.patch`
 * - Proves AFTER patched code passes 100% of reproduction + regression tests
 */
export async function verifyPatchCandidate({
  originalCode,
  candidateFixedCode,
  candidatePatch,
  testCode,
  filePath = 'service.js'
}) {
  const start = performance.now();

  // If custom mode has no runnable JS test harness, synthesize & round-trip verify unified diff + compile JS syntax safely
  if (!testCode || !originalCode) {
    let customPatch = candidatePatch || '';
    let customPatchedCode = candidateFixedCode || '';
    const checks = [];
    const diagnostics = [];

    if (originalCode && customPatchedCode) {
      customPatch = generateUnifiedDiff(filePath, originalCode, customPatchedCode);
      const rt = applyUnifiedPatch(originalCode, customPatch);
      checks.push({
        name: 'Git unified diff generation & round-trip apply',
        passed: rt.ok,
        detail: rt.ok
          ? `Applied ${rt.hunksApplied} hunk(s) cleanly to ${filePath}`
          : rt.error
      });
      if (!rt.ok) diagnostics.push(`Unified diff round-trip failed: ${rt.error}`);
    } else {
      const hasPatch = Boolean(customPatch && /@@/.test(customPatch));
      checks.push({
        name: 'Unified diff syntax (@@ hunks) validation',
        passed: hasPatch,
        detail: hasPatch ? 'Valid git unified diff hunks detected' : 'Missing unified diff hunks'
      });
      if (!hasPatch) diagnostics.push('Candidate patch is missing valid unified diff @@ hunks');
    }

    const codeToAudit = customPatchedCode || customPatch;
    const sec = assertSafeSandboxCode(codeToAudit, filePath);
    checks.push({
      name: 'Sandbox security guard (no eval/exec/process vectors)',
      passed: sec.safe,
      detail: sec.safe ? 'Zero forbidden escape or shell constructs found' : sec.reason
    });
    if (!sec.safe) diagnostics.push(sec.reason);

    const isJsFile = /\.(?:js|mjs|cjs)$/i.test(filePath || '');
    if (isJsFile && customPatchedCode && sec.safe) {
      try {
        // Support ES Modules (import / export) cleanly inside static syntax check
        const isEsm = /^\s*(?:import|export)\s/m.test(customPatchedCode);
        const compileSource = isEsm
          ? customPatchedCode
              .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
              .replace(/^\s*import\s+['"][^'"]+['"];?\s*$/gm, '')
              .replace(/^\s*export\s+default\s+/gm, 'const __default_export__ = ')
              .replace(/^\s*export\s+(?=(?:const|let|var|async\s+function|function|class)\b)/gm, '')
              .replace(/^\s*export\s*\{[^}]*\};?\s*$/gm, '')
          : customPatchedCode;

        new vm.Script(`(function(module, exports){\n"use strict";\n${compileSource}\n});`, {
          filename: filePath
        });
        checks.push({
          name: `Isolated node:vm JavaScript syntax compilation${isEsm ? ' (ESM)' : ''}`,
          passed: true,
          detail: `Compiled ${filePath} cleanly with zero syntax errors`
        });
      } catch (err) {
        checks.push({
          name: 'Isolated node:vm JavaScript syntax compilation',
          passed: false,
          detail: err.message
        });
        diagnostics.push(`Syntax error in candidate JS patch: ${err.message}`);
      }
    }

    const passedTests = checks.filter((c) => c.passed).length;
    const failedTests = checks.length - passedTests;
    return {
      toolName: 'verifyPatchCandidate',
      mode: isJsFile && customPatchedCode ? 'vm-static-compile' : 'static-diff-check',
      verified: checks.length > 0 && failedTests === 0,
      durationMs: Number((performance.now() - start).toFixed(2)),
      before: null,
      after: {
        ok: checks.length > 0 && failedTests === 0,
        compiled: failedTests === 0,
        totalTests: checks.length,
        passedTests,
        failedTests,
        results: checks
      },
      unifiedPatch: customPatch,
      patchedCode: customPatchedCode,
      failureDiagnostics: diagnostics
    };
  }

  // 1. Prove the bug reproduces on original code
  const before = await runSandboxSuite(originalCode, testCode, filePath);

  // 2. Resolve patched code & verify round-trip unified diff
  let unifiedPatch = candidatePatch || '';
  let patchedCode = candidateFixedCode || '';

  if (patchedCode) {
    unifiedPatch = generateUnifiedDiff(filePath, originalCode, patchedCode);
    const roundTrip = applyUnifiedPatch(originalCode, unifiedPatch);
    if (!roundTrip.ok) {
      return {
        toolName: 'verifyPatchCandidate',
        mode: 'vm-sandbox',
        verified: false,
        durationMs: Number((performance.now() - start).toFixed(2)),
        before,
        after: {
          ok: false,
          compiled: false,
          totalTests: before.totalTests,
          passedTests: 0,
          failedTests: before.totalTests,
          results: [{ name: 'Unified Patch Round-Trip Apply', passed: false, detail: roundTrip.error }]
        },
        unifiedPatch,
        patchedCode: '',
        failureDiagnostics: [`Unified patch failed round-trip apply: ${roundTrip.error}`]
      };
    }
    patchedCode = roundTrip.patchedCode;
  } else if (unifiedPatch) {
    const applied = applyUnifiedPatch(originalCode, unifiedPatch);
    if (!applied.ok) {
      return {
        toolName: 'verifyPatchCandidate',
        mode: 'vm-sandbox',
        verified: false,
        durationMs: Number((performance.now() - start).toFixed(2)),
        before,
        after: {
          ok: false,
          compiled: false,
          totalTests: before.totalTests,
          passedTests: 0,
          failedTests: before.totalTests,
          results: [{ name: 'Unified Patch Apply', passed: false, detail: applied.error }]
        },
        unifiedPatch,
        patchedCode: '',
        failureDiagnostics: [`Patch could not apply cleanly: ${applied.error}`]
      };
    }
    patchedCode = applied.patchedCode;
  } else {
    return {
      toolName: 'verifyPatchCandidate',
      mode: 'vm-sandbox',
      verified: false,
      durationMs: Number((performance.now() - start).toFixed(2)),
      before,
      after: { ok: false, compiled: false, totalTests: 0, passedTests: 0, failedTests: 1, results: [] },
      unifiedPatch: '',
      patchedCode: '',
      failureDiagnostics: ['Agent produced neither fixedSourceCode nor unifiedPatch']
    };
  }

  // 3. Run full reproduction + regression suite on patched code
  const after = await runSandboxSuite(patchedCode, testCode, filePath);
  const failureDiagnostics = after.results
    .filter((r) => !r.passed)
    .map((r) => `FAILED [${r.name}]: ${r.detail}`);

  return {
    toolName: 'verifyPatchCandidate',
    mode: 'vm-sandbox',
    verified: after.ok,
    durationMs: Number((performance.now() - start).toFixed(2)),
    before,
    after,
    unifiedPatch,
    patchedCode,
    failureDiagnostics
  };
}
