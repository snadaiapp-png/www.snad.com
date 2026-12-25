#!/usr/bin/env bash
# One-off §6 evidence run: backup temp PG → destroy → restore → verify (exact counts).
# Uses ONLY the isolated local PostgreSQL (synthetic seed data).
#
# F6 (owner-authorized consolidated remediation) — hardened operation:
#   - umask 077; all scratch files live in a per-run mktemp directory (no fixed
#     /tmp paths — the F6a symlink-canary class is closed);
#   - a non-blocking flock guards the run: a second concurrent run is REFUSED
#     (exit 3) instead of interleaving drop/create of shared databases (F6b);
#   - scratch restore database lifecycle (F9b): on success it is dropped
#     (SANAD_KEEP_RESTORE_DB=1 keeps it); on failure it is kept as evidence;
#   - no `|| true` on critical paths; every stage failure aborts the run.
# F7c/F8 — the repo-tree guarded db-tools (scripts/db-tools with the
#   independent db-url-guard) are the default fixtures; each invocation is
#   explicitly authorized via SANAD_DB_TOOL_ALLOW (backup|restore).
# V4.1 recovery FIX-02 — portable configuration:
#   SANAD_LOCAL_DB_URL   URL of the ISOLATED local PostgreSQL (required)
#   PG_BIN               optional path to PostgreSQL client binaries (default: PATH)
#   SANAD_PG_LIB         optional LD_LIBRARY_PATH addition (e.g. bundled libpq)
#   SANAD_BACKUP_DIR     backup output directory (default: /tmp/snad-restore-run-backups)
#   SANAD_DB_TOOLS_DIR   directory holding db-backup.sh / db-restore.sh
#                        (default: <repo>/scripts/db-tools)
set -euo pipefail
umask 077

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
APP_ROOT="$REPO_ROOT/apps/web"

# --- configuration gate: refuse to run when configuration is missing ---------
[ -n "${SANAD_LOCAL_DB_URL:-}" ] || { echo "REFUSED: SANAD_LOCAL_DB_URL is not set (isolated local PostgreSQL only)." >&2; exit 2; }
SRC_URL="$SANAD_LOCAL_DB_URL"
BACKUP_DIR="${SANAD_BACKUP_DIR:-/tmp/snad-restore-run-backups}"
DB_TOOLS_DIR="${SANAD_DB_TOOLS_DIR:-$REPO_ROOT/scripts/db-tools}"
mkdir -p "$BACKUP_DIR"

# --- independent guard (F8): provider/host/port/db/identity/whitelist --------
# shellcheck source=lib/db-url-guard.sh
source "$SCRIPT_DIR/lib/db-url-guard.sh"
guard_db_url "$SRC_URL" source verify || exit 3

# --- concurrency lock (F6b): one run at a time per backup directory ----------
LOCKFILE="$BACKUP_DIR/.restore-verify.lock"
exec 9>"$LOCKFILE"
if ! flock -n 9; then
  echo "REFUSED: another restore-verify run holds the lock ($LOCKFILE) — concurrent destructive runs are not allowed." >&2
  exit 3
fi

# --- per-run scratch directory (F6): no fixed /tmp paths ---------------------
RUN_DIR=$(mktemp -d /tmp/snad-rvr.XXXXXX)
PASSED=0
trap '{ if [ "$PASSED" = 1 ]; then rm -rf "$RUN_DIR"; else echo "failure evidence kept: $RUN_DIR"; fi; }' EXIT
PRE_COUNTS="$RUN_DIR/pre-backup-counts.txt"
POST_COUNTS="$RUN_DIR/post-restore-counts.txt"
BACKUP_OUT="$RUN_DIR/backup-out.txt"
COUNT_DIFF="$RUN_DIR/count-diff.txt"

# --- production guard: loopback hosts only, isolated local DB names only ----
DB_HOST=$(sed -E 's#^[a-zA-Z][a-zA-Z0-9+.-]*://##; s#^[^@/]*@##; s#/.*##; s/:[0-9]+$//' <<<"$SRC_URL" | tr -d '[]')
DB_NAME=${SRC_URL##*/}; DB_NAME=${DB_NAME%%\?*}
case "$DB_HOST" in
  127.0.0.1|::1|localhost) : ;;
  *) echo "REFUSED: configured host is not an isolated loopback host (production databases are never touched)." >&2; exit 3 ;;
esac
case "$DB_NAME" in
  snad_local|snad_test|snad_restore|snad_restore_test) : ;;
  *) echo "REFUSED: configured database is outside the isolated local allow-list." >&2; exit 3 ;;
esac
ADMIN_URL="${SRC_URL%/*}/postgres"
RESTORE_URL="${SRC_URL%/*}/snad_restore"

# --- dependency preflight (fail fast, before touching any database) ---------
if [ -n "${PG_BIN:-}" ]; then
  for B in psql pg_dump pg_restore; do
    [ -x "$PG_BIN/$B" ] || { echo "REFUSED: $B not found in PG_BIN ($PG_BIN)." >&2; exit 2; }
  done
  PSQL="$PG_BIN/psql"; PG_DUMP_BIN="$PG_BIN/pg_dump"; PG_RESTORE_BIN="$PG_BIN/pg_restore"
else
  for B in psql pg_dump pg_restore node bc; do
    command -v "$B" >/dev/null 2>&1 || { echo "REFUSED: $B not found on PATH." >&2; exit 2; }
  done
  PSQL="${PSQL:-psql}"; PG_DUMP_BIN="${PG_DUMP:-pg_dump}"; PG_RESTORE_BIN="${PG_RESTORE:-pg_restore}"
fi
[ -n "${SANAD_PG_LIB:-}" ] && export LD_LIBRARY_PATH="${SANAD_PG_LIB}${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
[ -x "$DB_TOOLS_DIR/db-backup.sh" ] || { echo "REFUSED: db-backup.sh not found in SANAD_DB_TOOLS_DIR ($DB_TOOLS_DIR)." >&2; exit 2; }
[ -x "$DB_TOOLS_DIR/db-restore.sh" ] || { echo "REFUSED: db-restore.sh not found in SANAD_DB_TOOLS_DIR ($DB_TOOLS_DIR)." >&2; exit 2; }
[ -d "$APP_ROOT/node_modules/@prisma/client" ] || { echo "REFUSED: $APP_ROOT/node_modules/@prisma/client missing — run npm install in apps/web first." >&2; exit 2; }

echo "=== 1) pre-backup EXACT record counts (configured isolated DB)"
# exact counts need per-table queries; generate them dynamically
GEN=$("$PSQL" "$SRC_URL" -tA -c "
  SELECT 'SELECT ''' || relname || ''' AS t, count(*) AS c FROM \"' || relname || '\"' || ' UNION ALL'
  FROM pg_stat_user_tables ORDER BY relname;")
SQL=$(echo "$GEN" | tr '\n' ' ' | sed 's/ UNION ALL *$//')
[ -n "$SQL" ] || { echo "FAIL: no tables enumerated on source database"; exit 1; }
"$PSQL" "$SRC_URL" -tA -F= -c "$SQL ORDER BY t" | tee "$PRE_COUNTS" | wc -l
[ -s "$PRE_COUNTS" ] || { echo "FAIL: pre-backup counts file is empty"; exit 1; }
TOTAL_PRE=$(awk -F= '{s+=$2} END {print s}' "$PRE_COUNTS")
echo "tables: $(wc -l < "$PRE_COUNTS"), total rows: $TOTAL_PRE"

echo "=== 2) backup via repo tool db-backup.sh"
cd "$APP_ROOT"
SANAD_DB_TOOL_ALLOW=backup DATABASE_URL="$SRC_URL" PG_DUMP="$PG_DUMP_BIN" \
  "$DB_TOOLS_DIR/db-backup.sh" "$BACKUP_DIR" | tee "$BACKUP_OUT"
DUMP_FILE=$(grep -oE '[^ ]*snad-db-[^ ]+\.dump' "$BACKUP_OUT" | head -1)
SHA=$(grep -oE 'sha256: [0-9a-f]{64}' "$BACKUP_OUT" | awk '{print $2}')
[ -n "$DUMP_FILE" ] && [ -f "$DUMP_FILE" ] || { echo "FAIL: backup produced no dump file"; exit 1; }
[ -n "$SHA" ] || { echo "FAIL: backup produced no sha256"; exit 1; }

echo "=== 3) destroy: drop the configured isolated DB (dump verified on disk)"
"$PSQL" "$ADMIN_URL" -v ON_ERROR_STOP=1 -c "DROP DATABASE \"$DB_NAME\";"

echo "=== 4) restore into scratch db snad_restore (checksum gate + FK validation)"
"$PSQL" "$ADMIN_URL" -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS snad_restore;" >/dev/null
"$PSQL" "$ADMIN_URL" -v ON_ERROR_STOP=1 -c "CREATE DATABASE snad_restore;" >/dev/null
t0=$(date +%s.%N)
SANAD_DB_TOOL_ALLOW=restore RESTORE_DATABASE_URL="$RESTORE_URL" RESTORE_SHA256="$SHA" PG_RESTORE="$PG_RESTORE_BIN" PSQL="$PSQL" \
  "$DB_TOOLS_DIR/db-restore.sh" "$DUMP_FILE"
t1=$(date +%s.%N)
echo "measured restore+validate duration (RTO): $(echo "$t1 - $t0" | bc)s"

echo "=== 5) verify: EXACT counts identical"
GEN=$("$PSQL" "$RESTORE_URL" -tA -c "
  SELECT 'SELECT ''' || relname || ''' AS t, count(*) AS c FROM \"' || relname || '\"' || ' UNION ALL'
  FROM pg_stat_user_tables ORDER BY relname;")
SQL=$(echo "$GEN" | tr '\n' ' ' | sed 's/ UNION ALL *$//')
[ -n "$SQL" ] || { echo "FAIL: no tables enumerated on restored database"; exit 1; }
"$PSQL" "$RESTORE_URL" -tA -F= -c "$SQL ORDER BY t" > "$POST_COUNTS"
[ -s "$POST_COUNTS" ] || { echo "FAIL: post-restore counts file is empty"; exit 1; }
if diff "$PRE_COUNTS" "$POST_COUNTS" > "$COUNT_DIFF"; then
  echo "COUNTS MATCH — $(wc -l < "$POST_COUNTS") tables identical"
else
  echo "COUNT MISMATCH:"; cat "$COUNT_DIFF"; exit 5
fi

echo "=== 6) verify: FK constraints count + business invariants"
"$PSQL" "$RESTORE_URL" -v ON_ERROR_STOP=1 -tA -c "
  SELECT 'fk_constraints=' || count(*) FROM pg_constraint WHERE contype='f' AND connamespace='public'::regnamespace;
  SELECT 'orders_with_items=' || count(*) FROM \"Order\" o JOIN \"OrderItem\" i ON i.\"orderId\"=o.id;
  SELECT 'tickets_sn_tkt=' || count(*) FROM \"Ticket\" WHERE \"ticketNo\" LIKE 'SN-TKT-%';
  SELECT 'sessions=' || count(*) FROM \"Session\";
  SELECT 'document_counters=' || count(*) FROM \"DocCounter\";"

echo "=== 7) app-level Prisma queries against the restored DB"
DATABASE_URL="$RESTORE_URL" node -e "
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
(async () => {
  const tenants = await p.tenant.count();
  const products = await p.product.count();
  const orders = await p.order.count();
  const quotation = await p.quotation.count();
  console.log(JSON.stringify({ tenants, products, orders, quotation }));
  await p.\$disconnect();
})().catch(e => { console.error('APP QUERY FAILED:', e.message); process.exit(1); });
"

echo "=== 8) rebuild the configured isolated DB from the same dump (for subsequent test phases)"
"$PSQL" "$ADMIN_URL" -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"$DB_NAME\";" >/dev/null
SANAD_DB_TOOL_ALLOW=restore RESTORE_DATABASE_URL="$SRC_URL" PG_RESTORE="$PG_RESTORE_BIN" PSQL="$PSQL" \
  "$DB_TOOLS_DIR/db-restore.sh" "$DUMP_FILE" | tail -1

echo "=== 9) scratch restore DB lifecycle (F9b) — success path"
if [ "${SANAD_KEEP_RESTORE_DB:-0}" = "1" ]; then
  echo "SANAD_KEEP_RESTORE_DB=1 — keeping snad_restore for inspection"
else
  "$PSQL" "$ADMIN_URL" -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS snad_restore;" >/dev/null
  echo "scratch restore DB dropped (failure evidence is never deleted: on any failure the run exits before this stage)"
fi

PASSED=1
echo "=== RESULT: RESTORE VERIFIED"
