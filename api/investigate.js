/**
 * OutageZero — Vercel Serverless API Route: POST /api/investigate
 * Supports BOTH real-time Server-Sent Events (stream: true) AND JSON mode (stream: false).
 */

import { runInvestigation } from '../engine/orchestrator.js';

const MAX_BODY_BYTES = 180_000;

async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body);

  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('Payload exceeds 180KB limit'));
        return;
      }
      chunks.push(chunk);
    });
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

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== 'POST') {
    res.statusCode = 405;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'Method Not Allowed. Use POST /api/investigate.' }));
    return;
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    res.statusCode = 400;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: err.message }));
    return;
  }

  const wantsStream =
    body.stream === true || String(req.headers?.accept || '').includes('text/event-stream');

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    res.statusCode = 400;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'Request body must be a JSON object.' }));
    return;
  }

  const sanitized = {
    scenarioId: typeof body.scenarioId === 'string' ? body.scenarioId.trim().slice(0, 64) : '',
    service: typeof body.service === 'string' ? body.service.trim().slice(0, 80) : undefined,
    filePath: typeof body.filePath === 'string' ? body.filePath.trim().slice(0, 140) : undefined,
    logs: typeof body.logs === 'string' ? body.logs.slice(0, 40000) : undefined,
    sourceCode: typeof body.sourceCode === 'string' ? body.sourceCode.slice(0, 30000) : undefined,
    gitDiff: typeof body.gitDiff === 'string' ? body.gitDiff.slice(0, 30000) : undefined,
    simulateSelfHeal: Boolean(body.simulateSelfHeal),
    demoMode: body.demoMode === true,
    memoryBank: Array.isArray(body.memoryBank) ? body.memoryBank.slice(0, 20) : []
  };

  if (!sanitized.scenarioId && !String(sanitized.logs || '').trim()) {
    res.statusCode = 400;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'Provide either scenarioId or raw production logs.' }));
    return;
  }

  if (wantsStream) {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');

    const writeEvent = (evt) => {
      try {
        res.write(`event: ${evt.type}\ndata: ${JSON.stringify(evt)}\n\n`);
      } catch {
        // client disconnected
      }
    };

    try {
      await runInvestigation(
        {
          ...sanitized,
          entryPoint: 'sse_stream'
        },
        writeEvent
      );
    } catch (err) {
      writeEvent({ type: 'run_error', error: err.message || 'Investigation failed' });
    } finally {
      res.end();
    }
    return;
  }

  try {
    const result = await runInvestigation({
      ...sanitized,
      entryPoint: 'json_api'
    });
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(result));
  } catch (err) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: err.message || 'Internal investigation error' }));
  }
}
