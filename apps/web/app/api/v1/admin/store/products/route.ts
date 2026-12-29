import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma, withRequestScope } from '@/lib/db';
import { ok, fail, parseBody, handleApiError, paginationParams } from '@/lib/api/http';
import { requirePermission, clientIp, resolveStoreTenantId } from '@/lib/auth/session';
import { audit } from '@/lib/audit';
import { jsonArr } from '@/lib/commerce/crud-factory';

// Admin → Store → Products: full lifecycle Create/Edit/Duplicate/Archive/Publish.
const richField = z.string().max(20000).optional().nullable();

const createSchema = z.object({
  sku: z.string().min(2).max(40),
  slug: z.string().min(2).max(120).regex(/^[a-z0-9-]+$/, 'SLUG_FORMAT'),
  nameAr: z.string().min(2).max(150),
  nameEn: z.string().min(2).max(150),
  categoryId: z.string().optional().nullable(),
  shortDescAr: z.string().max(300).optional().nullable(),
  shortDescEn: z.string().max(300).optional().nullable(),
  descriptionAr: z.string().max(2000).optional().nullable(),
  descriptionEn: z.string().max(2000).optional().nullable(),
  fullDescAr: richField, fullDescEn: richField,
  problemAr: richField, problemEn: richField,
  targetCustomerAr: richField, targetCustomerEn: richField,
  featuresAr: jsonArr, featuresEn: jsonArr,
  specs: jsonArr,
  requirementsAr: richField, requirementsEn: richField,
  price: z.number().positive(),
  offerPrice: z.number().nonnegative().optional().nullable(),
  vatRate: z.number().min(0).max(1).default(0.15),
  cost: z.number().nonnegative().default(0),
  stock: z.number().int().nonnegative().default(0),
  weightKg: z.number().nonnegative().default(0),
  productType: z.enum(['SOFTWARE', 'HARDWARE', 'SERVICE', 'BUNDLE']).default('SOFTWARE'),
  licenseType: z.enum(['PERPETUAL', 'SUBSCRIPTION', 'NONE']).optional().nullable(),
  subscriptionPeriod: z.enum(['MONTHLY', 'ANNUAL', 'NONE']).optional().nullable(),
  warrantyAr: richField, warrantyEn: richField,
  supportAr: richField, supportEn: richField,
  trainingAr: richField, trainingEn: richField,
  deliveryEstimateAr: richField, deliveryEstimateEn: richField,
  returnTermsAr: richField, returnTermsEn: richField,
  purchaseTermsAr: richField, purchaseTermsEn: richField,
  installationTermsAr: richField, installationTermsEn: richField,
  deliveryTermsAr: richField, deliveryTermsEn: richField,
  renewalTermsAr: richField, renewalTermsEn: richField,
  customerNotesEnabled: z.boolean().default(true),
  availability: z.enum(['IN_STOCK', 'OUT_OF_STOCK', 'PRE_ORDER', 'DISCONTINUED']).default('IN_STOCK'),
  quoteOnly: z.boolean().default(false),
  status: z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED']).default('DRAFT'),
  seoTitle: richField, seoDescription: richField,
  featured: z.boolean().default(false),
  images: z.array(z.object({ url: z.string().min(1).max(500), alt: z.string().max(200).optional(), isMain: z.boolean().optional(), mediaAssetId: z.string().optional().nullable() })).max(12).optional(),
  videos: z.array(z.object({ url: z.string().min(1).max(500), provider: z.enum(['URL', 'YOUTUBE', 'VIMEO', 'UPLOAD']).default('URL'), posterUrl: z.string().max(500).optional().nullable(), title: z.string().max(150).optional().nullable(), caption: z.string().max(300).optional().nullable(), position: z.number().int().optional() })).max(6).optional(),
});

async function GET_impl(req: NextRequest) {
  try {
    const user = await requirePermission('store.read');
    const tenantId = await resolveStoreTenantId(user, new URL(req.url));
    const url = new URL(req.url);
    const q = url.searchParams.get('q')?.trim() ?? '';
    const status = url.searchParams.get('status') ?? '';
    const { skip, take, page, pageSize } = paginationParams(url, 20);
    const where = {
      tenantId,
      ...(q ? { OR: [{ nameAr: { contains: q, mode: 'insensitive' as const } }, { nameEn: { contains: q, mode: 'insensitive' as const } }, { sku: { contains: q, mode: 'insensitive' as const } }] } : {}),
      ...(status ? { status } : {}),
    };
    const [items, total] = await Promise.all([
      prisma.product.findMany({
        where, orderBy: { createdAt: 'desc' }, skip, take,
        include: {
          category: { select: { id: true, nameAr: true, nameEn: true } },
          images: { orderBy: { position: 'asc' } },
          videos: { orderBy: { position: 'asc' } },
          _count: { select: { orderItems: true, reviews: true, trainingOptions: true } },
        },
      }),
      prisma.product.count({ where }),
    ]);
    return ok({ items, total, page, pageSize });
  } catch (e) { return handleApiError(e); }
}

async function POST_impl(req: NextRequest) {
  try {
    const user = await requirePermission('product.create');
    const tenantId = await resolveStoreTenantId(user, new URL(req.url));
    const parsed = await parseBody(req, createSchema);
    if ('response' in parsed) return parsed.response;
    const d = parsed.data;
    const dupe = await prisma.product.findFirst({ where: { tenantId, sku: d.sku } });
    if (dupe) return fail(409, 'SKU_TAKEN');
    const slugTaken = await prisma.product.findUnique({ where: { slug: d.slug } });
    if (slugTaken) return fail(409, 'SLUG_TAKEN');
    if (d.offerPrice != null && d.offerPrice >= d.price) return fail(422, 'OFFER_PRICE_MUST_BE_LOWER');
    const { images, videos, categoryId, ...rest } = d;
    const product = await prisma.product.create({
      data: {
        ...rest,
        tenantId,
        categoryId: categoryId || null,
        publishedAt: d.status === 'ACTIVE' ? new Date() : null,
        images: images?.length ? { create: images.map((i, idx) => ({ url: i.url, alt: i.alt ?? '', isMain: i.isMain ?? idx === 0, position: idx, mediaAssetId: i.mediaAssetId ?? null })) } : undefined,
        videos: videos?.length ? { create: videos.map((v, idx) => ({ url: v.url, provider: v.provider, posterUrl: v.posterUrl ?? null, title: v.title ?? null, caption: v.caption ?? null, position: v.position ?? idx })) } : undefined,
      },
      include: { images: true, videos: true, category: true },
    });
    await audit({ tenantId, userId: user.id, action: 'CREATE', entity: 'Product', entityId: product.id, meta: { sku: d.sku, price: d.price, status: d.status }, ip: clientIp(req) });
    return ok(product, 201);
  } catch (e) { return handleApiError(e); }
}

const patchSchema = createSchema.partial().extend({
  id: z.string().min(1),
  action: z.enum(['publish', 'archive', 'unpublish', 'duplicate']).optional(),
});

async function PATCH_impl(req: NextRequest) {
  try {
    const user = await requirePermission('product.update');
    const tenantId = await resolveStoreTenantId(user, new URL(req.url));
    const parsed = await parseBody(req, patchSchema);
    if ('response' in parsed) return parsed.response;
    const { id, action, images, videos, categoryId, ...fields } = parsed.data;
    const existing = await prisma.product.findFirst({ where: { id, tenantId }, include: { images: true, videos: true } });
    if (!existing) return fail(404, 'NOT_FOUND');

    if (action === 'duplicate') {
      await requirePermission('product.create');
      const copy = await prisma.product.create({
        data: {
          tenantId, sku: `${existing.sku}-C${Date.now().toString(36).slice(-4)}`,
          slug: `${existing.slug}-copy-${Date.now().toString(36)}`,
          nameAr: `${existing.nameAr} (نسخة)`, nameEn: `${existing.nameEn} (copy)`,
          shortDescAr: existing.shortDescAr, shortDescEn: existing.shortDescEn,
          descriptionAr: existing.descriptionAr, descriptionEn: existing.descriptionEn,
          fullDescAr: existing.fullDescAr, fullDescEn: existing.fullDescEn,
          problemAr: existing.problemAr, problemEn: existing.problemEn,
          targetCustomerAr: existing.targetCustomerAr, targetCustomerEn: existing.targetCustomerEn,
          featuresAr: existing.featuresAr, featuresEn: existing.featuresEn, specs: existing.specs,
          requirementsAr: existing.requirementsAr, requirementsEn: existing.requirementsEn,
          price: existing.price, offerPrice: existing.offerPrice, vatRate: existing.vatRate, cost: existing.cost,
          stock: existing.stock, weightKg: existing.weightKg, productType: existing.productType,
          licenseType: existing.licenseType, subscriptionPeriod: existing.subscriptionPeriod,
          warrantyAr: existing.warrantyAr, warrantyEn: existing.warrantyEn,
          supportAr: existing.supportAr, supportEn: existing.supportEn,
          trainingAr: existing.trainingAr, trainingEn: existing.trainingEn,
          deliveryEstimateAr: existing.deliveryEstimateAr, deliveryEstimateEn: existing.deliveryEstimateEn,
          returnTermsAr: existing.returnTermsAr, returnTermsEn: existing.returnTermsEn,
          purchaseTermsAr: existing.purchaseTermsAr, purchaseTermsEn: existing.purchaseTermsEn,
          installationTermsAr: existing.installationTermsAr, installationTermsEn: existing.installationTermsEn,
          deliveryTermsAr: existing.deliveryTermsAr, deliveryTermsEn: existing.deliveryTermsEn,
          renewalTermsAr: existing.renewalTermsAr, renewalTermsEn: existing.renewalTermsEn,
          customerNotesEnabled: existing.customerNotesEnabled, availability: existing.availability,
          quoteOnly: existing.quoteOnly, status: 'DRAFT', featured: false,
          seoTitle: existing.seoTitle, seoDescription: existing.seoDescription,
          categoryId: existing.categoryId,
        },
      });
      if (existing.images.length) await prisma.productImage.createMany({ data: existing.images.map((i) => ({ productId: copy.id, url: i.url, alt: i.alt, position: i.position, isMain: i.isMain, mediaAssetId: i.mediaAssetId })) });
      if (existing.videos.length) await prisma.productVideo.createMany({ data: existing.videos.map((v) => ({ productId: copy.id, url: v.url, provider: v.provider, posterUrl: v.posterUrl, title: v.title, caption: v.caption, position: v.position })) });
      await audit({ tenantId, userId: user.id, action: 'CREATE', entity: 'Product', entityId: copy.id, meta: { duplicatedFrom: existing.id }, ip: clientIp(req) });
      return ok(copy, 201);
    }

    const data: Record<string, unknown> = { ...fields };
    if (categoryId !== undefined) data.categoryId = categoryId || null;
    if (action === 'publish') { data.status = 'ACTIVE'; data.publishedAt = new Date(); }
    if (action === 'unpublish') { data.status = 'DRAFT'; }
    if (action === 'archive') {
      await requirePermission('product.archive');
      data.status = 'ARCHIVED';
    }
    const nextPrice = (data.price as number | undefined) ?? existing.price;
    const nextOffer = data.offerPrice !== undefined ? (data.offerPrice as number | null) : existing.offerPrice;
    if (nextOffer != null && nextOffer >= nextPrice) return fail(422, 'OFFER_PRICE_MUST_BE_LOWER');
    const updated = await prisma.product.update({ where: { id }, data, include: { images: { orderBy: { position: 'asc' } }, videos: { orderBy: { position: 'asc' } }, category: true } });
    await audit({
      tenantId, userId: user.id, action: action ? 'STATUS_CHANGE' : 'UPDATE', entity: 'Product', entityId: id,
      meta: { action: action ?? 'update', oldValue: { price: existing.price, offerPrice: existing.offerPrice, status: existing.status, stock: existing.stock }, newValue: { price: nextPrice, offerPrice: nextOffer, status: (data.status as string) ?? existing.status } },
      ip: clientIp(req),
    });
    return ok(updated);
  } catch (e) { return handleApiError(e); }
}

async function DELETE_impl(req: NextRequest) {
  try {
    const user = await requirePermission('product.archive');
    const tenantId = await resolveStoreTenantId(user, new URL(req.url));
    const id = new URL(req.url).searchParams.get('id') ?? '';
    const existing = await prisma.product.findFirst({
      where: { id, tenantId },
      include: { _count: { select: { orderItems: true, quotationItems: true } } },
    });
    if (!existing) return fail(404, 'NOT_FOUND');
    if (existing._count.orderItems + existing._count.quotationItems > 0) {
      const archived = await prisma.product.update({ where: { id }, data: { status: 'ARCHIVED' } });
      await audit({ tenantId, userId: user.id, action: 'STATUS_CHANGE', entity: 'Product', entityId: id, meta: { archived: true, reason: 'HAS_ORDER_HISTORY' }, ip: clientIp(req) });
      return ok({ archived: true });
    }
    await prisma.product.delete({ where: { id } });
    await audit({ tenantId, userId: user.id, action: 'DELETE', entity: 'Product', entityId: id, meta: { sku: existing.sku }, ip: clientIp(req) });
    return ok({ deleted: true });
  } catch (e) { return handleApiError(e); }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}

export function POST(...args: Parameters<typeof POST_impl>) {
  return withRequestScope(() => POST_impl(...args));
}

export function PATCH(...args: Parameters<typeof PATCH_impl>) {
  return withRequestScope(() => PATCH_impl(...args));
}

export function DELETE(...args: Parameters<typeof DELETE_impl>) {
  return withRequestScope(() => DELETE_impl(...args));
}
