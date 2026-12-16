/**
 * OutageZero — Persistent Incident Memory & Fingerprinting Engine
 * Combines a lightweight server-side ring buffer with client-passed memoryBank (localStorage)
 * so incident recall persists seamlessly across stateless Vercel serverless invocations.
 */

const serverMemoryStore = [];
const MAX_MEMORY_ENTRIES = 25;

export function buildIncidentFingerprint({ service, primaryErrorCode, filePath, antiPatterns = [] }) {
  const tokens = new Set();
  const addTokens = (val) => {
    String(val || '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 2)
      .forEach((t) => tokens.add(t));
  };

  addTokens(service);
  addTokens(primaryErrorCode);
  addTokens(filePath);
  for (const p of antiPatterns) {
    addTokens(p.id || p);
  }

  const sorted = Array.from(tokens).sort();
  return {
    signature: `${(service || 'custom').toLowerCase()}::${(primaryErrorCode || 'UNKNOWN').toUpperCase()}`,
    tokens: sorted
  };
}

function jaccard(aTokens, bTokens) {
  if (!aTokens.length || !bTokens.length) return 0;
  const setA = new Set(aTokens);
  const setB = new Set(bTokens);
  let inter = 0;
  for (const t of setA) {
    if (setB.has(t)) inter += 1;
  }
  const union = setA.size + setB.size - inter;
  return union > 0 ? inter / union : 0;
}

export function lookupIncidentMemory(fingerprint, clientMemoryBank = []) {
  const start = performance.now();
  const combined = [...(Array.isArray(clientMemoryBank) ? clientMemoryBank : []), ...serverMemoryStore];

  let bestMatch = null;
  let bestScore = 0;

  for (const entry of combined) {
    if (!entry || !Array.isArray(entry.tokens)) continue;
    const score =
      entry.signature === fingerprint.signature
        ? Math.max(0.92, jaccard(fingerprint.tokens, entry.tokens))
        : jaccard(fingerprint.tokens, entry.tokens);

    if (score > bestScore) {
      bestScore = score;
      bestMatch = entry;
    }
  }

  const hit = bestScore >= 0.55 && bestMatch !== null;
  return {
    toolName: 'lookupIncidentMemory',
    durationMs: Number((performance.now() - start).toFixed(2)),
    hit,
    similarityPct: Math.round(bestScore * 100),
    memoryBankSize: combined.length,
    matchedIncident: hit
      ? {
          id: bestMatch.id,
          signature: bestMatch.signature,
          rootCause: bestMatch.rootCause,
          fixSummary: bestMatch.fixSummary,
          resolvedAt: bestMatch.resolvedAt
        }
      : null,
    recallAdvice: hit
      ? `Prior resolution found (${Math.round(bestScore * 100)}% fingerprint match): ${bestMatch.fixSummary}`
      : 'No prior matching outage in memory bank — running fresh full-depth forensic investigation.'
  };
}

export function recordIncidentMemory({ id, fingerprint, rootCause, fixSummary, verified }) {
  const record = {
    id: id || `inc_${Date.now().toString(36)}`,
    signature: fingerprint.signature,
    tokens: fingerprint.tokens,
    rootCause: String(rootCause || '').slice(0, 260),
    fixSummary: String(fixSummary || '').slice(0, 260),
    verified: Boolean(verified),
    resolvedAt: new Date().toISOString()
  };

  // Deduplicate by signature in server store
  const existingIdx = serverMemoryStore.findIndex((m) => m.signature === record.signature);
  if (existingIdx >= 0) {
    serverMemoryStore[existingIdx] = record;
  } else {
    serverMemoryStore.unshift(record);
    if (serverMemoryStore.length > MAX_MEMORY_ENTRIES) {
      serverMemoryStore.pop();
    }
  }
  return record;
}

export function clearServerMemoryForTests() {
  serverMemoryStore.length = 0;
}
