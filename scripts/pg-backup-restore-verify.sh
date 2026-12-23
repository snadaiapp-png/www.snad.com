#!/bin/bash
# SNAD — Backup & restore verification on ISOLATED local PostgreSQL.
# Synthetic data only. No remote connections. Local-only credentials (never printed).
set -euo pipefail
URL=$(tr -d '\n' < /home/z/pglocal/local-db-url.txt)
OUT=/home/z/my-project/scripts/backup-verify.out
mkdir -p "$(dirname "$OUT")"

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
for DB in snad_local snad_restore_test; do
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
UNION ALL SELECT 'cmspage', count(*) FROM "CMSPage"
UNION ALL SELECT 'siteSetting', count(*) FROM "SiteSetting"
ORDER BY 1;
SQL
done
if diff -u /tmp/counts-snad_local.txt /tmp/counts-snad_restore_test.txt > /tmp/counts.diff; then
  echo "ROW_COUNTS_MATCH=YES"
else
  echo "ROW_COUNTS_MATCH=NO"; cat /tmp/counts.diff | head -10
fi
paste /tmp/counts-snad_local.txt | head -20

echo "=== 5) KEY RECORDS SURVIVED RESTORE ==="
psql "$PSQL_URL_BASE/snad_restore_test" -t -A <<'SQL'
SELECT 'order_SO-1052=' || count(*) FROM "Order" WHERE number = 'SO-1052';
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
cd /home/z/my-project/apps/web
set -a; . ./.env; set +a
DATABASE_URL="$PSQL_URL_BASE/snad_restore_test" DIRECT_URL="$PSQL_URL_BASE/snad_restore_test" node -e "
const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();
(async()=>{const t=await p.tenant.count();const pr=await p.product.count();
console.log('RESTORED_DB_RUNNABLE=YES tenants='+t+' products='+pr);await p.\$disconnect();})().catch(e=>{console.log('RESTORED_DB_RUNNABLE=NO '+e.message.slice(0,100));process.exit(1);})"
echo "=== DONE ==="
