#!/usr/bin/env bash
# Register systemd user services for RemoteAI IDE
set -e

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)"
mkdir -p "$HOME/.config/systemd/user"

cp "$DIR/remoteai-server.service" "$HOME/.config/systemd/user/"
cp "$DIR/remoteai-bot.service" "$HOME/.config/systemd/user/"

systemctl --user daemon-reload
systemctl --user enable remoteai-server.service remoteai-bot.service
systemctl --user restart remoteai-server.service remoteai-bot.service

echo " RemoteAI IDE services installed and started via systemd!"
echo "Check server status: systemctl --user status remoteai-server.service"
echo "Check bot status:    systemctl --user status remoteai-bot.service"
echo "Check live logs:     journalctl --user -u remoteai-server.service -f"
