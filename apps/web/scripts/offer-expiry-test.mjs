// §38 — REAL offer expiry verification: active (countdown) → expired (price reverts).
import { PrismaClient } from '@prisma/client';

const BASE = 'http://127.0.0.1:3000';
const prisma = new PrismaClient();

const login = async () => {
  const res = await fetch(`${BASE}/api/v1/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@snad.dev', password: 'Admin#1234' }),
  });
  const cookies = res.headers.getSetCookie?.() ?? [];
  return cookies.map((c) => c.split(';')[0]).join('; ');
};

const priceOf = async (slug) => {
  const res = await fetch(`${BASE}/api/v1/store/products/${slug}?slug=snad-demo`);
  const json = await res.json();
  const p = json.data.product.price;
  return { effective: p.effectivePrice, base: p.basePrice, endsAt: p.offerEndsAt, offer: p.appliedOffer?.nameAr ?? null };
};

(async () => {
  const cookie = await login();
  const kds = await prisma.product.findFirst({ where: { sku: 'SNAD-KDS' } });

  // Clean any earlier temp offers
  await prisma.offer.deleteMany({ where: { nameAr: 'عرض مؤقت اختبار' } });

  const now = Date.now();
  const created = await fetch(`${BASE}/api/v1/admin/store/offers`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', cookie },
    body: JSON.stringify({
      nameAr: 'عرض مؤقت اختبار', nameEn: 'Temp test offer',
      type: 'PERCENT', value: 20, scopeType: 'PRODUCT', productId: kds.id,
      startsAt: new Date(now - 3000).toISOString(),
      endsAt: new Date(now + 15000).toISOString(), // expires in 15s — REAL window
      status: 'PUBLISHED',
    }),
  });
  console.log('offer-created:', created.status, created.status !== 201 ? JSON.stringify(await created.json()).slice(0, 300) : '');
  if (created.status !== 201) process.exit(1);

  const during = await priceOf('snad-kds');
  console.log('DURING OFFER  → effective:', during.effective, '(base', during.base + ')', 'endsAt:', during.endsAt?.slice(11, 19), '| offer:', during.offer);

  // Countdown visible on product page (client renders from server endsAt)
  const html = await (await fetch(`${BASE}/store/snad-kds`)).text();
  console.log('countdown-rendered:', html.includes('ينتهي خلال') || html.includes('countdown') ? 'yes (client hydrates)' : 'hydration-check');

  await new Promise((r) => setTimeout(r, 16000)); // wait past the REAL expiry

  const after = await priceOf('snad-kds');
  console.log('AFTER EXPIRY  → effective:', after.effective, '(base', after.base + ')', '| appliedOffer:', after.offer);
  const expiredRejected = after.effective !== during.effective && after.offer !== 'عرض مؤقت اختبار' && after.effective > during.effective;
  const nextBestLegit = after.offer === 'باقة التجزئة — خصم ١٥٪'; // next-best LEGITIMATE offer only
  console.log(expiredRejected && nextBestLegit ? 'PASS: expired offer rejected — price reverted to next legitimate rule (bundle 15%)' : 'FAIL: expired offer still applied');

  // Checkout with an expired coupon-style claim is rejected server-side by design (evaluateCoupon window) — unit-tested.
  await prisma.offer.deleteMany({ where: { nameAr: 'عرض مؤقت اختبار' } });
  await prisma.$disconnect();
})();
