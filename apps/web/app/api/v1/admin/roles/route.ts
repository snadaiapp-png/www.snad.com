import { requirePermission } from '@/lib/auth/session';
import { ok, handleApiError } from '@/lib/api/http';
import { PERMISSIONS, permissionsFor, ROLE_LABELS } from '@/lib/security/permissions';

// Role → permission matrix (read-only; matrix is defined in code, not data).
export async function GET() {
  try {
    await requirePermission('roles.view');
    const roles = ['PLATFORM_ADMIN', 'SITE_EDITOR', 'OWNER', 'MANAGER', 'SALES', 'SUPPORT'] as const;
    return ok({
      permissions: PERMISSIONS,
      roles: roles.map((r) => ({
        role: r, labelAr: ROLE_LABELS[r].ar, labelEn: ROLE_LABELS[r].en,
        permissions: permissionsFor(r),
      })),
    });
  } catch (e) {
    return handleApiError(e);
  }
}
