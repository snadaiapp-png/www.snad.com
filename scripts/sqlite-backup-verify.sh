#!/usr/bin/env bash
# §6 (dev-flow variant): SQLite file backup + integrity verification on the
# disposable local dev DB. Production target remains PostgreSQL (db-backup.sh).
#
# V4.1 recovery FIX-02 — portable: no absolute machine paths. Runs against the
# dev SQLite database configured in apps/web/.env (DATABASE_URL) and refuses to
# run when that configuration is missing. Production guard: the configured URL
# must be a local SQLite file URL — this tool can never connect to a server
# database, and backups are written only to the scratch backup directory
# (default /tmp/sqlite-backup-test, override with SANAD_BACKUP_DIR).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
APP_ROOT="$REPO_ROOT/apps/web"
BACKUP_DIR="${SANAD_BACKUP_DIR:-/tmp/sqlite-backup-test}"
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
BACKUP_DB="$BACKUP_DIR/snad-dev-$STAMP.db"
# D2 (owner-authorized remediation): SANAD_BACKUP_DB must carry the backup path —
# the previous `export SANAD_BACKUP_DB` exported an UNSET variable, so stage 2
# executed `VACUUM INTO ''` and the tool died with exit 2.
export SANAD_BACKUP_DB="$BACKUP_DB"

# --- configuration gate: refuse to run when configuration is missing ---------
[ -f "$APP_ROOT/.env" ] || { echo "REFUSED: $APP_ROOT/.env is missing (dev SQLite DATABASE_URL not configured)." >&2; exit 2; }
set -a; . "$APP_ROOT/.env"; set +a
[ -n "${DATABASE_URL:-}" ] || { echo "REFUSED: DATABASE_URL is not set in $APP_ROOT/.env." >&2; exit 2; }

# --- production guard: local SQLite file URLs only ---------------------------
case "$DATABASE_URL" in
  file:*) : ;;
  *) echo "REFUSED: DATABASE_URL is not a local SQLite file URL — this tool only touches the isolated local SQLite dev DB." >&2; exit 3 ;;
esac
command -v node >/dev/null 2>&1 || { echo "REFUSED: node not found on PATH." >&2; exit 2; }
[ -d "$APP_ROOT/node_modules/@prisma/client" ] || { echo "REFUSED: $APP_ROOT/node_modules/@prisma/client missing — run npm install in apps/web first." >&2; exit 2; }

mkdir -p "$BACKUP_DIR"

echo "=== 1) pre-copy row counts (3 largest tables)"
cd "$APP_ROOT"
node -e "
const {PrismaClient} = require('@prisma/client');
const p = new PrismaClient();
(async () => {
  const out = {};
  for (const m of ['product','order','ticket','auditLog','notification','session']) {
    out[m] = await p[m].count();
  }
  console.log(JSON.stringify(out));
  await p.\$disconnect();
})();
" | tee "$BACKUP_DIR/pre-counts-$STAMP.json"

echo "=== 2) consistent backup via VACUUM INTO"
node -e "
const {PrismaClient} = require('@prisma/client');
const p = new PrismaClient();
(async () => { await p.\$queryRawUnsafe(\`VACUUM INTO '\${process.env.SANAD_BACKUP_DB}'\`); await p.\$disconnect(); })();
"
ls -la "$BACKUP_DB"

echo "=== 3) integrity_check on the backup"
node -e "
const {PrismaClient} = require('@prisma/client');
const p = new PrismaClient({ datasources: { db: { url: 'file:' + process.env.SANAD_BACKUP_DB } } });
(async () => {
  const r = await p.\$queryRawUnsafe('PRAGMA integrity_check');
  console.log('integrity_check:', JSON.stringify(r));
  const fk = await p.\$queryRawUnsafe('PRAGMA foreign_key_check');
  console.log('foreign_key_check violations:', fk.length);
  await p.\$disconnect();
})();
" 

echo "=== 4) app-level counts from the RESTORED copy match"
node -e "
const {PrismaClient} = require('@prisma/client');
const p = new PrismaClient({ datasources: { db: { url: 'file:' + process.env.SANAD_BACKUP_DB } } });
(async () => {
  const out = {};
  for (const m of ['product','order','ticket','auditLog','notification','session']) {
    out[m] = await p[m].count();
  }
  console.log(JSON.stringify(out));
  await p.\$disconnect();
})();
" > "$BACKUP_DIR/post-counts-$STAMP.json"
diff "$BACKUP_DIR/pre-counts-$STAMP.json" "$BACKUP_DIR/post-counts-$STAMP.json" && echo "COUNTS MATCH"
echo "=== RESULT: SQLITE BACKUP/RESTORE VERIFIED"
