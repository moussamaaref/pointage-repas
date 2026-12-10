#!/bin/bash
# =====================================================================
#  Pointage repas — lanceur macOS
#  (Contents/Resources/lanceur.sh, exécuté par le lanceur natif Contents/MacOS/pointage-repas)
#
#  Au premier lancement :
#   - crée le dossier de données  ~/Library/Application Support/Pointage repas
#   - crée le certificat HTTPS (caméra QR des tablettes)
#   - installe le démarrage automatique du serveur à l'ouverture de session (LaunchAgent)
#  À chaque lancement :
#   - démarre le serveur s'il ne tourne pas, puis ouvre la fenêtre du logiciel
#
#  Argument : « borne » = écran de pointage plein écran, « arreter » = arrêt du serveur
# =====================================================================
set -u
APP="$(cd "$(dirname "$0")/../.." && pwd)"
RES="$APP/Contents/Resources"
MODE="${1:-}"
PORT=8080
DATA="$HOME/Library/Application Support/Pointage repas"
LABEL="com.pointagerepas.serveur"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
DOMAINE="gui/$(id -u)"
export PATH="/usr/bin:/bin:/usr/sbin:/sbin:$PATH"

alerte() { # $1 = message, $2 = icône (stop | caution | note)
  /usr/bin/osascript -e "display dialog \"$1\" with title \"Pointage repas\" buttons {\"OK\"} default button 1 with icon ${2:-caution}" >/dev/null 2>&1
}
serveur_actif() { /usr/bin/curl -s -o /dev/null -m 1 -f "http://127.0.0.1:$PORT/img/icone.svg"; }

# ---------- Arrêt du serveur ----------
if [ "$MODE" = "arreter" ]; then
  /bin/launchctl bootout "$DOMAINE/$LABEL" >/dev/null 2>&1 || /bin/launchctl unload "$PLIST" >/dev/null 2>&1
  rm -f "$PLIST"
  pkill -f "Pointage repas.app/Contents/Resources/app/src/serveur.js" >/dev/null 2>&1
  alerte "Le serveur de pointage est arrêté.\n\nIl redémarrera à la prochaine ouverture de « Pointage repas »." note
  exit 0
fi

# ---------- L'application doit être installée (pas lancée depuis Téléchargements ou l'image disque) ----------
case "$APP" in
  */AppTranslocation/*|/Volumes/*)
    alerte "Faites glisser « Pointage repas » dans le dossier Applications, puis ouvrez-le depuis Applications.\n\n(macOS empêche le démarrage automatique d'une application lancée depuis Téléchargements.)" stop
    exit 1 ;;
esac

# ---------- Moteur Node.js adapté au processeur (Apple Silicon / Intel) ----------
# hw.optional.arm64 = 1 sur Apple Silicon, même si ce script est exécuté sous Rosetta
if [ "$(/usr/sbin/sysctl -n hw.optional.arm64 2>/dev/null)" = "1" ]; then NODE="$RES/node/arm64/node"; else NODE="$RES/node/x64/node"; fi
if [ ! -x "$NODE" ]; then alerte "Moteur Node.js introuvable dans l'application. Réinstallez « Pointage repas »." stop; exit 1; fi

mkdir -p "$DATA/certs" "$HOME/Library/LaunchAgents"

# ---------- Certificat HTTPS auto-signé (une seule fois) ----------
if [ ! -f "$DATA/certs/cert.pem" ] || [ ! -f "$DATA/certs/cle.pem" ]; then
  HOTE="$(/usr/sbin/scutil --get LocalHostName 2>/dev/null || hostname -s)"
  SAN="DNS:localhost,DNS:$HOTE.local,IP:127.0.0.1"
  for ip in $(/sbin/ifconfig | awk '/inet / && $2 !~ /^127\./ && $2 !~ /^169\.254\./ {print $2}'); do SAN="$SAN,IP:$ip"; done
  CNF="$(mktemp -t pointage-cert)"
  cat > "$CNF" <<EOF
[req]
distinguished_name = dn
x509_extensions = ext
prompt = no
[dn]
CN = Pointage repas ($HOTE)
[ext]
subjectAltName = $SAN
basicConstraints = critical, CA:TRUE
keyUsage = critical, digitalSignature, keyEncipherment, keyCertSign
extendedKeyUsage = serverAuth
EOF
  # 825 jours : durée maximale acceptée par Apple pour un certificat de confiance installé manuellement
  if /usr/bin/openssl req -x509 -newkey rsa:2048 -nodes -days 825 -config "$CNF" \
       -keyout "$DATA/certs/cle.pem" -out "$DATA/certs/cert.pem" >/dev/null 2>&1; then
    chmod 600 "$DATA/certs/cle.pem"
    /usr/bin/openssl x509 -in "$DATA/certs/cert.pem" -outform der \
      -out "$DATA/certs/certificat-a-installer-sur-les-tablettes.cer" >/dev/null 2>&1
  fi
  rm -f "$CNF"
fi

# ---------- Démarrage automatique du serveur (LaunchAgent, relancé en cas d'arrêt anormal) ----------
xml() { printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'; }
NOUVEAU="$(cat <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$(xml "$NODE")</string>
    <string>--no-warnings</string>
    <string>$(xml "$RES/app/src/serveur.js")</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict><key>POINTAGE_DATA</key><string>$(xml "$DATA")</string></dict>
  <key>WorkingDirectory</key><string>$(xml "$RES/app")</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>ProcessType</key><string>Interactive</string>
  <key>StandardOutPath</key><string>$(xml "$DATA/serveur.log")</string>
  <key>StandardErrorPath</key><string>$(xml "$DATA/serveur.log")</string>
</dict>
</plist>
EOF
)"
if [ ! -f "$PLIST" ] || [ "$(cat "$PLIST")" != "$NOUVEAU" ]; then
  # première installation, ou application déplacée / mise à jour : on recharge le service
  /bin/launchctl bootout "$DOMAINE/$LABEL" >/dev/null 2>&1 || /bin/launchctl unload "$PLIST" >/dev/null 2>&1
  printf '%s\n' "$NOUVEAU" > "$PLIST"
fi
if ! /bin/launchctl print "$DOMAINE/$LABEL" >/dev/null 2>&1; then
  /bin/launchctl bootstrap "$DOMAINE" "$PLIST" >/dev/null 2>&1 || /bin/launchctl load -w "$PLIST" >/dev/null 2>&1
fi

# ---------- Attente du serveur (20 s max) ----------
ok=0
for _ in $(seq 1 80); do
  if serveur_actif; then ok=1; break; fi
  sleep 0.25
done
if [ $ok -ne 1 ]; then
  /bin/launchctl kickstart -k "$DOMAINE/$LABEL" >/dev/null 2>&1
  for _ in $(seq 1 40); do if serveur_actif; then ok=1; break; fi; sleep 0.25; done
fi
if [ $ok -ne 1 ]; then
  if /usr/sbin/lsof -nP -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1; then
    alerte "Le port $PORT est déjà utilisé par un autre logiciel. Fermez-le puis relancez « Pointage repas »." stop
  else
    alerte "Le serveur de pointage n'a pas pu démarrer.\n\nConsultez le fichier serveur.log qui va s'afficher." stop
    /usr/bin/open -R "$DATA/serveur.log" 2>/dev/null
  fi
  exit 1
fi

# ---------- Fenêtre du logiciel : Chrome / Edge en mode application, sinon navigateur par défaut ----------
URL="http://localhost:$PORT/"
[ "$MODE" = "borne" ] && URL="${URL}borne.html"
NAV=""
for n in "Google Chrome" "Microsoft Edge" "Brave Browser" "Chromium"; do
  if [ -d "/Applications/$n.app" ] || [ -d "$HOME/Applications/$n.app" ]; then NAV="$n"; break; fi
done
if [ -n "$NAV" ]; then
  if [ "$MODE" = "borne" ]; then
    /usr/bin/open -na "$NAV" --args --app="$URL" --start-fullscreen --autoplay-policy=no-user-gesture-required
  else
    /usr/bin/open -na "$NAV" --args --app="$URL" --start-maximized
  fi
else
  /usr/bin/open "$URL"
fi
exit 0
