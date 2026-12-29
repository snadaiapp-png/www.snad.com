/**
 * ORDER 16D-R (F-AUDIT-01) — unit-test platform scope minting.
 *
 * The 16D tenant-label scope (SANAD_DB_SCOPE='*') no longer exists: platform
 * authority must be a DB-resolved fact. This setup connects as the CI/lab
 * seeder identity (explicit permissive RLS policies, no bypass flags),
 * upserts a PLATFORM_ADMIN test user and mints a REAL session row; the token
 * is handed to the test workers as SANAD_DB_SCOPE=session:<token>, so unit
 * tests run as sanad_app with a credential-bound platform context.
 */
import { Client } from 'pg';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export default async function globalSetup(): Promise<void> {
  const url = process.env.SANAD_SEED_DATABASE_URL;
  if (!url) {
    throw new Error('SANAD_SEED_DATABASE_URL missing: unit tests mint their platform session through the seeder identity (fail-closed, ORDER 16D-R)');
  }
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const email = 'vitest-platform@snad.test';
    const user = await client.query<{ id: string }>(
      `INSERT INTO "User" ("id", "tenantId", "email", "passwordHash", "name", "role", "status", "locale")
       VALUES ('c16drvitestplatform0000000000000', NULL, $1, 'scrypt:0000000000000000000000000000000000000000000000000000000000000000:00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000', 'Vitest Platform', 'PLATFORM_ADMIN', 'ACTIVE', 'ar')
       ON CONFLICT (id) DO UPDATE SET "status" = 'ACTIVE'
       RETURNING id`,
      [email],
    );
    const userId = user.rows[0].id;
    const token = 'vitest-platform-session-' + Date.now().toString(36) + '-0000000000';
    await client.query(
      `INSERT INTO "Session" ("id", "userId", "expiresAt", "lastSeenAt")
       VALUES ($1, $2, clock_timestamp() + interval '4 hours', clock_timestamp())
       ON CONFLICT (id) DO NOTHING`,
      [token, userId],
    );
    writeFileSync(join(tmpdir(), 'sanad-vitest-scope.json'), JSON.stringify({ token }));
  } finally {
    await client.end();
  }
}
