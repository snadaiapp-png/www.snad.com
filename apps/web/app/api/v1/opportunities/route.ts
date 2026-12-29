import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { requireTenantUser, clientIp } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { ok, fail, parseBody, handleApiError, paginationParams } from '@/lib/api/http';

async function GET_impl(req: NextRequest) {
  try {
    const user = await requireTenantUser('opportunities.view');
    const tenantId = user.tenantId!;
    const url = new URL(req.url);
    const q = url.searchParams.get('q')?.trim() ?? '';
    const stage = url.searchParams.get('stage') ?? '';
    const { skip, take, page, pageSize } = paginationParams(url, 20);
    const where = {
      tenantId,
      ...(stage ? { stage } : {}),
      ...(q ? { title: { contains: q, mode: 'insensitive' as const } } : {}),
    };
    const [rows, count] = await Promise.all([
      prisma.opportunity.findMany({
        where, orderBy: { createdAt: 'desc' }, skip, take,
        select: {
          id: true, title: true, stage: true, value: true, probability: true, expectedClose: true, createdAt: true,
          lead: { select: { id: true, name: true } },
          customer: { select: { id: true, name: true } },
          _count: { select: { quotations: true } },
        },
      }),
      prisma.opportunity.count({ where }),
    ]);
    return ok({ items: rows, page, pageSize, total: count });
  } catch (e) {
    return handleApiError(e);
  }
}

const createSchema = z.object({
  title: z.string().min(3).max(160),
  leadId: z.string().optional().or(z.literal('')),
  customerId: z.string().optional().or(z.literal('')),
  value: z.number().nonnegative().default(0),
  probability: z.number().int().min(0).max(100).default(30),
  stage: z.enum(['NEW', 'DISCOVERY', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST']).default('NEW'),
  expectedClose: z.string().optional().or(z.literal('')),
});

async function POST_impl(req: NextRequest) {
  try {
    const user = await requireTenantUser('opportunities.manage');
    const tenantId = user.tenantId!;
    const parsed = await parseBody(req, createSchema);
    if ('response' in parsed) return parsed.response;
    const d = parsed.data;
    if (d.leadId) {
      const lead = await prisma.lead.findFirst({ where: { id: d.leadId, tenantId } });
      if (!lead) return fail(404, 'LEAD_NOT_FOUND');
    }
    if (d.customerId) {
      const cust = await prisma.customer.findFirst({ where: { id: d.customerId, tenantId } });
      if (!cust) return fail(404, 'CUSTOMER_NOT_FOUND');
    }
    const opp = await prisma.opportunity.create({
      data: {
        tenantId, title: d.title,
        leadId: d.leadId || null, customerId: d.customerId || null,
        value: d.value, probability: d.probability, stage: d.stage,
        expectedClose: d.expectedClose ? new Date(d.expectedClose) : new Date(Date.now() + 30 * 86400000),
      },
    });
    await audit({ tenantId, userId: user.id, action: 'CREATE', entity: 'Opportunity', entityId: opp.id, meta: { title: d.title, value: d.value }, ip: clientIp(req) });
    return ok(opp, 201);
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
