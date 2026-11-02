# Cloud-Native Remote Development Environment Setup
### (Ubuntu + Docker + uv + Aider + Google Vertex AI)

This guide documents the setup required to configure your instance as an AI-augmented remote development machine powered by **Google Vertex AI (Gemini)** and **Aider**, integrated with **DevBot** and the **Mobile Pocket IDE**.

---

## 1. Prerequisites & Host Requirements

* **Base OS:** Ubuntu 22.04 LTS, 24.04 LTS, or Debian-based Linux.
* **Architecture:** `x86_64` / `amd64` or `arm64`.
* **GCP Project:** Active Google Cloud Project with the **Vertex AI API** enabled.
* **Credentials:** GCP Service Account JSON key with `roles/aiplatform.user` saved at `~/vertex-key.json`.
* **Telegram Bot:** Telegram Bot Token from `@BotFather`.

---

## 2. Quick Automated Setup

You can run the automated setup script directly:

```bash
chmod +x setup.sh
./setup.sh
```

---

## 3. Step-by-Step Manual Guide

### Step 1: Base Tooling & Virtual Environment
Ensure Python 3.12+ and build tools are present:
```bash
sudo apt update && sudo apt install -y git build-essential curl wget tmux pkg-config
```

Using the project virtual environment:
```bash
source .venv/bin/activate
pip install uv fastapi uvicorn python-telegram-bot
```

### Step 2: Install Aider with Vertex AI Support
Install Aider into `.venv` or via `uv`:
```bash
uv tool install --python 3.12 --with google-cloud-aiplatform aider-chat
# Or directly into the active virtualenv:
pip install aider-chat google-cloud-aiplatform
```

Verify Aider installation:
```bash
aider --version
```

### Step 3: Configure Vertex AI & Environment Variables
Add to `~/.bashrc`:
```bash
# --- Remote Dev & Vertex AI Configuration ---
export PATH="$HOME/.local/bin:$PATH"
export VERTEXAI_PROJECT="your-gcp-project-id"
export VERTEXAI_LOCATION="us-central1"
export GOOGLE_APPLICATION_CREDENTIALS="$HOME/vertex-key.json"
export TELEGRAM_BOT_TOKEN="your_telegram_bot_token"
export ALLOWED_USER_ID="your_telegram_user_id"
export DEVBOT_AUTH_TOKEN="your_secure_auth_secret"
```

Then reload:
```bash
source ~/.bashrc
```

---

## 4. Running DevBot & Web Server

### Run the FastAPI Web Server (Pocket IDE backend):
```bash
.venv/bin/python devbot_server.py
```

### Run the Telegram DevBot daemon:
```bash
.venv/bin/python devbot.py
```

Or run both concurrently in background / tmux.
