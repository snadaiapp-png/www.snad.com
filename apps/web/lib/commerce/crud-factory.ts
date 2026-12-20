/**
 * Generic admin CRUD route factory for flat store models.
 * Every handler: session + granular permission → zod validation → tenant scoping
 * → audit(old/new). Keeps ~15 modules consistent and small.
 */
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { ok, fail, parseBody, handleApiError } from '@/lib/api/http';
import { requirePermission, clientIp, resolveStoreTenantId, type SessionUser } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import type { Permission } from '@/lib/security/permissions';

type PrismaModel = Record<string, never>;

export type CrudConfig = {
  model: string; // prisma delegate name
  entity: string; // audit entity
  readPerm: Permission;
  writePerm: Permission;
  tenantField?: string | null; // field name for tenant scoping
  createSchema?: z.ZodType<Record<string, unknown>>;
  updateSchema?: z.ZodType<Record<string, unknown>>;
  searchFields?: string[];
  orderBy?: Record<string, 'asc' | 'desc'>;
  include?: Record<string, unknown>;
  select?: Record<string, unknown>;
  auditFields?: (d: Record<string, unknown>) => Record<string, unknown>;
  beforeCreate?: (d: Record<string, unknown>, user: SessionUser) => Promise<Record<string, unknown>> | Record<string, unknown>;
  beforeUpdate?: (d: Record<string, unknown>, user: SessionUser) => Promise<Record<string, unknown>> | Record<string, unknown>;
  deletable?: (id: string, user: SessionUser) => Promise<{ ok: boolean; reason?: string }>;
};

/* eslint-disable @typescript-eslint/no-explicit-any */
function delegate(model: string): any {
  return (prisma as unknown as Record<string, any>)[model];
}

export function crudList(cfg: CrudConfig) {
  return async function GET(req: NextRequest) {
    try {
      const user = await requirePermission(cfg.readPerm);
      const url = new URL(req.url);
      const q = url.searchParams.get('q')?.trim() ?? '';
      const page = Math.max(1, Number(url.searchParams.get('page') ?? '1') || 1);
      const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get('pageSize') ?? '50') || 50));
      const where: Record<string, unknown> = {};
      if (cfg.tenantField) where[cfg.tenantField] = await resolveStoreTenantId(user, url); // strict tenant scoping
      if (q && cfg.searchFields?.length) {
        where.OR = cfg.searchFields.map((f) => ({ [f]: { contains: q } }));
      }
      const extra = url.searchParams.get('where');
      if (extra) {
        try { Object.assign(where, JSON.parse(extra)); } catch { /* ignore */ }
      }
      const d = delegate(cfg.model);
      const [items, total] = await Promise.all([
        d.findMany({
          where,
          orderBy: cfg.orderBy ?? { createdAt: 'desc' },
          skip: (page - 1) * pageSize, take: pageSize,
          ...(cfg.include ? { include: cfg.include } : {}),
          ...(cfg.select ? { select: cfg.select } : {}),
        }),
        d.count({ where }),
      ]);
      return ok({ items, total, page, pageSize });
    } catch (e) { return handleApiError(e); }
  };
}

export function crudCreate(cfg: CrudConfig) {
  return async function POST(req: NextRequest) {
    try {
      const user = await requirePermission(cfg.writePerm);
      if (!cfg.createSchema) return fail(500, 'SCHEMA_MISSING');
      const parsed = await parseBody(req, cfg.createSchema);
      if ('response' in parsed) return parsed.response;
      let data = parsed.data as Record<string, unknown>;
      if (cfg.tenantField && !data[cfg.tenantField]) {
        data = { ...data, [cfg.tenantField]: await resolveStoreTenantId(user, new URL(req.url)) };
      }
      if (cfg.beforeCreate) data = await cfg.beforeCreate(data, user);
      const d = delegate(cfg.model);
      const created = await d.create({ data, ...(cfg.include ? { include: cfg.include } : {}) });
      await audit({
        userId: user.id, tenantId: user.tenantId, action: 'CREATE', entity: cfg.entity,
        entityId: (created as { id?: string }).id ?? null,
        meta: cfg.auditFields ? cfg.auditFields(data) : {}, ip: clientIp(req),
      });
      return ok(created, 201);
    } catch (e) { return handleApiError(e); }
  };
}

export function crudUpdate(cfg: CrudConfig) {
  return async function PATCH(req: NextRequest) {
    try {
      const user = await requirePermission(cfg.writePerm);
      if (!cfg.updateSchema) return fail(500, 'SCHEMA_MISSING');
      const parsed = await parseBody(req, (cfg.updateSchema as unknown as z.ZodObject<z.ZodRawShape>).partial().extend({ id: z.string().min(1) }));
      if ('response' in parsed) return parsed.response;
      const { id, ...fields } = parsed.data as Record<string, unknown> & { id: string };
      const d = delegate(cfg.model);
      const existing = await d.findUnique({ where: { id } });
      if (!existing) return fail(404, 'NOT_FOUND');
      if (cfg.tenantField) {
        const tenantId = await resolveStoreTenantId(user, new URL(req.url));
        if (existing[cfg.tenantField] !== tenantId) return fail(404, 'NOT_FOUND'); // cross-tenant write blocked
      }
      let data = fields;
      if (cfg.beforeUpdate) data = await cfg.beforeUpdate(data, user);
      const updated = await d.update({ where: { id }, data, ...(cfg.include ? { include: cfg.include } : {}) });
      await audit({
        userId: user.id, tenantId: user.tenantId, action: 'UPDATE', entity: cfg.entity, entityId: id,
        meta: { oldValue: cfg.auditFields ? cfg.auditFields(existing as Record<string, unknown>) : undefined, newValue: cfg.auditFields ? cfg.auditFields(data) : data },
        ip: clientIp(req),
      });
      return ok(updated);
    } catch (e) { return handleApiError(e); }
  };
}

export function crudDelete(cfg: CrudConfig) {
  return async function DELETE(req: NextRequest) {
    try {
      const user = await requirePermission(cfg.writePerm);
      const id = new URL(req.url).searchParams.get('id') ?? '';
      if (!id) return fail(422, 'ID_REQUIRED');
      if (cfg.deletable) {
        const check = await cfg.deletable(id, user);
        if (!check.ok) return fail(409, check.reason ?? 'NOT_DELETABLE');
      }
      const d = delegate(cfg.model);
      const existing = await d.findUnique({ where: { id } });
      if (!existing) return fail(404, 'NOT_FOUND');
      if (cfg.tenantField) {
        const tenantId = await resolveStoreTenantId(user, new URL(req.url));
        if (existing[cfg.tenantField] !== tenantId) return fail(404, 'NOT_FOUND'); // cross-tenant delete blocked
      }
      await d.delete({ where: { id } });
      await audit({
        userId: user.id, tenantId: user.tenantId, action: 'DELETE', entity: cfg.entity, entityId: id,
        meta: { sku: (existing as { sku?: string }).sku, name: (existing as { nameAr?: string }).nameAr }, ip: clientIp(req),
      });
      return ok({ deleted: true });
    } catch (e) { return handleApiError(e); }
  };
}

/** Standard JSON string[] / spec-array validators shared by modules. */
export const jsonArr = z.string().refine((s) => { try { const v = JSON.parse(s); return Array.isArray(v); } catch { return false; } }, 'MUST_BE_JSON_ARRAY').optional();
export const isoDate = z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'INVALID_DATE').optional().nullable();
