// Scratch verification: does Prisma's bundled SQLite support
// INSERT ... ON CONFLICT DO UPDATE ... RETURNING via $queryRaw?
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  await prisma.$executeRawUnsafe(`DROP TABLE IF EXISTS scratch_counter`);
  await prisma.$executeRawUnsafe(`CREATE TABLE scratch_counter (tenant TEXT, kind TEXT, next INTEGER, PRIMARY KEY (tenant, kind))`);

  const alloc = async (tenant: string, kind: string, init: number) => {
    const rows = await prisma.$queryRawUnsafe<{ next: number }[]>(
      `INSERT INTO scratch_counter (tenant, kind, next) VALUES (?, ?, ?)
       ON CONFLICT (tenant, kind) DO UPDATE SET next = scratch_counter.next + 1
       RETURNING next`,
      tenant, kind, init,
    );
    return rows[0]?.next;
  };

  // sequential
  const a = await alloc('t1', 'order', 1040);
  const b = await alloc('t1', 'order', 1040); // init ignored on conflict
  console.log('sequential:', a, b, a === 1040 && b === 1041 ? 'OK' : 'FAIL');

  // concurrent: 20 parallel allocations on a fresh key
  const results: number[] = [];
  await Promise.all(
    Array.from({ length: 20 }, () =>
      alloc('t2', 'order', 1040).then((n) => results.push(n as number)),
    ),
  );
  const sorted = results.sort((x, y) => x - y);
  const unique = new Set(sorted);
  console.log('concurrent 20:', sorted.join(','));
  const expected = Array.from({ length: 20 }, (_, i) => 1040 + i);
  console.log(
    unique.size === 20 && sorted.every((v, i) => v === expected[i])
      ? 'CONCURRENCY OK (no duplicates, no gaps)'
      : 'CONCURRENCY FAIL',
  );

  await prisma.$executeRawUnsafe(`DROP TABLE scratch_counter`);
}

main()
  .catch((e) => { console.error('ERROR:', e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
