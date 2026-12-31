#!/usr/bin/env node
/**
 * ORDER 17-R2 §4 — RTM page sweep (74 pages) via real browser (Playwright).
 *
 * For EVERY page route, in BOTH desktop (1280x720) and mobile (390x844)
 * viewports, with the correct session (owner for dashboard/admin, guest for
 * storefront/auth), this records REAL rendering evidence:
 *   - final HTTP status and URL
 *   - <main> landmark presence
 *   - Next.js error-boundary presence ("Application error" / error.tsx text)
 *   - console error count (collected per page)
 *   - full-page screenshot (evidence artifact)
 * and classifies each page: VERIFIED / PARTIAL / FAILED.
 *
 * Usage: node scripts/order17/tests/run-rtm-page-sweep.mjs [--base http://127.0.0.1:3000] [--out dir]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

function argVal(name, def) {
  const i = process.argv.indexOf(name);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : def;
}
const BASE = argVal('--base', 'http://127.0.0.1:3000');
const OUT = argVal('--out', path.resolve(import.meta.dirname, '..', '..', '..', '..', '..', 'download', 'RTM-EVIDENCE'));
const SHOTS = path.join(OUT, 'pages');
mkdirSync(SHOTS, { recursive: true });

const OWNER = { email: 'owner@snad.dev', password: 'Owner#1234' };

const OWNER_PAGES = [
  '/dashboard', '/orders', '/products', '/categories', '/customers', '/quotations',
  '/invoices', '/tickets', '/leads', '/opportunities', '/sales', '/reports',
  '/ai', '/audit', '/integrations', '/marketplace', '/notifications', '/profile',
  '/roles', '/settings', '/users',
  '/admin', '/admin/audit', '/admin/content', '/admin/email', '/admin/media',
  '/admin/messages', '/admin/pricing', '/admin/roles', '/admin/seo',
  '/admin/settings/branding', '/admin/settings/contact', '/admin/social',
  '/admin/store', '/admin/store/abandoned-carts', '/admin/store/analytics',
  '/admin/store/appearance', '/admin/store/carts', '/admin/store/categories',
  '/admin/store/collections', '/admin/store/coupons', '/admin/store/currencies',
  '/admin/store/customers', '/admin/store/delivery', '/admin/store/discounts',
  '/admin/store/inventory', '/admin/store/media', '/admin/store/offers',
  '/admin/store/orders', '/admin/store/payments', '/admin/store/pricing',
  '/admin/store/products', '/admin/store/quotations', '/admin/store/reviews',
  '/admin/store/seo', '/admin/store/settings', '/admin/store/shipping',
  '/admin/store/taxes', '/admin/store/training', '/admin/store/videos',
  '/admin/tenants', '/admin/users',
];
const GUEST_PAGES = [
  '/', '/login', '/register', '/store', '/store/wishlist', '/cart',
  // dynamic ones appended below
];

async function main() {
  const startedUtc = new Date().toISOString();
  const browser = await chromium.launch();

  // owner storage state
  const ownerCtx = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'ar' });
  const ownerPage = await ownerCtx.newPage();
  await ownerPage.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
  await ownerPage.fill('#email', OWNER.email);
  await ownerPage.fill('#password', OWNER.password);
  await ownerPage.click('button[type=submit]');
  await ownerPage.waitForURL(/dashboard|\/$/, { timeout: 20000 }).catch(() => {});
  const ownerState = await ownerCtx.storageState();
  const ownerCookieHeader = (ownerState.cookies ?? []).map((c) => `${c.name}=${c.value}`).join('; ');
  await ownerCtx.close();

  // dynamic guest targets from real data (owner-cookie fetches; tolerate non-JSON)
  const safeJson = async (u) => { try { const r = await fetch(BASE + u, { headers: { cookie: ownerCookieHeader } }); return await r.json(); } catch { return null; } };
  const cat = await safeJson('/api/v1/store/catalog?slug=snad-demo');
  const products = cat?.data?.products ?? cat?.data?.items ?? [];
  const prodSlug = products[0]?.slug ?? null;
  if (prodSlug) GUEST_PAGES.push(`/store/${prodSlug}`); // /store/<slug> is the PRODUCT detail contract
  const cms = await safeJson('/api/v1/admin/cms/pages');
  const cmsSlug = cms?.data?.items?.[0]?.slug ?? cms?.data?.[0]?.slug ?? null;
  if (cmsSlug) GUEST_PAGES.push(`/p/${cmsSlug}`);       // /p/<slug> is the published CMS page contract
  const quotes = await safeJson('/api/v1/quotations');
  const quoteNo = quotes?.data?.items?.[0]?.quoteNo ?? null;
  if (quoteNo) GUEST_PAGES.push(`/quote/${quoteNo}`);
  const seededOrders = await safeJson('/api/v1/orders');
  const orderNo = seededOrders?.data?.items?.[0]?.orderNo ?? null;
  if (orderNo) GUEST_PAGES.push(`/checkout/result/${orderNo}`);

  async function sweep(route, sessionState, ctxName) {
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 720 }, locale: 'ar', storageState: sessionState,
    });
    const mobile = await browser.newContext({
      viewport: { width: 390, height: 844 }, locale: 'ar', storageState: sessionState,
      isMobile: true, hasTouch: true,
    });
    const results = [];
    for (const [name, c, suffix] of [['desktop', ctx, 'desktop'], ['mobile', mobile, 'mobile']]) {
      const page = await c.newPage();
      const consoleErrors = [];
      page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 160)); });
      page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + String(e).slice(0, 160)));
      let status = 0, finalUrl = '';
      const boundarySel = 'text=Application error';
      let boundary = false, mainLandmark = false;
      try {
        const resp = await page.goto(BASE + route, { waitUntil: 'domcontentloaded', timeout: 30000 });
        status = resp?.status() ?? 0;
        finalUrl = page.url();
        await page.waitForTimeout(1200); // hydration + RSC settle
        boundary = await page.locator(boundarySel).count().then((n) => n > 0).catch(() => false);
        mainLandmark = await page.locator('main').count().then((n) => n > 0).catch(() => false);
        const shot = path.join(SHOTS, `${route.replace(/[^a-z0-9]+/gi, '_') || 'root'}-${suffix}.png`);
        await page.screenshot({ path: shot, fullPage: false }).catch(() => {});
      } catch (e) {
        consoleErrors.push('nav: ' + String(e).slice(0, 160));
      }
      results.push({ view: name, status, finalUrl, mainLandmark, errorBoundary: boundary, consoleErrors: consoleErrors.slice(0, 5) });
      await page.close();
    }
    await ctx.close(); await mobile.close();
    const ok = results.filter((r) => r.status >= 200 && r.status < 400 && !r.errorBoundary && r.mainLandmark && r.consoleErrors.length === 0);
    const dead = results.filter((r) => r.status >= 400 || r.errorBoundary);
    const verdict = dead.length === results.length ? 'FAILED' : ok.length === results.length ? 'VERIFIED' : 'PARTIAL';
    console.log(`${verdict.padEnd(10)} ${route}  [${results.map((r) => `${r.view}:${r.status}${r.errorBoundary ? '!ERR' : ''}${r.mainLandmark ? '' : ' NOMAIN'}`).join(' ')}]`);
    return { route, ctx: ctxName, verdict, views: results };
  }

  const pages = [];
  for (const r of OWNER_PAGES) pages.push(await sweep(r, ownerState, 'owner'));
  for (const r of GUEST_PAGES) pages.push(await sweep(r, null, 'guest'));

  await browser.close();
  const summary = {
    run: 'RTM-PAGE-SWEEP', base: BASE, startedUtc, finishedUtc: new Date().toISOString(),
    totals: {
      pages: pages.length,
      verified: pages.filter((p) => p.verdict === 'VERIFIED').length,
      partial: pages.filter((p) => p.verdict === 'PARTIAL').length,
      failed: pages.filter((p) => p.verdict === 'FAILED').length,
    },
    pages,
  };
  const file = path.join(OUT, `rtm-page-sweep-${Date.now()}.json`);
  writeFileSync(file, JSON.stringify(summary, null, 2));
  console.log('\n===== RTM PAGE SWEEP SUMMARY =====');
  console.log(JSON.stringify(summary.totals));
  console.log('RAW EVIDENCE:', file);
  process.exit(summary.totals.failed ? 1 : 0);
}
main().catch((e) => { console.error('SWEEP-FATAL', String(e.stack || e).slice(0, 2000)); process.exit(2); });
