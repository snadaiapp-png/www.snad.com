// SNAD — §13 Browser verification of the DEPLOYED site (full admin center).
// Collects console errors, failed network requests, 4xx/5xx, hydration issues.
// Usage: BASE=https://snad-3f1t.zai-ai.site node browser-verify.mjs
import { createRequire } from 'node:module';
const require = createRequire('/home/z/my-project/apps/web/package.json');
const { chromium } = require('playwright');

const BASE = process.env.BASE ?? 'https://snad-3f1t.zai-ai.site';
const SHOT_DIR = '/home/z/my-project/download/admin-evidence/hardening';
import fs from 'node:fs';
fs.mkdirSync(SHOT_DIR, { recursive: true });

let pass = 0, fail = 0;
const results = [];
function record(id, name, ok, evidence) {
  results.push({ id, name, result: ok ? 'PASS' : 'FAIL', evidence });
  if (ok) pass++; else fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${id}  ${name}  | ${evidence}`);
}

const PUBLIC_PAGES = [
  ['/', 'landing'],
  ['/store', 'store'],
  ['/login', 'login'],
  ['/p/about', 'cms-page'],
];
const ADMIN_PAGES = [
  ['/admin', 'dashboard'],
  ['/admin/content', 'CMS'],
  ['/admin/media', 'media'],
  ['/admin/settings/branding', 'branding'],
  ['/admin/pricing', 'pricing'],
  ['/admin/messages', 'messages'],
  ['/admin/email', 'email'],
  ['/admin/social', 'social'],
  ['/admin/seo', 'seo'],
  ['/admin/users', 'users'],
  ['/admin/roles', 'roles'],
  ['/admin/tenants', 'tenants'],
  ['/admin/settings/contact', 'contact settings'],
  ['/admin/audit', 'audit'],
];

async function main() {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ locale: 'ar', viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();

  const consoleErrors = [];
  const requestFailures = [];
  const abortedPrefetches = [];
  const badResponses = [];
  const hydration = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const t = msg.text();
      if (/favicon/i.test(t) && /404/i.test(t)) return; // cosmetic favicon noise
      consoleErrors.push(t.slice(0, 160));
      if (/hydrat/i.test(t)) hydration.push(t.slice(0, 160));
    }
  });
  page.on('requestfailed', (r) => {
    const err = r.failure()?.errorText ?? '?';
    if (err === 'net::ERR_ABORTED') {
      // Benign: Next.js prefetch/RSC fetch aborted by navigation (browser cancelled it).
      abortedPrefetches.push(`${r.method()} ${r.url().replace(BASE, '').slice(0, 60)}`);
      return;
    }
    requestFailures.push(`${r.method()} ${r.url().replace(BASE, '')} — ${err}`);
  });
  page.on('response', (r) => {
    const u = r.url();
    if (u.startsWith(BASE) && r.status() >= 400 && !/favicon|icon/.test(u)) {
      badResponses.push(`${r.status()} ${r.request().method()} ${u.replace(BASE, '')}`);
    }
  });

  // ---------- Public pages ----------
  for (const [path, name] of PUBLIC_PAGES) {
    consoleErrors.length = 0; requestFailures.length = 0; badResponses.length = 0;
    const res = await page.goto(BASE + path, { waitUntil: 'networkidle', timeout: 45000 });
    await page.waitForTimeout(600);
    const ok = res?.status() === 200 && consoleErrors.length === 0 && requestFailures.length === 0 && badResponses.filter((b) => !b.startsWith('401')).length === 0;
    record(`B-${name}`, `Public page / ${path}`, Boolean(ok), `HTTP ${res?.status()} consoleErrors=${consoleErrors.length} failedReq=${requestFailures.length} abortedPrefetch=${abortedPrefetches.length} badResp=[${badResponses.join(' | ').slice(0, 120)}]`);
    await page.screenshot({ path: `${SHOT_DIR}/public-${name}.png`, fullPage: false });
  }

  // ---------- Login flow (real form) ----------
  await page.goto(BASE + '/login', { waitUntil: 'networkidle' });
  await page.fill('#email', 'admin@snad.dev');
  await page.fill('#password', 'Admin#1234');
  await page.click('button[type=submit]');
  let loginOk = true;
  try { await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 20000 }); } catch { loginOk = false; }
  record('B-login', 'Browser login (form) → admin redirect', loginOk, `finalURL=${page.url().replace(BASE, '')}`);

  // ---------- Admin center modules ----------
  let shotIdx = 0;
  for (const [path, name] of ADMIN_PAGES) {
    consoleErrors.length = 0; requestFailures.length = 0; badResponses.length = 0; abortedPrefetches.length = 0;
    let status = 0;
    try { const res = await page.goto(BASE + path, { waitUntil: 'networkidle', timeout: 45000 }); status = res?.status() ?? 0; } catch { status = -1; }
    await page.waitForTimeout(700);
    const guarded = badResponses.filter((b) => b.startsWith('401') || b.startsWith('403'));
    const ok = status === 200 && consoleErrors.length === 0 && requestFailures.length === 0 && badResponses.filter((b) => !b.startsWith('401')).length === 0;
    shotIdx++;
    const shot = `${SHOT_DIR}/${String(shotIdx).padStart(2, '0')}-admin-${name}.png`;
    try { await page.screenshot({ path: shot, fullPage: false }); } catch {}
    record(`B-admin-${name}`, `Admin module ${path}`, Boolean(ok), `HTTP ${status} consoleErrors=${consoleErrors.length} failedReq=${requestFailures.length} abortedPrefetch=${abortedPrefetches.length} authNoise=${guarded.length} badResp=[${badResponses.join(' | ').slice(0, 140)}]`);
  }

  // ---------- Mobile viewport ----------
  const mctx = await browser.newContext({ locale: 'ar', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const mpage = await mctx.newPage();
  const merr = [];
  mpage.on('console', (msg) => { if (msg.type() === 'error' && !/favicon/i.test(msg.text())) merr.push(msg.text().slice(0, 120)); });
  const mres = await mpage.goto(BASE + '/', { waitUntil: 'networkidle', timeout: 45000 });
  await mpage.screenshot({ path: `${SHOT_DIR}/mobile-landing.png` });
  record('B-mobile', 'Mobile landing renders clean', mres?.status() === 200 && merr.length === 0, `HTTP ${mres?.status()} consoleErrors=${merr.length}`);

  // RTL check on admin
  const dir = await page.evaluate(() => document.documentElement.getAttribute('dir'));
  record('B-rtl', 'Admin renders RTL (default locale ar)', dir === 'rtl', `dir=${dir}`);

  await browser.close();
  console.log(`\n# RESULT: ${pass} PASS / ${fail} FAIL`);
  if (process.env.JSON_OUT) console.log('JSON:' + JSON.stringify({ pass, fail, results }, null, 0));
  process.exit(fail > 0 ? 1 : 0);
}

main().catch((e) => { console.error('BROWSER SUITE ERROR', e); process.exit(2); });
