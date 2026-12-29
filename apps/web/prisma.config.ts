// Prisma 7 configuration (datasource URLs left the schema file).
// ORDER 16D-R: migrate/introspect run on the Test-Administration URL;
// runtime clients construct their own driver adapters (see lib/db.ts).
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  datasource: {
    url: process.env.DIRECT_URL ?? process.env.DATABASE_URL,
  },
  migrations: {
    path: 'prisma/migrations',
    seed: 'node prisma/seed.mjs',
  },
});
