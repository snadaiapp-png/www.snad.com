#!/usr/bin/env bash
# One-off §6 evidence run: backup temp PG → destroy → restore → verify (exact counts).
# Uses ONLY the temp local PostgreSQL (127.0.0.1:54329, synthetic seed data).
set -euo pipefail

PG_BIN=/home/z/pg17/client/usr/lib/postgresql/17/bin
export LD_LIBRARY_PATH=/home/z/pg17/zonky/lib
PSQL="$PG_BIN/psql"
SRC_URL="postgresql://postgres@127.0.0.1:54329/snad_test"
ADMIN_URL="postgresql://postgres@127.0.0.1:54329/postgres"
RESTORE_URL="postgresql://postgres@127.0.0.1:54329/snad_restore"
BACKUP_DIR=/home/z/pg17/backups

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

echo "=== 1) pre-backup EXACT record counts (snad_test)"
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
cd /home/z/sanad-pr1-clean/apps/web
DATABASE_URL="$SRC_URL" PG_DUMP="$PG_BIN/pg_dump" ./scripts/db-backup.sh "$BACKUP_DIR" | tee /tmp/backup-out.txt
DUMP_FILE=$(grep -oE '/home/z/pg17/backups/snad-db-[^ ]+\.dump' /tmp/backup-out.txt | head -1)
SHA=$(grep -oE 'sha256: [0-9a-f]{64}' /tmp/backup-out.txt | awk '{print $2}')

echo "=== 3) destroy: drop snad_test (dump verified on disk)"
"$PSQL" "$ADMIN_URL" -c "DROP DATABASE snad_test;"

echo "=== 4) restore into scratch db snad_restore (checksum gate + FK validation)"
"$PSQL" "$ADMIN_URL" -c "DROP DATABASE IF EXISTS snad_restore;" >/dev/null
"$PSQL" "$ADMIN_URL" -c "CREATE DATABASE snad_restore;" >/dev/null
t0=$(date +%s.%N)
RESTORE_DATABASE_URL="$RESTORE_URL" RESTORE_SHA256="$SHA" PG_RESTORE="$PG_BIN/pg_restore" PSQL="$PSQL" \
  ./scripts/db-restore.sh "$DUMP_FILE"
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

echo "=== 8) rebuild snad_test from the same dump (for subsequent test phases)"
"$PSQL" "$ADMIN_URL" -c "CREATE DATABASE snad_test;" >/dev/null
RESTORE_DATABASE_URL="$SRC_URL" PG_RESTORE="$PG_BIN/pg_restore" PSQL="$PSQL" \
  ./scripts/db-restore.sh "$DUMP_FILE" | tail -1

echo "=== RESULT: RESTORE VERIFIED"
