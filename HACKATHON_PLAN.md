# OutageZero — Hackathon Blueprint (Zyrelyx Global AI Hackathon)

## 1. One-Liner Pitch
**OutageZero** helps on-call engineers resolve production outages 10x faster by orchestrating **4 specialized AI agents** with real deterministic forensic parsers, a live **VM patch-verification sandbox with automatic self-healing retries**, and persistent incident memory — delivering a verified `.patch` and line-cited postmortem in under 10 seconds.

## 2. Anti-Wrapper Moats (Passes `judge-mind-hack` & Zyrelyx Rubric)
1. **Explicit Multi-Agent DAG State Machine**: 4 specialized agents (`LogForensics` → `CodeDiff Investigator` → `Patch & Sandbox Verifier` → `Comms & Postmortem`) communicating through a typed `RunState` streamed live via Server-Sent Events (SSE).
2. **Real Deterministic Tools**: Every agent invokes real deterministic tools (structured log anomaly/RED parser, unified diff hunk & stack-frame correlator, blast-radius scorer, and a real isolated `vm` sandbox test runner).
3. **Closed-Loop Verification & Self-Healing Retry**: Before accepting a patch, the Verifier actually executes the buggy code in a sandbox (`BEFORE -> FAIL`), applies the generated unified diff in memory, and runs the reproduction & regression suite (`AFTER -> PASS`). If a patch fails verification, the orchestrator feeds the exact failure trace back into the Patch Agent for an automatic self-healing retry.
4. **Grounded Evidence & Persistent Memory**: Every finding carries clickable `[LOG:L#]` and `[DIFF:L#]` citations that highlight exact lines in the split viewer, plus incident fingerprinting that remembers resolved outages (`MEMORY HIT`).

## 3. 90-Second Golden Demo Path
1. **0:00–0:15 (Hook)**: Open `OutageZero` — 1-click preset **#1 Postgres Pool Exhaustion** is ready above the fold with real error logs, broken commit `9f4a21c`, and executable reproduction test.
2. **0:15–0:40 (Live Multi-Agent DAG + Self-Heal)**: Toggle **"Demonstrate Self-Heal Loop"** and hit **Launch Investigation**. Watch the 4-node DAG stream live via SSE: `LogForensics` extracts the 503 spike and correlation IDs → `CodeDiff` pins `checkout-service.js:24` (Blast Radius 88/100) → `Patch & Verifier` runs Attempt 1, catches a regression in the real VM sandbox (`FAIL`), triggers **Self-Heal Retry #2**, applies the fixed unified patch, and proves `3/3 Sandbox Tests PASS`.
3. **0:40–1:05 (Grounded Citations + Memory Hit)**: Click `[LOG:L9]` and `[DIFF:L24]` to jump straight to the highlighted source lines. Switch to **#2 Stripe Webhook Cascade** or re-run #1 to show **Persistent Incident Memory** matching the prior fingerprint (`MEMORY HIT`).
4. **1:05–1:30 (Export + Eval Proof)**: Export the verified `.patch` and postmortem `.md`, then open the **Under the Hood / Eval Inspector** showing live SSE telemetry, model failover chain, and reproducible `npm run eval` benchmark scores across 6 real outage scenarios.

## 4. Ruthless Scope Cut
- **MUST HAVE**: 4-agent DAG orchestrator, deterministic forensics + diff correlator, real `vm` sandbox verifier + self-healing retry, SSE streaming endpoint, persistent memory, 3 flagship interactive scenarios + custom outage paste mode, `.patch`/`.md` export, unit tests, live `npm run eval`.
- **WON'T BUILD**: Login/OAuth, PagerDuty/Slack webhook OAuth setup, multi-tenant database, billing.
