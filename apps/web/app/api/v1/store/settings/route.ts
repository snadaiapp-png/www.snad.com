import { quotesOnly } from '@/lib/commerce/store-mode';
import { NextRequest } from 'next/server';
import { prisma, withRequestScope } from '@/lib/db';
import { storeTenantBySlug } from '@/lib/auth/session';
import { ok, fail, handleApiError } from '@/lib/api/http';
import { listCurrencies, rateProvenance } from '@/lib/commerce/currency-engine';
import { getStoreSettings, getPublishedAppearance } from '@/lib/commerce/appearance';

// Public store settings for the storefront client — honest payment/connector states.
async function GET_impl(req: NextRequest) {
  try {
    const slug = new URL(req.url).searchParams.get('slug') ?? '';
    const tenant = await storeTenantBySlug(slug);
    if (!tenant || tenant.status !== 'ACTIVE') return fail(404, 'STORE_NOT_AVAILABLE');
    const [settings, appearance, currencies, countries] = await Promise.all([
      getStoreSettings(tenant.id),
      getPublishedAppearance(),
      listCurrencies(),
      prisma.taxRate.findMany({ where: { active: true }, select: { country: true, rate: true, nameAr: true, nameEn: true } }),
    ]);
    return ok({
      store: { nameAr: tenant.storeNameAr, nameEn: tenant.storeNameEn, slug: tenant.slug },
      settings: {
        paymentsMode: quotesOnly() ? 'OFF' : settings.paymentsMode,
        customerNotesMax: settings.customerNotesMax,
        defaultCurrency: settings.defaultCurrency,
        whatsappNumber: quotesOnly() ? '' : settings.whatsappNumber,
        rfqEnabled: settings.rfqEnabled,
        termsVersion: settings.termsVersion,
      },
      paymentMethods: quotesOnly() ? [] : (settings.paymentMethods ?? []).map((m) => ({ id: m.id, nameAr: m.nameAr, nameEn: m.nameEn, status: m.status, kind: m.kind, blocker: m.blocker ?? null })),
      currencies: currencies.map((c) => ({ ...c, provenance: rateProvenance(c, 'ar'), provenanceEn: rateProvenance(c, 'en') })),
      taxRates: countries,
      appearance,
      contact: { email: 'snad.ai.app@gmail.com' },
    });
  } catch (e) { return handleApiError(e); }
}

export function GET(...args: Parameters<typeof GET_impl>) {
  return withRequestScope(() => GET_impl(...args));
}
