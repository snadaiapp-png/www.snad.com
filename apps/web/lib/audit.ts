import { prisma } from '@/lib/db';

/**
 * Audit trail for sensitive operations. Never throws — audit failures must not
 * break business flow, but they are logged server-side for inspection.
 */
export async function audit(entry: {
  tenantId?: string | null;
  userId?: string | null;
  action: 'LOGIN' | 'LOGOUT' | 'LOGIN_FAILED' | 'CREATE' | 'UPDATE' | 'DELETE' | 'STATUS_CHANGE' | 'SECURITY' | 'SYSTEM' | 'EXPORT' | 'AI_ACTION';
  entity: string;
  entityId?: string | null;
  meta?: Record<string, unknown>;
  ip?: string | null;
}): Promise<void> {
  try {
    // ORDER 16D-R: AuditLog SELECT is now tenant-scoped (RT16D-4 closure), so
    // an INSERT..RETURNING from a context that cannot SELECT-see its own row
    // (e.g. the pre-bind login write, the public contact form) would be
    // refused. Audit writes therefore use a parameterized INSERT without
    // RETURNING — append-only semantics unchanged, no write is dropped.
    await prisma.$executeRaw`
      INSERT INTO "AuditLog" ("id", "tenantId", "userId", "action", "entity", "entityId", "meta", "ip", "createdAt")
      VALUES (
        'aud' || md5(random()::text || clock_timestamp()::text),
        ${entry.tenantId ?? null}::text,
        ${entry.userId ?? null}::text,
        ${entry.action}::text,
        ${entry.entity}::text,
        ${entry.entityId ?? null}::text,
        ${entry.meta ? JSON.stringify(entry.meta).slice(0, 2000) : null}::text,
        ${entry.ip ?? null}::text,
        now()
      )`;
  } catch (e) {
    console.error('[audit] failed to persist audit entry', e);
  }
}
