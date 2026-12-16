# OutageZero — Zyrelyx Global AI Hackathon Submission Kit

> Copy-paste ready submission package for **Devpost**, **YouTube**, **LinkedIn/X**, and **Live Q&A**.

---

## 1. Project Name (<= 60 chars)
`OutageZero`

## 2. Elevator Pitch (<= 200 chars — 178 chars)
`Autonomous 4-agent SRE incident commander that diagnoses outages, verifies hotfixes inside an isolated Node VM sandbox with self-healing retries, and ships line-cited postmortems.`

---

## 3. About the Project (Devpost Markdown Story)

```markdown
## Inspiration

At 3:11 AM, when checkout latency spikes and HTTP 503s cascade across production, on-call engineers don't need another chat box that guesses at stack traces. They need verifiable proof before touching production code.

Generic single-prompt AI wrappers fail real SRE workflows for three reasons: they hallucinate line numbers, generate syntactically plausible patches that break edge-case invariants (like leaking DB connections or missing transaction `ROLLBACK`s), and forget every outage the moment the tab closes.

We built **OutageZero** to go far beyond static UIs and single-prompt wrappers: an autonomous **4-agent DAG system** where every AI decision is grounded in deterministic tools and gated by real executable sandbox tests.

## What it does

OutageZero turns raw production logs, broken code, and recent Git diffs into a **sandbox-verified unified `.patch`**, **regression proof**, and **blameless postmortem** in ~10 seconds:

1. **01 · LogForensics Agent** — Runs a deterministic RED telemetry parser (`parseProductionLogs`) to extract error rates, latency peaks, correlation IDs, stack frames, and exact line citations, then queries **Persistent Incident Memory** (`lookupIncidentMemory`) to detect recurring outage fingerprints.
2. **02 · CodeDiff Investigator Agent** — Parses unified Git diff hunks (`analyzeGitDiff`), cross-references stack frames onto modified commit lines, runs static anti-pattern detectors, and computes an explainable `0–100` **Blast-Radius Score**.
3. **03 · Patch & Sandbox Verifier Agent (Closed-Loop Self-Healing)** — Synthesizes a minimal multi-line fix, round-trip verifies a git-compatible unified `.patch`, and executes **real BEFORE (`FAIL`) and AFTER (`PASS`) reproduction & invariant suites inside an isolated `node:vm` sandbox**. If *any* sandbox assertion fails (for example, releasing a DB connection without issuing `ROLLBACK`), the orchestrator emits a live `self_heal_retry` event over SSE, injects the exact failure diagnostics back into Agent 3, and re-verifies automatically until 100% of tests pass.
4. **04 · Comms & Postmortem Agent** — Drafts a ready-to-publish customer status-page update and line-cited timeline (`[LOG:L#]`, `[DIFF:file:L#]`), runs a deterministic citation grounding audit (`auditCitationGrounding`), and persists the resolved fingerprint into **Incident Memory**.

Judges can click **Auto-Pilot Tour** for a hands-free plain-English guided walkthrough, test **3 realistic SEV-1 outages in one click** (*Postgres Pool Exhaustion*, *Stripe Webhook Cascade*, *Auth JWT Key Rotation*), toggle the live **Self-Heal Demo** loop, click any citation pill to jump directly to the highlighted log/source line, export `.patch` / `.md` artifacts, or open **`+ Custom Logs & Code`** to paste custom code or run the **SSRF-hardened Live Website URL Probe** on any public URL.

## How we built it

- **Explicit 4-Agent DAG Orchestrator (`engine/orchestrator.js`):** Typed `RunState` state machine streaming real-time lifecycle events (`run_started`, `agent_start`, `tool_call`, `verification_fail`, `self_heal_retry`, `agent_complete`, `run_complete`) over **Server-Sent Events (SSE)** via Vercel Serverless Functions (`api/investigate.js`).
- **Deterministic Forensics & Security-Hardened VM Sandbox (`engine/forensics.js`, `engine/sandbox-verifier.js`):** Pure Node.js unified diff generator/applier + null-prototype `node:vm` sandbox with `codeGeneration: { strings: false, wasm: false }`, an 800 ms hard execution cap, and a static pre-execution guard blocking `require`, `process`, `eval`, `Function`, `constructor.constructor`, `import()`, and `fetch`.
- **Resilient Structured LLM Layer (`engine/gemini.js`):** Strict Gemini `responseSchema` JSON contracts with `AbortController` timeouts, ordered multi-model failover (`gemini-3.1-flash-lite → gemini-3.5-flash-lite → gemini-3.5-flash`), and deterministic fallback so live demos never break under API spikes.
- **Zero-Dependency Mission-Control UI:** Precision Dark Telemetry interface (`index.html`, `styles/`, `web/client.js`) with an animated 4-node DAG graph, split-pane grounded evidence viewer, persistent `localStorage` + server Memory Bank, and an **Under-the-Hood & Eval Inspector** drawer.

## Verified Benchmark Results (`npm run eval`)

Rather than claiming accuracy without evidence, we built a reproducible 6-scenario evaluation harness (`npm run eval`, saved in `eval/results.json`) running the exact production orchestrator live against `gemini-3.1-flash-lite`:

- **Root-Cause Accuracy:** **100% (6/6)**
- **Real VM Sandbox Patch Pass Rate:** **100% (6/6)** *(every scenario verified BEFORE=FAIL → AFTER=100% PASS)*
- **Citation Grounding Precision:** **100%**
- **Closed-Loop Self-Heal Recovery:** **Verified live** (`pg-pool-exhaustion` caught `rollbacks=0` on Attempt 1 and self-healed to 3/3 PASS on Attempt 2)
- **Mean Deterministic Tool Latency:** **9.34 ms**
- **Unit, Sandbox & SSRF Security Tests (`npm test`):** **12/12 PASS**

## Challenges we ran into

- **Minified single-line LLM patches:** Even when an LLM generates functionally valid JavaScript that passes every VM test, single-line output ruins unified `.patch` readability (`-32/+1` instead of a surgical hunk). We added strict multi-line formatting prompts plus a deterministic single-line guard in the orchestrator so exported `.patch` files stay clean and minimal.
- **Safe execution of AI-generated code in serverless environments:** Running arbitrary LLM patches naively is a severe security risk. We hardened `engine/sandbox-verifier.js` with static forbidden-pattern blocking, a null-prototype `node:vm` context with dynamic codegen disabled, and an 800 ms `Promise.race` execution cap—verified by dedicated unit tests blocking 6 common escape vectors.
- **Cross-invocation memory on stateless serverless functions:** Because Vercel Serverless Functions can cold-start between requests, we engineered a hybrid incident fingerprinting store (`engine/memory.js`) combining server memory with client `localStorage` synchronization so recurring outages immediately surface a `MEMORY HIT`.

## Accomplishments that we're proud of

- Shipping a genuinely autonomous multi-agent system where **no patch is marked verified unless it actually executes and passes real reproduction & regression tests** inside a hardened sandbox.
- Achieving **100% Root-Cause Accuracy, 100% Sandbox Verification, and 100% Citation Grounding** on a reproducible live benchmark (`npm run eval`).
- Delivering real-time SSE visibility from millisecond zero in a zero-dependency, sub-second-build web app with zero console errors across desktop and mobile.

## What we learned

Deterministic tools and LLMs are dramatically stronger as a closed loop than either alone. Giving an agent real execution feedback (`rollbacks=0, pool.active=0`) turns brittle one-shot code generation into reliable self-healing engineering.

## What's next for OutageZero

- **GitHub PR & PagerDuty/Datadog Webhook Connectors:** Automatically trigger investigations on SEV-1 alerts and open draft PRs with attached sandbox proof logs.
- **Containerized Multi-Language Sandboxes:** Extend verification beyond Node.js into ephemeral Docker/Firecracker runners for Python, Go, and Rust services.
- **Team Runbook Memory:** Share verified incident fingerprints and postmortem learnings across an entire engineering organization.
```

---

## 4. Built With Tags
`javascript`, `node.js`, `gemini-api`, `vercel`, `server-sent-events`, `multi-agent`, `html5`, `css3`, `node-vm`, `hyperframes`

## 5. "Try It Out" Links
- **Live Demo:** `https://outagezero.vercel.app` *(update if Vercel assigns a different subdomain)*
- **GitHub Repository:** `https://github.com/Cyber4587/outagezero`

---

## 6. Image Gallery Captions (Each <= 140 Words)

1. **`docs/01-hero-dag-patch.png`** *(68 words)*
   > **Live 4-Agent Autonomous DAG & Surgical Unified Patch:** OutageZero ingests real production checkout logs and commit `9f4a21c`, streaming all four specialist agents over SSE in 10.49 seconds. Clicking the grounded `[LOG:L4]` citation highlights the exact `ERR_PROMO_EXPIRED` log line on the left, while Agent 3 outputs a clean, copy/download-ready Git unified `.patch` wrapping the transaction in `try/catch/finally` with `ROLLBACK` and `client.release()`.

2. **`docs/02-sandbox-self-heal-proof.png`** *(64 words)*
   > **Closed-Loop VM Sandbox Verification & Self-Healing Retry:** Before approving any hotfix, Agent 3 executes the real service code inside a hardened `node:vm` sandbox. Stage 1 reproduces the outage (`1/3 PASS · BUG REPRODUCED`), Stage 2 catches an incomplete Attempt-1 patch missing transaction `ROLLBACK` (`CAUGHT FAILURE 2/3 → SELF-HEALING`), and Stage 3 verifies Self-Heal Retry #2 with `3/3 PASS` in 21.68 ms.

3. **`docs/03-eval-inspector.png`** *(59 words)*
   > **Under-the-Hood Architecture & Reproducible ML Eval Inspector:** Built-in Judge Mode telemetry drawer displaying the explicit 4-agent DAG pipeline, model failover chain, VM security guardrails, and verified live benchmark scores from `npm run eval` across 6 real production outages: **100% Root-Cause Accuracy (6/6)**, **100% VM Sandbox Pass Rate (6/6)**, and **100% Citation Grounding** on `gemini-3.1-flash-lite`.

---

## 7. YouTube Upload Metadata

- **Title:** `OutageZero — Autonomous 4-Agent Production Incident Commander (Zyrelyx Global AI Hackathon)`
- **Description:**
```text
OutageZero is an autonomous 4-agent SRE incident commander built for the Zyrelyx Global AI Hackathon.

Instead of guessing in a chat box, OutageZero orchestrates 4 specialist agents over live Server-Sent Events (SSE), runs deterministic log/diff forensic tools, verifies every candidate hotfix inside an isolated Node VM sandbox with an automatic Self-Healing Retry loop, and exports a surgical Git .patch + 100% line-cited postmortem in ~10 seconds.

Live App: https://outagezero.vercel.app
GitHub Repo (MIT): https://github.com/Cyber4587/outagezero

Verified Live Benchmark (npm run eval — 6 real production outages on Gemini 3.1 Flash Lite):
- Root-Cause Accuracy: 100% (6/6)
- VM Sandbox Patch Pass Rate: 100% (6/6)
- Citation Grounding Precision: 100%
- Closed-Loop Self-Heal Recovery: Verified Live
- Mean Deterministic Tool Latency: 9.34 ms

Chapters:
0:00 3:11 AM SEV-1 Outage Hook
0:12 Live 4-Agent DAG & Grounded Line Citations
0:26 Isolated VM Sandbox Proof & Self-Healing Retry Loop
0:41 Reproducible 6-Scenario Benchmark (100% Verified)
0:53 Ship Verified Hotfixes with OutageZero
```

---

## 8. 3-Persona Red-Team Judge Q&A Prep

- **Q1 (Staff Engineer): "Isn't executing LLM-generated code in Node dangerous?"**
  > *"Great catch — we treated sandbox security as a first-class invariant. Before compilation, a static guard blocks `require`, `process`, `eval`, `Function`, `constructor.constructor`, `import()`, and `fetch`. Then execution runs in a null-prototype `node:vm` context with `codeGeneration: { strings: false, wasm: false }` and an 800 ms hard timeout—and `npm test` explicitly verifies all 6 escape vectors are rejected."*
- **Q2 (AI Researcher): "How do we know the self-healing loop isn't mocked?"**
  > *"Run `npm run eval` or open the Sandbox Proof tab: Stage 1 actually runs the broken module in `node:vm` and fails `POOL_EXHAUSTED` and `rollbacks=0`. Stage 2 runs Attempt 1, catches `rollbacks=0` live, injects that exact assertion string into Gemini 3.1 Flash Lite on Retry #2, applies the returned unified diff round-trip, and passes 3/3 tests."*
- **Q3 (Product / VC): "Why wouldn't an engineer just paste logs into ChatGPT?"**
  > *"ChatGPT can't execute your broken service to reproduce the outage, can't catch when its own patch forgets a transaction rollback, can't guarantee a git-applyable `.patch`, and has zero cross-incident memory. OutageZero closes the verification loop in 10 seconds."*

---

## 9. LinkedIn / X Launch Post

> At 3:11 AM when checkout throws 503s, an AI chat box that guesses isn't enough — you need verified proof before touching production.
>
> I just built **OutageZero** for the **Zyrelyx Global AI Hackathon** — an autonomous **4-agent SRE incident commander** that:
> - Streams 4 specialist agents live over SSE (LogForensics → CodeDiff → Patch & Verifier → Postmortem)
> - Runs deterministic RED log parsing, unified diff correlation & 0–100 blast-radius scoring
> - Executes real BEFORE (`FAIL`) and AFTER (`PASS`) tests inside a hardened `node:vm` sandbox — and **automatically self-heals on Retry #2** whenever a patch fails an assertion
> - Scored **100% Root-Cause Accuracy (6/6)**, **100% VM Sandbox Verification (6/6)**, and **100% Citation Grounding** live via `npm run eval`
>
> Try it live: https://outagezero.vercel.app
> Watch the 78s demo: https://youtu.be/aOPkpcdRLx0
> Open-source code: https://github.com/Cyber4587/outagezero
>
> #AIAgents #MultiAgent #DevOps #SRE #BuildInPublic #Hackathon
