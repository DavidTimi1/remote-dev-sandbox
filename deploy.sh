#!/usr/bin/env bash
# ==============================================================================
# RemoteAI IDE — Zero-Data-Loss, Health-Checked VPS Deployment Script
# Features:
#   1. Backs up SQLite WAL state (~/.remoteai/state.db) before touching anything
#   2. Never deletes untracked secrets (.env, ~/.devbot_token, ~/.remoteai/)
#   3. Runs backend tests & builds frontend BEFORE restarting live services
#   4. Verifies /api/health after restart; auto-rolls back on failure!
# ==============================================================================
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)"
cd "$APP_DIR"

BRANCH="${DEPLOY_BRANCH:-$(git rev-parse --abbrev-ref HEAD)}"
PREV_SHA="$(git rev-parse HEAD)"
STATE_DB="${REMOTEAI_DB_PATH:-$HOME/.remoteai/state.db}"
BACKUP_DIR="$HOME/.remoteai/backups"
HEALTH_URL="http://127.0.0.1:${DEVBOT_PORT:-8080}/api/health"

rollback() {
  echo "🚨 Deployment failed! Rolling back to previous commit $PREV_SHA..."
  git reset --hard "$PREV_SHA"
  if systemctl --user is-active --quiet remoteai-server.service 2>/dev/null; then
    systemctl --user restart remoteai-server.service
  fi
  if systemctl --user is-active --quiet remoteai-bot.service 2>/dev/null; then
    systemctl --user restart remoteai-bot.service
  fi
  echo "↩️ Rollback complete. Live services restored to $PREV_SHA."
  exit 1
}

echo "=== [1/6] Backing up SQLite State Database ==="
if [ -f "$STATE_DB" ]; then
  mkdir -p "$BACKUP_DIR"
  BACKUP_FILE="$BACKUP_DIR/state-$(date +%Y%m%d-%H%M%S).db"
  if command -v sqlite3 >/dev/null 2>&1; then
    sqlite3 "$STATE_DB" ".backup '$BACKUP_FILE'"
  else
    cp "$STATE_DB" "$BACKUP_FILE"
  fi
  # Keep last 10 backups
  ls -1t "$BACKUP_DIR"/state-*.db 2>/dev/null | tail -n +11 | xargs -r rm -f
  echo "✅ State backed up to $BACKUP_FILE"
fi

echo "=== [2/6] Pulling latest code from origin/$BRANCH ==="
git fetch origin "$BRANCH"
git reset --hard "origin/$BRANCH"

echo "=== [3/6] Updating Python Virtual Environment & Running Tests ==="
if [ ! -d ".venv" ]; then
  python3 -m venv .venv
fi
.venv/bin/pip install --quiet --upgrade pip
.venv/bin/pip install --quiet -r requirements.txt
.venv/bin/python -m unittest discover -s tests -v || rollback

echo "=== [4/6] Building Frontend Production Bundle ==="
if [ -d "frontend" ]; then
  cd frontend
  if command -v pnpm >/dev/null 2>&1; then
    pnpm install --frozen-lockfile 2>/dev/null || pnpm install
    pnpm run build || rollback
  else
    npm install
    npm run build || rollback
  fi
  cd "$APP_DIR"
fi

echo "=== [5/6] Restarting Systemd User Services ==="
if systemctl --user is-active --quiet remoteai-server.service 2>/dev/null; then
  systemctl --user restart remoteai-server.service
  echo "✅ remoteai-server.service restarted."
fi
if systemctl --user is-active --quiet remoteai-bot.service 2>/dev/null; then
  systemctl --user restart remoteai-bot.service
  echo "✅ remoteai-bot.service restarted."
fi

echo "=== [6/6] Verifying /api/health ==="
for i in $(seq 1 10); do
  if curl -fsS "$HEALTH_URL" >/dev/null 2>&1; then
    echo "✅ Health check passed! Deployment of $(git rev-parse --short HEAD) succeeded."
    exit 0
  fi
  sleep 1
done

echo "❌ Health check failed at $HEALTH_URL after 10s."
rollback
