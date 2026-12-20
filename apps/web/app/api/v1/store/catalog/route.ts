import { NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { ok, fail, handleApiError } from '@/lib/api/http';

// Public storefront catalog — active products of a tenant by public slug only.
export async function GET(req: NextRequest) {
  try {
    const slug = new URL(req.url).searchParams.get('slug') ?? '';
    const q = new URL(req.url).searchParams.get('q')?.trim() ?? '';
    const category = new URL(req.url).searchParams.get('category') ?? '';
    if (!slug) return fail(422, 'SLUG_REQUIRED');

    const tenant = await prisma.tenant.findUnique({ where: { slug } });
    if (!tenant || tenant.status !== 'ACTIVE') return fail(404, 'STORE_NOT_AVAILABLE');
    if (!tenant.storefrontEnabled) return ok({ storeClosed: true, storeNameAr: tenant.storeNameAr, storeNameEn: tenant.storeNameEn });

    const where = {
      tenantId: tenant.id, status: 'ACTIVE',
      ...(q ? { OR: [{ nameAr: { contains: q } }, { nameEn: { contains: q } }, { sku: { contains: q } }] } : {}),
      ...(category ? { categoryId: category } : {}),
    };
    const [products, categories] = await Promise.all([
      prisma.product.findMany({
        where, orderBy: { createdAt: 'asc' },
        select: {
          id: true, sku: true, nameAr: true, nameEn: true, descriptionAr: true, descriptionEn: true,
          price: true, stock: true, category: { select: { id: true, nameAr: true, nameEn: true } },
        },
      }),
      prisma.category.findMany({ where: { tenantId: tenant.id }, select: { id: true, nameAr: true, nameEn: true } }),
    ]);
    return ok({
      store: { nameAr: tenant.storeNameAr, nameEn: tenant.storeNameEn, currency: tenant.currency, taxRate: tenant.taxRate, slug: tenant.slug },
      categories, products,
    });
  } catch (e) {
    return handleApiError(e);
  }
}
