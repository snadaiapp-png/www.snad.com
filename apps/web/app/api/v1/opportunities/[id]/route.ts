import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { requireTenantUser, clientIp } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';

type Ctx = { params: Promise<{ id: string }> };

const STAGES = ['NEW', 'DISCOVERY', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST'] as const;
const DEFAULT_PROBABILITY: Record<string, number> = { NEW: 20, DISCOVERY: 40, PROPOSAL: 55, NEGOTIATION: 75, WON: 100, LOST: 0 };

const patchSchema = z.object({
  title: z.string().min(3).max(160).optional(),
  stage: z.enum(STAGES).optional(),
  value: z.number().nonnegative().optional(),
  probability: z.number().int().min(0).max(100).optional(),
  expectedClose: z.string().optional().or(z.literal('')),
});

async function PATCH_impl(req: NextRequest, ctx: Ctx) {
  try {
    const user = await requireTenantUser('opportunities.manage');
    const tenantId = user.tenantId!;
    const { id } = await ctx.params;
    const existing = await prisma.opportunity.findFirst({ where: { id, tenantId } });
    if (!existing) return fail(404, 'NOT_FOUND');
    const parsed = await parseBody(req, patchSchema);
    if ('response' in parsed) return parsed.response;
    const d = parsed.data;

    const updated = await prisma.opportunity.update({
      where: { id },
      data: {
        ...(d.title ? { title: d.title } : {}),
        ...(d.stage ? { stage: d.stage, probability: d.probability ?? DEFAULT_PROBABILITY[d.stage] } : {}),
        ...(d.value !== undefined ? { value: d.value } : {}),
        ...(d.probability !== undefined ? { probability: d.probability } : {}),
        ...(d.expectedClose ? { expectedClose: new Date(d.expectedClose) } : {}),
      },
    });
    await audit({ tenantId, userId: user.id, action: d.stage ? 'STATUS_CHANGE' : 'UPDATE', entity: 'Opportunity', entityId: id, meta: { ...(d.stage ? { stage: d.stage } : {}), fields: Object.keys(d) }, ip: clientIp(req) });
    return ok(updated);
  } catch (e) {
    return handleApiError(e);
  }
}

export function PATCH(...args: Parameters<typeof PATCH_impl>) {
  return withRequestScope(() => PATCH_impl(...args));
}
