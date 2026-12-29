import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { requireTenantUser, clientIp } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { ok, parseBody, handleApiError, paginationParams } from '@/lib/api/http';
import { scoreLead, scoreExplanation } from '@/lib/ai/scoring';

async function GET_impl(req: NextRequest) {
  try {
    const user = await requireTenantUser('leads.view');
    const tenantId = user.tenantId!;
    const url = new URL(req.url);
    const q = url.searchParams.get('q')?.trim() ?? '';
    const status = url.searchParams.get('status') ?? '';
    const { skip, take, page, pageSize } = paginationParams(url);
    const where = {
      tenantId,
      ...(status ? { status } : {}),
      ...(q ? { OR: [{ name: { contains: q, mode: 'insensitive' as const } }, { email: { contains: q, mode: 'insensitive' as const } }, { phone: { contains: q, mode: 'insensitive' as const } }] } : {}),
    };
    const [rows, count] = await Promise.all([
      prisma.lead.findMany({
        where, orderBy: [{ score: 'desc' }, { createdAt: 'desc' }], skip, take,
        select: { id: true, name: true, email: true, phone: true, source: true, status: true, score: true, lastTouch: true, createdAt: true },
      }),
      prisma.lead.count({ where }),
    ]);
    return ok({ items: rows, page, pageSize, total: count });
  } catch (e) {
    return handleApiError(e);
  }
}

const createSchema = z.object({
  name: z.string().min(2).max(120),
  email: z.string().email().max(190).optional().or(z.literal('')),
  phone: z.string().max(30).optional().or(z.literal('')),
  source: z.enum(['WEBSITE', 'REFERRAL', 'CAMPAIGN', 'WALK_IN', 'MARKETPLACE']).default('WEBSITE'),
  notes: z.string().max(1000).optional().or(z.literal('')),
});

async function POST_impl(req: NextRequest) {
  try {
    const user = await requireTenantUser('leads.manage');
    const tenantId = user.tenantId!;
    const parsed = await parseBody(req, createSchema);
    if ('response' in parsed) return parsed.response;
    const d = parsed.data;
    const lead = await prisma.lead.create({
      data: {
        tenantId, name: d.name, email: d.email || null, phone: d.phone || null,
        source: d.source, notes: d.notes || null, lastTouch: new Date(),
      },
    });
    const score = scoreLead(lead);
    const scored = await prisma.lead.update({ where: { id: lead.id }, data: { score } });
    await audit({ tenantId, userId: user.id, action: 'CREATE', entity: 'Lead', entityId: lead.id, meta: { name: d.name, score }, ip: clientIp(req) });
    return ok(scored, 201);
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
