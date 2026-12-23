const { Client } = require('/home/z/pglocal/node_modules/pg');
const fs = require('fs');
const SRC_URL = fs.readFileSync('/home/z/pglocal/local-db-url.txt', 'utf8').trim();
(async () => {
  const c = new Client({ connectionString: SRC_URL });
  await c.connect();
  const rls = await c.query(`SELECT
    (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relkind='r' AND c.relrowsecurity) AS tables_with_rls,
    (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relkind='r') AS tables_total,
    (SELECT count(*)::int FROM pg_policies WHERE schemaname='public') AS policies,
    (SELECT count(*)::int FROM pg_policies WHERE schemaname='public' AND cmd='SELECT' AND qual IS NOT NULL) AS select_policies_with_using`);
  console.log('RLS:', JSON.stringify(rls.rows[0]));
  const sample = await c.query(`SELECT tablename, policyname, cmd FROM pg_policies WHERE schemaname='public' ORDER BY tablename LIMIT 8`);
  console.log('SAMPLE:', JSON.stringify(sample.rows));
  await c.end();
})().catch(e => console.log('ERR', e.message.slice(0, 150)));
