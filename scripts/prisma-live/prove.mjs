import { PrismaClient } from "./generated/prisma-client/index.js";

const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });

const rows = await prisma.$queryRawUnsafe(
  "SELECT version() AS v, current_database() AS db, current_user AS usr, " +
  "(SELECT count(*) FROM pg_tables WHERE schemaname='public') AS tables, " +
  "(SELECT count(*) FROM pg_tables WHERE schemaname='public' AND rowsecurity) AS rls, " +
  "(SELECT count(*) FROM _prisma_migrations) AS migrations"
);
const r = rows[0];
const pgver = String(r.v).match(/PostgreSQL ([\d.]+)/)?.[1] ?? String(r.v).split(",")[0];
console.log("Prisma runtime connection: ESTABLISHED");
console.log(`Prisma $queryRaw -> PostgreSQL ${pgver}`);
console.log(`Prisma $queryRaw -> current_database=${r.db}`);
console.log(`Prisma $queryRaw -> current_user=${r.usr}`);
console.log(`Prisma $queryRaw -> public tables=${r.tables} (RLS on ${r.rls})`);
console.log(`Prisma $queryRaw -> _prisma_migrations rows=${r.migrations}`);
await prisma.$disconnect();
console.log("read-only queries only; connection closed");
