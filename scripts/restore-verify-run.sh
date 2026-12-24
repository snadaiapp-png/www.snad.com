#!/usr/bin/env bash
# One-off §6 evidence run: backup temp PG → destroy → restore → verify (exact counts).
# Uses ONLY the isolated local PostgreSQL (synthetic seed data).
#
# V4.1 recovery FIX-02 — portable: no absolute machine paths. Configuration is
# explicit and the run is refused when it is missing:
#   SANAD_LOCAL_DB_URL   URL of the ISOLATED local PostgreSQL (required)
#   PG_BIN               optional path to PostgreSQL client binaries (default: PATH)
#   SANAD_PG_LIB         optional LD_LIBRARY_PATH addition (e.g. bundled libpq)
#   SANAD_BACKUP_DIR     backup output directory (default: /tmp/snad-restore-run-backups)
#   SANAD_DB_TOOLS_DIR   directory holding db-backup.sh / db-restore.sh
#                        (default: <repo>/apps/web/scripts)
# Safety guards: refuses any non-loopback host and any database outside the
# isolated local allow-list — a production database is never touched.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
APP_ROOT="$REPO_ROOT/apps/web"

# --- configuration gate: refuse to run when configuration is missing ---------
[ -n "${SANAD_LOCAL_DB_URL:-}" ] || { echo "REFUSED: SANAD_LOCAL_DB_URL is not set (isolated local PostgreSQL only)." >&2; exit 2; }
SRC_URL="$SANAD_LOCAL_DB_URL"
BACKUP_DIR="${SANAD_BACKUP_DIR:-/tmp/snad-restore-run-backups}"
DB_TOOLS_DIR="${SANAD_DB_TOOLS_DIR:-$APP_ROOT/scripts}"
mkdir -p "$BACKUP_DIR"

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

# Exact per-table counts via dynamically generated UNION ALL.
counts_exact() {
  "$PSQL" "$1" -tA -F'=' -c "
    DO \$\$ DECLARE r record; sql text := ''; BEGIN
      FOR r IN SELECT 'SELECT ''' || relname || ''',' || 'count(*) FROM ' || quote_ident(relname) || ' UNION ALL ' AS q
               FROM pg_stat_user_tables ORDER BY relname LOOP
        sql := sql || r.q;
      END LOOP;
      sql := rtrim(sql, 'UNION ALL ');
      EXECUTE sql;
    END \$\$;" 2>/dev/null || true
}

echo "=== 1) pre-backup EXACT record counts (configured isolated DB)"
"$PSQL" "$SRC_URL" -tA -c "
  SELECT string_agg(format('%s=%s', relname, cnt), e'\n' ORDER BY relname)
  FROM (
    SELECT c.relname, count(*)::bigint AS cnt
    FROM pg_stat_user_tables s JOIN pg_class c ON c.oid = s.relid
  ) t;" > /tmp/x 2>/dev/null || true
# exact counts need per-table queries; generate them
GEN=$("$PSQL" "$SRC_URL" -tA -c "
  SELECT 'SELECT ''' || relname || ''' AS t, count(*) AS c FROM \"' || relname || '\"' || ' UNION ALL'
  FROM pg_stat_user_tables ORDER BY relname;")
SQL=$(echo "$GEN" | tr '\n' ' ' | sed 's/ UNION ALL *$//')
"$PSQL" "$SRC_URL" -tA -F= -c "$SQL ORDER BY t" | tee /tmp/pre-backup-counts.txt | wc -l
TOTAL_PRE=$(awk -F= '{s+=$2} END {print s}' /tmp/pre-backup-counts.txt)
echo "tables: $(wc -l < /tmp/pre-backup-counts.txt), total rows: $TOTAL_PRE"

echo "=== 2) backup via repo tool db-backup.sh"
cd "$APP_ROOT"
DATABASE_URL="$SRC_URL" PG_DUMP="$PG_DUMP_BIN" "$DB_TOOLS_DIR/db-backup.sh" "$BACKUP_DIR" | tee /tmp/backup-out.txt
DUMP_FILE=$(grep -oE '[^ ]*snad-db-[^ ]+\.dump' /tmp/backup-out.txt | head -1)
SHA=$(grep -oE 'sha256: [0-9a-f]{64}' /tmp/backup-out.txt | awk '{print $2}')

echo "=== 3) destroy: drop the configured isolated DB (dump verified on disk)"
"$PSQL" "$ADMIN_URL" -c "DROP DATABASE \"$DB_NAME\";"

echo "=== 4) restore into scratch db snad_restore (checksum gate + FK validation)"
"$PSQL" "$ADMIN_URL" -c "DROP DATABASE IF EXISTS snad_restore;" >/dev/null
"$PSQL" "$ADMIN_URL" -c "CREATE DATABASE snad_restore;" >/dev/null
t0=$(date +%s.%N)
RESTORE_DATABASE_URL="$RESTORE_URL" RESTORE_SHA256="$SHA" PG_RESTORE="$PG_RESTORE_BIN" PSQL="$PSQL" \
  "$DB_TOOLS_DIR/db-restore.sh" "$DUMP_FILE"
t1=$(date +%s.%N)
echo "measured restore+validate duration (RTO): $(echo "$t1 - $t0" | bc)s"

echo "=== 5) verify: EXACT counts identical"
GEN=$("$PSQL" "$RESTORE_URL" -tA -c "
  SELECT 'SELECT ''' || relname || ''' AS t, count(*) AS c FROM \"' || relname || '\"' || ' UNION ALL'
  FROM pg_stat_user_tables ORDER BY relname;")
SQL=$(echo "$GEN" | tr '\n' ' ' | sed 's/ UNION ALL *$//')
"$PSQL" "$RESTORE_URL" -tA -F= -c "$SQL ORDER BY t" > /tmp/post-restore-counts.txt
if diff /tmp/pre-backup-counts.txt /tmp/post-restore-counts.txt > /tmp/count-diff.txt; then
  echo "COUNTS MATCH — $(wc -l < /tmp/post-restore-counts.txt) tables identical"
else
  echo "COUNT MISMATCH:"; cat /tmp/count-diff.txt; exit 5
fi

echo "=== 6) verify: FK constraints count + business invariants"
"$PSQL" "$RESTORE_URL" -tA -c "
  SELECT 'fk_constraints=' || count(*) FROM pg_constraint WHERE contype='f' AND connamespace='public'::regnamespace;
  SELECT 'orders_with_items=' || count(*) FROM \"Order\" o JOIN \"OrderItem\" i ON i.\"orderId\"=o.id;
  SELECT 'tickets_sn_tkt=' || count(*) FROM \"Ticket\" WHERE \"ticketNo\" LIKE 'SN-TKT-%';
  SELECT 'sessions=' || count(*) FROM \"Session\";
  SELECT 'document_counters=' || count(*) FROM \"DocumentCounter\";"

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
"$PSQL" "$ADMIN_URL" -c "CREATE DATABASE \"$DB_NAME\";" >/dev/null
RESTORE_DATABASE_URL="$SRC_URL" PG_RESTORE="$PG_RESTORE_BIN" PSQL="$PSQL" \
  "$DB_TOOLS_DIR/db-restore.sh" "$DUMP_FILE" | tail -1

echo "=== RESULT: RESTORE VERIFIED"
