/**
 * OutageZero — Vercel Serverless API Route: GET /api/eval-results
 * Serves reproducible `eval/results.json` benchmark metrics for the Under-the-Hood Inspector.
 */

import fs from 'node:fs';
import path from 'node:path';

export default function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=60');

  const candidates = [
    path.resolve(process.cwd(), 'eval', 'results.json'),
    path.resolve(process.cwd(), 'dist', 'eval', 'results.json')
  ];

  for (const file of candidates) {
    if (fs.existsSync(file)) {
      res.statusCode = 200;
      res.end(fs.readFileSync(file, 'utf8'));
      return;
    }
  }

  res.statusCode = 404;
  res.end(JSON.stringify({ error: 'Eval results not generated yet. Run npm run eval.' }));
}
