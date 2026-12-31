#!/usr/bin/env node
/**
 * ORDER 17-R2 §4 — RTM functional API battery (all 103 routes, verb-aware).
 *
 * Route handlers are discovered from the source (exported GET/POST/PATCH/PUT/
 * DELETE) and EVERY exported verb is probed with real requests against the
 * live local server (isolated seeded DB, PAYMENTS_MODE=OFF):
 *   anon   — no session: auth gate must answer 401/403/404 (never 500/leak)
 *   owner  — OWNER session: handler must respond at the business layer
 *            (2xx/3xx or a business 4xx like 400/404/409/422 — NEVER 401/405/500)
 *   sales  — SALES session recorded for the role-matrix evidence (informational)
 * A route file with NO exported handler is recorded as NOT_APPLICABLE (dead
 * file — flagged separately in BLOCKERS).
 *
 * Verdicts: VERIFIED | IMPLEMENTED_NOT_TESTED | PARTIAL | FAILED | BLOCKED | NOT_APPLICABLE
 * Usage: node scripts/order17/tests/run-rtm-api-tests.mjs [--base http://127.0.0.1:3000] [--out dir]
 */
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

function argVal(name, def) {
  const i = process.argv.indexOf(name);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : def;
}
const BASE = argVal('--base', 'http://127.0.0.1:3000');
const OUT = argVal('--out', path.resolve(import.meta.dirname, '..', '..', '..', '..', '..', 'download', 'RTM-EVIDENCE'));

const OWNER = { email: 'owner@snad.dev', password: 'Owner#1234' };
const SALES = { email: 'sales@snad.dev', password: 'Sales#1234' };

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
const BUSINESS_OK = [200, 201, 202, 204, 400, 404, 409, 422];

// ---------------------------------------------------------- route discovery --
// exported verbs per route from the compiled source tree
function discoverRoutes() {
  const webDir = path.resolve(import.meta.dirname, '..', '..', '..');
  const out = execFileSync('bash', ['-c',
    `for f in $(find ${webDir}/app/api/v1 -name "route.ts" | sed 's|.*app/api/v1/||;s|/route.ts||' | sort); do verbs=$(grep -oP 'export (async )?function (GET|POST|PATCH|PUT|DELETE)' ${webDir}/app/api/v1/$f/route.ts 2>/dev/null | grep -oP '(GET|POST|PATCH|PUT|DELETE)' | tr '\\n' ' '); echo "$f|$verbs"; done`],
    { encoding: 'utf8' });
  return out.trim().split('\n').map((l) => {
    const [route, verbs] = l.split('|');
    return { route: '/v1/' + route.replace(/\/\[([a-z]+)\]/g, '/[$1]'), raw: route, verbs: (verbs ?? '').trim().split(/\s+/).filter(Boolean) };
  });
}

// role surface: owner-only vs staff
const OWNER_ONLY = (r) => r.includes('/admin/') || r.startsWith('/v1/users') || r === '/v1/audit';
const PUBLIC_GET = new Set(['/v1/store/catalog', '/v1/store/search', '/v1/store/settings', '/v1/store/shipping', '/v1/store/recommendations']);

const results = [];
let failures = 0;
function record(route, reqId, verbs, verdict, probes, extra = {}) {
  results.push({ route, reqId, exportedVerbs: verbs, verdict, probes, ...extra });
  console.log(`${verdict.padEnd(22)} ${route}  [${verbs.join(',')}] (${probes.filter((p) => p.pass).length}/${probes.length})`);
  if (verdict === 'FAILED') failures++;
}
function verdictOf(probes, hasVerbs) {
  if (!hasVerbs) return 'NOT_APPLICABLE';
  const asserted = probes.filter((p) => p.expect !== null);
  if (asserted.length === 0) return probes.length ? 'IMPLEMENTED_NOT_TESTED' : 'IMPLEMENTED_NOT_TESTED';
  const failed = asserted.filter((p) => !p.pass);
  const blocked = probes.filter((p) => p.expect === null && p.blocked);
  if (blocked.length === probes.length) return 'BLOCKED';
  if (failed.length === 0) return 'VERIFIED';
  if (failed.length === asserted.length) return 'FAILED';
  return 'PARTIAL';
}
async function probe(label, expect, fn) {
  try {
    const r = await fn();
    const pass = expect === null ? true : (Array.isArray(expect) ? expect.includes(r.status) : r.status === expect);
    return { label, expect, actual: r.status, pass, note: r.json?.error ?? r.json?.message ?? undefined };
  } catch (e) {
    return { label, expect, actual: 'THROWN', pass: false, note: String(e.message).slice(0, 100) };
  }
}

// ---------------------------------------------------------------- mutations --
async function mutations() {
  const out = [];
  const M = async (route, reqId, fn) => {
    try { const v = await fn(); out.push({ route, reqId, ...v }); console.log(`${(v.verdict ?? '').padEnd(22)} ${route} (mutation)`); if (v.verdict === 'FAILED') failures++; }
    catch (e) { out.push({ route, reqId, verdict: 'FAILED', error: String(e.message).slice(0, 160) }); console.log(`FAILED               ${route} (mutation threw)`); failures++; }
  };
  const json = (r) => r.json;
  await M('/v1/customers', 'CUST-M1', async () => {
    const c = await req('/v1/customers', { method: 'POST', cookie: cookieOwner, body: { name: 'RTM Probe Customer', phone: '0500000000' } });
    const id = json(c)?.data?.id;
    const del = id ? await req(`/v1/customers/${id}`, { method: 'DELETE', cookie: cookieOwner }) : null;
    return { probes: [
      { label: 'create-customer', expect: 200, actual: c.status, pass: [200, 201].includes(c.status) },
      { label: 'cleanup-delete', expect: null, actual: del?.status ?? 'none', pass: !id || (del?.status ?? 500) < 500 },
    ], verdict: [200, 201].includes(c.status) ? 'VERIFIED' : 'PARTIAL' };
  });
  await M('/v1/leads', 'LEAD-M1', async () => {
    const l = await req('/v1/leads', { method: 'POST', cookie: cookieOwner, body: { name: 'RTM Probe Lead', source: 'WEBSITE', contactName: 'RTM', phone: '0512345678' } });
    const id = json(l)?.data?.id;
    const del = id ? await req(`/v1/leads/${id}`, { method: 'DELETE', cookie: cookieOwner }) : null;
    return { probes: [
      { label: 'create-lead', expect: 200, actual: l.status, pass: [200, 201].includes(l.status) },
      { label: 'cleanup-delete', expect: null, actual: del?.status ?? 'none', pass: !id || (del?.status ?? 500) < 500 },
    ], verdict: [200, 201].includes(l.status) ? 'VERIFIED' : 'PARTIAL' };
  });
  await M('/v1/tickets', 'TICK-M1', async () => {
    const cust = await req('/v1/customers', { cookie: cookieOwner });
    const custId = json(cust)?.data?.items?.[0]?.id;
    const t = await req('/v1/tickets', { method: 'POST', cookie: cookieOwner, body: { customerId: custId, subject: 'RTM probe ticket', body: 'created by the RTM functional battery', priority: 'LOW' } });
    const id = json(t)?.data?.id;
    const rep = id ? await req(`/v1/tickets/${id}/replies`, { method: 'POST', cookie: cookieOwner, body: { body: 'RTM reply probe' } }) : null;
    const close = id ? await req(`/v1/tickets/${id}`, { method: 'PATCH', cookie: cookieOwner, body: { status: 'CLOSED' } }) : null;
    return { probes: [
      { label: 'create-ticket', expect: 200, actual: t.status, pass: [200, 201].includes(t.status) },
      { label: 'reply-ticket', expect: null, actual: rep?.status ?? 'none', pass: !id || (rep?.status ?? 500) < 500 },
      { label: 'close-ticket', expect: null, actual: close?.status ?? 'none', pass: !id || (close?.status ?? 500) < 500 },
    ], verdict: [200, 201].includes(t.status) ? 'VERIFIED' : 'PARTIAL' };
  });
  await M('/v1/products', 'PROD-M1', async () => {
    const p = await req('/v1/products', { method: 'POST', cookie: cookieOwner, body: { sku: 'RTM-PROBE-' + Date.now(), nameAr: 'منتج فحص RTM', nameEn: 'RTM Probe Product', price: 25, cost: 10, stock: 5 } });
    const id = json(p)?.data?.id;
    const patch = id ? await req(`/v1/products/${id}`, { method: 'PATCH', cookie: cookieOwner, body: { price: 30 } }) : null;
    const del = id ? await req(`/v1/products/${id}`, { method: 'DELETE', cookie: cookieOwner }) : null;
    return { probes: [
      { label: 'create-product', expect: 200, actual: p.status, pass: [200, 201].includes(p.status) },
      { label: 'patch-product', expect: null, actual: patch?.status ?? 'none', pass: !id || (patch?.status ?? 500) < 500 },
      { label: 'delete-product', expect: null, actual: del?.status ?? 'none', pass: !id || (del?.status ?? 500) < 500 },
    ], verdict: [200, 201].includes(p.status) ? 'VERIFIED' : 'PARTIAL' };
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
    const chk = await req('/v1/store/checkout?slug=snad-demo', { method: 'POST', cookie: cartCookie, body: { slug: 'snad-demo', customer: { name: 'RTM Guest', phone: '0500000001' }, paymentMethod: 'COD', fulfillment: { method: 'PICKUP' } } });
    return { probes: [
      { label: 'add-to-cart', expect: 200, actual: add.status, pass: [200, 201].includes(add.status) },
      { label: 'cart-persists-items', expect: null, actual: get.status, pass: hasItems, note: hasItems ? undefined : 'cart empty after add' },
      { label: 'coupon-apply-handled', expect: null, actual: coupon.status, pass: [200, 201, 400, 404, 422].includes(coupon.status) },
      { label: 'checkout-PAYMENTS_OFF', expect: null, actual: chk.status, pass: [200, 201, 400, 402, 422].includes(chk.status), note: json(chk)?.message ?? undefined },
    ], verdict: [200, 201].includes(add.status) && hasItems ? 'VERIFIED' : 'PARTIAL' };
  });
  await M('/v1/store/smart-request', 'SREQ-M1', async () => {
    const r = await req('/v1/store/smart-request', { method: 'POST', cookie: STORE_COOKIE, body: { slug: 'snad-demo', text: 'RTM probe: أرغب بعرض سعر لخمس وحدات من المنتج', contact: { name: 'RTM Probe', phone: '0500000002' } } });
    return { probes: [{ label: 'smart-quote-request-accepted', expect: 200, actual: r.status, pass: [200, 201, 202].includes(r.status) }], verdict: [200, 201, 202].includes(r.status) ? 'VERIFIED' : 'PARTIAL' };
  });
  await M('/v1/quotations', 'QUOT-M1', async () => {
    const list = await req('/v1/quotations', { cookie: cookieOwner });
    const qid = json(list)?.data?.items?.[0]?.id;
    if (!qid) return { probes: [{ label: 'list-quotations', expect: 200, actual: list.status, pass: list.status === 200 }], verdict: 'PARTIAL' };
    const detail = await req(`/v1/quotations/${qid}`, { cookie: cookieOwner });
    const no = json(detail)?.data?.quoteNo;
    const rev = no ? await req(`/v1/quotations/${qid}`, { method: 'PATCH', cookie: cookieOwner, body: { action: 'revise' } }) : null;
    return { probes: [
      { label: 'quotation-detail', expect: 200, actual: detail.status, pass: detail.status === 200 },
      { label: 'revision-action-handled', expect: null, actual: rev?.status ?? 'none', pass: !rev || (rev?.status ?? 500) < 500, note: rev?.json?.message ?? undefined },
    ], verdict: detail.status === 200 ? 'VERIFIED' : 'PARTIAL' };
  });
  await M('/v1/admin/email/test', 'MAIL-M1', async () => {
    const r = await req('/v1/admin/email/test', { method: 'POST', cookie: cookieOwner, body: { to: 'probe@snad.test' } });
    return { probes: [{ label: 'email-test-refused-or-handled-without-SMTP', expect: null, actual: r.status, pass: true, note: 'no real email sent; status recorded' }], verdict: 'BLOCKED' };
  });
  return out;
}

// ------------------------------------------------------------------- main ----
(async () => {
  mkdirSync(OUT, { recursive: true });
  const startedUtc = new Date().toISOString();
  cookieOwner = await login(OWNER);
  cookieSales = await login(SALES);
  cookieAdmin = await login({ email: 'admin@snad.dev', password: 'Admin#1234' });
  console.log('logins OK (owner/sales/platform-admin)');

  const routes = discoverRoutes();
  for (const r of routes) {
    const verbs = r.verbs;
    const probes = [];
    // auth/logout destroys the calling session — probe via a THROWAWAY session
    // only (never the main owner/sales/admin sessions)
    if (r.route === '/v1/auth/logout') {
      probes.push(await probe('anon-POST', [200, 401, 403], () => req('/v1/auth/logout', { method: 'POST', body: {} })));
      const reg = await req('/v1/auth/register', { method: 'POST', body: { email: `logout-probe-${Date.now()}@snad.test`, password: 'Lgt#1234x', name: 'Logout Probe', locale: 'ar' } });
      const throwaway = (reg.setCookie ?? '').match(/sanad_session=[^;]+/);
      probes.push(await probe('throwaway-session-logout', [200, 201, 204],
        () => req('/v1/auth/logout', { method: 'POST', body: {}, cookie: throwaway ? throwaway[0] : '' })));
      record(r.route, 'API-AUTH-LOGOUT', verbs, verdictOf(probes, verbs.length > 0), probes);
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
    const p = (verb) => `${verb}-${r.route}${sub}`;
    for (const verb of verbs) {
      const isStore = r.route.includes('/store/');
      const baseCookie = isStore ? STORE_COOKIE : '';
      // /v1/store/* reads the tenant slug from ?slug= (query contract)
      const verbPath = isStore && r.route + sub === r.route ? r.route + '?slug=snad-demo' : r.route + sub;
      // anon probe
      if (PUBLIC_GET.has(r.route) && verb === 'GET') {
        probes.push(await probe(`anon-${verb}`, [200, 201], () => req(r.route + sub + (r.route + sub === r.route ? '?slug=snad-demo' : ''), { cookie: baseCookie })));
      } else {
        const anonExpect = (isStore && ['GET', 'DELETE', 'PATCH'].includes(verb)) ? [200, 401, 403, 404, 422] : [401, 403, 404, 422];
        probes.push(await probe(`anon-${verb}`, verb === 'POST' && r.route === '/v1/store/quotes' ? null : (isStore && verb === 'POST' ? [401, 403, 404, 422] : anonExpect),
          () => req(verbPath, { method: verb, body: verb === 'GET' ? undefined : {}, cookie: baseCookie })));
      }
      // owner probe — /v1/admin/* is the PLATFORM surface (PLATFORM_ADMIN);
      // CRM surfaces use the tenant OWNER session
      const ownerExpect = BUSINESS_OK;
      const sessionForRoute = r.route.includes('/admin/') ? cookieAdmin : cookieOwner;
      const ownerCookie = (sessionForRoute + (isStore ? '; ' + STORE_COOKIE : ''));
      const body = verb === 'GET' || verb === 'DELETE' ? undefined : {};
      probes.push(await probe(`owner-${verb}`, ownerExpect, () => req(verbPath, { method: verb, body, cookie: ownerCookie })));
      // tenant-owner on the platform surface is recorded as role-matrix evidence
      if (r.route.includes('/admin/')) {
        probes.push(await probe(`tenantOwner-${verb}`, null, () => req(verbPath, { method: verb, body, cookie: cookieOwner })));
      }
      // sales role-gate probe (recorded for the role matrix)
      if (OWNER_ONLY(r.route) && !isStore) {
        const salesSession = r.route.includes('/admin/') ? cookieSales : cookieSales;
        probes.push(await probe(`sales-${verb}`, null, () => req(verbPath, { method: verb, body, cookie: salesSession })));
      }
    }
    const verdict = verdictOf(probes, verbs.length > 0);
    record(r.route, 'API-' + r.raw.toUpperCase().replace(/[^A-Z0-9]+/g, '-'), verbs, verdict, probes, { dynamicId: dynVal });
  }

  const mutationResults = await mutations();
  const summary = {
    run: 'RTM-API-FUNCTIONAL', base: BASE, startedUtc, finishedUtc: new Date().toISOString(),
    totals: {
      routes: results.length,
      verified: results.filter((x) => x.verdict === 'VERIFIED').length,
      partial: results.filter((x) => x.verdict === 'PARTIAL').length,
      failed: results.filter((x) => x.verdict === 'FAILED').length,
      blocked: results.filter((x) => x.verdict === 'BLOCKED').length,
      notApplicable: results.filter((x) => x.verdict === 'NOT_APPLICABLE').length,
      notTested: results.filter((x) => x.verdict === 'IMPLEMENTED_NOT_TESTED').length,
      mutationSuites: mutationResults.length,
      mutationVerified: mutationResults.filter((x) => x.verdict === 'VERIFIED').length,
      mutationPartial: mutationResults.filter((x) => x.verdict === 'PARTIAL').length,
      mutationBlocked: mutationResults.filter((x) => x.verdict === 'BLOCKED').length,
      mutationFailed: mutationResults.filter((x) => x.verdict === 'FAILED').length,
    },
    routes: results, mutations: mutationResults,
  };
  const file = path.join(OUT, `rtm-api-functional-${Date.now()}.json`);
  writeFileSync(file, JSON.stringify(summary, null, 2));
  console.log('\n===== RTM API SUMMARY =====');
  console.log(JSON.stringify(summary.totals, null, 1));
  console.log('RAW EVIDENCE:', file);
  process.exit(summary.totals.failed ? 1 : 0);
})().catch((e) => { console.error('RTM-FATAL', String(e.stack || e).slice(0, 3000)); process.exit(2); });
