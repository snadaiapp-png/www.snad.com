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
    await prisma.auditLog.create({
      data: {
        tenantId: entry.tenantId ?? null,
        userId: entry.userId ?? null,
        action: entry.action,
        entity: entry.entity,
        entityId: entry.entityId ?? null,
        meta: entry.meta ? JSON.stringify(entry.meta).slice(0, 2000) : null,
        ip: entry.ip ?? null,
      },
    });
  } catch (e) {
    console.error('[audit] failed to persist audit entry', e);
  }
}
