#!/usr/bin/env bash
# ==============================================================================
# Cloud-Native Remote Development Environment Automated Setup
# ==============================================================================
set -e

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)"
cd "$DIR"

echo "=== [1/5] Checking Python Virtual Environment ==="
if [ ! -d ".venv" ]; then
    echo "Creating virtual environment at .venv..."
    python3 -m venv .venv
else
    echo "Existing .venv detected."
fi

VENV_PY="$DIR/.venv/bin/python"
VENV_PIP="$DIR/.venv/bin/pip"

echo "=== [2/5] Installing core dependencies into .venv ==="
"$VENV_PIP" install --upgrade pip
"$VENV_PIP" install uv fastapi uvicorn python-telegram-bot

echo "=== [3/5] Installing Aider & Google Cloud Vertex AI support ==="
# Attempt installing aider-chat and google-cloud-aiplatform directly into .venv
if "$VENV_PIP" install "aider-chat" "google-cloud-aiplatform"; then
    echo " Aider & Vertex AI installed successfully in .venv."
else
    echo "⚠️ Pip install of aider-chat had issues. Trying uv install..."
    "$DIR/.venv/bin/uv" pip install "aider-chat" "google-cloud-aiplatform" || true
fi

echo "=== [4/5] Checking Google Cloud Vertex AI Credentials ==="
CRED_PATH="${GOOGLE_APPLICATION_CREDENTIALS:-$HOME/vertex-key.json}"
if [ -f "$CRED_PATH" ]; then
    echo " Vertex AI credentials found at $CRED_PATH."
    chmod 600 "$CRED_PATH" || true
else
    echo "⚠️ Warning: GCP Service Account key not found at $CRED_PATH."
    echo "   Please place your GCP key JSON at ~/vertex-key.json and set permissions (chmod 600)."
fi

echo "=== [5/5] Environment Configuration Check ==="
if [ -z "$TELEGRAM_BOT_TOKEN" ]; then
    echo "ℹ️ Note: TELEGRAM_BOT_TOKEN is not currently exported in this shell."
    echo "   Ensure it is exported in ~/.bashrc or passed when running devbot.py."
fi

if [ -z "$DEVBOT_AUTH_TOKEN" ]; then
    RANDOM_SECRET=$(head -c 24 /dev/urandom | base64 | tr -dc 'a-zA-Z0-9' | head -c 16)
    echo "DEVBOT_AUTH_TOKEN is not set. A random secret has been generated: $RANDOM_SECRET"
    echo "You can set export DEVBOT_AUTH_TOKEN=\"$RANDOM_SECRET\" in your ~/.bashrc"
fi

echo "=== [6/6] Building RemoteAI IDE Frontend (React + Vite + Tailwind v4) ==="
if [ -d "$DIR/frontend" ]; then
    if command -v pnpm >/dev/null 2>&1; then
        (cd "$DIR/frontend" && pnpm install && pnpm run build)
    else
        (cd "$DIR/frontend" && npm install && npm run build)
    fi
    echo " Frontend build generated at frontend/dist."
fi

echo ""
echo "=============================================================================="
echo " Setup Complete!"
echo "=============================================================================="
echo "To run the Web API Server & RemoteAI IDE (Mobile & Desktop):"
echo "   $DIR/.venv/bin/python devbot_server.py"
echo ""
echo "To run the Telegram DevBot daemon:"
echo "   $DIR/.venv/bin/python devbot.py"
echo "=============================================================================="