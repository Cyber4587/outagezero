/**
 * OutageZero — SSRF-Hardened Live Website URL Probe: POST /api/probe-url
 * Safely fetches a public http(s) URL, measures latency/status, audits security headers
 * & HTML health, and formats real structured SRE telemetry logs for the 4-agent pipeline.
 */

const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^0\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^\[?::1\]?$/,
  /^\[?fe80:/i,
  /^\[?fc00:/i,
  /^\[?fd/i,
  /\.local$/i,
  /\.internal$/i
];

export function validatePublicUrl(rawUrl) {
  let trimmed = String(rawUrl || '').trim();
  if (!trimmed) return { ok: false, error: 'Please enter a website URL (e.g. https://binlens.vercel.app).' };
  if (!/^https?:\/\//i.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Invalid URL format.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only http:// and https:// URLs are allowed.' };
  }
  const host = parsed.hostname;
  if (!host || !host.includes('.') || PRIVATE_HOST_PATTERNS.some((rx) => rx.test(host))) {
    return { ok: false, error: 'Blocked private, loopback, or non-public host for security.' };
  }
  return { ok: true, url: parsed.toString(), host };
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body);
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }
  if (req.method !== 'POST') {
    res.statusCode = 405;
    res.end(JSON.stringify({ error: 'Method Not Allowed. Use POST /api/probe-url.' }));
    return;
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    res.statusCode = 400;
    res.end(JSON.stringify({ error: err.message }));
    return;
  }

  const check = validatePublicUrl(body?.url);
  if (!check.ok) {
    res.statusCode = 400;
    res.end(JSON.stringify({ error: check.error }));
    return;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6500);
  const started = performance.now();
  const nowIso = () => new Date().toISOString();
  const service = check.host.replace(/^www\./, '');
  const logLines = [];

  try {
    const resp = await fetch(check.url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'User-Agent': 'OutageZero-Probe/1.0 (+https://outagezero.vercel.app)' }
    });
    clearTimeout(timer);

    const latencyMs = Math.round(performance.now() - started);
    const html = (await resp.text()).slice(0, 80000);
    const reqId = `req_url_${Date.now().toString(36).slice(-4)}`;

    const statusLvl = resp.status >= 500 ? 'FATAL' : resp.status >= 400 ? 'ERROR' : latencyMs > 1500 ? 'WARN' : 'INFO';
    logLines.push(
      `${nowIso()} ${statusLvl.padEnd(5)} [${service}] ${reqId} GET ${check.url} status=${resp.status} duration_ms=${latencyMs} bytes=${html.length}`
    );

    if (resp.status >= 400) {
      logLines.push(
        `${nowIso()} ERROR [${service}] ${reqId} ERR_HTTP_${resp.status} status=${resp.status} duration_ms=${latencyMs} endpoint_returned_error at fetch (index.html:1:1)`
      );
    }

    // Security header audit
    const requiredHeaders = [
      ['strict-transport-security', 'ERR_MISSING_HSTS', 'Missing Strict-Transport-Security header'],
      ['content-security-policy', 'ERR_MISSING_CSP', 'Missing Content-Security-Policy header'],
      ['x-content-type-options', 'ERR_MISSING_NOSNIFF', 'Missing X-Content-Type-Options: nosniff header'],
      ['x-frame-options', 'ERR_MISSING_FRAME_GUARD', 'Missing X-Frame-Options clickjacking guard']
    ];
    const missingHeaders = [];
    for (const [hdr, code, msg] of requiredHeaders) {
      if (!resp.headers.get(hdr)) {
        missingHeaders.push(hdr);
        logLines.push(
          `${nowIso()} WARN  [${service}] ${reqId} ${code} status=${resp.status} ${msg} at responseHeaders (vercel.json:1:1)`
        );
      }
    }

    // HTML health checks
    const hasTitle = /<title[^>]*>[^<]+<\/title>/i.test(html);
    const hasMetaDesc = /<meta[^>]+name=["']description["'][^>]*>/i.test(html);
    const hasViewport = /<meta[^>]+name=["']viewport["'][^>]*>/i.test(html);
    const imgsWithoutAlt = (html.match(/<img(?![^>]*\balt=)[^>]*>/gi) || []).length;

    if (!hasTitle) {
      logLines.push(`${nowIso()} ERROR [${service}] ${reqId} ERR_MISSING_TITLE Missing <title> tag at documentHead (index.html:4:1)`);
    }
    if (!hasMetaDesc) {
      logLines.push(`${nowIso()} WARN  [${service}] ${reqId} ERR_MISSING_META_DESC Missing <meta name="description"> tag at documentHead (index.html:5:1)`);
    }
    if (!hasViewport) {
      logLines.push(`${nowIso()} WARN  [${service}] ${reqId} ERR_MISSING_VIEWPORT Missing mobile viewport meta tag at documentHead (index.html:5:1)`);
    }
    if (imgsWithoutAlt > 0) {
      logLines.push(`${nowIso()} WARN  [${service}] ${reqId} ERR_IMG_MISSING_ALT Found ${imgsWithoutAlt} <img> tag(s) without alt attribute at renderBody (index.html:20:1)`);
    }

    if (missingHeaders.length === 0 && hasTitle && hasMetaDesc && hasViewport && imgsWithoutAlt === 0 && resp.status < 400) {
      logLines.push(`${nowIso()} INFO  [${service}] ${reqId} HEALTH_OK status=${resp.status} duration_ms=${latencyMs} All baseline HTTP, security header, and HTML checks passed`);
    }

    // Extract compact <head> snippet as editable source context for Agent 2 & Agent 3
    const headMatch = html.match(/<head[\s\S]*?<\/head>/i);
    const sourceSnippet = headMatch ? headMatch[0].slice(0, 3500) : html.slice(0, 2500);

    res.statusCode = 200;
    res.end(
      JSON.stringify({
        ok: true,
        url: check.url,
        service,
        filePath: 'index.html',
        httpStatus: resp.status,
        latencyMs,
        missingHeaders,
        logs: logLines.join('\n'),
        sourceCode: sourceSnippet
      })
    );
  } catch (err) {
    clearTimeout(timer);
    const latencyMs = Math.round(performance.now() - started);
    const errCode = err.name === 'AbortError' ? 'ERR_UPSTREAM_TIMEOUT' : 'ERR_FETCH_FAILED';
    logLines.push(
      `${nowIso()} FATAL [${service}] req_url_fail ${errCode} status=504 duration_ms=${latencyMs} ${err.message} at probeUrl (index.html:1:1)`
    );
    res.statusCode = 200;
    res.end(
      JSON.stringify({
        ok: true,
        url: check.url,
        service,
        filePath: 'index.html',
        httpStatus: 504,
        latencyMs,
        missingHeaders: [],
        logs: logLines.join('\n'),
        sourceCode: `<!-- Probe failed for ${check.url}: ${err.message} -->`
      })
    );
  }
}
