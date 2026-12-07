#!/usr/bin/env bash
# ==============================================================================
# RemoteAI IDE - Automated VPS Deployment Script
# Executed by GitHub Actions on push to main or run manually on the VPS.
# ==============================================================================
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)"
cd "$APP_DIR"

echo "=== [1/5] Pulling latest changes from Git ==="
git fetch origin main
git reset --hard origin/main

echo "=== [2/5] Updating Python Virtual Environment ==="
if [ ! -d ".venv" ]; then
    python3 -m venv .venv
fi
.venv/bin/pip install --upgrade pip
.venv/bin/pip install -r requirements.txt 2>/dev/null || .venv/bin/pip install fastapi uvicorn python-telegram-bot

echo "=== [3/5] Building React + Tailwind v4 Frontend ==="
if [ -d "frontend" ]; then
    cd frontend
    if command -v pnpm >/dev/null 2>&1; then
        pnpm install --frozen-lockfile 2>/dev/null || pnpm install
        pnpm run build
    else
        npm install
        npm run build
    fi
    cd "$APP_DIR"
fi

echo "=== [4/5] Reloading Systemd User Services ==="
if systemctl --user is-active --quiet remoteai-server.service 2>/dev/null; then
    systemctl --user restart remoteai-server.service
    echo " remoteai-server.service restarted."
elif [ -f "docker-compose.yml" ] && command -v docker >/dev/null 2>&1 && docker compose ps --services 2>/dev/null | grep -q remoteai; then
    docker compose up -d --build
    echo " Docker Compose services rebuilt and restarted."
else
    echo "ℹ️ Systemd/Docker service not yet active. Starting background daemon directly or enable with systemctl."
fi

if systemctl --user is-active --quiet remoteai-bot.service 2>/dev/null; then
    systemctl --user restart remoteai-bot.service
    echo " remoteai-bot.service restarted."
fi

echo "=== [5/5] Deployment Successful! ==="
