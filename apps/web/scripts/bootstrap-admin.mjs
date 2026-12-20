// SNAD — Secure Super Admin bootstrap.
//
// Creates or verifies the platform Super Admin account from environment
// secrets ONLY. The password is NEVER placed in source code, git history,
// migrations or logs — it is passed at creation time via environment:
//
//   SANAD_INITIAL_ADMIN_EMAIL=snad.ai.app@gmail.com \
//   SANAD_INITIAL_ADMIN_PASSWORD=<secret-from-secret-store> \
//   npm run db:bootstrap-admin
//
// Behavior:
//  - Account missing  → create it with role PLATFORM_ADMIN (hash stored, scrypt).
//  - Account existing → verify identity + role; NEVER duplicate; NEVER touch
//    the password unless SANAD_INITIAL_ADMIN_RESET=1 is explicitly provided.
//  - Password is never printed; only non-identifying status lines are output.
import { PrismaClient } from '@prisma/client';
import { scryptSync, randomBytes, timingSafeEqual } from 'node:crypto';

const prisma = new PrismaClient();

function hashPassword(pw) {
  const salt = randomBytes(16).toString('hex');
  return `scrypt:${salt}:${scryptSync(pw, salt, 64).toString('hex')}`;
}

function verifyPassword(pw, stored) {
  try {
    const [scheme, salt, digest] = stored.split(':');
    if (scheme !== 'scrypt' || !salt || !digest) return false;
    const derived = scryptSync(pw, salt, 64);
    const expected = Buffer.from(digest, 'hex');
    return derived.length === expected.length && timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

async function main() {
  const email = (process.env.SANAD_INITIAL_ADMIN_EMAIL ?? '').trim().toLowerCase();
  const password = process.env.SANAD_INITIAL_ADMIN_PASSWORD ?? '';

  if (!email || !password) {
    console.error('[bootstrap-admin] Missing SANAD_INITIAL_ADMIN_EMAIL / SANAD_INITIAL_ADMIN_PASSWORD — nothing done.');
    process.exit(2);
  }
  if (password.length < 12) {
    console.error('[bootstrap-admin] Password too short (min 12 chars) — nothing done.');
    process.exit(2);
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    const roleOk = existing.role === 'PLATFORM_ADMIN';
    const passOk = verifyPassword(password, existing.passwordHash);
    if (!roleOk) {
      await prisma.user.update({ where: { id: existing.id }, data: { role: 'PLATFORM_ADMIN' } });
      console.log(`[bootstrap-admin] Existing account role corrected to PLATFORM_ADMIN: ${email}`);
    }
    if (passOk) {
      console.log(`[bootstrap-admin] Account verified (no duplicate created): ${email}`);
    } else if ((process.env.SANAD_INITIAL_ADMIN_RESET ?? '') === '1') {
      await prisma.user.update({ where: { id: existing.id }, data: { passwordHash: hashPassword(password) } });
      console.log(`[bootstrap-admin] Password reset from secret store (explicit SANAD_INITIAL_ADMIN_RESET=1): ${email}`);
    } else {
      console.log(`[bootstrap-admin] Account exists with a different password — left untouched: ${email}`);
    }
    await prisma.user.update({ where: { id: existing.id }, data: { status: 'ACTIVE' } });
    process.exit(0);
  }

  const created = await prisma.user.create({
    data: {
      email,
      passwordHash: hashPassword(password),
      name: (process.env.SANAD_INITIAL_ADMIN_NAME ?? 'مدير المنصة').slice(0, 120),
      role: 'PLATFORM_ADMIN',
      tenantId: null,
      status: 'ACTIVE',
    },
    select: { id: true, email: true, role: true },
  });
  console.log(`[bootstrap-admin] Super Admin created: ${created.email} (${created.role})`);
}

main()
  .catch((e) => { console.error('[bootstrap-admin] failed:', e.message); process.exit(1); })
  .finally(() => prisma.$disconnect());
