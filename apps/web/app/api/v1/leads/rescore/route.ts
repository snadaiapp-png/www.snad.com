import { NextRequest } from 'next/server';
import { prisma, withRequestScope } from '@/lib/db';
import { requireTenantUser, clientIp } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { ok, handleApiError } from '@/lib/api/http';
import { scoreLead } from '@/lib/ai/scoring';

// AI batch scoring over all tenant leads — deterministic, explainable rules.
async function POST_impl(req: NextRequest) {
  try {
    const user = await requireTenantUser('ai.use');
    const tenantId = user.tenantId!;
    const leads = await prisma.lead.findMany({ where: { tenantId } });
    let updated = 0;
    for (const lead of leads) {
      const score = scoreLead(lead);
      await prisma.lead.update({ where: { id: lead.id }, data: { score } });
      updated++;
    }
    await audit({ tenantId, userId: user.id, action: 'AI_ACTION', entity: 'Lead', entityId: null, meta: { op: 'BATCH_RESCORE', updated }, ip: clientIp(req) });
    return ok({ updated, ruleSet: 'completeness+source+recency+status' });
  } catch (e) {
    return handleApiError(e);
  }
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}
