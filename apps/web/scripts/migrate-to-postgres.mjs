// SNAD — One-shot data migration: SQLite (development) → PostgreSQL (persistent).
//
// Usage:
//   POSTGRES_URL="postgresql://user:pass@host:5432/snad?sslmode=require" \
//   SOURCE_DATABASE_URL="file:/home/z/my-project/db/custom.db" \
//   node scripts/migrate-to-postgres.mjs
//
// What it does:
//   1. Generates the PostgreSQL Prisma client (isolated output, does not
//      overwrite the default SQLite client).
//   2. Pushes the schema (prisma/schema.postgres.prisma) to the target DB.
//   3. Copies every table row-by-row in foreign-key-safe order, preserving IDs.
//   4. Prints per-table counts for verification.
//
// Secrets: the connection string is passed via environment ONLY — never
// hardcoded, never committed, never logged.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url)); // apps/web/scripts
const webRoot = path.resolve(here, '..');

const POSTGRES_URL = process.env.POSTGRES_URL ?? '';
if (!POSTGRES_URL) {
  console.error('[migrate] Missing POSTGRES_URL (target PostgreSQL connection string). Nothing done.');
  process.exit(2);
}

// 1) Generate the isolated PostgreSQL client.
execSync('npx prisma generate --schema prisma/schema.postgres.prisma', {
  cwd: webRoot, stdio: 'inherit', env: process.env,
});

// 2) Push the schema to the target database.
execSync('npx prisma db push --skip-generate --schema prisma/schema.postgres.prisma', {
  cwd: webRoot, stdio: 'inherit', env: { ...process.env, DATABASE_URL: POSTGRES_URL },
});

// 3) Copy data.
const { PrismaClient: SqlClient } = require('@prisma/client');
const { PrismaClient: PgClient } = require(path.join(webRoot, 'prisma', 'postgres-client'));

const TABLES = [
  'Tenant', 'User', 'Session', 'Customer', 'Category', 'Product', 'CartItem',
  'Order', 'OrderItem', 'Quotation', 'QuotationItem', 'Invoice', 'Lead',
  'Opportunity', 'Ticket', 'TicketReply', 'Notification', 'AuditLog',
  'Integration', 'IntegrationEvent', 'Message', 'SiteSetting', 'EntityVersion',
  'CmsPage', 'CmsSection', 'MediaAsset', 'PricingPlan', 'SocialLink',
  'SocialConnector', 'SocialPost', 'EmailTemplate', 'EmailDelivery',
];
const DELEGATE = (m) => {
  // Tenant→tenant, CartItem→cartItem, OrderItem→orderItem, CmsPage→cmsPage, ...
  return m.replace(/([a-z0-9])([A-Z])/g, '$1#$2').split('#').map((w, i) =>
    i === 0 ? w.toLowerCase() : w[0].toLowerCase() + w.slice(1)
  ).join('');
};

const src = new SqlClient({ datasources: { db: { url: process.env.SOURCE_DATABASE_URL ?? 'file:./db/custom.db' } } });
const dst = new PgClient({ datasources: { db: { url: POSTGRES_URL } } });

let total = 0;
const summary = [];
for (const model of TABLES) {
  const s = src[DELEGATE(model)];
  const d = dst[DELEGATE(model)];
  if (!s || !d) { console.error(`[migrate] unknown delegate for ${model} — aborting`); process.exit(1); }
  const rows = await s.findMany();
  if (rows.length > 0) {
    await d.createMany({ data: rows, skipDuplicates: true });
  }
  const after = await d.count();
  summary.push(`${model}: ${rows.length} (target now ${after})`);
  total += rows.length;
}
console.log('[migrate] copied per table:');
summary.forEach((l) => console.log('  ' + l));
console.log(`[migrate] DONE — ${total} rows copied. Verify counts, then switch the deployment DATABASE_URL to the Postgres URL.`);

await src.$disconnect();
await dst.$disconnect();
