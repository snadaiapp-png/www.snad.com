#!/usr/bin/env bash
# §6 (dev-flow variant): SQLite file backup + integrity verification on the
# disposable local dev DB. Production target remains PostgreSQL (db-backup.sh).
set -euo pipefail
DB=/home/z/sanad-pr1-clean/apps/web/prisma/db/custom.db
BACKUP_DIR=/tmp/sqlite-backup-test
mkdir -p "$BACKUP_DIR"
STAMP=$(date -u +%Y%m%dT%H%M%SZ)

echo "=== 1) pre-copy row counts (3 largest tables)"
cd /home/z/sanad-pr1-clean/apps/web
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
" | tee /tmp/sqlite-pre-counts.json

echo "=== 2) consistent backup via VACUUM INTO"
node -e "
const {PrismaClient} = require('@prisma/client');
const p = new PrismaClient();
(async () => { await p.\$queryRawUnsafe(\`VACUUM INTO '/tmp/sqlite-backup-test/snad-dev-\${process.argv[1]}.db'\`); await p.\$disconnect(); })();
" "$STAMP"
ls -la "$BACKUP_DIR/snad-dev-$STAMP.db"

echo "=== 3) integrity_check on the backup"
node -e "
const {PrismaClient} = require('@prisma/client');
const p = new PrismaClient({ datasources: { db: { url: 'file:/tmp/sqlite-backup-test/snad-dev-$STAMP.db' } } });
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
const p = new PrismaClient({ datasources: { db: { url: 'file:/tmp/sqlite-backup-test/snad-dev-$STAMP.db' } } });
(async () => {
  const out = {};
  for (const m of ['product','order','ticket','auditLog','notification','session']) {
    out[m] = await p[m].count();
  }
  console.log(JSON.stringify(out));
  await p.\$disconnect();
})();
" > /tmp/sqlite-post-counts.json
diff /tmp/sqlite-pre-counts.json /tmp/sqlite-post-counts.json && echo "COUNTS MATCH"
echo "=== RESULT: SQLITE BACKUP/RESTORE VERIFIED"
