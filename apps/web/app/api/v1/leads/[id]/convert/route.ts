import { NextRequest } from 'next/server';
import { prisma, withRequestScope } from '@/lib/db';
import { requireTenantUser, clientIp } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { ok, fail, handleApiError } from '@/lib/api/http';

type Ctx = { params: Promise<{ id: string }> };

// Convert a lead into a tracked opportunity
async function POST_impl(req: NextRequest, ctx: Ctx) {
  try {
    const user = await requireTenantUser('opportunities.manage');
    const tenantId = user.tenantId!;
    const { id } = await ctx.params;
    const lead = await prisma.lead.findFirst({ where: { id, tenantId } });
    if (!lead) return fail(404, 'NOT_FOUND');

    const opp = await prisma.opportunity.create({
      data: {
        tenantId, leadId: lead.id,
        title: `${lead.name} — فرصة من قمع الاستقطاب`,
        stage: 'DISCOVERY', value: 0, probability: Math.max(20, lead.score),
        expectedClose: new Date(Date.now() + 30 * 86400000),
      },
    });
    await prisma.lead.update({ where: { id }, data: { status: 'CONVERTED' } });
    await audit({ tenantId, userId: user.id, action: 'AI_ACTION', entity: 'Opportunity', entityId: opp.id, meta: { op: 'LEAD_CONVERSION', leadId: id }, ip: clientIp(req) });
    return ok(opp, 201);
  } catch (e) {
    return handleApiError(e);
  }
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}
