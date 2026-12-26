#!/bin/sh
# Install (or update) a macOS LaunchAgent that runs the Garmin puller every day at 09:20
# and sends the last 3 nights to the `signals` tab. Run from anywhere:  sh sleep/install_daily.sh
# Remove it with:  launchctl bootout gui/$(id -u)/com.lifelog.garmin-pull  (then delete the plist)
set -e
DIR="$(cd "$(dirname "$0")/.." && pwd)"
PY="$DIR/.venv/bin/python"
[ -x "$PY" ] || { echo "No $PY: create it first (see sleep/README.md)."; exit 1; }
LABEL=com.lifelog.garmin-pull
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG="$HOME/Library/Logs/lifelog-garmin-pull.log"
mkdir -p "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array>
    <string>$PY</string><string>$DIR/sleep/garmin_pull.py</string><string>--days</string><string>3</string><string>--send</string>
  </array>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>9</integer><key>Minute</key><integer>20</integer></dict>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict></plist>
PL
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "Installed $LABEL: daily at 09:20, log in $LOG"
