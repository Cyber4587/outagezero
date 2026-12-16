# OutageZero — Autonomous Multi-Agent Production Incident Commander

> Built for **Zyrelyx Global AI Hackathon** · **Live App:** [https://outagezero.vercel.app](https://outagezero.vercel.app) · **Demo Film:** [https://youtu.be/HW4cd1y_Op8](https://youtu.be/HW4cd1y_Op8) · Autonomous 4-agent SRE system with deterministic forensic tools, isolated `node:vm` patch verification, closed-loop self-healing retries, and persistent incident memory.

![OutageZero Hero — Live 4-Agent DAG & Verified Unified Patch](docs/01-hero-dag-patch.png)

## Why OutageZero Is Not a ChatGPT Wrapper

Most "AI incident tools" dump raw logs into a single prompt and return an unverified markdown guess. **OutageZero** is an explicit 4-agent DAG state machine backed by real deterministic tools and executable sandbox proof:

1. **01 · LogForensics Agent** — Runs deterministic `parseProductionLogs()` (RED error rate, latency spikes, correlation IDs, stack frames, line-level citations) + `lookupIncidentMemory()` (incident fingerprinting across runs) before Gemini structured anomaly synthesis.
2. **02 · CodeDiff Investigator Agent** — Runs deterministic `analyzeGitDiff()` (parses unified diff hunks, maps stack frames directly onto modified lines, runs static anti-pattern detectors, computes an explainable `0–100` Blast-Radius Score) + Gemini root-cause synthesis.
3. **03 · Patch & Sandbox Verifier Agent (Closed-Loop Self-Healing)** — Synthesizes a minimal multi-line hotfix, generates and round-trip verifies a git-compatible unified `.patch`, and executes **real BEFORE (`FAIL`) and AFTER (`PASS`) reproduction & regression suites inside a hardened `node:vm` sandbox**. If *any* sandbox assertion fails, the orchestrator emits a `self_heal_retry` SSE event, feeds the exact failing assertion trace back into Agent 3, and re-verifies automatically.
4. **04 · Comms & Postmortem Agent** — Drafts a customer status-page update and blameless timeline with clickable `[LOG:L#]` and `[DIFF:file:L#]` citations, deterministically audits citation grounding (`auditCitationGrounding()`), and persists the resolved fingerprint into **Incident Memory**.

---

## Live Sandbox Proof & Self-Healing Verification

![OutageZero VM Sandbox Self-Heal Proof](docs/02-sandbox-self-heal-proof.png)

- **Stage 1 (Baseline Reproduction):** Runs the broken production module in `node:vm` and proves the outage reproduces (`1/3 PASS · BUG REPRODUCED`).
- **Stage 2 (Failure Caught):** Catches incomplete patches (e.g., releasing the DB client without executing `ROLLBACK`) and automatically triggers **Self-Heal Retry #2**.
- **Stage 3 (Verified Hotfix):** Re-runs the full reproduction + invariant suite and only marks the patch ready when **100% of tests pass**.

---

## Reproducible Multi-Agent Evaluation Benchmark (`npm run eval`)

![OutageZero Under the Hood & Eval Inspector](docs/03-eval-inspector.png)

Every metric below is measured live against `gemini-3.1-flash-lite` across **6 real runnable production outages** (reproducible anytime via `npm run eval`, persisted in [`eval/results.json`](eval/results.json)):

| Metric | Verified Result |
|---|---|
| **Root-Cause Accuracy** | **100% (6 / 6)** |
| **VM Sandbox Patch Pass Rate** | **100% (6 / 6)** |
| **Citation Grounding Precision** | **100%** |
| **Closed-Loop Self-Heal Recovery** | **Verified Live (`pg-pool-exhaustion`)** |
| **Mean Deterministic Tool Latency** | **9.34 ms** |
| **Mean End-to-End 4-Agent Latency** | **15.26 s** (real-time SSE starts at `<50 ms`) |

| Scenario | Service | Root Cause | VM Sandbox | Self-Heal Retries | Citations | Latency |
|---|---|---:|---:|---:|---:|---:|
| `pg-pool-exhaustion` | `checkout-api` | PASS | 3/3 PASS | 1 (Verified) | 100% | 10.9 s |
| `stripe-webhook-cascade` | `billing-webhooks` | PASS | 3/3 PASS | 0 | 100% | 10.7 s |
| `jwt-key-rotation` | `auth-gateway` | PASS | 3/3 PASS | 0 | 100% | 6.1 s |
| `rate-limit-memory-leak` | `edge-gateway` | PASS | 2/2 PASS | 0 | 100% | 28.5 s |
| `null-profile-deref` | `feed-api` | PASS | 2/2 PASS | 0 | 100% | 24.2 s |
| `tax-rounding-drift` | `settlement-engine` | PASS | 2/2 PASS | 0 | 100% | 11.0 s |

---

## Security & Production Hardening

- **Isolated `node:vm` Sandbox**: Executes candidate patches inside a null-prototype context with `codeGeneration: { strings: false, wasm: false }`, an 800 ms execution cap, and a static pre-execution guard blocking `require()`, `process`, `child_process`, `eval()`, `Function()`, `constructor.constructor`, `import()`, and `fetch()`.
- **Multi-Model Failover**: Ordered structured-output failover (`gemini-3.1-flash-lite → gemini-3.5-flash-lite → gemini-3.5-flash`) with per-call `AbortController` timeouts and graceful deterministic fallback so live demos never crash on 429/503 spikes.
- **Zero-Secret Hygiene**: `GEMINI_API_KEY` stays strictly server-side in Vercel environment variables / `.env.local` (gitignored).
- **SSRF-Hardened Live URL Probe (`/api/probe-url`)**: Lets judges probe any public website (e.g., `https://binlens.vercel.app`) for HTTP status, latency, missing security headers, and HTML health while blocking loopback, private LAN, and metadata IPs.
- **1-Click Auto-Pilot Tour & Plain-English Mode**: Built-in hands-free guided tour (`?tour=1`) with live plain-English narration and an executive 3-card summary.

---

## Quick Start

```bash
# 1. Configure your free Gemini API key (Google AI Studio)
cp .env.example .env.local
# Edit .env.local -> GEMINI_API_KEY=your_key_here

# 2. Run deterministic engine, VM sandbox & SSRF security tests (12/12 pass in ~1.1s)
npm test

# 3. Run the live 6-scenario multi-agent benchmark
npm run eval

# 4. Start the local server with live SSE streaming
npm run dev
# Open http://127.0.0.1:3010

# 5. Build production static bundle -> dist/
npm run build
```

## License

MIT © 2026 Bill Collins
