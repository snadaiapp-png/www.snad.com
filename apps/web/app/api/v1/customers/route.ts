import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { requireTenantUser, clientIp } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { ok, parseBody, handleApiError, paginationParams } from '@/lib/api/http';

async function GET_impl(req: NextRequest) {
  try {
    const user = await requireTenantUser('customers.view');
    const tenantId = user.tenantId!;
    const url = new URL(req.url);
    const q = url.searchParams.get('q')?.trim() ?? '';
    const { skip, take, page, pageSize } = paginationParams(url);
    const where = {
      tenantId,
      ...(q ? { OR: [{ name: { contains: q, mode: 'insensitive' as const } }, { email: { contains: q, mode: 'insensitive' as const } }, { phone: { contains: q, mode: 'insensitive' as const } }, { city: { contains: q, mode: 'insensitive' as const } }] } : {}),
    };
    const [rows, count] = await Promise.all([
      prisma.customer.findMany({
        where, orderBy: { createdAt: 'desc' }, skip, take,
        select: {
          id: true, name: true, email: true, phone: true, city: true, status: true, createdAt: true,
          _count: { select: { orders: true } },
          orders: { where: { status: { not: 'CANCELLED' } }, select: { total: true } },
        },
      }),
      prisma.customer.count({ where }),
    ]);
    return ok({
      items: rows.map((c) => ({
        id: c.id, name: c.name, email: c.email, phone: c.phone, city: c.city, status: c.status,
        createdAt: c.createdAt, ordersCount: c._count.orders,
        totalSpent: c.orders.reduce((s, o) => s + o.total, 0),
      })),
      page, pageSize, total: count,
    });
  } catch (e) {
    return handleApiError(e);
  }
}

const createSchema = z.object({
  name: z.string().min(2).max(120),
  email: z.string().email().max(190).optional().or(z.literal('')),
  phone: z.string().max(30).optional().or(z.literal('')),
  city: z.string().max(60).optional().or(z.literal('')),
  status: z.enum(['ACTIVE', 'VIP', 'INACTIVE']).optional().default('ACTIVE'),
  notes: z.string().max(1000).optional().or(z.literal('')),
});

async function POST_impl(req: NextRequest) {
  try {
    const user = await requireTenantUser('customers.manage');
    const parsed = await parseBody(req, createSchema);
    if ('response' in parsed) return parsed.response;
    const d = parsed.data;
    const customer = await prisma.customer.create({
      data: {
        tenantId: user.tenantId!, name: d.name,
        email: d.email || null, phone: d.phone || null, city: d.city || null,
        status: d.status, notes: d.notes || null,
      },
    });
    await audit({ tenantId: user.tenantId, userId: user.id, action: 'CREATE', entity: 'Customer', entityId: customer.id, meta: { name: d.name }, ip: clientIp(req) });
    return ok(customer, 201);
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
