#!/bin/bash
# SNAD — Backup & restore verification on ISOLATED local PostgreSQL.
# Synthetic data only. Local-only credentials (never printed).
#
# F3 (owner-authorized consolidated remediation) — the tool is FAIL-CLOSED:
#   - ON_ERROR_STOP=1 on every psql invocation (SQL errors exit non-zero);
#   - pg_restore runs directly with --exit-on-error — no pipe swallowing,
#     no `|| true`, no `| head` filters on critical paths;
#   - dynamic enumeration of ALL public tables (not a hardcoded subset);
#   - table-set equality between source and destination is asserted;
#   - explicit failure on any row-count mismatch;
#   - required key tables/columns must exist or the run fails;
#   - every result file must exist and be non-empty;
#   - RESULT: FAIL (exit 1) unless ALL mandatory checks completed and passed;
#     PASS is declared only after every mandatory check has run.
# F6 — per-run isolation: a private mktemp run directory (never a fixed /tmp
#   path), umask 077, noclobber-safe dump creation (never follows a symlink),
#   a unique per-run scratch restore database (concurrent runs cannot collide),
#   cleanup on success, failure evidence preserved on failure (scratch DB and
#   run directory are kept and their names printed).
# F8 — the independent guard module verifies provider/host/port/database/
#   identity/whitelist and operation permission BEFORE any connection or write.
set -euo pipefail
umask 077

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
APP_ROOT="$REPO_ROOT/apps/web"
# shellcheck source=lib/db-url-guard.sh
source "$SCRIPT_DIR/lib/db-url-guard.sh"

fail() { echo "RESULT: FAIL $1"; exit 1; }
assert_file_nonempty() { [ -s "$1" ] || fail "result file missing or empty: $1"; }

# --- configuration gate: refuse to run when configuration is missing ---------
if [ -n "${SANAD_LOCAL_DB_URL:-}" ]; then
  URL=$SANAD_LOCAL_DB_URL
elif [ -n "${SANAD_LOCAL_DB_URL_FILE:-}" ]; then
  [ -r "$SANAD_LOCAL_DB_URL_FILE" ] || { echo "REFUSED: SANAD_LOCAL_DB_URL_FILE is set but not readable." >&2; exit 2; }
  URL=$(tr -d '\n' < "$SANAD_LOCAL_DB_URL_FILE")
elif [ -r "$REPO_ROOT/.local/local-db-url.txt" ]; then
  URL=$(tr -d '\n' < "$REPO_ROOT/.local/local-db-url.txt")
else
  echo "REFUSED: isolated-local-DB configuration missing. Set SANAD_LOCAL_DB_URL or SANAD_LOCAL_DB_URL_FILE (default: $REPO_ROOT/.local/local-db-url.txt)." >&2
  exit 2
fi

# --- independent guard: provider/host/port/db/identity/whitelist/permission --
# operation "verify" must be explicitly authorized; violations exit 3 before
# any connection or write.
guard_db_url "$URL" source verify || exit 3

# --- dependency preflight (fail fast, before touching any database) ---------
for BIN in psql pg_dump pg_restore node; do
  command -v "$BIN" >/dev/null 2>&1 || { echo "REFUSED: $BIN not found on PATH." >&2; exit 2; }
done
[ -d "$APP_ROOT/node_modules/@prisma/client" ] || { echo "REFUSED: $APP_ROOT/node_modules/@prisma/client missing — run npm install in apps/web first." >&2; exit 2; }

# --- per-run isolated workspace (F6) -----------------------------------------
RUN_DIR=$(mktemp -d /tmp/snad-pgbrv.XXXXXX)
PASSED=0
trap '{ if [ "$PASSED" = 1 ]; then rm -rf "$RUN_DIR"; else echo "failure evidence kept: $RUN_DIR"; fi; }' EXIT
DUMP="$RUN_DIR/snad_local_backup.dump"
TOC="$RUN_DIR/dump-toc.txt"
COUNTS_SRC="$RUN_DIR/counts-src.txt"
COUNTS_DST="$RUN_DIR/counts-dst.txt"
TABLES_SRC="$RUN_DIR/tables-src.txt"
TABLES_DST="$RUN_DIR/tables-dst.txt"

# --- per-run unique scratch restore database (F6: concurrent runs cannot
# collide; only THIS run's name is ever dropped) --------------------------------
SCRATCH="snad_restore_test_$(date +%s%N)_$$"
PSQL_URL_BASE="${URL%/*}"
RESTORE_URL="$PSQL_URL_BASE/$SCRATCH"
ADMIN_URL="$PSQL_URL_BASE/postgres"

echo "=== 1) BACKUP (pg_dump custom format) ==="
guard_output_file "$DUMP" || exit 3
pg_dump "$URL" --format=custom --no-owner --file "$DUMP"
[ -s "$DUMP" ] || fail "pg_dump produced an empty dump"
echo "dump_size_bytes=$(stat -c %s "$DUMP")"

echo "=== 2) DUMP INTEGRITY (pg_restore --list) ==="
pg_restore --list "$DUMP" > "$TOC"
assert_file_nonempty "$TOC"
TABLE_DATA_ENTRIES=$(grep -c 'TABLE DATA' "$TOC" || true)
echo "table_data_entries=$TABLE_DATA_ENTRIES"
[ "${TABLE_DATA_ENTRIES:-0}" -ge 1 ] || fail "dump contains no TABLE DATA sections (nothing to verify)"

echo "=== 3) RESTORE into per-run scratch database: $SCRATCH ==="
psql "$ADMIN_URL" -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"$SCRATCH\";" >/dev/null
psql "$ADMIN_URL" -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"$SCRATCH\";" >/dev/null
# Direct invocation, --exit-on-error; pipefail turns any failure into exit —
# nothing is swallowed (F3: the old `| head -5 || true` is gone).
pg_restore --dbname="$RESTORE_URL" --no-owner --exit-on-error "$DUMP" 2>&1 | tee "$RUN_DIR/restore.log" >/dev/null

echo "=== 3b) SOURCE ENUMERATION + INDEPENDENT SCHEMA REFERENCE (fresh migrations) ==="
# NC-9b-class control: a source database that LOST a table (or gained one) must
# fail even though a dump-restored copy trivially matches the dump. The source
# table set is therefore compared against a SECOND reference database built
# from the official Prisma migrations — an independent schema baseline.
mapfile -t TABLES < <(psql "$URL" -v ON_ERROR_STOP=1 -tA -c "SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name;")
[ "${#TABLES[@]}" -ge 1 ] || fail "no tables enumerated from source database"
echo "source_tables=${#TABLES[@]}"
: > "$COUNTS_SRC"
: > "$TABLES_SRC"
for T in "${TABLES[@]}"; do
  N=$(psql "$URL" -v ON_ERROR_STOP=1 -tA -c "SELECT count(*)::bigint FROM \"$T\";") || fail "row count failed on source table $T"
  echo "$T=$N" >> "$COUNTS_SRC"
  echo "$T" >> "$TABLES_SRC"
done
assert_file_nonempty "$COUNTS_SRC"
SRC_LINES=$(wc -l < "$COUNTS_SRC")
[ "$SRC_LINES" -eq "${#TABLES[@]}" ] || fail "source counts incomplete: $SRC_LINES lines for ${#TABLES[@]} tables"

SCRATCH_SCHEMA="snad_schema_ref_$(date +%s%N)_$$"
psql "$ADMIN_URL" -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"$SCRATCH_SCHEMA\";" >/dev/null
psql "$ADMIN_URL" -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"$SCRATCH_SCHEMA\";" >/dev/null
SCHEMA_REF_URL="$PSQL_URL_BASE/$SCRATCH_SCHEMA"
if ! ( cd "$APP_ROOT" && DATABASE_URL="$SCHEMA_REF_URL" DIRECT_URL="$SCHEMA_REF_URL" npx prisma migrate deploy >/dev/null 2>&1 ); then
  fail "fresh-migration schema reference could not be built"
fi
mapfile -t TABLES_REF < <(psql "$SCHEMA_REF_URL" -v ON_ERROR_STOP=1 -tA -c "SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name;")
[ "${#TABLES_REF[@]}" -ge 1 ] || fail "no tables enumerated from the schema reference database"
: > "$RUN_DIR/tables-ref.txt"
for T in "${TABLES_REF[@]}"; do echo "$T" >> "$RUN_DIR/tables-ref.txt"; done
echo "schema_reference_tables=${#TABLES_REF[@]}"
if ! diff -u <(grep -v '^_prisma_migrations$' "$TABLES_SRC") <(grep -v '^_prisma_migrations$' "$RUN_DIR/tables-ref.txt") > "$RUN_DIR/tables-src-vs-ref.diff"; then
  echo "SOURCE_SCHEMA_MATCH=NO"; head -20 "$RUN_DIR/tables-src-vs-ref.diff"
  fail "source table set does not match the migration schema reference (missing or extra tables)"
fi
echo "SOURCE_SCHEMA_MATCH=YES"

echo "=== 4) TABLE-SET + ROW-COUNT COMPARISON (source vs restored, all public tables) ==="
mapfile -t TABLES_DST < <(psql "$RESTORE_URL" -v ON_ERROR_STOP=1 -tA -c "SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name;")
[ "${#TABLES_DST[@]}" -ge 1 ] || fail "no tables enumerated from restored database"
: > "$TABLES_DST"
for T in "${TABLES_DST[@]}"; do echo "$T" >> "$TABLES_DST"; done
# Bookkeeping table is excluded from equality like the .cjs tool documents
# (a fresh migration run can legitimately differ there); everything else MUST
# match exactly.
if ! diff -u <(grep -v '^_prisma_migrations$' "$TABLES_SRC") <(grep -v '^_prisma_migrations$' "$TABLES_DST") > "$RUN_DIR/tables.diff"; then
  echo "TABLE_SET_MATCH=NO"; head -20 "$RUN_DIR/tables.diff"; fail "table-set mismatch between source and restored databases"
fi
echo "TABLE_SET_MATCH=YES"

: > "$COUNTS_DST"
for T in "${TABLES_DST[@]}"; do
  [ "$T" = "_prisma_migrations" ] && continue
  N=$(psql "$RESTORE_URL" -v ON_ERROR_STOP=1 -tA -c "SELECT count(*)::bigint FROM \"$T\";") || fail "row count failed on restored table $T"
  echo "$T=$N" >> "$COUNTS_DST"
done
assert_file_nonempty "$COUNTS_DST"
if ! diff -u <(grep -v '^_prisma_migrations=' "$COUNTS_SRC") "$COUNTS_DST" > "$RUN_DIR/counts.diff"; then
  echo "ROW_COUNTS_MATCH=NO"; head -20 "$RUN_DIR/counts.diff"; fail "row-count mismatch between source and restored databases"
fi
echo "ROW_COUNTS_MATCH=YES"
paste "$COUNTS_SRC" | head -20

echo "=== 5) REQUIRED KEY COLUMNS PRESENT ON RESTORED DB ==="
for KEYCOL in 'Order:orderNo' 'QuoteRequest:requestId' 'Quotation:quoteNo' 'DocCounter:current'; do
  TNAME="${KEYCOL%%:*}"; CNAME="${KEYCOL##*:}"
  N=$(psql "$RESTORE_URL" -v ON_ERROR_STOP=1 -tA -c "SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='$TNAME' AND column_name='$CNAME';") || fail "column lookup failed for $TNAME.$CNAME"
  [ "${N:-0}" -ge 1 ] || fail "required column $TNAME.$CNAME missing on restored database"
  echo "required_column $TNAME.$CNAME=present"
done

echo "=== 6) KEY RECORDS SURVIVED RESTORE (counts must be >= 1) ==="
KEYQ=$(psql "$RESTORE_URL" -v ON_ERROR_STOP=1 -tA <<'SQL' || fail "SQL error during key-records check (missing table/column cannot pass)"
SELECT 'order_SO-1050=' || count(*) FROM "Order" WHERE "orderNo" = 'SO-1050';
SELECT 'quoterequest_SN-Q-2026-000001=' || count(*) FROM "QuoteRequest" WHERE "requestId" = 'SN-Q-2026-000001';
SELECT 'quotation_QT-2083=' || count(*) FROM "Quotation" WHERE "quoteNo" = 'QT-2083';
SQL
)
echo "$KEYQ"
for K in 'order_SO-1050=' 'quoterequest_SN-Q-2026-000001=' 'quotation_QT-2083='; do
  V=$(grep "^$K" <<<"$KEYQ" | cut -d= -f2)
  [ "${V:-0}" -ge 1 ] || fail "key record $K missing on restored database"
done

echo "=== 7) FK INTEGRITY (orphaned rows must be 0) ==="
FKQ=$(psql "$RESTORE_URL" -v ON_ERROR_STOP=1 -tA <<'SQL' || fail "SQL error during FK integrity check (missing table/column cannot pass)"
SELECT 'orphan_order_items=' || count(*) FROM "OrderItem" oi LEFT JOIN "Order" o ON o.id = oi."orderId" WHERE o.id IS NULL;
SELECT 'orphan_quotation_items=' || count(*) FROM "QuotationItem" qi LEFT JOIN "Quotation" q ON q.id = qi."quotationId" WHERE q.id IS NULL;
SELECT 'orphan_carts=' || count(*) FROM "Cart" c LEFT JOIN "Tenant" t ON t.id = c."tenantId" WHERE t.id IS NULL;
SQL
)
echo "$FKQ"
for K in 'orphan_order_items=' 'orphan_quotation_items=' 'orphan_carts='; do
  V=$(grep "^$K" <<<"$FKQ" | cut -d= -f2)
  [ "${V:-0}" -eq 0 ] || fail "FK integrity violation: $K$V (must be 0)"
done

echo "=== 8) CONSTRAINTS PRESENT ==="
CONS=$(psql "$RESTORE_URL" -v ON_ERROR_STOP=1 -tA <<'SQL' || fail "SQL error during constraints check"
SELECT 'fks=' || count(*) FROM pg_constraint WHERE contype = 'f';
SELECT 'unique_constraints=' || count(*) FROM pg_constraint WHERE contype = 'u';
SELECT 'check_constraints=' || count(*) FROM pg_constraint WHERE contype = 'c';
SQL
)
echo "$CONS"
FKS=$(grep '^fks=' <<<"$CONS" | cut -d= -f2)
UNIQS=$(grep '^unique_constraints=' <<<"$CONS" | cut -d= -f2)
[ "${FKS:-0}" -ge 1 ] || fail "no foreign keys present on restored database"
[ "${UNIQS:-0}" -ge 1 ] || fail "no unique constraints present on restored database"

echo "=== 9) RESTORED DB RUNNABLE (prisma client query) ==="
cd "$APP_ROOT"
RUNNABLE=$(DATABASE_URL="$RESTORE_URL" DIRECT_URL="$RESTORE_URL" node -e "
const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();
(async()=>{const t=await p.tenant.count();const pr=await p.product.count();
console.log('RESTORED_DB_RUNNABLE=YES tenants='+t+' products='+pr);await p.\$disconnect();})().catch(e=>{console.log('RESTORED_DB_RUNNABLE=NO '+e.message.slice(0,100));process.exit(1);})" ) || fail "restored database is not runnable through the application client"
echo "$RUNNABLE"

echo "=== 10) cleanup scratch databases (success lifecycle) ==="
psql "$ADMIN_URL" -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"$SCRATCH\";" >/dev/null
psql "$ADMIN_URL" -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"$SCRATCH_SCHEMA\";" >/dev/null
echo "scratch dropped: $SCRATCH"
echo "schema reference dropped: $SCRATCH_SCHEMA"

PASSED=1
echo "RESULT: PASS"
