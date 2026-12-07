# RemoteAI IDE — Core Engineering & Cloud Architecture Briefing

This document is your engineering reference for **why** RemoteAI IDE is built the way it is, **how** every AI and infrastructure layer works under the hood, what **tradeoffs** were made, and how to hands-on explore real **cloud-native capabilities** on top of this stack.

---

## 1. Full AI Agent Architecture: Model vs. Harness vs. IDE Agent Panel

A common misconception is that "an AI coding assistant is just a chat API with a system prompt." In reality, production coding agents are composed of **four distinct layers**:

```mermaid
flowchart TD
    UI["4. Surface UI (Desktop VS Code Sidecar / Mobile PocketIDE / Telegram Bot)"]
    ORCH["3. State, Memory & Presentation Layer (SQLite WAL, EventBus, Situational Presenter)"]
    HARNESS["2. Agent Harness (Tool Loop, Repo-Map, Edit Protocol, Git Safety, Verification)"]
    MODEL["1. Foundation Model (Vertex AI Gemini 2.5 Flash / Pro)"]

    UI <--> ORCH
    ORCH <--> HARNESS
    HARNESS <--> MODEL
```

### Layer 1: The Foundation Model (LLM)
- A **stateless function**: `f(prompt_tokens) -> completion_tokens`.
- It has no filesystem access, no shell, no memory across requests, and cannot verify whether its code compiles.

### Layer 2: The Agent Harness (e.g., Aider, Claude Code, OpenCode, Antigravity Runtime)
The **harness** is the software runtime wrapped around the model that turns text generation into real software engineering:
1. **Tool-Calling / ReAct Loop**: Sends the prompt + tool schemas (`read_file`, `search`, `edit_file`, `run_shell`). When the model requests a tool call, the harness executes it locally, captures stdout/stderr, and feeds it back to the model until the task is complete.
2. **Context Engineering & Repo-Mapping**: Models have finite context windows and degrade when flooded with irrelevant code. Aider uses **tree-sitter** to parse your repo's AST and build a compact symbol map of classes/functions; other harnesses use ripgrep + on-demand file reading.
3. **Edit Protocol**: Defines *how* the model edits files (`SEARCH/REPLACE` blocks, unified diffs, or whole-file rewrites) and retries automatically if a patch fails to apply cleanly.
4. **Verification & Self-Healing**: Runs linters/tests/builds (`--test-cmd`) and feeds compiler or test failures back into the loop so the model repairs its own bugs.
5. **Safety & Git Discipline**: Enforces workspace path boundaries, destructive command checks, atomic git commits, and one-click rollback (`HEAD~1`).

### Layer 3: State, Memory & Situational Presentation
- Persists sessions, run history, and audit trails in **SQLite WAL** (`backend/store.py`).
- Streams live progress across surfaces via WebSockets (`backend/ws.py`).
- Adapts output to the surface (`backend/presenter.py`): in Telegram, a pure question gets clean prose; a bugfix gets a concise explanation + diff prints (`+X, -Y`) + `Verify` / `Diff` / `Revert` buttons; a UI change adds a `📸 Preview` visual verification trigger.

### Layer 4: What Makes the Antigravity Agent Panel Different from a Normal Chat?
| Normal Chat Box | IDE Agent Sidecar (Antigravity / VS Code) |
| :--- | :--- |
| 1 prompt -> 1 static text reply | Multi-step loop with live streaming progress |
| You copy-paste code manually | Direct workspace read/write + atomic git commits |
| No awareness of your open file | Active file context chips (`@file`) & jump-to-line |
| Static text blocks | Collapsible **Files Edited (+X/-Y)** cards opening side-by-side Monaco DiffEditor |
| No undo button | One-click `Revert` (`HEAD~1`) and full audit log |

---

## 2. Harness Comparison & Why We Built a Pluggable Layer

| Harness | Strengths | Tradeoffs | Best Fit |
| :--- | :--- | :--- | :--- |
| **Aider (Default)** | Lightweight, model-agnostic (native Vertex AI Gemini), tree-sitter repo map, automatic atomic git commits | Primarily a pair-editing loop; less autonomous on multi-step bash debugging unless `--test-cmd` is configured | Daily solo VPS coding with Vertex AI |
| **Claude Code CLI** | Frontier autonomous multi-file engineering, self-healing bash/test loops, strong permissions | Closed-source, tied to Anthropic API/plan | Heavy autonomous refactors & debugging |
| **Gemini CLI** | Native Google ecosystem & huge context window | Rapidly evolving CLI surface | Massive single-pass codebase context |
| **OpenCode** | Fast open-source Go TUI, 75+ LLM providers | Smaller ecosystem than Aider/Claude Code | Multi-provider terminal workflows |
| **OpenHands** | Full Docker/VM sandboxed autonomous SWE agent | Heavy container orchestration overhead | Untrusted code execution / CI automation |

**Architectural Decision**: Rather than hardcoding `subprocess(["aider", ...])` inside `devbot.py`, we built `harnesses/base.py` + `harnesses/registry.py`. You keep Aider's lightweight speed by default and can switch a session to `claude-code` or `gemini-cli` via `/harness <name>` or the UI Settings modal without touching any UI or bot logic.

---

## 3. Storage, Shared State & Production Database Tradeoffs

### The Split-Process Bug We Fixed
In the original codebase, `remoteai-bot.service` (`devbot.py`) and `remoteai-server.service` (`devbot_server.py`) ran as **two separate OS processes**, each holding its own in-memory `sessions` dict and `asyncio.Lock()`. Switching sessions in Telegram did not update the Web IDE, and concurrent edits could race on `.git`.

**Fix**:
1. **Shared SQLite in WAL (Write-Ahead Logging) Mode** (`~/.remoteai/state.db` in `backend/store.py`): Both processes read/write the same ACID database safely with `PRAGMA busy_timeout=10000`.
2. **Cross-Process Repository Lock** (`fcntl.flock` in `repo_lock`): OS-level advisory lock per repo path ensures Telegram and Web IDE never mutate git simultaneously.
3. **Client-Side ETag File Caching** (`backend/files.py` + `frontend/src/utils/fileCache.js`): `GET /api/files/read` computes a lightweight `ETag` from `(mtime_ns, size)` and returns `304 Not Modified` when unchanged—saving mobile cellular bandwidth.

### Do Production Systems Actually Use SQLite? (SQLite vs. Postgres)
**Yes.** Many real production systems (single-node SaaS apps, 37signals/Basecamp tools, self-hosted platforms, and Litestream/Turso edge apps) run SQLite in WAL mode in production. Because SQLite is in-process on local NVMe/SSD with **zero network round-trip**, it easily handles tens of thousands of reads/sec.

**When engineering teams move from SQLite to PostgreSQL / MySQL / Cloud SQL:**
1. **Horizontal Multi-Server Scaling**: SQLite is a single file on one disk. Once you run 2+ stateless app servers behind a load balancer, they cannot share a local SQLite file safely.
2. **High Concurrent Write Contention**: Even in WAL mode, SQLite permits **one writer at a time**. Ideal for 1–50 users; a bottleneck for high-write multi-tenant workloads.
3. **Managed High Availability & Rich Features**: Postgres adds automated failover, point-in-time recovery, read replicas, row-level security, `JSONB` indexing, and `pgvector`.

**Verdict for RemoteAI IDE**: On a single-user VPS, SQLite WAL is the **optimal** choice—zero extra database RAM, zero daemon maintenance, instant local queries, and trivial single-file backup.

---

## 4. Security Model & Secrets Management

| Threat | Defense Implemented |
| :--- | :--- |
| **Path traversal & symlink escape** | `resolve_safe_path` resolves both base repo and target with `os.path.realpath()` and verifies `os.path.commonpath([base, target]) == base`. |
| **Telegram WebApp spoofing / replay** | `verify_telegram_init_data` verifies HMAC-SHA256 using `WebAppData` + bot token, enforces `ALLOWED_USER_ID`, AND rejects `auth_date` older than 24 hours. |
| **Timing attacks on Bearer token** | `hmac.compare_digest` constant-time comparison in `verify_auth_token`. |
| **Cross-origin abuse** | Strict `ALLOWED_ORIGINS` CORS allowlist derived from `WEB_APP_URL` + localhost dev ports (no wildcard `*` with credentials). |
| **Secret leakage in logs/chat** | `mask_secrets()` scrubs Telegram bot tokens, `AIza...` GCP keys, `sk-...` keys, `Bearer` headers, PEM private keys, and `DEVBOT_AUTH_TOKEN`. |
| **Destructive shell accidents** | `check_shell_safety()` blocks catastrophic patterns like `rm -rf /`, `mkfs`, fork bombs, and raw disk `dd`. |

### Local `.env` vs. Cloud Secret Manager
- **Local `.env` (`chmod 600`, gitignored)**: Completely appropriate for a single personal VPS.
- **When Cloud Secret Manager matters**: Multi-server fleets or teams needing **access audit logs** (who read which secret), **automatic secret rotation**, and zero plaintext secrets on disk.
- RemoteAI IDE supports **both**: it defaults to `.env`, and flipping `USE_GCP_SECRET_MANAGER=true` transparently resolves `TELEGRAM_BOT_TOKEN` and `DEVBOT_AUTH_TOKEN` from Google Cloud Secret Manager (`backend/security.py`).

---

## 5. Error Handling, Logging, Telemetry & Observability

At solo-VPS scale, spinning up Prometheus + Grafana + Jaeger + Elasticsearch is pure over-engineering. Instead, we implement **right-sized observability**:

1. **Structured Audit Logging**: Every mutation (`save_file`, `shell_cmd`, `agent_prompt`, `rollback`, `switch_session`) writes both a structured `[AUDIT] {...}` JSON line to rotating `~/bot.log` (5MB × 3 backups) AND a queryable row in SQLite `audit_events`.
2. **Real Usage Ledger (Zero Fake Estimates)**: `prompt_runs` records exact duration, surface, harness, model, diff counts, and real tokens/cost *only* when emitted by the harness. Accessible on demand via `/usage`, `/usage full`, or the Status Bar **Usage** button—never cluttering normal chat.
3. **Health & Metrics Endpoints**:
   - `GET /api/health` (public): Uptime, version, active WebSocket count (ideal for uptime monitors).
   - `GET /api/metrics` (authenticated): Total/failed prompt runs, audit error counts, session count, DB path.
4. **Optional GCP Cloud Logging**: Set `GOOGLE_CLOUD_LOGGING=true` to ship structured logs directly into GCP Logs Explorer.

---

## 6. Hands-On Cloud Functionality Playbook (Learn by Enabling)

Since you already have a GCP project for Vertex AI, here are **6 real cloud capabilities** you can turn on incrementally on this exact codebase to gain hands-on cloud engineering intuition (all free-tier or pennies/month):

1. **GCP Secret Manager** *(Already hooked in `backend/security.py`)*
   - Create secrets `TELEGRAM_BOT_TOKEN` and `DEVBOT_AUTH_TOKEN` in GCP Secret Manager, grant your service account `roles/secretmanager.secretAccessor`, install `google-cloud-secret-manager`, and set `USE_GCP_SECRET_MANAGER=true`.
2. **GCP Cloud Logging & Log-Based Alerts** *(Already hooked in `backend/store.py`)*
   - Install `google-cloud-logging`, grant `roles/logging.logWriter`, and set `GOOGLE_CLOUD_LOGGING=true`. Open **GCP Logs Explorer** to filter `severity>=ERROR` and set up an email alert if your bot crashes.
3. **Cloudflare Tunnels + Cloudflare Access (Zero Trust)**
   - Run `cloudflared tunnel` on the VPS to expose `localhost:8080` over HTTPS with **zero open inbound ports** on your firewall. Put **Cloudflare Access** in front of `/desktop` so you authenticate with Google/GitHub SSO before traffic even reaches FastAPI.
4. **Vertex AI Context Caching**
   - When sending large static repo context repeatedly to Gemini 2.5 Pro/Flash, Vertex AI Context Caching caches the prefix in GCP memory so subsequent turns pay a fraction of input token cost and respond faster.
5. **Google Cloud Storage (GCS) Automated SQLite Backups**
   - Add a 1-line daily cron job using `sqlite3 ~/.remoteai/state.db ".backup /tmp/state.db" && gsutil cp /tmp/state.db gs://<your-bucket>/backups/` to practice durable cloud backup & restore.
6. **GitHub Actions CI/CD**
   - Run `.venv/bin/pytest` and `cd frontend && pnpm run build` on every push, then SSH-trigger `./deploy.sh` on your VPS for zero-touch continuous deployment.

