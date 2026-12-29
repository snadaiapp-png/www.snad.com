import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { requirePermission, clientIp } from '@/lib/auth/session';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { audit } from '@/lib/audit';
import { getPublishedPlans, computePlanTotals } from '@/lib/pricing';
import { createVersion } from '@/lib/versions';

async function GET_impl() {
  try {
    await requirePermission('pricing.view');
    const [rows, published] = await Promise.all([
      prisma.pricingPlan.findMany({ orderBy: [{ position: 'asc' }, { basePrice: 'asc' }] }),
      getPublishedPlans(),
    ]);
    return ok({
      items: rows.map((p) => ({ ...p, totals: computePlanTotals(p.basePrice, p.discountPct, p.taxRate) })),
      publicView: published,
      source: published.source,
    });
  } catch (e) {
    return handleApiError(e);
  }
}

const createSchema = z.object({
  key: z.string().regex(/^[a-z0-9-]{2,40}$/),
  nameAr: z.string().trim().min(2).max(120),
  nameEn: z.string().trim().min(2).max(120),
  basePrice: z.number().min(0).max(1_000_000),
  discountPct: z.number().min(0).max(100).default(0),
  currency: z.enum(['SAR', 'USD', 'AED']).default('SAR'),
  period: z.enum(['MONTHLY', 'ANNUAL']).default('MONTHLY'),
  taxRate: z.number().min(0).max(0.5).default(0.15),
  trialDays: z.number().int().min(0).max(365).default(0),
  featuresAr: z.array(z.string().max(200)).max(10).default([]),
  featuresEn: z.array(z.string().max(200)).max(10).default([]),
  badgeAr: z.string().max(60).optional(),
  badgeEn: z.string().max(60).optional(),
  featured: z.boolean().default(false),
  visible: z.boolean().default(true),
  status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).default('DRAFT'),
});

async function POST_impl(req: NextRequest) {
  try {
    const user = await requirePermission('pricing.manage');
    const parsed = await parseBody(req, createSchema);
    if ('response' in parsed) return parsed.response;
    const d = parsed.data;
    const exists = await prisma.pricingPlan.findUnique({ where: { key: d.key } });
    if (exists) return fail(409, 'KEY_TAKEN');
    const created = await prisma.pricingPlan.create({
      data: {
        ...d,
        featuresAr: JSON.stringify(d.featuresAr), featuresEn: JSON.stringify(d.featuresEn),
        updatedBy: user.id,
      },
    });
    await createVersion('PricingPlan', created.id, created, 'plan-created', { id: user.id, name: user.name });
    await audit({ userId: user.id, action: 'CREATE', entity: 'PricingPlan', entityId: created.id, meta: { key: d.key, basePrice: d.basePrice }, ip: clientIp(req) });
    return ok(created, 201);
  } catch (e) {
    return handleApiError(e);
  }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}
