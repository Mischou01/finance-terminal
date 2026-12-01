#!/usr/bin/env bash
# Starts the API and the UI together, then opens the browser.
set -euo pipefail
cd "$(dirname "$0")"

API_PORT="${API_PORT:-8000}"
UI_PORT="${UI_PORT:-5173}"

cleanup() { kill 0 2>/dev/null || true; }
trap cleanup EXIT INT TERM

backend/.venv/bin/uvicorn app.main:app --app-dir backend --port "$API_PORT" &
(cd frontend && bun run dev --port "$UI_PORT") &

for _ in $(seq 1 40); do
  if curl -sf "http://127.0.0.1:$UI_PORT" >/dev/null 2>&1; then
    command -v xdg-open >/dev/null && xdg-open "http://localhost:$UI_PORT" >/dev/null 2>&1 || true
    break
  fi
  sleep 0.5
done

wait
