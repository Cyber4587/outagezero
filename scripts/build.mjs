/**
 * Zero-dependency static build script -> dist/
 * Keeps Vercel static output cleanly separated from /api serverless functions.
 */

import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const DIST = path.join(ROOT, 'dist');

function copyRecursive(src, dest) {
  if (!fs.existsSync(src)) return;
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });

copyRecursive(path.join(ROOT, 'index.html'), path.join(DIST, 'index.html'));
copyRecursive(path.join(ROOT, 'assets'), path.join(DIST, 'assets'));
copyRecursive(path.join(ROOT, 'styles'), path.join(DIST, 'styles'));
copyRecursive(path.join(ROOT, 'web'), path.join(DIST, 'web'));
// Expose read-only scenario presets for client UI hydration
copyRecursive(path.join(ROOT, 'engine', 'scenarios.js'), path.join(DIST, 'engine', 'scenarios.js'));

const evalResults = path.join(ROOT, 'eval', 'results.json');
if (fs.existsSync(evalResults)) {
  copyRecursive(evalResults, path.join(DIST, 'eval', 'results.json'));
}

console.log('Built OutageZero static bundle -> dist/');
