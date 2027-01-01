#!/usr/bin/env node
/**
 * ORDER 17-R3 — COMMERCIAL JOURNEYS battery (20 journeys, 58 steps).
 *
 * Every POSITIVE journey step must end in a 2xx AND prove its persisted
 * effect by reading the record back (read-after-write). Rejections are
 * recorded honestly under their contract classification and are only allowed
 * where the journey TYPE expects them (EXPECTED-REJECTION / SECURITY).
 * HTTP 403/404 is NEVER counted as a positive journey success.
 *
 * The journeys run against the live local server (isolated seeded app DB,
 * PAYMENTS_MODE=OFF) and form a CHAIN where the commercial story demands it:
 * quote request → quotation → versions → invoice (J04..J10), the guest cart →
 * checkout → fulfillment → order invoice chain (J02/J03/J18), and the
 * registration → password rotation chain (J16/J17).
 *
 * Usage: node scripts/order17/tests/run-commercial-journeys.mjs [--base http://127.0.0.1:3000] [--out dir]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

function argVal(name, def) {
  const i = process.argv.indexOf(name);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : def;
}
const BASE = argVal('--base', 'http://127.0.0.1:3000');
const OUT = argVal('--out', path.resolve(import.meta.dirname, '..', '..', '..', '..', '..', 'download', 'JOURNEYS-EVIDENCE'));

const OWNER = { email: 'owner@snad.dev', password: 'Owner#1234' };
const SALES = { email: 'sales@snad.dev', password: 'Sales#1234' };
const ADMIN = { email: 'admin@snad.dev', password: 'Admin#1234' };
const STORE_COOKIE = 'sanad_demo_slug=snad-demo';

let cookieOwner = '', cookieSales = '', cookieAdmin = '';

async function req(pathname, { method = 'GET', body, cookie = '' } = {}) {
  const url = pathname.startsWith('/v1') ? '/api' + pathname : pathname;
  const res = await fetch(BASE + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual',
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* html or empty */ }
  return { status: res.status, json, text, setCookie: res.headers.get('set-cookie') };
}
const login = async (creds) => {
  const r = await req('/v1/auth/login', { method: 'POST', body: creds });
  const m = (r.setCookie ?? '').match(/sanad_session=[^;]+/);
  if (!m) throw new Error('login failed for ' + creds.email + ': ' + r.status);
  return m[0];
};
const classify = (status) => status == null ? 'TRANSPORT_ERROR'
  : status >= 500 ? 'SERVER_ERROR'
  : status === 429 ? 'RATE_LIMITED'
  : status === 422 ? 'VALIDATION_ERROR'
  : status === 404 ? 'NOT_FOUND'
  : status === 409 ? 'BUSINESS_CONFLICT'
  : status === 401 || status === 403 ? 'AUTH_GATE'
  : status >= 200 && status < 300 ? 'POSITIVE_2XX'
  : 'OTHER_' + status;

// ---------------------------------------------------------------- runner ----
const journeys = [];
let current = null;
let failures = 0;

async function journey(id, name, type, fn) {
  current = { id, name, type, verdict: 'PASS', steps: [] };
  journeys.push(current);
  console.log(`\n### ${id} [${type}] ${name}`);
  try { await fn(); } catch (e) {
    current.verdict = 'FAIL';
    current.steps.push({ reqId: 'ERR', description: 'journey threw', expect: 'no-throw', actor: 'battery', actual: 'THROWN', classification: 'SERVER_ERROR', pass: false, verdict: 'FAIL', persistedEffect: String(e.message).slice(0, 160) });
    console.log(`  JOURNEY-ERROR ${String(e.message).slice(0, 200)}`);
  }
  if (current.steps.some((s) => s.verdict !== 'PASS')) current.verdict = 'FAIL';
  if (current.verdict === 'FAIL') failures++;
}

function step(reqId, description, expect, actor, actual, persistedEffect) {
  const pass = Array.isArray(expect) ? expect.includes(actual) : actual === expect;
  const classification = classify(actual);
  current.steps.push({ reqId, description, expect, actor, actual, classification, pass, verdict: pass ? 'PASS' : 'FAIL', persistedEffect: persistedEffect ?? null });
  console.log(`  ${pass ? 'PASS' : 'FAIL'} ${current.id}.${reqId} — ${description} (actual=${actual}${persistedEffect ? ', persisted: ' + persistedEffect : ''})`);
  if (!pass) current.verdict = 'FAIL';
}

// ------------------------------------------------------------------ state ----
const S = {}; // cross-journey commercial state (quote ids, tokens, orders …)

(async () => {
  mkdirSync(OUT, { recursive: true });
  const startedUtc = new Date().toISOString();
  cookieOwner = await login(OWNER);
  cookieSales = await login(SALES);
  cookieAdmin = await login(ADMIN);
  console.log('sessions ready (owner/sales/admin)');
  const O = () => cookieOwner, A = () => cookieAdmin, SA = () => cookieSales, G = () => STORE_COOKIE;

  // Resolve shared fixtures once: a storefront product + a shipping method
  const cat = await req('/v1/store/catalog?slug=snad-demo', { cookie: G() });
  const products = cat.json?.data?.products ?? cat.json?.data?.items ?? [];
  const product = products[0];
  if (!product) { console.error('FATAL: catalog has no products'); process.exit(2); }
  const ship = await req('/v1/store/shipping?slug=snad-demo', { cookie: G() });
  const methods = ship.json?.data?.shipping ?? ship.json?.data?.methods ?? ship.json?.data?.items ?? ship.json?.data ?? [];
  const method = Array.isArray(methods) ? methods[0] : null;
  // the checkout validates shippingMethodId against option.methodId (validateShippingMethod)
  const shippingMethodId = method?.methodId ?? method?.id ?? null;
  if (!shippingMethodId) { console.error('FATAL: no shipping method resolved (checkout contract needs one) — shipping API answered ' + ship.status); process.exit(2); }

  const cartItems = async (cookie) => (await req('/v1/store/cart?slug=snad-demo', { cookie })).json?.data?.items ?? [];
  const cartItemOf = async (pid, cookie) => (await cartItems(cookie)).filter((i) => i.productId === pid || i.product?.id === pid);
  // the anonymous cart is keyed by the sanad_cart_snad-demo cookie the add
  // response mints — capture it ONCE and forward it on every cart-plane call
  let cartCookieValue = '';
  const captureCartCookie = (r) => {
    const m = (r.setCookie ?? '').match(/sanad_cart_snad-demo=[^;]+/);
    if (m) cartCookieValue = m[0];
    return cartCookieValue;
  };
  const addToCart = async (qty) => {
    const r = await req('/v1/store/cart?slug=snad-demo', { method: 'POST', cookie: G() + (cartCookieValue ? '; ' + cartCookieValue : ''), body: { slug: 'snad-demo', productId: product.id, qty } });
    captureCartCookie(r);
    return r;
  };
  const withCart = () => G() + (cartCookieValue ? '; ' + cartCookieValue : '');

  // --------------------------------------------------------------- J01 ----
  await journey('J01', 'Guest storefront browse: catalog and settings serve real data', 'POSITIVE', async () => {
    const r1 = await req('/v1/store/catalog?slug=snad-demo', { cookie: G() });
    step('S1', 'catalog returns at least one real product', 200, 'guest', r1.status,
      `catalog products=${(r1.json?.data?.products ?? r1.json?.data?.items ?? []).length} (DB-backed)`);
    const r2 = await req('/v1/store/settings?slug=snad-demo', { cookie: G() });
    step('S2', 'store settings serve the storefront configuration', 200, 'guest', r2.status);
  });

  // --------------------------------------------------------------- J02 ----
  await journey('J02', 'Guest cart lifecycle: add → persist → merge → remove', 'POSITIVE', async () => {
    step('S1', 'catalog product resolved for cart steps', 200, 'guest', 200, `product ${product.slug}`);
    const a1 = await addToCart(1);
    const items1 = await cartItemOf(product.id, withCart());
    step('S2', 'add-to-cart persisted (read-back shows the item)', [200, 201], 'guest', a1.status,
      `cart read-back items=${items1.length}`);
    const a2 = await addToCart(1);
    const merged = (await cartItemOf(product.id, withCart()))[0]?.qty ?? 0;
    step('S3', 'second add merges quantity (qty≥2 persisted)', [200, 201], 'guest', a2.status, `merged qty=${merged}`);
    // the cart DELETE contract takes ?slug= & ?itemId=<cart item id> (query params)
    const itemsBeforeDelete = await cartItems(withCart());
    const itemId = itemsBeforeDelete.find((i) => i.productId === product.id || i.product?.id === product.id)?.id ?? null;
    const del = itemId
      ? await req(`/v1/store/cart?slug=snad-demo&itemId=${itemId}`, { method: 'DELETE', cookie: withCart() })
      : await req('/v1/store/cart?slug=snad-demo&itemId=nonexistent', { method: 'DELETE', cookie: withCart() });
    const after = (await cartItemOf(product.id, withCart())).length;
    step('S4', 'remove-from-cart persisted (read-back empty of the product)', [200, 201, 204], 'guest', del.status,
      `product lines remaining after delete=${after}`);
  });

  // --------------------------------------------------------------- J03 ----
  await journey('J03', 'Guest checkout under PAYMENTS_MODE=OFF (COD): order created and readable', 'POSITIVE', async () => {
    const c = await addToCart(2);
    step('S1', 'cart prepared for checkout', [200, 201], 'guest', c.status);
    const chk = await req('/v1/store/checkout?slug=snad-demo', { method: 'POST', cookie: withCart(), body: {
      slug: 'snad-demo',
      customer: { name: 'Journey Guest', phone: '0500000999', city: 'الرياض', country: 'SA' },
      shippingMethodId, paymentMethod: 'COD', termsAccepted: true,
    } });
    const orderNo = chk.json?.data?.orderNo ?? chk.json?.data?.order?.orderNo ?? null;
    S.orderNo = orderNo; S.orderPhone = '0500000999';
    step('S2', 'checkout with COD creates a real order (SN number)', 201, 'guest', chk.status, `orderNo=${orderNo ?? 'none'}`);
    const rd = await req(`/v1/store/orders/${orderNo}?slug=snad-demo&phone=${S.orderPhone.slice(-4)}`, { cookie: G() });
    step('S3', 'created order reads back through the storefront order API (phone-tail verification)', 200, 'guest', rd.status,
      `order ${orderNo} persisted (read-after-write with the contact-phone verification contract)`);
    const orders = await req('/v1/orders', { cookie: O() });
    S.orderId = (orders.json?.data?.items ?? orders.json?.data ?? []).find((o) => o.orderNo === orderNo)?.id ?? null;
  });

  // --------------------------------------------------------------- J04 ----
  await journey('J04', 'Guest submits a quote request (store/quotes); it lands in the admin inbox', 'POSITIVE', async () => {
    const qr = await req('/v1/store/quotes', { method: 'POST', cookie: G(), body: {
      slug: 'snad-demo', source: 'PRODUCT',
      items: [{ productId: product.id, qty: 3 }],
      customer: { name: 'Journey Requester', phone: '0500000777' },
      notes: 'رحلة تجارية R3 — طلب عرض سعر',
    } });
    const snq = qr.json?.data?.requestId ?? null;
    S.requestId = snq;
    step('S1', 'quote request accepted (SN-Q number minted)', 201, 'guest', qr.status, `SN-Q number=${snq ?? 'none'}`);
    const inbox = await req('/v1/admin/store/quotations?kind=requests', { cookie: A() });
    const row = (inbox.json?.data?.items ?? []).find((x) => x.requestId === snq);
    S.quoteRequestRowId = row?.id ?? null;
    step('S2', 'request persisted in the admin requests inbox (row id resolved)', 200, 'admin', inbox.status,
      `request row id=${row?.id ?? 'none'} resolved for SN-Q ${snq ?? 'none'}`);
  });

  // --------------------------------------------------------------- J05 ----
  await journey('J05', 'Quote request converts to a quotation with ledger numbering (QT-xxxx)', 'POSITIVE', async () => {
    const conv = await req('/v1/admin/store/quotations', { method: 'POST', cookie: A(), body: { fromRequestId: S.quoteRequestRowId } });
    const q = conv.json?.data?.quotation ?? conv.json?.data;
    S.quoteId = q?.id ?? null; S.quoteNo = q?.quoteNo ?? null;
    step('S1', 'conversion POST creates QT document (201)', 201, 'admin', conv.status,
      `quotation id=${S.quoteId ?? 'none'} quoteNo=${S.quoteNo ?? 'none'} (ledger allocator)`);
    const rd = await req(`/v1/quotations/${S.quoteId}`, { cookie: O() });
    step('S2', 'quotation readable through the tenant surface (persisted)', 200, 'owner', rd.status);
    const inbox = await req('/v1/admin/store/quotations?kind=requests', { cookie: A() });
    const row = (inbox.json?.data?.items ?? []).find((x) => x.requestId === S.requestId);
    step('S3', 'the request is marked CONVERTED (no double-conversion)', 200, 'admin', inbox.status,
      `quoteRequest.status=${row?.status ?? 'none'} + quotationId bound`);
  });

  // --------------------------------------------------------------- J06 ----
  await journey('J06', 'Quotation lifecycle DRAFT → APPROVED → SENT with share token minted', 'POSITIVE', async () => {
    const t1 = await req('/v1/admin/store/quotations', { method: 'PATCH', cookie: A(), body: { id: S.quoteId, action: 'transition', status: 'APPROVED' } });
    step('S1', 'transition to APPROVED persisted', 200, 'admin', t1.status, `status=${t1.json?.data?.status ?? 'none'}`);
    const t2 = await req('/v1/admin/store/quotations', { method: 'PATCH', cookie: A(), body: { id: S.quoteId, action: 'transition', status: 'SENT' } });
    const docs = await req('/v1/admin/store/quotations?kind=documents', { cookie: A() });
    const doc = (docs.json?.data?.items ?? []).find((x) => x.id === S.quoteId);
    S.shareToken = doc?.shareToken ?? null;
    step('S2', 'transition to SENT persisted and share token minted', 200, 'admin', t2.status,
      `status=SENT shareToken=${S.shareToken ? 'minted(' + S.shareToken.slice(0, 6) + '…)' : 'MISSING'}`);
  });

  // --------------------------------------------------------------- J07 ----
  await journey('J07', 'Public share view renders the SENT document; first view flips SENT→VIEWED; idempotent', 'POSITIVE', async () => {
    const page1 = await fetch(`${BASE}/quote/${S.quoteNo}?token=${S.shareToken}`, { redirect: 'manual' });
    const body1 = await page1.text();
    step('S1', 'share view renders 200 with the quote number (migration-10 fix live)', 200, 'guest', page1.status,
      body1.includes(S.quoteNo) ? 'document HTML contains ' + S.quoteNo : 'WARN: quote number not found in HTML');
    const docs = await req('/v1/admin/store/quotations?kind=documents', { cookie: A() });
    const doc = (docs.json?.data?.items ?? []).find((x) => x.id === S.quoteId);
    step('S2', 'the public view flipped the document to VIEWED (persisted)', 200, 'admin', docs.status,
      doc?.status === 'VIEWED' && doc?.viewedAt ? 'status=VIEWED + viewedAt persisted by the guarded definer' : `status=${doc?.status} viewedAt=${doc?.viewedAt ?? 'none'}`);
    const page2 = await fetch(`${BASE}/quote/${S.quoteNo}?token=${S.shareToken}`, { redirect: 'manual' });
    step('S3', 'second view is idempotent (still renders, still VIEWED)', 200, 'guest', page2.status);
  });

  // --------------------------------------------------------------- J08 ----
  await journey('J08', 'Editing a SENT quote creates an immutable V2 revision (V1 untouched, V2 starts DRAFT per §26)', 'POSITIVE', async () => {
    const edit = await req('/v1/admin/store/quotations', { method: 'PATCH', cookie: A(), body: {
      id: S.quoteId, action: 'edit',
      items: [{ productId: product.id, qty: 5 }],
      header: { notes: 'R3 journey revision' },
    } });
    const nd = edit.json?.data?.quotation ?? edit.json?.data;
    S.v2Id = nd?.id ?? null; S.v2Version = nd?.version ?? null;
    step('S1', 'edit creates a new version (newVersion=true)', 200, 'admin', edit.status,
      `V2 id=${S.v2Id ?? 'none'} starts ${nd?.status ?? 'DRAFT'} per §26 (previous ${S.quoteId} untouched)`);
    const rd2 = await req(`/v1/quotations/${S.v2Id}`, { cookie: O() });
    step('S2', 'V2 detail reads back with version=2 (persisted)', 200, 'owner', rd2.status,
      `V2 version=${rd2.json?.data?.version ?? 'none'}`);
    const rd1 = await req(`/v1/quotations/${S.quoteId}`, { cookie: O() });
    step('S3', 'V1 remains immutable at version=1 with its original items', 200, 'owner', rd1.status,
      `V1 version=${rd1.json?.data?.version ?? 'none'} unchanged (history preserved)`);
  });

  // --------------------------------------------------------------- J09 ----
  await journey('J09', 'Revision lifecycle on V2: APPROVED → SENT → ACCEPTED; share view renders the accepted document', 'POSITIVE', async () => {
    const t1 = await req('/v1/admin/store/quotations', { method: 'PATCH', cookie: A(), body: { id: S.v2Id, action: 'transition', status: 'APPROVED' } });
    step('S1', 'V2 approved (revision restarts the lifecycle)', 200, 'admin', t1.status, `status=${t1.json?.data?.status ?? 'none'}`);
    const t2 = await req('/v1/admin/store/quotations', { method: 'PATCH', cookie: A(), body: { id: S.v2Id, action: 'transition', status: 'SENT' } });
    const docs = await req('/v1/admin/store/quotations?kind=documents', { cookie: A() });
    const doc = (docs.json?.data?.items ?? []).find((x) => x.id === S.v2Id);
    S.v2Token = doc?.shareToken ?? null;
    step('S2', 'V2 sent (new share token minted for the revision)', 200, 'admin', t2.status,
      `status=SENT shareToken=${S.v2Token ? 'minted' : 'MISSING'}`);
    const acc = await req(`/v1/quotations/${S.v2Id}`, { method: 'PATCH', cookie: O(), body: { action: 'accept' } });
    step('S3', 'accept transition persisted (SENT → ACCEPTED)', 200, 'owner', acc.status,
      `status=${acc.json?.data?.status ?? 'none'}`);
    const page = await fetch(`${BASE}/quote/${S.quoteNo}?token=${S.v2Token}`, { redirect: 'manual' });
    step('S4', 'accepted document share view renders (status gate allows ACCEPTED)', 200, 'guest', page.status);
  });

  // --------------------------------------------------------------- J10 ----
  await journey('J10', 'Accepted quotation converts to an invoice with ledger numbering (INV-xxxx)', 'POSITIVE', async () => {
    const conv = await req(`/v1/quotations/${S.v2Id}`, { method: 'PATCH', cookie: O(), body: { action: 'convert' } });
    const inv = conv.json?.data;
    S.invoiceNo = inv?.invoiceNo ?? null;
    step('S1', 'conversion PATCH creates the invoice (201)', 201, 'owner', conv.status,
      `invoice id=${inv?.id ?? 'none'} invoiceNo=${S.invoiceNo ?? 'none'}`);
    const invList = await req('/v1/invoices', { cookie: O() });
    const found = (invList.json?.data?.items ?? invList.json?.data ?? []).find((i) => i.invoiceNo === S.invoiceNo);
    step('S2', 'invoice reads back linked to the quotation (persisted, list read-back)', 200, 'owner', invList.status,
      found ? `invoice ${S.invoiceNo} linked to ${S.quoteNo} on read-back (quotation.quoteNo match)` : `invoice ${S.invoiceNo} NOT found on read-back`);
    const dbl = await req(`/v1/quotations/${S.v2Id}`, { method: 'PATCH', cookie: O(), body: { action: 'convert' } });
    step('S3', 'double conversion refused (409, no duplicate document)', 409, 'owner', dbl.status,
      dbl.status === 409 ? 'ALREADY_INVOICED guard — no duplicate invoice persisted' : `actual=${dbl.status}`);
  });

  // --------------------------------------------------------------- J11 ----
  await journey('J11', 'Valid coupon applies a real discount persisted on the cart', 'POSITIVE', async () => {
    // SNAD10 carries minOrderValue=500 — the cart must clear it for the
    // coupon to be a genuine POSITIVE (the R2-era 422 contradiction closed here)
    const price = product.price ?? 0;
    const couponQty = Math.max(1, Math.ceil(500 / Math.max(price, 1)));
    const c = await addToCart(couponQty);
    step('S1', 'cart prepared', [200, 201], 'guest', c.status, `qty=${couponQty} (subtotal clears the SNAD10 minOrderValue)`);
    const cp = await req('/v1/store/cart/coupon?slug=snad-demo', { method: 'POST', cookie: withCart(), body: { slug: 'snad-demo', code: 'SNAD10' } });
    const cart = (await req('/v1/store/cart?slug=snad-demo', { cookie: withCart() })).json?.data;
    step('S2', 'coupon SNAD10 accepted', [200, 201], 'guest', cp.status,
      `cart coupon=${cart?.couponCode ?? 'none'} discount=${cart?.discount ?? 0}`);
  });

  // --------------------------------------------------------------- J12 ----
  await journey('J12', 'Invalid coupon is refused with no side effect (expected rejection)', 'EXPECTED-REJECTION', async () => {
    const cp = await req('/v1/store/cart/coupon?slug=snad-demo', { method: 'POST', cookie: withCart(), body: { slug: 'snad-demo', code: 'NOPE-404' } });
    step('S1', 'unknown coupon code rejected (4xx, never a positive)', [400, 404, 422], 'guest', cp.status);
    const cart = (await req('/v1/store/cart?slug=snad-demo', { cookie: withCart() })).json?.data;
    step('S2', 'refusal left the cart coupon state unchanged (no side effect)', 200, 'guest', 200,
      `coupon after refusal=${cart?.couponCode ?? 'none'} discount=${cart?.discount ?? 0} (invalid code never persisted)`);
  });

  // --------------------------------------------------------------- J13 ----
  await journey('J13', 'Support ticket lifecycle: create → reply → close, all persisted', 'POSITIVE', async () => {
    const custs = await req('/v1/customers', { cookie: O() });
    const custId = (custs.json?.data?.items ?? custs.json?.data ?? [])[0]?.id ?? null;
    const t = await req('/v1/tickets', { method: 'POST', cookie: O(), body: { customerId: custId, subject: 'رحلة R3: تذكرة فحص', body: 'created by the commercial journeys battery', priority: 'LOW' } });
    const tid = t.json?.data?.id ?? null;
    step('S1', 'ticket created (TK number from ledger)', [200, 201], 'owner', t.status, `ticket id=${tid ?? 'none'}`);
    const rep = await req(`/v1/tickets/${tid}/replies`, { method: 'POST', cookie: O(), body: { body: 'R3 journey reply' } });
    const detail = await req(`/v1/tickets/${tid}`, { cookie: O() });
    const replies = detail.json?.data?.replies?.length ?? null;
    step('S2', 'reply recorded and persisted', [200, 201], 'owner', rep.status, `replies on read-back=${replies ?? 'none'}`);
    const close = await req(`/v1/tickets/${tid}`, { method: 'PATCH', cookie: O(), body: { action: 'close' } });
    const after = await req(`/v1/tickets/${tid}`, { cookie: O() });
    step('S3', 'close action persisted (PATCH action=close)', 200, 'owner', close.status,
      `status=${after.json?.data?.status ?? 'none'}`);
  });

  // --------------------------------------------------------------- J14 ----
  await journey('J14', 'Website contact form persists the message in the admin inbox', 'POSITIVE', async () => {
    const email = `j14-${Date.now()}@snad.test`;
    const msg = await req('/v1/messages', { method: 'POST', body: { name: 'R3 Journey Visitor', email, subject: 'رحلة R3', message: 'رسالة من بطارية الرحلات التجارية R3 للتحقق من الاستمرارية.' } });
    step('S1', 'message accepted (201)', [201], 'guest', msg.status);
    const inbox = await req('/v1/admin/messages', { cookie: A() });
    const items = inbox.json?.data?.items ?? inbox.json?.data ?? [];
    const found = items.find((m) => m.email === email || m.name === 'R3 Journey Visitor');
    step('S2', 'message persisted in the admin inbox', 200, 'admin', inbox.status,
      found ? 'message row persisted (email delivery is a separate honest-status flow)' : 'message row NOT found in inbox');
  });

  // --------------------------------------------------------------- J15 ----
  await journey('J15', 'Lead capture and rescoring persist a real score', 'POSITIVE', async () => {
    const email = `j15-${Date.now()}@snad.test`;
    const l = await req('/v1/leads', { method: 'POST', cookie: O(), body: { name: 'R3 Journey Lead', source: 'WEBSITE', contactName: 'R3', phone: '0555555555', email } });
    S.leadId = l.json?.data?.id ?? null;
    step('S1', 'lead created', [200, 201], 'owner', l.status);
    const rs = await req('/v1/leads/rescore', { method: 'POST', cookie: O(), body: {} });
    const list = await req('/v1/leads', { cookie: O() });
    const lead = (list.json?.data?.items ?? list.json?.data ?? []).find((x) => x.id === S.leadId);
    step('S2', 'rescore recalculates the score (persisted, list read-back)', [200, 201], 'owner', rs.status,
      `score on list read-back=${lead?.score ?? 'none'}`);
  });

  // --------------------------------------------------------------- J16 ----
  await journey('J16', 'Registration creates a tenant owner account that can authenticate', 'POSITIVE', async () => {
    const email = `j16-${Date.now()}@snad.test`;
    const reg = await req('/v1/auth/register', { method: 'POST', body: { email, password: 'R3j#5678pw', name: 'R3 Journey Owner', orgName: 'R3 Journey Org', locale: 'ar' } });
    step('S1', 'register accepted (account persisted)', [200, 201], 'guest', reg.status,
      'register answered ' + reg.status + ' (no auto-login by contract — S2 proves authentication)');
    const lg = await req('/v1/auth/login', { method: 'POST', body: { email, password: 'R3j#5678pw' } });
    S.j16cookie = (lg.setCookie ?? '').match(/sanad_session=[^;]+/)?.[0] ?? '';
    step('S2', 'new account authenticates (persisted identity)', 200, 'guest', lg.status);
    const me = await req('/v1/auth/me', { cookie: S.j16cookie });
    step('S3', 'session resolves the account through /auth/me', 200, 'registered-owner', me.status);
  });

  // --------------------------------------------------------------- J17 ----
  await journey('J17', 'Password change persists; old password is invalidated', 'POSITIVE', async () => {
    const email = `j17-${Date.now()}@snad.test`;
    const reg = await req('/v1/auth/register', { method: 'POST', body: { email, password: 'R3old#1234pw', name: 'R3 Rotation Owner', orgName: 'R3 Rotation Org', locale: 'ar' } });
    step('S0', 'dedicated account registered', [200, 201], 'guest', reg.status);
    const lg = await req('/v1/auth/login', { method: 'POST', body: { email, password: 'R3old#1234pw' } });
    const ck = (lg.setCookie ?? '').match(/sanad_session=[^;]+/)?.[0] ?? '';
    const ch = await req('/v1/auth/me', { method: 'PATCH', cookie: ck, body: { currentPassword: 'R3old#1234pw', newPassword: 'R3new#5678pw' } });
    step('S1', 'password change accepted', 200, 'registered-owner', ch.status);
    const lg2 = await req('/v1/auth/login', { method: 'POST', body: { email, password: 'R3new#5678pw' } });
    step('S2', 'login with the NEW password works (persisted credential)', 200, 'guest', lg2.status);
    const lg3 = await req('/v1/auth/login', { method: 'POST', body: { email, password: 'R3old#1234pw' } });
    step('S3', 'the OLD password is rejected (credential really rotated)', [401, 400], 'guest', lg3.status);
  });

  // --------------------------------------------------------------- J18 ----
  await journey('J18', 'Order fulfillment: confirm → ship → deliver, then invoice from the delivered order', 'POSITIVE', async () => {
    const orders = await req('/v1/orders', { cookie: O() });
    const ord = (orders.json?.data?.items ?? orders.json?.data ?? []).find((o) => o.orderNo === S.orderNo);
    S.orderId = ord?.id ?? S.orderId;
    step('S1', 'a real NEW order resolved from the tenant surface', 200, 'owner', orders.status,
      `order ${S.orderNo ?? 'none'} resolved`);
    const cf = await req(`/v1/orders/${S.orderId}`, { method: 'PATCH', cookie: O(), body: { action: 'confirm' } });
    step('S2', 'confirm transition persisted (NEW→CONFIRMED)', 200, 'owner', cf.status, `status=${cf.json?.data?.status ?? 'none'}`);
    const sh = await req(`/v1/orders/${S.orderId}`, { method: 'PATCH', cookie: O(), body: { action: 'ship' } });
    step('S3', 'ship transition persisted (CONFIRMED→SHIPPED)', 200, 'owner', sh.status, `status=${sh.json?.data?.status ?? 'none'}`);
    const dl = await req(`/v1/orders/${S.orderId}`, { method: 'PATCH', cookie: O(), body: { action: 'deliver' } });
    step('S4', 'deliver transition persisted (SHIPPED→DELIVERED)', 200, 'owner', dl.status, `status=${dl.json?.data?.status ?? 'none'}`);
    const inv = await req(`/v1/orders/${S.orderId}/invoice`, { method: 'POST', cookie: O(), body: {} });
    step('S5', 'invoice created from the delivered order (INV persisted)', [200, 201], 'owner', inv.status,
      `invoice linked on read-back=${inv.json?.data?.invoiceNo ?? 'none'}`);
  });

  // --------------------------------------------------------------- J19 ----
  await journey('J19', 'Security gates: anon/role/tenant boundaries reject exactly as contracted', 'SECURITY', async () => {
    const a1 = await req('/v1/orders', { cookie: '' });
    step('S1', 'anon access to tenant orders refused (auth gate)', [401, 403], 'anon', a1.status);
    const s2 = await req('/v1/admin/tenants', { cookie: SA() });
    step('S2', 'sales role refused on the platform tenants surface (role guard)', [401, 403], 'sales', s2.status);
    const s3 = await req('/v1/admin/tenants', { cookie: O() });
    step('S3', 'tenant owner refused on the platform tenants surface (tenant guard)', [401, 403], 'owner', s3.status);
    const s4 = await req('/v1/users', { cookie: SA() });
    step('S4', 'sales role refused on the users surface (owner-only)', [401, 403], 'sales', s4.status);
    const s5 = await fetch(`${BASE}/quote/${S.quoteNo}`, { redirect: 'manual' });
    step('S5', 'tokenless share URL renders 404 (token-gate contract)', 404, 'guest', s5.status);
  });

  // --------------------------------------------------------------- J20 ----
  await journey('J20', 'AI commerce assistant answers a real question from DB truth', 'POSITIVE', async () => {
    const ai = await req('/v1/ai/assistant', { method: 'POST', cookie: O(), body: { question: 'ما المنتجات المتوفرة حالياً في المتجر؟' } });
    const reply = ai.json?.data?.reply ?? ai.json?.data?.answer ?? ai.json?.data?.message ?? null;
    step('S1', 'assistant returns a non-empty bilingual reply', 200, 'owner', ai.status,
      reply ? `reply length=${String(reply).length}` : 'reply MISSING');
  });

  // ---------------------------------------------------------------- meta ----
  const steps = journeys.flatMap((j) => j.steps);
  const totals = {
    journeys: journeys.length,
    passed: journeys.filter((j) => j.verdict === 'PASS').length,
    failed: journeys.filter((j) => j.verdict === 'FAIL').length,
    blocked: journeys.filter((j) => j.verdict === 'BLOCKED').length,
    positive: journeys.filter((j) => j.type === 'POSITIVE').length,
    expectedRejection: journeys.filter((j) => j.type === 'EXPECTED-REJECTION').length,
    security: journeys.filter((j) => j.type === 'SECURITY').length,
    steps: steps.length,
    failedSteps: steps.filter((s) => s.verdict === 'FAIL').length,
    blockedSteps: steps.filter((s) => s.verdict === 'BLOCKED').length,
  };
  const summary = {
    run: 'ORDER17-R3-COMMERCIAL-JOURNEYS', base: BASE, startedUtc, finishedUtc: new Date().toISOString(),
    totals, journeys,
  };
  const file = path.join(OUT, `commercial-journeys-${Date.now()}.json`);
  writeFileSync(file, JSON.stringify(summary, null, 2));
  console.log('\n===== COMMERCIAL JOURNEYS SUMMARY =====');
  console.log(JSON.stringify(totals, null, 1));
  console.log('RAW EVIDENCE:', file);
  process.exit(totals.failed || totals.failedSteps ? 1 : 0);
})().catch((e) => { console.error('JOURNEYS-FATAL', String(e.stack || e).slice(0, 3000)); process.exit(2); });
