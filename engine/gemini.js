/**
 * OutageZero — Multi-Model Failover Gemini Structured-Output Client
 * Supports strict JSON responseSchema, AbortController timeouts, key hygiene,
 * and ordered failover across Gemini 3.1/3.5 flash tiers.
 */

const RETRYABLE_STATUSES = new Set([404, 429, 500, 502, 503, 504]);

export function getCleanApiKey() {
  const raw = process.env.GEMINI_API_KEY || '';
  return raw.trim().replace(/^["']|["']$/g, '');
}

export function isDemoModeEnabled(overrideFlag) {
  if (overrideFlag === true) return true;
  if (String(process.env.DEMO_MODE || '').trim().toLowerCase() === 'true') return true;
  return !getCleanApiKey();
}

export function getModelChain() {
  const primary = (process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite').trim();
  const candidates = [primary, 'gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-3.5-flash'];
  return Array.from(new Set(candidates.filter(Boolean)));
}

/**
 * Call Gemini generateContent with strict JSON schema + failover.
 * Returns { ok, data, modelUsed, latencyMs, attempts, error }.
 */
export async function callGeminiStructured({
  systemInstruction,
  userPrompt,
  responseSchema,
  timeoutMs = 8000,
  temperature = 0.15
}) {
  const apiKey = getCleanApiKey();
  if (!apiKey) {
    return {
      ok: false,
      data: null,
      modelUsed: null,
      latencyMs: 0,
      attempts: 0,
      error: 'GEMINI_API_KEY not configured'
    };
  }

  const models = getModelChain();
  const startedAt = performance.now();
  let attempts = 0;
  let lastError = 'Unknown Gemini API error';

  for (const model of models) {
    attempts += 1;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(apiKey)}`;

      const body = {
        systemInstruction: {
          parts: [{ text: systemInstruction }]
        },
        contents: [
          {
            role: 'user',
            parts: [{ text: userPrompt }]
          }
        ],
        generationConfig: {
          temperature,
          responseMimeType: 'application/json',
          responseSchema
        }
      };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal
      });

      clearTimeout(timer);

      if (!res.ok) {
        let errDetail = `HTTP ${res.status}`;
        try {
          const errJson = await res.json();
          if (errJson?.error?.message) errDetail = `HTTP ${res.status}: ${errJson.error.message}`;
        } catch {
          // ignore body parse failure
        }
        lastError = `${model} failed (${errDetail})`;
        if (RETRYABLE_STATUSES.has(res.status)) {
          continue;
        }
        break;
      }

      const payload = await res.json();
      const rawText = payload?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      if (!rawText) {
        lastError = `${model} returned empty candidate text`;
        continue;
      }

      const cleaned = rawText
        .trim()
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/\s*```$/, '');

      const parsed = JSON.parse(cleaned);
      return {
        ok: true,
        data: parsed,
        modelUsed: model,
        latencyMs: Math.round(performance.now() - startedAt),
        attempts,
        error: null
      };
    } catch (err) {
      clearTimeout(timer);
      lastError =
        err.name === 'AbortError'
          ? `${model} timed out after ${timeoutMs}ms`
          : `${model} error: ${err.message}`;
    }
  }

  return {
    ok: false,
    data: null,
    modelUsed: null,
    latencyMs: Math.round(performance.now() - startedAt),
    attempts,
    error: lastError
  };
}
