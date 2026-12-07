# RemoteAI IDE

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Python 3.12+](https://img.shields.io/badge/Python-3.12+-3776AB?logo=python&logoColor=white)](requirements.txt)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115+-009688?logo=fastapi&logoColor=white)](devbot_server.py)
[![React & TypeScript](https://img.shields.io/badge/React_19-TypeScript-3178C6?logo=typescript&logoColor=white)](frontend/tsconfig.json)
[![Monaco Editor](https://img.shields.io/badge/Editor-Monaco-0078D4?logo=visualstudiocode&logoColor=white)](frontend/src/components/vscode/CodeEditor.tsx)
[![Telegram](https://img.shields.io/badge/Telegram-Bot_%26_Mini_App-26A5E4?logo=telegram&logoColor=white)](devbot.py)

**A cloud-native, self-hosted AI remote development environment** across **three synchronized surfaces**: 

1. **Desktop Web IDE (`/desktop`)** — A pixel-faithful **VS Code Dark Modern** workbench in the browser with Monaco Editor & side-by-side DiffEditor, hierarchical Explorer, ripgrep Search, Source Control, `xterm.js` WebSocket PTY terminal, Command Palette (`Ctrl+P` / `Ctrl+Shift+P`), and an Antigravity-style AI Agent Secondary Side Bar.
2. **Mobile / Telegram Mini App (`/` & `/mobile`)** — A thumb-friendly **PocketIDE** with dual-buffer code viewing, off-canvas Explorer, ETag (`304 Not Modified`) bandwidth caching, Telegram WebApp SDK integration (`BackButton`, `HapticFeedback`), and deep-link routing (`?session=&file=&tab=`).
3. **Situational Telegram Bot (`devbot.py`)** — A zero-noise, productivity-engineered Telegram companion that adapts responses to the situation (clean prose for questions, concise summaries + `(+X, -Y)` diff prints for code changes, one-tap `/verify`, optional Playwright `/preview` screenshots, and on-demand `/usage` breakdowns).

---

## Why I Built This

Running AI coding agents locally burns through mobile and metered internet data—every prompt repeatedly uploads files and repo context over your connection. Moving the workspace and agent harness onto a cloud VPS keeps all file I/O, repo-mapping, and LLM round-trips server-side, turning your laptop or phone into a lightweight thin-client monitor that only streams diffs, terminal output, and cached file views—while doubling as a hands-on sandbox to explore cloud-native engineering.

---

## Architecture Overview

```mermaid
flowchart LR
    TG["Telegram Bot<br/>(Situational UX)"] <--> DB["SQLite WAL + fcntl.flock<br/>(~/.remoteai/state.db)"]
    WEB["Desktop VS Code IDE<br/>& Mobile PocketIDE"] <--> API["FastAPI Server<br/>(REST + /ws/pty + /ws/events)"]
    API <--> DB
    API --> H["Pluggable AI Harnesses<br/>(Aider / Claude Code / Gemini CLI)"]
    TG --> H
    H --> LLM["Vertex AI Gemini 2.5 Flash / Pro<br/>(or BYOK Provider)"]
```

For a deep dive into architectural tradeoffs, AI harnesses vs. foundation models, SQLite WAL vs. Postgres in production, security, observability, and a hands-on GCP/Cloudflare cloud playbook, see **[docs/ENGINEERING_BRIEFING.md](docs/ENGINEERING_BRIEFING.md)**.

---

## Key Features

### Desktop Workbench (`/desktop`)
- **VS Code Dark Modern Fidelity**: Exact `#181818` chrome, `#1F1F1F` editor, `#2B2B2B` 1px borders, `#0078D4` accent, `@vscode/codicons`, and draggable `SplitSash` panes.
- **Monaco Editor & Side-by-Side DiffEditor**: Full syntax highlighting, minimap, bracket pair colorization, `Ctrl+S` save, and inline git diff review.
- **Real Interactive Terminal**: `xterm.js` backed by a true Linux PTY over WebSocket (`/ws/pty`) with automatic resize.
- **Workspace Navigation**: Hierarchical Explorer with git status decorations (`M`, `A`, `D`, `U`), ripgrep-powered Search (`Ctrl+Shift+F`), Source Control with one-click rollback (`HEAD~1`), and Command Palette (`Ctrl+P` / `Ctrl+Shift+P`).
- **AI Agent Secondary Side Bar**: Markdown + code rendering, active-file context chips, live streaming progress, and collapsible **Files Edited (+X/-Y)** cards.

### Mobile PocketIDE & Telegram Mini App (`/mobile`)
- **Zero-Waste Mobile Data**: Client-side `ETag` (`If-None-Match` -> `304 Not Modified`) file caching avoids re-downloading unchanged files.
- **Deep-Linking**: Tapping any file button in Telegram opens that exact session and file directly in the Mini App.
- **Live Sync**: Subscribes to `/ws/events` so edits made from Telegram immediately refresh open web views.

### Situational Telegram Bot
- **Zero Noise**: No fabricated tokenomics or boilerplate walls in normal replies; preserves clean affected-file diff prints (`+X, -Y`).
- **On-Demand Commands**:
  - `/sh <cmd>` — Run a shell command in the active repo
  - `/diff [file]` — Inspect recent git diff
  - `/verify [cmd]` — Run inferred or custom test/build verification
  - `/preview [route]` — Capture and send a headless Playwright UI screenshot
  - `/usage [full|N]` — On-demand real usage & per-prompt breakdown
  - `/revert` — Rollback last commit (`git reset --hard HEAD~1`)
  - `/sessions`, `/switch <name>`, `/new <name> [path]` — Multi-repo workspace management
  - `/harness [name]` — Switch AI harness (`aider`, `claude-code`, `gemini-cli`)
  - `/raw` & `/logs [tail|all|clear]` — Raw harness output and structured audit logs

### Security & Observability
- **Path & Symlink Isolation**: `os.path.realpath` + `os.path.commonpath` blocks `../` traversal and symlink escapes.
- **Dual Auth**: Telegram `initData` HMAC-SHA256 verification with `auth_date` replay protection + constant-time Bearer token (`DEVBOT_AUTH_TOKEN`).
- **Secret Redaction & Shell Guardrails**: Masks Telegram tokens, GCP keys, Bearer headers, and private keys; blocks destructive host patterns.
- **Optional Cloud Hooks**: Toggle `USE_GCP_SECRET_MANAGER=true` and `GOOGLE_CLOUD_LOGGING=true` via environment variables.

---

## Quick Start

### 1. Prerequisites
- Linux VPS (Ubuntu 22.04+ / Debian) with Python 3.12+, Node.js 20+, `pnpm`, and `git`
- A Telegram Bot Token from `@BotFather`
- Google Cloud Vertex AI credentials (or any Aider-compatible LLM provider)

### 2. Install Backend & Frontend
```bash
# Python environment
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt

# Frontend build
cd frontend
pnpm install
pnpm run build
cd ..
```

### 3. Configure Environment
Create a `.env` file (`chmod 600 .env`):
```bash
TELEGRAM_BOT_TOKEN="your_telegram_bot_token"
ALLOWED_USER_ID="your_numeric_telegram_user_id"
DEVBOT_AUTH_TOKEN="your_strong_random_secret"
WEB_APP_URL="https://your-tunnel-or-domain.example.com"
VERTEXAI_PROJECT="your-gcp-project-id"
VERTEXAI_LOCATION="us-central1"
GOOGLE_APPLICATION_CREDENTIALS="/home/user/vertex-key.json"
```

### 4. Run Services
```bash
# Start FastAPI Web IDE + WebSocket server (port 8080)
.venv/bin/python devbot_server.py

# Start Telegram Bot daemon
.venv/bin/python devbot.py
```

For production systemd services and automated updates, see [systemd/install-services.sh](systemd/install-services.sh) and [deploy.sh](deploy.sh).

---

## Running Tests
```bash
# Backend unit tests (stdlib unittest)
.venv/bin/python -m unittest discover -s tests -v

# Frontend production build check
cd frontend && pnpm run build
```

---

## License
Released under the [MIT License](LICENSE).

