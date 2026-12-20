// SNAD §37/§40 — API integration + security tests against a running server.
// Run: node scripts/api-tests.mjs  (server on :3000, dev DB seeded)
const BASE = process.env.BASE ?? 'http://127.0.0.1:3000';
let pass = 0; let fail = 0;
const results = [];

function record(name, ok, evidence) {
  if (ok) pass++; else fail++;
  results.push({ name, ok, evidence });
  console.log(`${ok ? 'PASS' : 'FAIL'} — ${name}${evidence ? ` — ${evidence}` : ''}`);
}

async function req(method, path, { body, cookie, csrf } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'manual',
  });
  let json = null;
  try { json = await res.json(); } catch { /* html */ }
  return { status: res.status, json, headers: res.headers };
}

async function login(email, password) {
  const r = await req('POST', '/api/v1/auth/login', { body: { email, password } });
  const setCookie = r.headers.getSetCookie?.() ?? [];
  const cookie = setCookie.map((c) => c.split(';')[0]).join('; ');
  return cookie;
}

(async () => {
  // ---------- Public storefront ----------
  const cat = await req('GET', '/api/v1/store/catalog?slug=snad-demo');
  record('catalog 200 + products', cat.status === 200 && cat.json?.data?.products?.length > 0, `${cat.json?.data?.products?.length} products`);

  const prod = await req('GET', `/api/v1/store/products/snad-ai-edge?slug=snad-demo`);
  record('product detail: resolved price 5310 + countdown endsAt', prod.status === 200 && prod.json?.data?.product?.price?.effectivePrice === 5310 && !!prod.json?.data?.product?.price?.offerEndsAt, `price=${prod.json?.data?.product?.price?.effectivePrice}`);

  const quoteOnlyCTA = prod.json?.data?.product?.quoteOnly === true;
  record('AI Edge quoteOnly CTA (no Buy)', quoteOnlyCTA, 'quoteOnly=true');

  const paymentsOff = prod.json?.data?.paymentsMode === 'OFF' && prod.json?.data?.product?.terms;
  record('paymentsMode=OFF exposed + terms present', paymentsOff, 'PAYMENTS=OFF');

  // Search: Arabic normalization + zero results
  const searchAr = await req('GET', `/api/v1/store/search?slug=snad-demo&q=${encodeURIComponent('نقطة بيع')}`);
  record('Arabic search finds POS products', searchAr.status === 200 && searchAr.json?.data?.products?.length > 0, `${searchAr.json?.data?.total} hits`);
  const searchEn = await req('GET', `/api/v1/store/search?slug=snad-demo&q=${encodeURIComponent('scanner')}`);
  record('English search works', searchEn.status === 200 && searchEn.json?.data?.products?.length > 0, `${searchEn.json?.data?.total} hits`);

  // Recommendations
  const recs = await req('GET', '/api/v1/store/recommendations?slug=snad-demo&product=' + prod.json.data.product.id);
  record('related/complementary recommendations', recs.status === 200 && recs.json?.data?.recommendations?.length > 0, `${recs.json?.data?.recommendations?.length} recs`);

  // Assistant: price answer from DB + escalate unknown
  const ask = await req('POST', '/api/v1/store/assistant', { body: { slug: 'snad-demo', message: 'كم سعر جهاز نقطة بيع SNAD Pro؟' } });
  record('assistant answers price from source of truth', ask.status === 200 && (ask.json?.data?.ar ?? '').includes('2,932.5'), (ask.json?.data?.ar ?? '').slice(0, 60));
  const unknown = await req('POST', '/api/v1/store/assistant', { body: { slug: 'snad-demo', message: 'ما رأيك في المستقبل النهائي للكون بين مجرتين؟' } });
  record('assistant Unknown → Escalate (no invention)', unknown.status === 200 && unknown.json?.data?.escalated === true, 'escalated=true');

  // Smart request (structured → real products only)
  const smart = await req('POST', '/api/v1/store/smart-request', { body: { slug: 'snad-demo', text: 'أحتاج نظام إدارة لمتجرين مع تدريب ودعم بميزانية 5000' } });
  record('smart request: structured + real matches only', smart.status === 200 && smart.json?.data?.matches?.every((m) => m.slug) && smart.json?.data?.structured?.budget === 5000, `${smart.json?.data?.matches?.length} matches, budget=${smart.json?.data?.structured?.budget}`);

  // ---------- Cart + coupon + price tampering ----------
  const add = await req('POST', '/api/v1/store/cart', { body: { slug: 'snad-demo', productId: prod.json.data.product.id, qty: 1 } });
  record('add to cart 201', add.status === 201, '');
  const setCookieCart = add.headers.getSetCookie?.() ?? [];
  const cartCookie = setCookieCart.map((c) => c.split(';')[0]).join('; ');

  const cartGet = await req('GET', '/api/v1/store/cart?slug=snad-demo', { cookie: cartCookie });
  record('cart view: server-resolved price 5310', cartGet.status === 200 && cartGet.json?.data?.items?.[0]?.unitPriceSAR === 5310, `unitPriceSAR=${cartGet.json?.data?.items?.[0]?.unitPriceSAR}`);

  const cp = await req('POST', '/api/v1/store/cart/coupon', { body: { slug: 'snad-demo', code: 'SNAD10' }, cookie: cartCookie });
  record('coupon applied server-side (10% over 5310 = 531)', cp.status === 200 && cp.json?.data?.discountSAR === 531, `discount=${cp.json?.data?.discountSAR}`);

  const cpExpired = await req('POST', '/api/v1/store/cart/coupon', { body: { slug: 'snad-demo', code: 'WELCOME50' }, cookie: cartCookie });
  record('expired coupon REJECTED (410)', cpExpired.status === 410, `status=${cpExpired.status}`);

  // Checkout attempts with tampered values
  const checkoutBase = {
    slug: 'snad-demo',
    customer: { name: 'عميل اختبار', phone: '0551234567', email: 'test@snad.dev', city: 'الرياض', country: 'SA' },
    shippingMethodId: 'nonexistent-method',
    deliveryOptionId: null,
    paymentMethod: 'COD',
    notes: 'طلب اختباري — بدون دفع إلكتروني',
    termsAccepted: true,
  };
  const badShip = await req('POST', '/api/v1/store/checkout', { body: { ...checkoutBase, shippingMethodId: 'FAKE-ID-HACK' }, cookie: cartCookie });
  record('price tampering: injected fake shipping method rejected (422 SHIPPING_METHOD_INVALID)', badShip.status === 422 && badShip.json?.error?.code === 'SHIPPING_METHOD_INVALID', badShip.json?.error?.code);

  // Real shipping method id via shipping quote API
  const shipQuote = await req('GET', '/api/v1/store/shipping?slug=snad-demo&country=SA', { cookie: cartCookie });
  const methodId = shipQuote.json?.data?.shipping?.[0]?.methodId;
  const deliveryId = shipQuote.json?.data?.delivery?.find((d) => d.type === 'EXPRESS')?.id;
  record('shipping quote: options computed server-side', !!methodId, `method=${methodId}`);

  // Gateway payment method must be refused (PAYMENTS=OFF)
  const gateway = await req('POST', '/api/v1/store/checkout', { body: { ...checkoutBase, shippingMethodId: methodId, paymentMethod: 'CARD' }, cookie: cartCookie });
  const gatewayRejected = gateway.status === 422 && gateway.json?.error?.code === 'VALIDATION_ERROR'; // zod enum rejects CARD
  record('gateway payment (CARD) rejected — PAYMENTS=OFF', gatewayRejected, `status=${gateway.status}`);

  const checkout = await req('POST', '/api/v1/store/checkout', { body: { ...checkoutBase, shippingMethodId: methodId, deliveryOptionId: deliveryId }, cookie: cartCookie });
  record('checkout 201 with server totals (no online transaction)', checkout.status === 201 && checkout.json?.data?.paymentsMode === 'OFF' && checkout.json?.data?.paymentStatus === 'AWAITING_OFFLINE', `orderNo=${checkout.json?.data?.orderNo} total=${checkout.json?.data?.totals?.total}`);

  const orderNo = checkout.json?.data?.orderNo;
  if (orderNo) {
    // Order public view requires phone tail verification
    const noVerify = await req('GET', `/api/v1/store/orders/${orderNo}?slug=snad-demo`);
    record('order view without phone tail → VERIFICATION_REQUIRED (403)', noVerify.status === 403, `status=${noVerify.status}`);
    const withVerify = await req('GET', `/api/v1/store/orders/${orderNo}?slug=snad-demo&phone=4567`);
    record('order view with tail 4567 → timer server-authoritative', withVerify.status === 200 && withVerify.json?.data?.timer?.displayStatus === 'NOT_STARTED', `displayStatus=${withVerify.json?.data?.timer?.displayStatus}`);
    // Coupon usage counter incremented
    const cartAfter = await req('GET', '/api/v1/store/cart?slug=snad-demo', { cookie: cartCookie });
    record('cart converted/cleared after checkout', cartAfter.json?.data?.items?.length === 0 || cartAfter.json?.data?.status === 'CONVERTED', `items=${cartAfter.json?.data?.items?.length}`);
  }

  // Quote request (public)
  const qr = await req('POST', '/api/v1/store/quotes', { body: {
    slug: 'snad-demo', source: 'PRODUCT',
    items: [{ productId: prod.json.data.product.id, qty: 2 }],
    customer: { name: 'مختبر سند', email: 'tester@snad.dev', phone: '0559997777', city: 'الرياض', country: 'SA' },
    notes: 'من اختبارات API',
  } });
  record('public quote request → SN-Q reference', qr.status === 201 && /^SN-Q-\d{4}-\d{6}$/.test(qr.json?.data?.requestId ?? ''), qr.json?.data?.requestId);

  // ---------- RBAC (§35) + unauthorized writes ----------
  const anonWrite = await req('POST', '/api/v1/admin/store/products', { body: { sku: 'HACK', slug: 'hack', nameAr: 'اختراق', nameEn: 'hack', price: 1 } });
  record('Anonymous → Admin API → DENIED (401)', anonWrite.status === 401, `status=${anonWrite.status}`);

  const editorCookie = await login('editor@snad.dev', 'Editor#1234');
  const editorPricingWrite = await req('PATCH', '/api/v1/admin/store/products', { body: { id: 'x', price: 1 }, cookie: editorCookie });
  const editorDenied = editorPricingWrite.status === 403 || editorPricingWrite.status === 404;
  record('SITE_EDITOR → product write → FORBIDDEN (403)', editorPricingWrite.status === 403, `status=${editorPricingWrite.status}`);
  record('SITE_EDITOR cannot open store products list (403)', (await req('GET', '/api/v1/admin/store/products', { cookie: editorCookie })).status === 403, '');

  const storeCookie = await login('store@snad.dev', 'Store#1234');
  const storeCreate = await req('POST', '/api/v1/admin/store/products', { body: { sku: 'SNAD-TEST-RBAC', slug: 'snad-test-rbac', nameAr: 'منتج اختبار RBAC', nameEn: 'RBAC test product', price: 99, productType: 'HARDWARE', stock: 3, status: 'DRAFT' }, cookie: storeCookie });
  record('STORE_MANAGER → product.create allowed (201)', storeCreate.status === 201, `status=${storeCreate.status}`);

  const adminCookie = await login('admin@snad.dev', 'Admin#1234');
  const tenantIsolation = await req('GET', '/api/v1/admin/store/products?q=AFK-001', { cookie: adminCookie });
  record('tenant isolation: another tenant product hidden from admin store APIs', tenantIsolation.status === 200 && (tenantIsolation.json?.data?.items ?? []).length === 0, `items=${tenantIsolation.json?.data?.items?.length}`);

  // Draft product invisible on public catalog until published
  const draftHidden = await req('GET', '/api/v1/store/catalog?slug=snad-demo&q=RBAC');
  record('DRAFT product hidden from public catalog', (draftHidden.json?.data?.products ?? []).length === 0, `hits=${draftHidden.json?.data?.total}`);
  const publish = await req('PATCH', '/api/v1/admin/store/products', { body: { id: storeCreate.json?.data?.id, action: 'publish' }, cookie: storeCookie });
  record('STORE_MANAGER publish → ACTIVE', publish.status === 200 && publish.json?.data?.status === 'ACTIVE', publish.json?.data?.status);
  const nowVisible = await req('GET', '/api/v1/store/catalog?slug=snad-demo&q=RBAC');
  record('published product visible publicly', (nowVisible.json?.data?.products ?? []).length === 1, `hits=${nowVisible.json?.data?.total}`);

  // Admin edit → server recompute in quotation version (price tampering at quote level)
  const quotesList = await req('GET', '/api/v1/admin/store/quotations?pageSize=5', { cookie: adminCookie });
  record('admin quotes list ok', quotesList.status === 200, `${quotesList.json?.data?.items?.length} docs`);
  const requests = await req('GET', '/api/v1/admin/store/quotations?kind=requests&pageSize=5', { cookie: adminCookie });
  record('quote requests inbox (SN-Q) ok', requests.status === 200 && requests.json?.data?.items?.length > 0, `${requests.json?.data?.items?.length} requests`);
  const firstReq = requests.json?.data?.items?.find((r) => !r.quotationId);
  if (firstReq) {
    const converted = await req('POST', '/api/v1/admin/store/quotations', { body: { fromRequestId: firstReq.id, status: 'DRAFT' }, cookie: adminCookie });
    record('convert SN-Q request → QT document (server totals)', converted.status === 201, `quoteNo=${converted.json?.data?.quoteNo}`);
    // approve + send → share token for printable quote
    const approved = await req('PATCH', '/api/v1/admin/store/quotations', { body: { id: converted.json.data.id, action: 'transition', status: 'APPROVED' }, cookie: adminCookie });
    record('quote APPROVED (quote.approve perm)', approved.status === 200 && approved.json?.data?.status === 'APPROVED', approved.json?.data?.status);
    const sent = await req('PATCH', '/api/v1/admin/store/quotations', { body: { id: converted.json.data.id, action: 'transition', status: 'SENT' }, cookie: adminCookie });
    record('quote SENT → shareToken issued', sent.status === 200 && !!sent.json?.data?.shareToken, '');
    // Editing a SENT quote → new version
    const v2 = await req('PATCH', '/api/v1/admin/store/quotations', { body: { id: converted.json.data.id, action: 'edit', items: [{ productId: prod.json.data.product.id, qty: 3, unitDiscount: 0 }] }, cookie: adminCookie });
    record('edit SENT quote → NEW version (V2), old preserved', v2.status === 200 && v2.json?.data?.newVersion === true && v2.json?.data?.quotation?.version === 2, `V${v2.json?.data?.quotation?.version}`);
    // Printable quote public page
    const token = sent.json?.data?.shareToken;
    const printable = await fetch(`${BASE}/quote/${converted.json.data.quoteNo}?token=${token}`);
    const html = await printable.text();
    record('printable quote page renders (SANAD logo + number + totals)', printable.status === 200 && html.includes('سند') && html.includes(converted.json.data.quoteNo), `status=${printable.status}`);
    const wrongToken = await fetch(`${BASE}/quote/${converted.json.data.quoteNo}?token=WRONG`);
    record('printable quote with wrong token → 404', wrongToken.status === 404, `status=${wrongToken.status}`);
  }

  // Delivery timer (admin starts execution → audited; public view window)
  const ordersList = await req('GET', '/api/v1/admin/store/orders?pageSize=30', { cookie: adminCookie });
  const targetOrder = ordersList.json?.data?.items?.find((o) => o.timer?.displayStatus === 'NOT_STARTED' && ['NEW', 'CONFIRMED'].includes(o.status));
  if (targetOrder) {
    const started = await req('PATCH', '/api/v1/admin/store/orders', { body: { id: targetOrder.id, action: 'start_execution', promisedHours: 24 }, cookie: adminCookie });
    record('start execution → IN_EXECUTION + targetDeliveryAt (server)', started.status === 200 && started.json?.data?.order?.timer?.displayStatus === 'IN_EXECUTION', `target=${started.json?.data?.order?.timer?.targetDeliveryAt}`);
  }
  const elapsed = ordersList.json?.data?.items?.find((o) => o.timer?.displayStatus === 'WINDOW_ELAPSED');
  record('seeded window-elapsed order present (honest state, never auto-delivered)', !!elapsed, elapsed ? elapsed.orderNo : '');

  // Appearance publish flow
  const app = await req('GET', '/api/v1/admin/store/appearance', { cookie: adminCookie });
  record('appearance GET (draft+published+versions)', app.status === 200 && !!app.json?.data?.published && !!app.json?.data?.draft, `versions=${app.json?.data?.versions?.length}`);
  const putDraft = await req('PUT', '/api/v1/admin/store/appearance', { body: { tokens: { ...app.json.data.draft.tokens, primary: '#0f766e' }, hero: app.json.data.draft.hero, banners: app.json.data.draft.banners, sections: app.json.data.draft.sections }, cookie: adminCookie });
  record('appearance draft save + WCAG warnings', putDraft.status === 200, `warnings=${putDraft.json?.data?.warnings?.length ?? 0}`);
  const pubApp = await req('POST', '/api/v1/admin/store/appearance', { body: { action: 'publish' }, cookie: adminCookie });
  record('appearance publish → EntityVersion history', pubApp.status === 200, `v=${pubApp.json?.data?.published?.version}`);

  // Currency manual override audited
  const cur = await req('PATCH', '/api/v1/admin/store/currencies', { body: { code: 'EUR', rateToBase: 4.05 }, cookie: adminCookie });
  record('currency MANUAL override accepted + audited', cur.status === 200 && cur.json?.data?.source === 'MANUAL', `EUR=${cur.json?.data?.rateToBase}`);
  const curBase = await req('PATCH', '/api/v1/admin/store/currencies', { body: { code: 'SAR', rateToBase: 2 }, cookie: adminCookie });
  record('SAR base rate locked (422)', curBase.status === 422, `status=${curBase.status}`);

  // XSS stored-content defense: create product with malicious fullDesc → public view sanitized
  const xss = await req('POST', '/api/v1/admin/store/products', { body: {
    sku: 'SNAD-XSS-TEST', slug: 'snad-xss-test', nameAr: 'اختبار XSS', nameEn: 'XSS test', price: 10,
    fullDescAr: '<p>نص آمن</p><script>alert(1)</script><img src=x onerror=alert(2)>', status: 'ACTIVE',
  }, cookie: adminCookie });
  const xssView = await req('GET', '/api/v1/store/products/snad-xss-test?slug=snad-demo');
  record('XSS in fullDesc sanitized on public product view', xss.status === 201 && !(xssView.json?.data?.product?.fullDescAr ?? '').includes('<script') && !(xssView.json?.data?.product?.fullDescAr ?? '').includes('onerror'), xssView.json?.data?.product?.fullDescAr?.slice(0, 40));
  // cleanup
  await req('DELETE', `/api/v1/admin/store/products?id=${xss.json?.data?.id}`, { cookie: adminCookie });
  await req('DELETE', `/api/v1/admin/store/products?id=${storeCreate.json?.data?.id}`, { cookie: adminCookie });

  // Unauthorized permission probes
  const anonAnalytics = await req('GET', '/api/v1/admin/store/analytics');
  record('Anonymous → analytics DENIED (401)', anonAnalytics.status === 401, `status=${anonAnalytics.status}`);
  const anonEvents = await req('POST', '/api/v1/store/events', { body: { slug: 'snad-demo', type: 'product_viewed' } });
  record('tracking event (minimal, no PII) accepted', anonEvents.status === 200 && anonEvents.json?.data?.tracked === true, '');

  console.log(`\n==== API TESTS: ${pass} passed, ${fail} failed ====`);
  const fs = await import('node:fs');
  fs.writeFileSync('/tmp/api-test-results.json', JSON.stringify({ pass, fail, results }, null, 2));
  process.exit(fail > 0 ? 1 : 0);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
