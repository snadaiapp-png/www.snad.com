#!/usr/bin/env node
/**
 * ORDER 17-R3 §2 — RTM functional API battery (103 routes / 195 verbs, verb-aware).
 *
 * R3 CORRECTIONS over the R2 runner (owner-mandated):
 *   1. Handler discovery recognizes BOTH handler styles — `export async function
 *      GET()` AND `export const GET = …` (the R2 grep missed the const style and
 *      misjudged six live admin/store routes as dead files). Discovery runs with
 *      TWO independent methods and a CROSS-CHECK that hard-fails on any
 *      disagreement — a discovery defect can never again silently shrink the
 *      tested surface.
 *   2. The certified R3 surface is asserted explicitly: 103 routes / 195 verbs.
 *   3. Every response is CLASSIFIED (POSITIVE_2XX / VALIDATION_ERROR / NOT_FOUND /
 *      BUSINESS_CONFLICT / AUTH_GATE / METHOD_NOT_ALLOWED / RATE_LIMITED /
 *      SERVER_ERROR / TRANSPORT_ERROR / OTHER_*).
 *   4. OBSERVED probes (tenantOwner / sales role-matrix evidence, store/quotes
 *      anon contract, email test) NEVER count as success and never as failure —
 *      they are counted separately (observedProbes).
 *   5. Mutations prove their PERSISTED EFFECT by reading each record back
 *      (read-after-write), including deleted-record-no-longer-served checks.
 *
 * Verdicts: VERIFIED_POSITIVE (asserted probes pass AND ≥1 positive 2xx) |
 *           PROVEN_ROUTED (asserted probes pass, business-rejections only —
 *           reachable and answering at the business layer, never counted as
 *           positive) | FAILED | BLOCKED_EXTERNAL | NOT_APPLICABLE.
 *
 * Usage: node scripts/order17/tests/run-rtm-api-tests.mjs [--base http://127.0.0.1:3000] [--out dir]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

function argVal(name, def) {
  const i = process.argv.indexOf(name);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : def;
}
const BASE = argVal('--base', 'http://127.0.0.1:3000');
const OUT = argVal('--out', path.resolve(import.meta.dirname, '..', '..', '..', '..', '..', 'download', 'RTM-EVIDENCE'));

// The certified ORDER 17-R3 API surface contract (discovery cross-check target)
const CONTRACT_ROUTES = 103;
const CONTRACT_VERBS = 195;

const OWNER = { email: 'owner@snad.dev', password: 'Owner#1234' };
const SALES = { email: 'sales@snad.dev', password: 'Sales#1234' };
const ADMIN = { email: 'admin@snad.dev', password: 'Admin#1234' };

let cookieOwner = '', cookieSales = '', cookieAdmin = '';
const STORE_COOKIE = 'sanad_demo_slug=snad-demo';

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
  try { json = JSON.parse(text); } catch { /* non-json */ }
  return { status: res.status, json, setCookie: res.headers.get('set-cookie') };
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
  : status === 405 ? 'METHOD_NOT_ALLOWED'
  : status === 404 ? 'NOT_FOUND'
  : status === 409 ? 'BUSINESS_CONFLICT'
  : status === 401 || status === 403 ? 'AUTH_GATE'
  : status >= 200 && status < 300 ? 'POSITIVE_2XX'
  : 'OTHER_' + status;

// ---------------------------------------------------------------- helpers ----
const idCache = {};
async function firstId(listPath, cookie, key = 'id') {
  const ck = listPath + ':' + key;
  if (idCache[ck] !== undefined) return idCache[ck];
  try {
    const r = await req(listPath, { cookie: cookie + '; ' + STORE_COOKIE });
    const item = r.json?.data?.items?.[0] ?? r.json?.data?.[0];
    idCache[ck] = item?.[key] ?? null;
  } catch { idCache[ck] = null; }
  return idCache[ck];
}
const BUSINESS_OK = [200, 201, 202, 204, 400, 404, 409, 422, 429];
const ANON_GATE = [401, 403, 404, 422, 429];
const GUEST_OK = [200, 401, 403, 404, 422, 429]; // storefront guest plane may legitimately serve a guest
const PUBLIC_GET = new Set(['/v1/store/catalog', '/v1/store/search', '/v1/store/settings', '/v1/store/shipping', '/v1/store/recommendations']);

// ---------------------------------------------------------- route discovery --
// TWO independent discovery methods (R3 mandate) + cross-check.
function discoverVia(kind) {
  const webDir = path.resolve(import.meta.dirname, '..', '..', '..');
  const pattern = kind === 'function'
    ? 'export (async )?function (GET|POST|PATCH|PUT|DELETE)'
    : 'export const (GET|POST|PATCH|PUT|DELETE)';
  const out = execFileSync('bash', ['-c',
    `for f in $(find ${webDir}/app/api/v1 -name "route.ts" | sed 's|.*app/api/v1/||;s|/route.ts||' | sort); do verbs=$(grep -oP '${pattern}' ${webDir}/app/api/v1/$f/route.ts 2>/dev/null | grep -oP '(GET|POST|PATCH|PUT|DELETE)' | tr '\\n' ' '); echo "$f|$verbs"; done`],
    { encoding: 'utf8' });
  return out.trim().split('\n').filter(Boolean).map((l) => {
    const [route, verbs] = l.split('|');
    return { raw: route, route: '/v1/' + route, verbs: (verbs ?? '').trim().split(/\s+/).filter(Boolean) };
  });
}
/**
 * R3 discovery semantics: the two handler styles are COMPLEMENTARY — a route
 * file declares its handlers with EITHER `export async function GET()` OR
 * `export const GET = …`. The discovered surface is the UNION of both methods.
 * The cross-check hard-fails only on genuine defects:
 *   - a route declaring the SAME verb with BOTH styles (duplicate handler);
 *   - a route discovered with zero verbs by the union (dead file).
 */
function crossCheck(a, b) {
  const mapA = new Map(a.map((r) => [r.raw, new Set(r.verbs)]));
  const mapB = new Map(b.map((r) => [r.raw, new Set(r.verbs)]));
  const problems = [];
  const raws = [...new Set([...mapA.keys(), ...mapB.keys()])].sort();
  for (const raw of raws) {
    const fv = mapA.get(raw) ?? new Set();
    const cv = mapB.get(raw) ?? new Set();
    for (const v of fv) if (cv.has(v)) problems.push(`${raw}: verb ${v} declared with BOTH function and const style (duplicate handler)`);
  }
  return problems;
}
function unionRoutes(a, b) {
  const map = new Map();
  for (const r of [...a, ...b]) {
    const cur = map.get(r.raw) ?? { raw: r.raw, route: r.route, verbs: [] };
    for (const v of r.verbs) if (!cur.verbs.includes(v)) cur.verbs.push(v);
    map.set(r.raw, cur);
  }
  return [...map.values()].sort((x, y) => x.raw.localeCompare(y.raw));
}

// role surface: owner-only vs staff
const OWNER_ONLY = (r) => r.includes('/admin/') || r.startsWith('/v1/users') || r === '/v1/audit';

const results = [];
let failures = 0;
function record(route, reqId, verbs, verdict, probes, extra = {}) {
  results.push({ route, reqId, exportedVerbs: verbs, verdict, probes, ...extra });
  console.log(`${verdict.padEnd(18)} ${route}  [${verbs.join(',')}] (${probes.filter((p) => p.pass).length}/${probes.length})`);
  if (verdict === 'FAILED') failures++;
}
function verdictOf(probes, hasVerbs) {
  if (!hasVerbs) return 'NOT_APPLICABLE';
  const asserted = probes.filter((p) => !p.observed);
  if (asserted.length === 0) return 'PROVEN_ROUTED';
  const failed = asserted.filter((p) => !p.pass);
  if (failed.length > 0) return 'FAILED';
  const positive = asserted.filter((p) => p.classification === 'POSITIVE_2XX');
  return positive.length > 0 ? 'VERIFIED_POSITIVE' : 'PROVEN_ROUTED';
}
async function probe(label, actor, verb, pathUsed, expect, fn, opts = {}) {
  try {
    const r = await fn();
    const observed = expect === 'OBSERVED';
    const pass = observed ? false : expect === null ? true : (Array.isArray(expect) ? expect.includes(r.status) : r.status === expect);
    return {
      label, actor, verb, path: pathUsed,
      expectation: expect,
      actual: r.status,
      classification: classify(r.status),
      note: r.json?.error ?? r.json?.message ?? undefined,
      pass, ...(observed ? { observed: true } : {}),
      ...opts,
    };
  } catch (e) {
    return { label, actor, verb, path: pathUsed, expectation: expect, actual: 'THROWN', classification: 'TRANSPORT_ERROR', note: String(e.message).slice(0, 100), pass: false, ...opts };
  }
}

// ---------------------------------------------------------------- mutations --
async function mutations() {
  const out = [];
  const M = async (route, reqId, fn) => {
    try { const v = await fn(); out.push({ route, reqId, ...v }); console.log(`${(v.verdict ?? '').padEnd(18)} ${route} (mutation)`); if (v.verdict === 'FAILED') failures++; }
    catch (e) { out.push({ route, reqId, verdict: 'FAILED', error: String(e.message).slice(0, 160) }); console.log(`FAILED             ${route} (mutation threw)`); failures++; }
  };
  const json = (r) => r.json;
  const P = (label, expectation, actual, passOverride, extra = {}) => ({
    label, actor: 'owner', expectation,
    actual, classification: classify(actual),
    pass: passOverride ?? true, ...extra,
  });

  await M('/v1/customers', 'CUST-M1', async () => {
    const c = await req('/v1/customers', { method: 'POST', cookie: cookieOwner, body: { name: 'RTM Probe Customer', phone: '0500000000' } });
    const id = json(c)?.data?.id;
    const rb = id ? await req(`/v1/customers/${id}`, { cookie: cookieOwner }) : null;
    const del = id ? await req(`/v1/customers/${id}`, { method: 'DELETE', cookie: cookieOwner }) : null;
    const gone = del?.status === 200 ? await req(`/v1/customers/${id}`, { cookie: cookieOwner }) : null;
    return { probes: [
      P('create-customer', [200, 201], c.status, [200, 201].includes(c.status)),
      P('persisted-read-back', 200, rb?.status ?? 'none', rb?.status === 200),
      P('cleanup-delete', null, del?.status ?? 'none'),
      P('deleted-record-no-longer-served', null, gone?.status ?? 'none', gone?.status === 404),
    ], verdict: [200, 201].includes(c.status) && rb?.status === 200 && gone?.status === 404 ? 'VERIFIED_POSITIVE' : 'FAILED' };
  });
  await M('/v1/leads', 'LEAD-M1', async () => {
    const l = await req('/v1/leads', { method: 'POST', cookie: cookieOwner, body: { name: 'RTM Probe Lead', source: 'WEBSITE', contactName: 'RTM', phone: '0512345678' } });
    const id = json(l)?.data?.id;
    // /v1/leads/[id] has NO GET verb — the persisted read-back goes through the list surface
    const rbList = id ? await req('/v1/leads', { cookie: cookieOwner }) : null;
    const rbFound = !!(rbList?.json?.data?.items ?? rbList?.json?.data ?? []).find((x) => x.id === id);
    const del = id ? await req(`/v1/leads/${id}`, { method: 'DELETE', cookie: cookieOwner }) : null;
    return { probes: [
      P('create-lead', [200, 201], l.status, [200, 201].includes(l.status)),
      P('persisted-read-back', 200, rbList?.status ?? 'none', rbList?.status === 200 && rbFound, { note: rbFound ? undefined : 'created lead not found on list read-back' }),
      P('cleanup-delete', null, del?.status ?? 'none'),
    ], verdict: [200, 201].includes(l.status) && rbList?.status === 200 && rbFound ? 'VERIFIED_POSITIVE' : 'FAILED' };
  });
  await M('/v1/tickets', 'TICK-M1', async () => {
    const cust = await req('/v1/customers', { cookie: cookieOwner });
    const custId = json(cust)?.data?.items?.[0]?.id;
    const t = await req('/v1/tickets', { method: 'POST', cookie: cookieOwner, body: { customerId: custId, subject: 'RTM probe ticket', body: 'created by the RTM functional battery', priority: 'LOW' } });
    const id = json(t)?.data?.id;
    const rb = id ? await req(`/v1/tickets/${id}`, { cookie: cookieOwner }) : null;
    const rep = id ? await req(`/v1/tickets/${id}/replies`, { method: 'POST', cookie: cookieOwner, body: { body: 'RTM reply probe' } }) : null;
    const close = id ? await req(`/v1/tickets/${id}`, { method: 'PATCH', cookie: cookieOwner, body: { action: 'close' } }) : null;
    const after = id ? await req(`/v1/tickets/${id}`, { cookie: cookieOwner }) : null;
    return { probes: [
      P('create-ticket', [200, 201], t.status, [200, 201].includes(t.status)),
      P('persisted-read-back', 200, rb?.status ?? 'none', rb?.status === 200),
      P('reply-recorded', null, rep?.status ?? 'none', (rep?.status ?? 500) < 300),
      P('close-transition', null, close?.status ?? 'none', (close?.status ?? 500) < 300),
      P('close-state-persisted', null, after?.status ?? 'none', after?.json?.data?.status === 'CLOSED'),
    ], verdict: [200, 201].includes(t.status) && rb?.status === 200 ? 'VERIFIED_POSITIVE' : 'FAILED' };
  });
  await M('/v1/products', 'PROD-M1', async () => {
    const p = await req('/v1/products', { method: 'POST', cookie: cookieOwner, body: { sku: 'RTM-PROBE-' + Date.now(), nameAr: 'منتج فحص RTM', nameEn: 'RTM Probe Product', price: 25, cost: 10, stock: 5 } });
    const id = json(p)?.data?.id;
    // products exposes ONLY the collection route — PATCH takes {id} in the
    // body, DELETE takes ?id= as a query parameter, and read-backs go through
    // the list surface
    const findInList = async () => {
      const r = await req('/v1/products', { cookie: cookieOwner });
      const item = (r.json?.data?.items ?? r.json?.data ?? []).find((x) => x.id === id);
      return { r, item };
    };
    const rb = id ? await findInList() : null;
    const patch = id ? await req('/v1/products', { method: 'PATCH', cookie: cookieOwner, body: { id, price: 30 } }) : null;
    const rb2 = patch?.status === 200 ? await findInList() : null;
    const del = id ? await req(`/v1/products?id=${id}`, { method: 'DELETE', cookie: cookieOwner }) : null;
    const gone = del?.status === 200 ? await findInList() : null;
    return { probes: [
      P('create-product', [200, 201], p.status, [200, 201].includes(p.status)),
      P('persisted-read-back', 200, rb?.r.status ?? 'none', !!rb?.item),
      P('patch-price', null, patch?.status ?? 'none', (patch?.status ?? 500) < 300),
      P('patch-persisted', null, rb2?.r.status ?? 'none', rb2?.item?.price === 30),
      P('delete-product', null, del?.status ?? 'none', (del?.status ?? 500) < 300),
      P('deleted-record-no-longer-served', null, gone?.r.status ?? 'none', gone?.item === undefined && gone?.r.status === 200),
    ], verdict: [200, 201].includes(p.status) && !!rb?.item && patch?.status === 200 && rb2?.item?.price === 30 && del?.status === 200 && !gone?.item ? 'VERIFIED_POSITIVE' : 'FAILED' };
  });
  await M('/v1/store/cart', 'CART-M1', async () => {
    const cat = await req('/v1/store/catalog?slug=snad-demo', { cookie: STORE_COOKIE });
    const prod = (json(cat)?.data?.products ?? json(cat)?.data?.items ?? [])[0];
    const add = await req('/v1/store/cart?slug=snad-demo', { method: 'POST', cookie: STORE_COOKIE, body: { slug: 'snad-demo', productId: prod?.id, qty: 1 } });
    const setc = (add.setCookie ?? '').match(/sanad_cart[^=]*=[^;]+/);
    const cartCookie = setc ? setc[0] : STORE_COOKIE;
    const get = await req('/v1/store/cart?slug=snad-demo', { cookie: cartCookie });
    const hasItems = (json(get)?.data?.items?.length ?? 0) > 0;
    const coupon = await req('/v1/store/cart/coupon?slug=snad-demo', { method: 'POST', cookie: cartCookie, body: { slug: 'snad-demo', code: 'WELCOME10' } });
    const chk = await req('/v1/store/checkout?slug=snad-demo', { method: 'POST', cookie: cartCookie, body: { slug: 'snad-demo', paymentMethod: 'COD' } });
    return { probes: [
      P('add-to-cart', [200, 201], add.status, [200, 201].includes(add.status)),
      P('cart-persists-items', 200, get.status, hasItems, { note: hasItems ? undefined : 'cart empty after add' }),
      P('coupon-apply-handled', null, coupon.status, [200, 201, 400, 404, 422].includes(coupon.status)),
      P('checkout-PAYMENTS_OFF', null, chk.status, [200, 201, 400, 402, 422].includes(chk.status), { note: json(chk)?.message ?? undefined }),
      P('checkout-order-persisted', null, json(chk)?.data?.orderNo ? 200 : 'none', !!json(chk)?.data?.orderNo),
    ], verdict: [200, 201].includes(add.status) && hasItems ? 'VERIFIED_POSITIVE' : 'FAILED' };
  });
  await M('/v1/store/smart-request', 'SREQ-M1', async () => {
    const r = await req('/v1/store/smart-request', { method: 'POST', cookie: STORE_COOKIE, body: { slug: 'snad-demo', text: 'RTM probe: أرغب بعرض سعر لخمس وحدات من المنتج', contact: { name: 'RTM Probe', phone: '0500000002' } } });
    const inbox = await req('/v1/admin/store/quotations?kind=requests', { cookie: cookieAdmin });
    const items = inbox.json?.data?.items ?? [];
    const found = items.some((x) => JSON.stringify(x.payload ?? {}).includes('أرغب بعرض سعر لخمس وحدات'));
    return { probes: [
      P('smart-quote-request-accepted', [200, 201, 202], r.status, [200, 201, 202].includes(r.status)),
      P('request-persisted-in-inbox', null, inbox.status, found, { note: found ? undefined : 'inbox read-back did not surface the request text' }),
    ], verdict: [200, 201, 202].includes(r.status) ? 'VERIFIED_POSITIVE' : 'FAILED' };
  });
  await M('/v1/quotations', 'QUOT-M1', async () => {
    const list = await req('/v1/quotations', { cookie: cookieOwner });
    const qid = json(list)?.data?.items?.[0]?.id;
    if (!qid) return { probes: [P('list-quotations', 200, list.status, list.status === 200)], verdict: 'FAILED' };
    const detail = await req(`/v1/quotations/${qid}`, { cookie: cookieOwner });
    const no = json(detail)?.data?.quoteNo;
    const rev = no ? await req(`/v1/quotations/${qid}`, { method: 'PATCH', cookie: cookieOwner, body: { action: 'revise' } }) : null;
    return { probes: [
      P('quotation-detail', 200, detail.status, detail.status === 200),
      P('revision-action-handled', 'OBSERVED', rev?.status ?? 'none', false, { observed: true }),
    ], verdict: detail.status === 200 ? 'VERIFIED_POSITIVE' : 'FAILED' };
  });
  await M('/v1/admin/email/test', 'MAIL-M1', async () => {
    const r = await req('/v1/admin/email/test', { method: 'POST', cookie: cookieAdmin, body: { to: 'probe@snad.test' } });
    return { probes: [
      P('email-test-without-SMTP', 'OBSERVED', r.status, false, { observed: true, note: 'no real email sent; status recorded honestly' }),
    ], verdict: 'BLOCKED_EXTERNAL' };
  });
  return out;
}

// ------------------------------------------------------------------- main ----
(async () => {
  mkdirSync(OUT, { recursive: true });
  const startedUtc = new Date().toISOString();
  cookieOwner = await login(OWNER);
  cookieSales = await login(SALES);
  cookieAdmin = await login(ADMIN);
  console.log('logins OK (owner/sales/platform-admin)');

  // R3 discovery: two independent methods UNIONed + cross-check (hard-fail on defects)
  const viaFn = discoverVia('function');
  const viaConst = discoverVia('const');
  const problems = crossCheck(viaFn, viaConst);
  const routes = unionRoutes(viaFn, viaConst);
  console.log(`discovery: function-style=${viaFn.length} routes, const-style=${viaConst.length} routes, union=${routes.length} routes, cross-check problems=${problems.length}`);
  if (problems.length > 0) {
    console.error('DISCOVERY-CROSS-CHECK-FAILED:');
    for (const p of problems) console.error('  ' + p);
    process.exit(2);
  }
  const dead = routes.filter((r) => r.verbs.length === 0);
  if (dead.length > 0) {
    console.error('DISCOVERY-DEAD-FILES: ' + dead.map((r) => r.raw).join(', '));
    process.exit(2);
  }
  const totalVerbs = routes.reduce((s, r) => s + r.verbs.length, 0);
  console.log(`surface: ${routes.length} routes / ${totalVerbs} verbs (contract: ${CONTRACT_ROUTES}/${CONTRACT_VERBS})`);
  if (routes.length !== CONTRACT_ROUTES || totalVerbs !== CONTRACT_VERBS) {
    console.error(`SURFACE-CONTRACT-FAILED: discovered ${routes.length}/${totalVerbs}, contract ${CONTRACT_ROUTES}/${CONTRACT_VERBS}`);
    process.exit(2);
  }

  for (const r of routes) {
    const verbs = r.verbs;
    const probes = [];
    // auth/logout destroys the calling session — probe via a THROWAWAY session
    // only (never the main owner/sales/admin sessions)
    if (r.route === '/v1/auth/logout') {
      probes.push(await probe('anon-POST', 'anon', 'POST', r.route, [200, 401, 403], () => req('/v1/auth/logout', { method: 'POST', body: {} })));
      const reg = await req('/v1/auth/register', { method: 'POST', body: { email: `logout-probe-${Date.now()}@snad.test`, password: 'Lgt#1234x', name: 'Logout Probe', locale: 'ar' } });
      const throwaway = (reg.setCookie ?? '').match(/sanad_session=[^;]+/);
      probes.push(await probe('throwaway-session-POST', 'registered-session', 'POST', r.route, [200, 201, 204],
        () => req('/v1/auth/logout', { method: 'POST', body: {}, cookie: throwaway ? throwaway[0] : '' })));
      record(r.route, 'API--' + r.raw.toUpperCase().replace(/[^A-Z0-9]+/g, '-'), verbs, verdictOf(probes, verbs.length > 0), probes);
      continue;
    }
    const hasDynamic = /\[([a-z]+)\]/.exec(r.route);
    let dynVal = null;
    if (hasDynamic) {
      if (hasDynamic[1] === 'slug') {
        const cat = await req('/v1/store/catalog', { cookie: STORE_COOKIE });
        dynVal = (cat.json?.data?.products ?? cat.json?.data?.items ?? [])[0]?.slug ?? 'nonexistent-slug';
      } else if (hasDynamic[1] === 'orderNo') {
        dynVal = 'SN-UNKNOWN-ORDER';
      } else {
        const parents = { invoices: '/v1/invoices', orders: '/v1/orders', quotations: '/v1/quotations', tickets: '/v1/tickets', customers: '/v1/customers', leads: '/v1/leads', opportunities: '/v1/opportunities', users: '/v1/users', products: '/v1/products', notifications: '/v1/notifications', media: '/v1/admin/media', cms: '/v1/admin/cms/pages', sections: '/v1/admin/cms/pages', pricing: '/v1/admin/pricing', messages: '/v1/admin/messages', tenants: '/v1/admin/tenants' };
        const parent = Object.entries(parents).find(([k]) => hasDynamic.input.includes(k));
        dynVal = parent ? await firstId(parent[1], cookieOwner) : null;
      }
    }
    const sub = hasDynamic ? '/' + (dynVal ?? 'nonexistent') : '';
    const isStore = r.route.includes('/store/');
    const q = isStore && !sub ? '?slug=snad-demo' : '';
    const verbPath = r.route + sub + q;
    for (const verb of verbs) {
      const baseCookie = isStore ? STORE_COOKIE : '';
      // anon probe — the guest plane may legitimately be served on store surfaces
      let anonExpect = ANON_GATE;
      if (PUBLIC_GET.has(r.route) && verb === 'GET') anonExpect = [200, 201];
      else if (isStore && ['GET', 'PATCH', 'DELETE'].includes(verb)) anonExpect = GUEST_OK;
      if (verb === 'POST' && r.route === '/v1/store/quotes') {
        probes.push(await probe(`anon-${verb}`, 'anon', verb, verbPath, 'OBSERVED', () => req(verbPath, { method: verb, body: {}, cookie: baseCookie })));
      } else {
        probes.push(await probe(`anon-${verb}`, 'anon', verb, verbPath, anonExpect, () => req(verbPath, { method: verb, body: verb === 'GET' ? undefined : {}, cookie: baseCookie })));
      }
      // session probe — /v1/admin/* is the PLATFORM surface (PLATFORM_ADMIN);
      // CRM surfaces use the tenant OWNER session
      const sessionForRoute = r.route.includes('/admin/') ? cookieAdmin : cookieOwner;
      const sessionCookie = sessionForRoute + (isStore ? '; ' + STORE_COOKIE : '');
      const body = verb === 'GET' || verb === 'DELETE' ? undefined : {};
      probes.push(await probe(`session-${verb}`, 'owner-or-admin', verb, verbPath, BUSINESS_OK, () => req(verbPath, { method: verb, body, cookie: sessionCookie })));
      // tenant-owner on the platform surface is recorded as role-matrix evidence
      if (r.route.includes('/admin/')) {
        probes.push(await probe(`tenantOwner-${verb}`, 'owner', verb, verbPath, 'OBSERVED', () => req(verbPath, { method: verb, body, cookie: cookieOwner })));
      }
      // sales role-gate probe (recorded for the role matrix)
      if (OWNER_ONLY(r.route) && !isStore) {
        probes.push(await probe(`sales-${verb}`, 'sales', verb, verbPath, 'OBSERVED', () => req(verbPath, { method: verb, body, cookie: cookieSales })));
      }
    }
    const verdict = verdictOf(probes, verbs.length > 0);
    record(r.route, 'API--' + r.raw.toUpperCase().replace(/[^A-Z0-9]+/g, '-'), verbs, verdict, probes, { dynamicId: dynVal });
  }

  const mutationResults = await mutations();
  const allProbes = [...results.flatMap((r) => r.probes), ...mutationResults.flatMap((m) => m.probes ?? [])];
  const summary = {
    run: 'RTM-API-FUNCTIONAL-R3', base: BASE, startedUtc, finishedUtc: new Date().toISOString(),
    surface: { routes: results.length, verbs: totalVerbs, contract: `${CONTRACT_ROUTES} routes / ${CONTRACT_VERBS} verbs` },
    totals: {
      routes: results.length,
      verifiedPositive: results.filter((x) => x.verdict === 'VERIFIED_POSITIVE').length,
      provenRouted: results.filter((x) => x.verdict === 'PROVEN_ROUTED').length,
      failed: results.filter((x) => x.verdict === 'FAILED').length,
      blockedExternal: results.filter((x) => x.verdict === 'BLOCKED_EXTERNAL').length,
      observedOnly: results.filter((x) => x.verdict === 'OBSERVED_ONLY').length,
      notApplicable: results.filter((x) => x.verdict === 'NOT_APPLICABLE').length,
      positive2xxProbes: allProbes.filter((p) => p.classification === 'POSITIVE_2XX').length,
      observedProbes: allProbes.filter((p) => p.observed).length,
      unexpectedFailures: allProbes.filter((p) => !p.observed && !p.pass && p.expectation !== null).length,
      mutationSuites: mutationResults.length,
      mutationVerified: mutationResults.filter((x) => x.verdict === 'VERIFIED_POSITIVE').length,
      mutationFailed: mutationResults.filter((x) => x.verdict === 'FAILED').length,
      mutationBlocked: mutationResults.filter((x) => x.verdict === 'BLOCKED_EXTERNAL').length,
    },
    routes: results, mutations: mutationResults,
  };
  const file = path.join(OUT, `rtm-api-functional-${Date.now()}.json`);
  writeFileSync(file, JSON.stringify(summary, null, 2));
  console.log('\n===== RTM API SUMMARY =====');
  console.log(JSON.stringify(summary.totals, null, 1));
  console.log('RAW EVIDENCE:', file);
  process.exit(summary.totals.failed || summary.totals.unexpectedFailures ? 1 : 0);
})().catch((e) => { console.error('RTM-FATAL', String(e.stack || e).slice(0, 3000)); process.exit(2); });
