/* V4.1 §4 — env resolution probe + prisma connection check (no values printed). */
process.env.DATABASE_URL = require('fs').readFileSync('/home/z/pglocal/local-db-url.txt', 'utf8').trim();
process.env.DIRECT_URL = process.env.DATABASE_URL;
console.log('shell_env_starts_pg=', process.env.DATABASE_URL.startsWith('postgres'));
const { PrismaClient } = require('/home/z/my-project/apps/web/node_modules/@prisma/client');
const p = new PrismaClient();
p.$queryRaw`SELECT 1`.then(() => {
  console.log('PRISMA_CONNECTS=YES');
  return p.$disconnect();
}).catch((e) => {
  console.log('PRISMA_CONNECTS=NO', e.message.slice(0, 140));
  process.exit(1);
});
