#!/bin/sh
# Install (or update) a macOS LaunchAgent that sends new CTBC statements from the synced
# Drive folder into the `spend` tab. It runs every day at 09:40 and does nothing until a
# new statement has arrived (about the 17th of each month).  Run:  sh money/install_monthly.sh
# Remove it with:  launchctl bootout gui/$(id -u)/com.lifelog.statements  (then delete the plist)
set -e
DIR="$(cd "$(dirname "$0")/.." && pwd)"
PY=/usr/bin/python3
LABEL=com.lifelog.statements
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG="$HOME/Library/Logs/lifelog-statements.log"
mkdir -p "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array>
    <string>$PY</string><string>-I</string><string>$DIR/money/run_monthly.py</string><string>--send</string>
  </array>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string></dict>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>9</integer><key>Minute</key><integer>40</integer></dict>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict></plist>
PL
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "Installed $LABEL: daily at 09:40, log in $LOG"
