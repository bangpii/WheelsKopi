#!/usr/bin/env bash
set -euo pipefail

# Expose WheelsKopi backend via ngrok.
# Jalankan dari folder backend/ (agar .env terbaca oleh backend yang sudah running).
# Usage:
#   ./scripts/ngrok.sh            # tunnel cepat ke PORT (default 8088)
#   ./scripts/ngrok.sh start      # pakai named tunnel dari ~/.config/ngrok/ngrok.yml

PORT="${PORT:-8088}"
if [ -f .env ]; then
  # ambil PORT dari .env bila ada
  ENV_PORT=$(grep -E '^PORT=' .env | tail -n1 | cut -d= -f2- | tr -d '\r' || true)
  if [ -n "${ENV_PORT}" ]; then PORT="${ENV_PORT}"; fi
fi

if [ "${1:-}" = "start" ]; then
  echo "Starting named ngrok tunnel: wheelskopi-backend (addr ${PORT})"
  exec ngrok start wheelskopi-backend
fi

echo "Starting ngrok http tunnel -> http://localhost:${PORT}"
exec ngrok http "${PORT}"
