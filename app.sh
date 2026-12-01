#!/usr/bin/env bash
# Launches Finance Terminal as a windowed app: one API process that also serves the
# built UI, opened in a chrome-less browser window.
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PORT="${FT_PORT:-8000}"
URL="http://127.0.0.1:${PORT}"
# Epiphany derives its GApplication ID from the profile directory name and
# refuses to start in app mode unless it carries this prefix.
APP_ID="org.gnome.Epiphany.WebApp_financeterminal"
PROFILE="${XDG_DATA_HOME:-$HOME/.local/share}/${APP_ID}"

ready() { curl -sf "${URL}/api/health" >/dev/null 2>&1; }

# A missing build would otherwise serve a bare API with no UI.
if [ ! -f "${ROOT}/frontend/dist/index.html" ]; then
  ( cd "${ROOT}/frontend" && bun run build ) || {
    echo "Could not build the UI. Run 'bun install' in frontend/ first." >&2
    exit 1
  }
fi

# Reuse an already-running instance rather than fighting it for the port.
SERVER=""
if ! ready; then
  "${ROOT}/backend/.venv/bin/uvicorn" app.main:app \
    --app-dir "${ROOT}/backend" --port "${PORT}" --log-level warning &
  SERVER=$!
fi

for _ in $(seq 1 80); do
  ready && break
  sleep 0.25
done

if ! ready; then
  echo "The API did not come up on ${URL}." >&2
  [ -n "${SERVER}" ] && kill "${SERVER}" 2>/dev/null
  exit 1
fi

# Epiphany will not enter app mode without its web-app metadata: a marker file in
# the profile and a desktop entry the portal can resolve by app id.
setup_webapp() {
  mkdir -p "${PROFILE}"
  touch "${PROFILE}/.app"
  cp -f "${ROOT}/assets/icon.svg" "${PROFILE}/app-icon.svg" 2>/dev/null
  local portal="${XDG_DATA_HOME:-$HOME/.local/share}/xdg-desktop-portal/applications"
  mkdir -p "${portal}"
  cat > "${portal}/${APP_ID}.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Version=1.0
Name=Finance Terminal
Comment=Sectors drawn to scale, screeners, earnings and watchlists
Exec=epiphany --application-mode --profile=${PROFILE} ${URL}
Icon=${PROFILE}/app-icon.svg
Terminal=false
Categories=Office;Finance;
StartupNotify=true
DESKTOP
}

if command -v epiphany >/dev/null 2>&1; then
  setup_webapp
  # --application-mode drops the address bar and tab strip; --profile keeps this
  # window's cookies and history separate from normal browsing.
  epiphany --application-mode --profile="${PROFILE}" "${URL}"
elif command -v firefox >/dev/null 2>&1; then
  firefox --new-window "${URL}"
else
  xdg-open "${URL}"
fi

# Leave a pre-existing server alone; only clean up one this launcher started.
if [ -n "${SERVER}" ]; then
  kill "${SERVER}" 2>/dev/null
  wait "${SERVER}" 2>/dev/null
fi
