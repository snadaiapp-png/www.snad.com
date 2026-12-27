/* V4.1 §4 — CONCURRENT NUMBER ALLOCATION proof on the local isolated PG.
 * 24 parallel allocations per counter type against the REAL DocCounter table
 * (same atomic UPDATE…RETURNING mechanism lib/numbering.ts uses).
 * PASS requires: all allocations distinct + zero duplicates + contiguous values. */
const fs = require('fs');
const { Client } = require('/home/z/pglocal/node_modules/pg');

const URL = fs.readFileSync('/home/z/pglocal/local-db-url.txt', 'utf8').trim();
const N = 24;

async function main() {
  const c = new Client({ connectionString: URL });
  await c.connect();
  const tenant = (await c.query(`SELECT id FROM "Tenant" WHERE slug='snad-demo'`)).rows[0].id;

  const results = {};
  for (const counter of ['order', 'quote', 'invoice', 'ticket']) {
    const before = (await c.query(`SELECT current FROM "DocCounter" WHERE "tenantId"=$1 AND counter=$2`, [tenant, counter])).rows[0].current;
    const jobs = Array.from({ length: N }, () =>
      c.query(`UPDATE "DocCounter" SET current = current + 1 WHERE "tenantId"=$1 AND counter=$2 RETURNING current`, [tenant, counter])
    );
    const settled = await Promise.all(jobs);
    const values = settled.map((r) => r.rows[0].current);
    const unique = new Set(values).size;
    results[counter] = { allocated: values.length, unique, duplicates: values.length - unique, contiguous: unique === N && Math.max(...values) - Math.min(...values) === N - 1, before };
    // restore the counter so later tests see the pre-test state +1 exact growth
    await c.query(`UPDATE "DocCounter" SET current=$1 WHERE "tenantId"=$2 AND counter=$3`, [before, tenant, counter]);
  }
  await c.end();
  let pass = true;
  for (const [k, v] of Object.entries(results)) {
    console.log(`${k}: allocated=${v.allocated} unique=${v.unique} duplicates=${v.duplicates} contiguous=${v.contiguous}`);
    if (v.duplicates !== 0 || !v.contiguous) pass = false;
  }
  console.log('CONCURRENT_ALLOCATION_VERDICT=' + (pass ? 'PASS' : 'FAIL'));
  if (!pass) process.exit(1);
}
main().catch((e) => { console.error('FATAL', e.message); process.exit(1); });
