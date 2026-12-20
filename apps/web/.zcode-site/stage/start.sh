#!/usr/bin/env bash
# ZCode Sites start.sh for SNAD — Next.js standalone server on 0.0.0.0:3000.
# Dependencies are pre-installed (linux x64, traced by Next standalone); nothing is installed here.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

export NODE_ENV=production
export PORT="${PORT:-3000}"
export HOST=0.0.0.0 HOSTNAME=0.0.0.0
export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=768}"
export NEXT_TELEMETRY_DISABLED=1
# Writable but temporary storage (lost when the instance is recycled).
export DATA_DIR="${DATA_DIR:-$PWD/data}"
mkdir -p "$DATA_DIR"

# SQLite database: copy the packaged seeded snapshot into writable $DATA_DIR on first boot.
if [ ! -f "$DATA_DIR/snad.db" ] && [ -f "$PWD/db/snad.db" ]; then
  cp "$PWD/db/snad.db" "$DATA_DIR/snad.db"
fi
export DATABASE_URL="file:$DATA_DIR/snad.db"

# Secure Super Admin bootstrap: runs ONLY if both secrets are provided via the
# environment (secret store / env vars). Never hardcode credentials here.
if [ -n "${SANAD_INITIAL_ADMIN_EMAIL:-}" ] && [ -n "${SANAD_INITIAL_ADMIN_PASSWORD:-}" ]; then
  node scripts/bootstrap-admin.mjs || true
fi

exec node server.js
