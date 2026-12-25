#!/bin/bash
# SNAD — Backup & restore verification on ISOLATED local PostgreSQL.
# Synthetic data only. Local-only credentials (never printed).
#
# V4.1 recovery FIX-02 — portable: no absolute machine paths. Configuration is
# explicit and the run is refused when it is missing:
#   SANAD_LOCAL_DB_URL       connection URL of the isolated local DB (preferred), OR
#   SANAD_LOCAL_DB_URL_FILE  file containing that URL
#                            (default: <repo-root>/.local/local-db-url.txt)
# Safety guards: refuses any non-loopback host and any database outside the
# isolated local allow-list, so a production database is never touched. All
# writes go only to the isolated local instance (the restore database is a
# fixed scratch name created on the same loopback instance).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
APP_ROOT="$REPO_ROOT/apps/web"
OUT="$SCRIPT_DIR/backup-verify.out"
mkdir -p "$(dirname "$OUT")"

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

# --- production guard: loopback hosts only, isolated local DB names only ----
DB_HOST=$(sed -E 's#^[a-zA-Z][a-zA-Z0-9+.-]*://##; s#^[^@/]*@##; s#/.*##; s/:[0-9]+$//' <<<"$URL" | tr -d '[]')
DB_NAME=${URL##*/}; DB_NAME=${DB_NAME%%\?*}
case "$DB_HOST" in
  127.0.0.1|::1|localhost) : ;;
  *) echo "REFUSED: configured host is not an isolated loopback host (production databases are never touched)." >&2; exit 3 ;;
esac
case "$DB_NAME" in
  snad_local|snad_test|snad_restore|snad_restore_test) : ;;
  *) echo "REFUSED: configured database is outside the isolated local allow-list." >&2; exit 3 ;;
esac

# --- dependency preflight (fail fast, before touching any database) ---------
for BIN in psql pg_dump pg_restore node; do
  command -v "$BIN" >/dev/null 2>&1 || { echo "REFUSED: $BIN not found on PATH." >&2; exit 2; }
done
[ -d "$APP_ROOT/node_modules/@prisma/client" ] || { echo "REFUSED: $APP_ROOT/node_modules/@prisma/client missing — run npm install in apps/web first." >&2; exit 2; }

echo "=== 1) BACKUP (pg_dump custom format) ==="
pg_dump "$URL" --format=custom --file /tmp/snad_local_backup.dump --no-owner 2>&1
ls -la /tmp/snad_local_backup.dump | awk '{print "dump_size_bytes="$5}'

echo "=== 2) DUMP INTEGRITY (pg_restore --list) ==="
pg_restore --list /tmp/snad_local_backup.dump > /tmp/dump-toc.txt 2>/dev/null
grep -c 'TABLE DATA' /tmp/dump-toc.txt | xargs echo "table_data_entries="

echo "=== 3) RESTORE into fresh database ==="
PSQL_URL_BASE="${URL%/*}"
psql "$PSQL_URL_BASE/postgres" -c "DROP DATABASE IF EXISTS snad_restore_test;" -c "CREATE DATABASE snad_restore_test;" >/dev/null
pg_restore --dbname="$PSQL_URL_BASE/snad_restore_test" --no-owner --exit-on-error /tmp/snad_local_backup.dump 2>&1 | head -5 || true

echo "=== 4) ROW-COUNT COMPARISON (source vs restored) ==="
for DB in "$DB_NAME" snad_restore_test; do
  psql "$PSQL_URL_BASE/$DB" -t -A -F' ' <<'SQL' > "/tmp/counts-$DB.txt"
SELECT 'tenant', count(*) FROM "Tenant"
UNION ALL SELECT 'user', count(*) FROM "User"
UNION ALL SELECT 'product', count(*) FROM "Product"
UNION ALL SELECT 'order', count(*) FROM "Order"
UNION ALL SELECT 'orderitem', count(*) FROM "OrderItem"
UNION ALL SELECT 'quotation', count(*) FROM "Quotation"
UNION ALL SELECT 'quotationitem', count(*) FROM "QuotationItem"
UNION ALL SELECT 'quoterequest', count(*) FROM "QuoteRequest"
UNION ALL SELECT 'ticket', count(*) FROM "Ticket"
UNION ALL SELECT 'ticketreply', count(*) FROM "TicketReply"
UNION ALL SELECT 'lead', count(*) FROM "Lead"
UNION ALL SELECT 'opportunity', count(*) FROM "Opportunity"
UNION ALL SELECT 'message', count(*) FROM "Message"
UNION ALL SELECT 'cart', count(*) FROM "Cart"
UNION ALL SELECT 'cartitem', count(*) FROM "CartItem"
UNION ALL SELECT 'auditlog', count(*) FROM "AuditLog"
UNION ALL SELECT 'session', count(*) FROM "Session"
UNION ALL SELECT 'cmspage', count(*) FROM "CmsPage"
UNION ALL SELECT 'siteSetting', count(*) FROM "SiteSetting"
ORDER BY 1;
SQL
done
if diff -u "/tmp/counts-$DB_NAME.txt" /tmp/counts-snad_restore_test.txt > /tmp/counts.diff; then
  echo "ROW_COUNTS_MATCH=YES"
else
  echo "ROW_COUNTS_MATCH=NO"; cat /tmp/counts.diff | head -10
fi
paste "/tmp/counts-$DB_NAME.txt" | head -20

echo "=== 5) KEY RECORDS SURVIVED RESTORE ==="
psql "$PSQL_URL_BASE/snad_restore_test" -t -A <<'SQL'
SELECT 'order_SO-1052=' || count(*) FROM "Order" WHERE "orderNo" = 'SO-1052';
SELECT 'quoterequest_SN-Q-2026-000003=' || count(*) FROM "QuoteRequest" WHERE "requestId" = 'SN-Q-2026-000003';
SQL

echo "=== 6) FK INTEGRITY (orphaned rows must be 0) ==="
psql "$PSQL_URL_BASE/snad_restore_test" -t -A <<'SQL'
SELECT 'orphan_order_items=' || count(*) FROM "OrderItem" oi LEFT JOIN "Order" o ON o.id = oi."orderId" WHERE o.id IS NULL;
SELECT 'orphan_quotation_items=' || count(*) FROM "QuotationItem" qi LEFT JOIN "Quotation" q ON q.id = qi."quotationId" WHERE q.id IS NULL;
SELECT 'orphan_carts=' || count(*) FROM "Cart" c LEFT JOIN "Tenant" t ON t.id = c."tenantId" WHERE t.id IS NULL;
SQL

echo "=== 7) CONSTRAINTS PRESENT ==="
psql "$PSQL_URL_BASE/snad_restore_test" -t -A <<'SQL'
SELECT 'fks=' || count(*) FROM pg_constraint WHERE contype = 'f';
SELECT 'unique_constraints=' || count(*) FROM pg_constraint WHERE contype = 'u';
SELECT 'check_constraints=' || count(*) FROM pg_constraint WHERE contype = 'c';
SQL

echo "=== 8) RESTORED DB RUNNABLE (prisma client query) ==="
cd "$APP_ROOT"
if [ -f "$APP_ROOT/.env" ]; then set -a; . "$APP_ROOT/.env"; set +a; fi
DATABASE_URL="$PSQL_URL_BASE/snad_restore_test" DIRECT_URL="$PSQL_URL_BASE/snad_restore_test" node -e "
const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();
(async()=>{const t=await p.tenant.count();const pr=await p.product.count();
console.log('RESTORED_DB_RUNNABLE=YES tenants='+t+' products='+pr);await p.\$disconnect();})().catch(e=>{console.log('RESTORED_DB_RUNNABLE=NO '+e.message.slice(0,100));process.exit(1);})"
echo "=== DONE ==="
