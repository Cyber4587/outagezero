/**
 * OutageZero — Deterministic Log Forensics & Git Diff Correlator
 * Pure, unit-testable domain tools invoked by Agent 1 (LogForensics) and Agent 2 (CodeDiff Investigator).
 */

const LEVEL_REGEX = /\b(FATAL|ERROR|WARN|INFO|DEBUG)\b/i;
const STATUS_REGEX = /\bstatus[=:]?\s*([1-5]\d{2})\b/i;
const DURATION_REGEX = /\b(?:duration_ms|latency_ms|elapsed_ms)[=:]?\s*(\d+(?:\.\d+)?)\b/i;
const CORR_ID_REGEX = /\b((?:req|evt|trace|job)_[a-zA-Z0-9_-]{3,})\b/;
const ERROR_CODE_REGEX = /\b((?:ERR|POOL|OOM|LEDGER|WEBHOOK)_[A-Z0-9_]+|POOL_EXHAUSTED|OOM_KILLED)\b/;
const STACK_FRAME_REGEX = /at\s+([\w.$<>]+)\s+\(([^():]+):(\d+)(?::(\d+))?\)/;
const TIMESTAMP_REGEX = /(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)/;

/**
 * Deterministic Tool #1: Parse raw production logs into structured RED telemetry,
 * error signatures, correlation IDs, stack frames, and exact line-level evidence citations.
 */
export function parseProductionLogs(logsText = '') {
  const start = performance.now();
  const rawLines = String(logsText || '').replace(/\r\n/g, '\n').split('\n');
  const parsedLines = [];
  const levelCounts = { FATAL: 0, ERROR: 0, WARN: 0, INFO: 0, DEBUG: 0 };
  const statusCounts = {};
  const errorSignatures = {};
  const correlationIds = new Set();
  const stackFrames = [];
  const durations = [];
  let firstErrorLine = null;
  let firstErrorTimestamp = null;

  rawLines.forEach((raw, idx) => {
    const lineNo = idx + 1;
    const text = raw.trim();
    if (!text) return;

    const levelMatch = text.match(LEVEL_REGEX);
    const level = levelMatch ? levelMatch[1].toUpperCase() : 'INFO';
    levelCounts[level] = (levelCounts[level] || 0) + 1;

    const tsMatch = text.match(TIMESTAMP_REGEX);
    const timestamp = tsMatch ? tsMatch[1] : null;

    const statusMatch = text.match(STATUS_REGEX);
    const httpStatus = statusMatch ? Number(statusMatch[1]) : null;
    if (httpStatus) {
      statusCounts[httpStatus] = (statusCounts[httpStatus] || 0) + 1;
    }

    const durMatch = text.match(DURATION_REGEX);
    const durationMs = durMatch ? Number(durMatch[1]) : null;
    if (durationMs !== null) durations.push(durationMs);

    const corrMatch = text.match(CORR_ID_REGEX);
    const correlationId = corrMatch ? corrMatch[1] : null;
    if (correlationId) correlationIds.add(correlationId);

    const errMatch = text.match(ERROR_CODE_REGEX);
    const errorCode = errMatch ? errMatch[1] : null;
    if (errorCode) {
      errorSignatures[errorCode] = (errorSignatures[errorCode] || 0) + 1;
    }

    const frameMatch = text.match(STACK_FRAME_REGEX);
    let stackFrame = null;
    if (frameMatch) {
      stackFrame = {
        fn: frameMatch[1],
        file: frameMatch[2],
        line: Number(frameMatch[3]),
        col: frameMatch[4] ? Number(frameMatch[4]) : 1,
        logLine: lineNo
      };
      stackFrames.push(stackFrame);
    }

    const isError = level === 'ERROR' || level === 'FATAL' || (httpStatus && httpStatus >= 500);
    if (isError && firstErrorLine === null) {
      firstErrorLine = lineNo;
      firstErrorTimestamp = timestamp;
    }

    parsedLines.push({
      lineNo,
      timestamp,
      level,
      httpStatus,
      durationMs,
      correlationId,
      errorCode,
      stackFrame,
      isError,
      text
    });
  });

  const totalEvents = parsedLines.length;
  const errorEvents = parsedLines.filter((l) => l.isError).length;
  const errorRatePct = totalEvents > 0 ? Number(((errorEvents / totalEvents) * 100).toFixed(1)) : 0;
  const peakLatencyMs = durations.length > 0 ? Math.max(...durations) : 0;
  const sortedSignatures = Object.entries(errorSignatures)
    .sort((a, b) => b[1] - a[1])
    .map(([code, count]) => ({ code, count }));

  const primaryErrorCode = sortedSignatures[0]?.code || (errorEvents > 0 ? 'ERR_RUNTIME_FAILURE' : 'NONE');

  // High-signal evidence lines for grounded citations
  const keyEvidenceLines = parsedLines
    .filter((l) => l.level === 'FATAL' || l.level === 'ERROR' || l.stackFrame)
    .slice(0, 6)
    .map((l) => ({
      citation: `[LOG:L${l.lineNo}]`,
      lineNo: l.lineNo,
      level: l.level,
      errorCode: l.errorCode,
      excerpt: l.text.slice(0, 140)
    }));

  const durationMs = Number((performance.now() - start).toFixed(2));
  return {
    toolName: 'parseProductionLogs',
    durationMs,
    totalEvents,
    errorEvents,
    errorRatePct,
    peakLatencyMs,
    levelCounts,
    statusCounts,
    primaryErrorCode,
    errorSignatures: sortedSignatures,
    correlationIds: Array.from(correlationIds),
    stackFrames,
    firstErrorLine,
    firstErrorTimestamp,
    keyEvidenceLines
  };
}

/**
 * Deterministic Tool #2: Parse unified Git diff, map stack frames onto modified lines,
 * run static anti-pattern detectors, and compute an explainable Blast-Radius Score (0-100).
 */
export function analyzeGitDiff(diffText = '', stackFrames = [], sourceCode = '') {
  const start = performance.now();
  const lines = String(diffText || '').replace(/\r\n/g, '\n').split('\n');
  let currentFile = null;
  let newLineNum = 0;
  let oldLineNum = 0;
  const hunks = [];
  const addedLines = [];
  const removedLines = [];
  const changedFiles = new Set();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith('+++ b/')) {
      currentFile = line.slice(6).trim();
      changedFiles.add(currentFile);
      continue;
    }
    if (line.startsWith('+++ ') && !line.includes('/dev/null')) {
      currentFile = line.slice(4).trim().replace(/^b\//, '');
      changedFiles.add(currentFile);
      continue;
    }
    const hunkMatch = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
    if (hunkMatch) {
      oldLineNum = Number(hunkMatch[1]);
      newLineNum = Number(hunkMatch[3]);
      hunks.push({
        file: currentFile,
        oldStart: oldLineNum,
        newStart: newLineNum,
        header: line,
        diffLineNo: i + 1
      });
      continue;
    }
    if (line.startsWith('+') && !line.startsWith('+++')) {
      addedLines.push({
        file: currentFile,
        lineNo: newLineNum,
        diffLineNo: i + 1,
        code: line.slice(1)
      });
      newLineNum += 1;
    } else if (line.startsWith('-') && !line.startsWith('---')) {
      removedLines.push({
        file: currentFile,
        lineNo: oldLineNum,
        diffLineNo: i + 1,
        code: line.slice(1)
      });
      oldLineNum += 1;
    } else if (hunks.length > 0 && !line.startsWith('diff ') && !line.startsWith('index ') && !line.startsWith('---')) {
      oldLineNum += 1;
      newLineNum += 1;
    }
  }

  // Correlate stack frames directly with changed files and proximity to modified lines
  const correlatedFrames = [];
  for (const frame of stackFrames || []) {
    const matchesFile = Array.from(changedFiles).some(
      (f) => f && (f === frame.file || f.endsWith(frame.file) || frame.file.endsWith(f))
    );
    const nearbyAdded = addedLines.filter(
      (a) => a.file && (a.file === frame.file || a.file.endsWith(frame.file)) && Math.abs(a.lineNo - frame.line) <= 10
    );
    if (matchesFile || nearbyAdded.length > 0) {
      correlatedFrames.push({
        file: frame.file,
        stackLine: frame.line,
        fn: frame.fn,
        logLine: frame.logLine,
        directHunkOverlap: nearbyAdded.length > 0,
        nearestChangedLine: nearbyAdded[0]?.lineNo ?? addedLines[0]?.lineNo ?? frame.line
      });
    }
  }

  // Deterministic anti-pattern detectors across source + diff
  const fullCode = String(sourceCode || '') + '\n' + addedLines.map((a) => a.code).join('\n');
  const antiPatterns = [];

  if (/\.acquire\s*\(|\.connect\s*\(/.test(fullCode) && /throw\s+/.test(fullCode) && !/\bfinally\s*\{/.test(sourceCode || '')) {
    antiPatterns.push({
      id: 'RESOURCE_LEAK_NO_FINALLY',
      severity: 'CRITICAL',
      title: 'Early throw before connection release (missing try/finally)',
      citation: addedLines[0] ? `[DIFF:${addedLines[0].file}:L${addedLines[0].lineNo}]` : '[DIFF:L1]',
      detail: 'Acquired pool/DB connection can throw prior to release() without a finally block or ROLLBACK handler.'
    });
  }

  if (/processedEvents|idempoten/i.test(fullCode) && /status\s*=\s*500|ERR_DUPLICATE/i.test(fullCode)) {
    antiPatterns.push({
      id: 'NON_IDEMPOTENT_WEBHOOK_500',
      severity: 'CRITICAL',
      title: 'Duplicate webhook throws 500 & mutates state before idempotency check',
      citation: addedLines[0] ? `[DIFF:${addedLines[0].file}:L${addedLines[0].lineNo}]` : '[DIFF:L1]',
      detail: 'Returning 500 on duplicate webhook deliveries triggers exponential provider retry storms and double-credits.'
    });
  }

  if (/keys\s*\[\s*0\s*\]/.test(fullCode) && /kid|jwks/i.test(fullCode)) {
    antiPatterns.push({
      id: 'HARDCODED_JWKS_INDEX_ZERO',
      severity: 'CRITICAL',
      title: 'Hardcoded keys[0] lookup breaks JWKS key rotation',
      citation: addedLines[0] ? `[DIFF:${addedLines[0].file}:L${addedLines[0].lineNo}]` : '[DIFF:L1]',
      detail: 'Indexing keys[0] rejects all valid tokens signed by previous active keys during rotation windows.'
    });
  }

  if (/new\s+Map\s*\(/.test(fullCode) && /\.set\s*\(/.test(fullCode) && !/\.delete\s*\(/.test(sourceCode || '')) {
    antiPatterns.push({
      id: 'UNBOUNDED_IN_MEMORY_MAP',
      severity: 'HIGH',
      title: 'Unbounded Map growth without TTL/LRU eviction',
      citation: addedLines[0] ? `[DIFF:${addedLines[0].file}:L${addedLines[0].lineNo}]` : '[DIFF:L1]',
      detail: 'Entries are inserted into Map without deletion/eviction, leading to heap exhaustion.'
    });
  }

  if (/author\.handle/.test(fullCode) && !/author\s*\?\.|author\s*&&/.test(sourceCode || '')) {
    antiPatterns.push({
      id: 'UNSAFE_NULL_DEREFERENCE',
      severity: 'HIGH',
      title: 'Unchecked nullable property chain (author.handle)',
      citation: addedLines[0] ? `[DIFF:${addedLines[0].file}:L${addedLines[0].lineNo}]` : '[DIFF:L1]',
      detail: 'Soft-deleted null parent object causes runtime TypeError (500).'
    });
  }

  if (/\/\s*100/.test(fullCode) && /\*\s*100/.test(fullCode) && !/Math\.round/.test(sourceCode || '')) {
    antiPatterns.push({
      id: 'FLOAT_CURRENCY_DRIFT',
      severity: 'HIGH',
      title: 'IEEE-754 floating-point arithmetic on currency cents',
      citation: addedLines[0] ? `[DIFF:${addedLines[0].file}:L${addedLines[0].lineNo}]` : '[DIFF:L1]',
      detail: 'Dividing/multiplying cents as floats introduces binary precision drift.'
    });
  }

  // Deterministic Blast-Radius Score (0-100) with transparent breakdown
  let score = 20;
  const factors = [];
  if (correlatedFrames.length > 0) {
    score += 30;
    factors.push('+30 Direct stack-trace overlap with modified commit file');
  }
  if (antiPatterns.some((p) => p.severity === 'CRITICAL')) {
    score += 28;
    factors.push('+28 Critical production anti-pattern detected in diff');
  } else if (antiPatterns.length > 0) {
    score += 18;
    factors.push('+18 High-severity static pattern detected in diff');
  }
  if (addedLines.length >= 4) {
    score += 10;
    factors.push(`+10 Substantive logic change (${addedLines.length} added / ${removedLines.length} removed lines)`);
  }
  if (changedFiles.size > 0) {
    score += 6;
    factors.push(`+6 Production service path (${Array.from(changedFiles)[0]})`);
  }
  const blastRadiusScore = Math.min(99, score);

  const durationMs = Number((performance.now() - start).toFixed(2));
  return {
    toolName: 'analyzeGitDiff',
    durationMs,
    changedFiles: Array.from(changedFiles),
    hunkCount: hunks.length,
    addedCount: addedLines.length,
    removedCount: removedLines.length,
    addedLines: addedLines.slice(0, 20),
    removedLines: removedLines.slice(0, 20),
    correlatedFrames,
    antiPatterns,
    blastRadiusScore,
    blastRadiusFactors: factors
  };
}
