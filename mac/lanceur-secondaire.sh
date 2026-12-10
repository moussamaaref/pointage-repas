#!/bin/bash
# Petite application qui délègue à « Pointage repas.app » (mode : __MODE__).
MODE="__MODE__"
ICI="$(cd "$(dirname "$0")/../.." && pwd)"
PRINCIPALE=""
for c in "$(dirname "$ICI")/Pointage repas.app" "/Applications/Pointage repas.app" "$HOME/Applications/Pointage repas.app"; do
  if [ -x "$c/Contents/MacOS/pointage-repas" ]; then PRINCIPALE="$c"; break; fi
done
if [ -z "$PRINCIPALE" ]; then
  PRINCIPALE="$(/usr/bin/mdfind "kMDItemCFBundleIdentifier == 'com.pointagerepas.app'" 2>/dev/null | head -n 1)"
fi
if [ -z "$PRINCIPALE" ] || [ ! -x "$PRINCIPALE/Contents/MacOS/pointage-repas" ]; then
  /usr/bin/osascript -e 'display dialog "Application « Pointage repas » introuvable. Installez-la dans le dossier Applications." with title "Pointage repas" buttons {"OK"} default button 1 with icon stop' >/dev/null 2>&1
  exit 1
fi
exec "$PRINCIPALE/Contents/MacOS/pointage-repas" "$MODE"
