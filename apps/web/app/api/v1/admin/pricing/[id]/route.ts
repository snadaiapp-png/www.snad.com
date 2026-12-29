import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { requirePermission, clientIp } from '@/lib/auth/session';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { audit } from '@/lib/audit';
import { computePlanTotals } from '@/lib/pricing';
import { createVersion } from '@/lib/versions';

type Ctx = { params: Promise<{ id: string }> };

const patchSchema = z.object({
  nameAr: z.string().trim().min(2).max(120).optional(),
  nameEn: z.string().trim().min(2).max(120).optional(),
  basePrice: z.number().min(0).max(1_000_000).optional(),
  discountPct: z.number().min(0).max(100).optional(),
  currency: z.enum(['SAR', 'USD', 'AED']).optional(),
  period: z.enum(['MONTHLY', 'ANNUAL']).optional(),
  taxRate: z.number().min(0).max(0.5).optional(),
  trialDays: z.number().int().min(0).max(365).optional(),
  featuresAr: z.array(z.string().max(200)).max(10).optional(),
  featuresEn: z.array(z.string().max(200)).max(10).optional(),
  badgeAr: z.string().max(60).nullable().optional(),
  badgeEn: z.string().max(60).nullable().optional(),
  featured: z.boolean().optional(),
  visible: z.boolean().optional(),
  status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).optional(),
  startsAt: z.string().datetime().nullable().optional(),
  endsAt: z.string().datetime().nullable().optional(),
  move: z.enum(['up', 'down']).optional(),
});

async function PATCH_impl(req: NextRequest, ctx: Ctx) {
  try {
    const user = await requirePermission('pricing.manage');
    const { id } = await ctx.params;
    const plan = await prisma.pricingPlan.findUnique({ where: { id } });
    if (!plan) return fail(404, 'NOT_FOUND');
    const parsed = await parseBody(req, patchSchema);
    if ('response' in parsed) return parsed.response;
    const d = parsed.data;

    const data: Record<string, unknown> = { updatedBy: user.id };
    for (const [k, v] of Object.entries(d)) {
      if (v === undefined || k === 'move') continue;
      if (k === 'featuresAr' || k === 'featuresEn') data[k] = JSON.stringify(v);
      else if (k === 'startsAt' || k === 'endsAt') data[k] = v ? new Date(v as string) : null;
      else data[k] = v;
    }
    // Business rule: at most one featured plan.
    if (d.featured === true) {
      await prisma.pricingPlan.updateMany({ where: { featured: true, id: { not: id } }, data: { featured: false } });
    }
    const updated = await prisma.pricingPlan.update({ where: { id }, data });

    if (d.move) {
      const all = await prisma.pricingPlan.findMany({ orderBy: [{ position: 'asc' }, { basePrice: 'asc' }] });
      const idx = all.findIndex((p) => p.id === id);
      const target = d.move === 'up' ? Math.max(0, idx - 1) : Math.min(all.length - 1, idx + 1);
      if (idx !== target) {
        const reordered = [...all];
        const [moved] = reordered.splice(idx, 1);
        reordered.splice(target, 0, moved);
        for (let i = 0; i < reordered.length; i++) {
          await prisma.pricingPlan.update({ where: { id: reordered[i].id }, data: { position: i } });
        }
      }
    }

    await createVersion('PricingPlan', id, updated, 'plan-updated', { id: user.id, name: user.name });
    await audit({
      userId: user.id, action: 'UPDATE', entity: 'PricingPlan', entityId: id,
      meta: { fields: Object.keys(d), basePrice: updated.basePrice, discountPct: updated.discountPct, status: updated.status },
      ip: clientIp(req),
    });
    return ok({ ...updated, totals: computePlanTotals(updated.basePrice, updated.discountPct, updated.taxRate) });
  } catch (e) {
    return handleApiError(e);
  }
}

async function DELETE_impl(req: NextRequest, ctx: Ctx) {
  try {
    const user = await requirePermission('pricing.manage');
    const { id } = await ctx.params;
    const plan = await prisma.pricingPlan.findUnique({ where: { id } });
    if (!plan) return fail(404, 'NOT_FOUND');
    await prisma.pricingPlan.delete({ where: { id } });
    await audit({ userId: user.id, action: 'DELETE', entity: 'PricingPlan', entityId: id, meta: { key: plan.key }, ip: clientIp(req) });
    return ok({ deleted: true });
  } catch (e) {
    return handleApiError(e);
  }
}

export function PATCH(...args: Parameters<typeof PATCH_impl>) {
  return withRequestScope(() => PATCH_impl(...args));
}

export function DELETE(...args: Parameters<typeof DELETE_impl>) {
  return withRequestScope(() => DELETE_impl(...args));
}
