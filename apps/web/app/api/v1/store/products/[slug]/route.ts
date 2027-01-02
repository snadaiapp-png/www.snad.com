import { quotesOnly } from '@/lib/commerce/store-mode';
import { NextRequest } from 'next/server';
import { prisma, withRequestScope } from '@/lib/db';
import { storeTenantBySlug } from '@/lib/auth/session';
import { ok, fail, handleApiError } from '@/lib/api/http';
import { resolveProductPrice } from '@/lib/commerce/pricing-engine';
import { recommendForProduct } from '@/lib/commerce/recommendations';
import { track, getTrackKey } from '@/lib/commerce/tracking';
import { getStoreSettings } from '@/lib/commerce/appearance';
import { sanitizeRichText } from '@/lib/rich-text';

// Public product detail — price resolved server-side at request time.
// Reviews: verified + published only (§6: never show unverified reviews).
async function GET_impl(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await params;
    const url = new URL(req.url);
    const storeSlug = url.searchParams.get('slug') ?? '';
    const tenant = await storeTenantBySlug(storeSlug);
    if (!tenant || tenant.status !== 'ACTIVE') return fail(404, 'STORE_NOT_AVAILABLE');

    const product = await prisma.product.findUnique({
      where: { slug },
      include: {
        category: { select: { id: true, nameAr: true, nameEn: true } },
        images: { orderBy: { position: 'asc' } },
        videos: { orderBy: { position: 'asc' } },
        trainingOptions: { where: { active: true }, orderBy: { position: 'asc' } },
        reviews: { where: { status: 'PUBLISHED', verified: true }, orderBy: { createdAt: 'desc' }, select: { authorName: true, rating: true, body: true, verified: true, createdAt: true } },
      },
    });
    if (!product || product.status !== 'ACTIVE' || product.tenantId !== tenant.id) return fail(404, 'PRODUCT_NOT_FOUND');
    // Merge GLOBAL training options (productId null) with product-specific ones (§19)
    const globalTraining = await prisma.trainingOption.findMany({ where: { tenantId: tenant.id, active: true, productId: null }, orderBy: { position: 'asc' } });
    const trainingOptions = [...globalTraining, ...product.trainingOptions].sort((a, b) => a.position - b.position);

    const price = await resolveProductPrice(product);
    const related = await recommendForProduct(tenant.id, product.id, 4);
    const settings = await getStoreSettings(tenant.id);

    const sessionKey = await getTrackKey();
    await track(tenant.id, 'product_viewed', { sessionKey, productId: product.id });
    if (price.appliedOffer) {
      await track(tenant.id, 'offer_viewed', { sessionKey, productId: product.id, meta: { offerId: price.appliedOffer.id } });
    }

    return ok({
      product: {
        id: product.id, slug: product.slug, sku: product.sku,
        nameAr: product.nameAr, nameEn: product.nameEn,
        shortDescAr: product.shortDescAr, shortDescEn: product.shortDescEn,
        descriptionAr: product.descriptionAr, descriptionEn: product.descriptionEn,
        fullDescAr: product.fullDescAr ? sanitizeRichText(product.fullDescAr) : null,
        fullDescEn: product.fullDescEn ? sanitizeRichText(product.fullDescEn) : null,
        problemAr: product.problemAr, problemEn: product.problemEn,
        targetCustomerAr: product.targetCustomerAr, targetCustomerEn: product.targetCustomerEn,
        featuresAr: JSON.parse(product.featuresAr || '[]'),
        featuresEn: JSON.parse(product.featuresEn || '[]'),
        specs: JSON.parse(product.specs || '[]'),
        requirementsAr: product.requirementsAr, requirementsEn: product.requirementsEn,
        price, // resolved pricing block (base/effective/savings/offerEndsAt/serverTime)
        currency: product.currency, vatRate: product.vatRate,
        deliveryEstimateAr: product.deliveryEstimateAr, deliveryEstimateEn: product.deliveryEstimateEn,
        stock: product.stock, availability: product.availability,
        productType: product.productType,
        licenseType: product.licenseType, subscriptionPeriod: product.subscriptionPeriod,
        terms: {
          purchaseAr: product.purchaseTermsAr, purchaseEn: product.purchaseTermsEn,
          licenseAr: product.licenseType, renewalAr: product.renewalTermsAr, renewalEn: product.renewalTermsEn,
          warrantyAr: product.warrantyAr, warrantyEn: product.warrantyEn,
          installationAr: product.installationTermsAr, installationEn: product.installationTermsEn,
          deliveryAr: product.deliveryTermsAr, deliveryEn: product.deliveryTermsEn,
          deliveryEstimateAr: product.deliveryEstimateAr, deliveryEstimateEn: product.deliveryEstimateEn,
          refundAr: product.returnTermsAr, refundEn: product.returnTermsEn,
          supportAr: product.supportAr, supportEn: product.supportEn,
          trainingAr: product.trainingAr, trainingEn: product.trainingEn,
          version: settings.termsVersion ?? 1,
        },
        customerNotesEnabled: product.customerNotesEnabled,
        quoteOnly: product.quoteOnly,
        images: product.images.map((i) => ({ url: i.url, alt: i.alt, isMain: i.isMain, position: i.position })),
        videos: product.videos.map((v) => ({ id: v.id, provider: v.provider, url: v.url, posterUrl: v.posterUrl, title: v.title, caption: v.caption, position: v.position })),
        trainingOptions,
        reviews: product.reviews,
        ratingAvg: product.reviews.length ? Math.round((product.reviews.reduce((s, r) => s + r.rating, 0) / product.reviews.length) * 10) / 10 : null,
        seo: { title: product.seoTitle ?? product.nameAr, description: product.seoDescription ?? product.shortDescAr },
      },
      related: related.map((r) => ({ card: r.card, reason: r.reason })),
      paymentsMode: quotesOnly() ? 'OFF' : settings.paymentsMode,
      rfqEnabled: settings.rfqEnabled,
      paymentMethods: quotesOnly() ? [] : (settings.paymentMethods ?? []).map((m) => ({ id: m.id, nameAr: m.nameAr, nameEn: m.nameEn, status: m.status, kind: m.kind })),
    });
  } catch (e) {
    return handleApiError(e);
  }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}
