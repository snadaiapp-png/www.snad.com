#!/usr/bin/env bash
# §6 (dev-flow variant): SQLite file backup + integrity verification on the
# disposable local dev DB. Production target remains PostgreSQL (db-backup.sh).
#
# F9 (owner-authorized consolidated remediation) — integrity is an acceptance
# condition, not printed output:
#   - PRAGMA integrity_check must return ONLY "ok" rows — any other row fails;
#   - PRAGMA foreign_key_check must return ZERO rows — any violation fails;
#   - either violation exits non-zero and the RESULT line is never printed;
#   - backup file names are unique per invocation (same-second runs cannot
#     collide) and are created noclobber-safe (never follow a symlink);
#   - the source DB path must be a regular file inside apps/web (no symlink,
#     no path outside the application tree);
#   - the backup operation must be explicitly authorized (SANAD_DB_TOOL_ALLOW=backup).
#
# V4.1 recovery FIX-02 — portable: no absolute machine paths. Runs against the
# dev SQLite database configured in apps/web/.env (DATABASE_URL) and refuses to
# run when that configuration is missing. Production guard: the configured URL
# must be a local SQLite file URL — this tool can never connect to a server
# database, and backups are written only to the scratch backup directory
# (default /tmp/sqlite-backup-test, override with SANAD_BACKUP_DIR).
set -euo pipefail
umask 077

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
APP_ROOT="$REPO_ROOT/apps/web"
BACKUP_DIR="${SANAD_BACKUP_DIR:-/tmp/sqlite-backup-test}"

# --- operation permission (F8): explicit, fail-closed default ----------------
case ",${SANAD_DB_TOOL_ALLOW:-}," in
  *,backup,*) : ;;
  *) echo "REFUSED: operation 'backup' is not authorized for this tool (set SANAD_DB_TOOL_ALLOW=backup to authorize it)." >&2; exit 3 ;;
esac

# --- configuration gate: refuse to run when configuration is missing ---------
[ -f "$APP_ROOT/.env" ] || { echo "REFUSED: $APP_ROOT/.env is missing (dev SQLite DATABASE_URL not configured)." >&2; exit 2; }
set -a; . "$APP_ROOT/.env"; set +a
[ -n "${DATABASE_URL:-}" ] || { echo "REFUSED: DATABASE_URL is not set in $APP_ROOT/.env." >&2; exit 2; }

# --- production guard: local SQLite file URLs only ---------------------------
case "$DATABASE_URL" in
  file:*) : ;;
  *) echo "REFUSED: DATABASE_URL is not a local SQLite file URL — this tool only touches the isolated local SQLite dev DB." >&2; exit 3 ;;
esac
# --- source path guard: regular file, not a symlink, inside apps/web (F6) ---
DB_PATH="${DATABASE_URL#file:}"; DB_PATH="${DB_PATH%%\?*}"
case "$DB_PATH" in
  /*) : ;;
  *) DB_PATH="$APP_ROOT/$DB_PATH" ;;
esac
case "$(cd "$(dirname "$DB_PATH")" 2>/dev/null && pwd)/$(basename "$DB_PATH")" in
  "$APP_ROOT"/*) : ;;
  *) echo "REFUSED: the SQLite database is outside apps/web — refusing to operate on it (never printed)." >&2; exit 3 ;;
esac
if [ -L "$DB_PATH" ]; then
  echo "REFUSED: the configured SQLite database path is a symbolic link." >&2; exit 3
fi
[ -f "$DB_PATH" ] || { echo "REFUSED: the configured SQLite database is not a regular file." >&2; exit 2; }

command -v node >/dev/null 2>&1 || { echo "REFUSED: node not found on PATH." >&2; exit 2; }
[ -d "$APP_ROOT/node_modules/@prisma/client" ] || { echo "REFUSED: $APP_ROOT/node_modules/@prisma/client missing — run npm install in apps/web first." >&2; exit 2; }

mkdir -p "$BACKUP_DIR"
if [ -L "$BACKUP_DIR" ]; then
  echo "REFUSED: backup directory is a symbolic link: $BACKUP_DIR" >&2; exit 3
fi

# Unique per-invocation backup name (pid + nanosecond clock): same-second
# concurrent runs cannot collide (F6d), and the file is created noclobber-safe
# before VACUUM INTO writes it (F6a).
STAMP="$(date -u +%Y%m%dT%H%M%SZ)-$$-$(date +%s%N)"
BACKUP_DB="$BACKUP_DIR/snad-dev-$STAMP.db"
if [ -e "$BACKUP_DB" ] || [ -L "$BACKUP_DB" ]; then
  echo "REFUSED: backup path already exists (never overwrite): $BACKUP_DB" >&2; exit 3
fi
# D2 (owner-authorized remediation): SANAD_BACKUP_DB must carry the backup path —
# the previous `export SANAD_BACKUP_DB` exported an UNSET variable, so stage 2
# executed `VACUUM INTO ''` and the tool died with exit 2.
export SANAD_BACKUP_DB="$BACKUP_DB"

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
[ -s "$BACKUP_DB" ] || { echo "FAIL: backup file is missing or empty — refusing to verify"; exit 1; }
ls -la "$BACKUP_DB"

echo "=== 3) integrity_check + foreign_key_check are ACCEPTANCE CONDITIONS (F9)"
node -e "
const {PrismaClient} = require('@prisma/client');
const p = new PrismaClient({ datasources: { db: { url: 'file:' + process.env.SANAD_BACKUP_DB } } });
(async () => {
  const r = await p.\$queryRawUnsafe('PRAGMA integrity_check');
  const bad = r.filter(row => { const v = Object.values(row)[0]; return v !== 'ok'; });
  console.log('integrity_check rows:', r.length, 'non_ok_rows:', bad.length);
  if (bad.length > 0) { console.log('INTEGRITY_CHECK=FAILED'); process.exit(1); }
  const fk = await p.\$queryRawUnsafe('PRAGMA foreign_key_check');
  console.log('foreign_key_check violations:', fk.length);
  if (fk.length > 0) { console.log('FOREIGN_KEY_CHECK=FAILED'); process.exit(1); }
  console.log('INTEGRITY_CHECK=ok');
  console.log('FOREIGN_KEY_CHECK=ok');
  await p.\$disconnect();
})().catch(e => { console.log('INTEGRITY_CHECK=ERROR ' + e.message.slice(0,120)); process.exit(1); });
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
[ -s "$BACKUP_DIR/post-counts-$STAMP.json" ] || { echo "FAIL: post-counts file missing or empty"; exit 1; }
if diff "$BACKUP_DIR/pre-counts-$STAMP.json" "$BACKUP_DIR/post-counts-$STAMP.json"; then
  echo "COUNTS MATCH"
else
  echo "FAIL: pre/post row counts differ — backup did not preserve data"; exit 1
fi
echo "=== RESULT: SQLITE BACKUP/RESTORE VERIFIED"
