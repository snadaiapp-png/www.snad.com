/**
 * SNAD — Append-only version snapshots for important entities.
 * Restore always creates a NEW version; history is never erased.
 */
import { prisma } from '@/lib/db';

export async function createVersion(
  entity: 'CmsPage' | 'SiteSetting' | 'PricingPlan',
  entityId: string,
  snapshot: unknown,
  note: string,
  actor?: { id: string; name: string } | null,
): Promise<void> {
  const last = await prisma.entityVersion.findFirst({
    where: { entity, entityId },
    orderBy: { versionNo: 'desc' },
  });
  await prisma.entityVersion.create({
    data: {
      entity, entityId, versionNo: (last?.versionNo ?? 0) + 1,
      snapshot: JSON.stringify(snapshot), note,
      actorId: actor?.id ?? null, actorName: actor?.name ?? null,
    },
  });
}

export async function listVersions(entity: string, entityId: string, take = 30) {
  return prisma.entityVersion.findMany({
    where: { entity, entityId },
    orderBy: { versionNo: 'desc' },
    take,
  });
}
