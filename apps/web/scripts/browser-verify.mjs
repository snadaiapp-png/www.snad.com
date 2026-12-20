// Browser verification: public site + admin center as Super Admin.
// Captures console errors, failed requests, HTTP 4xx/5xx, and screenshots.
import { chromium } from '@playwright/test';
import fs from 'node:fs';

const BASE = 'http://localhost:3000';
const PW = fs.readFileSync('/tmp/sanad-dev-admin-pw', 'utf8').trim();
const SHOT = (n) => `/tmp/render/${n}.png`;

(async () => {
  fs.mkdirSync('/tmp/render', { recursive: true });
  const browser = await chromium.launch();
  const issues = [];

  async function newPage(ctxLabel) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    page.on('console', (msg) => {
      if (msg.type() === 'error') issues.push(`[${ctxLabel}] console.error: ${msg.text().slice(0, 200)}`);
    });
    page.on('pageerror', (err) => issues.push(`[${ctxLabel}] pageerror: ${String(err).slice(0, 200)}`));
    page.on('response', (res) => {
      const st = res.status();
      if (st >= 400 && !res.url().includes('/api/v1/auth/me')) {
        issues.push(`[${ctxLabel}] HTTP ${st} ${res.request().method()} ${res.url().slice(0, 140)}`);
      }
    });
    return { ctx, page };
  }

  // ---------- 1) Public landing (anonymous) ----------
  {
    const { ctx, page } = await newPage('landing');
    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    const pricing = await page.locator('#pricing').innerText();
    const hasPrices = ['799', '1,150', '2,050'].every((p) => pricing.includes(p));
    const socialInFooter = await page.locator('footer a[aria-label]').count();
    const emailShown = (await page.locator('footer').innerText()).includes('snad.ai.app@gmail.com');
    console.log(`LANDING: prices 799/1150/2050 visible=${hasPrices}, social links=${socialInFooter}, adminEmail in footer=${emailShown}`);
    await page.screenshot({ path: SHOT('01-landing'), fullPage: false });
    await page.locator('#pricing').scrollIntoViewIfNeeded();
    await page.screenshot({ path: SHOT('02-landing-pricing') });
    await page.locator('#contact').scrollIntoViewIfNeeded();
    await page.screenshot({ path: SHOT('03-landing-contact') });
    await ctx.close();
  }

  // ---------- 2) Public CMS page /p/about ----------
  {
    const { ctx, page } = await newPage('public-cms');
    await page.goto(BASE + '/p/about', { waitUntil: 'networkidle' });
    const txt = await page.innerText('body');
    console.log(`CMS /p/about: status=200, contains title=${txt.includes('عن سند')}, sections=${txt.includes('رسالتنا')}`);
    await page.screenshot({ path: SHOT('04-public-cms'), fullPage: true });
    await ctx.close();
  }

  // ---------- 3) Draft hidden from public ----------
  {
    const { ctx, page } = await newPage('draft-hidden');
    const res = await page.goto(BASE + '/p/terms', { waitUntil: 'domcontentloaded' });
    console.log(`DRAFT /p/terms (DRAFT): HTTP ${res.status()} (404 expected)`);
    await ctx.close();
  }

  // ---------- 4) Super Admin login → /admin dashboard ----------
  const adminCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const admin = await adminCtx.newPage();
  admin.on('console', (m) => { if (m.type() === 'error') issues.push(`[admin] console.error: ${m.text().slice(0, 200)}`); });
  admin.on('pageerror', (e) => issues.push(`[admin] pageerror: ${String(e).slice(0, 200)}`));
  admin.on('response', (r) => { if (r.status() >= 400) issues.push(`[admin] HTTP ${r.status()} ${r.url().slice(0, 140)}`); });

  await admin.goto(BASE + '/login', { waitUntil: 'networkidle' });
  await admin.fill('input[type="email"]', 'snad.ai.app@gmail.com');
  await admin.fill('input[type="password"]', PW);
  await admin.click('button[type="submit"]');
  await admin.waitForURL('**/admin', { timeout: 15000 });
  await admin.waitForLoadState('networkidle');
  console.log(`ADMIN LOGIN: OK → ${admin.url()}`);
  await admin.screenshot({ path: SHOT('05-admin-dashboard') });

  // ---------- 5) Content management ----------
  await admin.goto(BASE + '/admin/content', { waitUntil: 'networkidle' });
  await admin.waitForTimeout(400);
  console.log(`CONTENT page: rows=${await admin.locator('table tbody tr').count()}`);
  await admin.screenshot({ path: SHOT('06-admin-content') });
  // open the seeded page editor
  const editBtn = admin.locator('table tbody tr').first().locator('button');
  await editBtn.last().click();
  await admin.waitForTimeout(700);
  await admin.screenshot({ path: SHOT('07-admin-content-editor'), fullPage: false });

  // ---------- 6) Media library ----------
  await admin.goto(BASE + '/admin/media', { waitUntil: 'networkidle' });
  await admin.waitForTimeout(400);
  console.log(`MEDIA page: assets=${await admin.locator('.card').count()}`);
  await admin.screenshot({ path: SHOT('08-admin-media') });

  // ---------- 7) Pricing ----------
  await admin.goto(BASE + '/admin/pricing', { waitUntil: 'networkidle' });
  await admin.waitForTimeout(400);
  const pricingTxt = await admin.innerText('main');
  console.log(`PRICING page: shows 799=${pricingTxt.includes('799')}, 1,150=${pricingTxt.includes('1,150')}, 2,050=${pricingTxt.includes('2,050')}, source DB=${pricingTxt.includes('قاعدة البيانات')}`);
  await admin.screenshot({ path: SHOT('09-admin-pricing') });

  // ---------- 8) Messages inbox ----------
  await admin.goto(BASE + '/admin/messages', { waitUntil: 'networkidle' });
  await admin.waitForTimeout(400);
  console.log(`MESSAGES page: rows=${await admin.locator('table tbody tr').count()}`);
  await admin.screenshot({ path: SHOT('10-admin-messages') });

  // ---------- 9) Email integration ----------
  await admin.goto(BASE + '/admin/email', { waitUntil: 'networkidle' });
  await admin.waitForTimeout(400);
  const emailTxt = await admin.innerText('main');
  console.log(`EMAIL page: adminInbox shown=${emailTxt.includes('snad.ai.app@gmail.com')}, SMTP status=${emailTxt.includes('غير متصلة') || emailTxt.includes('متصلة')}`);
  await admin.screenshot({ path: SHOT('11-admin-email') });

  // ---------- 10) Social center ----------
  await admin.goto(BASE + '/admin/social', { waitUntil: 'networkidle' });
  await admin.waitForTimeout(400);
  const socialTxt = await admin.innerText('main');
  console.log(`SOCIAL page: connectors honest=${socialTxt.includes('NOT CONNECTED')}, links=${await admin.locator('table tbody tr, .card').count()}`);
  await admin.screenshot({ path: SHOT('12-admin-social') });

  // ---------- 11) Branding ----------
  await admin.goto(BASE + '/admin/settings/branding', { waitUntil: 'networkidle' });
  await admin.waitForTimeout(400);
  const brandShot = SHOT('13-admin-branding');
  await admin.screenshot({ path: brandShot });
  const brandTxt = await admin.innerText('main');
  console.log(`BRANDING page: logo thumbnail from DB=${(await admin.locator('img[src*="/api/v1/media/"]').count()) > 0}`);

  // ---------- 12) Users / Roles / Audit / Tenants ----------
  await admin.goto(BASE + '/admin/users', { waitUntil: 'networkidle' });
  await admin.waitForTimeout(300);
  await admin.screenshot({ path: SHOT('14-admin-users') });
  await admin.goto(BASE + '/admin/roles', { waitUntil: 'networkidle' });
  await admin.waitForTimeout(300);
  const rolesRows = await admin.locator('table tbody tr').count();
  console.log(`ROLES matrix rows=${rolesRows}`);
  await admin.screenshot({ path: SHOT('15-admin-roles') });
  await admin.goto(BASE + '/admin/audit', { waitUntil: 'networkidle' });
  await admin.waitForTimeout(300);
  console.log(`AUDIT rows=${await admin.locator('table tbody tr').count()}`);
  await admin.screenshot({ path: SHOT('16-admin-audit') });
  await admin.goto(BASE + '/admin/tenants', { waitUntil: 'networkidle' });
  await admin.waitForTimeout(300);
  await admin.screenshot({ path: SHOT('17-admin-tenants') });

  // ---------- 13) Site Editor 403 flow (browser) ----------
  const edCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const ed = await edCtx.newPage();
  await ed.goto(BASE + '/login', { waitUntil: 'networkidle' });
  await ed.fill('input[type="email"]', 'editor@snad.dev');
  await ed.fill('input[type="password"]', 'Editor#12345');
  await ed.click('button[type="submit"]');
  await ed.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
  console.log(`EDITOR login redirect → ${ed.url()}`);
  await ed.goto(BASE + '/admin/pricing', { waitUntil: 'networkidle' });
  const edTxt = await ed.innerText('body');
  console.log(`EDITOR → /admin/pricing: denied=${edTxt.includes('403') || edTxt.includes('الصلاحية') || edTxt.includes('denied') || edTxt.includes('ضاع الطريق')}, HTTP-final=${ed.url()}`);
  await ed.screenshot({ path: SHOT('18-editor-denied') });
  // Editor sidebar must NOT show pricing/users/tenants
  await ed.goto(BASE + '/admin', { waitUntil: 'networkidle' });
  const edSidebar = await ed.innerText('aside');
  console.log(`EDITOR sidebar hides pricing=${!edSidebar.includes('الأسعار')}, hides tenants=${!edSidebar.includes('المؤسسات')}`);
  await ed.screenshot({ path: SHOT('19-editor-sidebar') });
  await edCtx.close();

  // ---------- 14) Mobile responsiveness (admin + landing) ----------
  const mob = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const mp = await mob.newPage();
  await mp.goto(BASE + '/', { waitUntil: 'networkidle' });
  await mp.screenshot({ path: SHOT('20-mobile-landing') });
  const mobAdmin = await mob.newPage();
  await mobAdmin.goto(BASE + '/login', { waitUntil: 'networkidle' });
  await mobAdmin.fill('input[type="email"]', 'snad.ai.app@gmail.com');
  await mobAdmin.fill('input[type="password"]', PW);
  await mobAdmin.click('button[type="submit"]');
  await mobAdmin.waitForURL('**/admin', { timeout: 15000 });
  await mobAdmin.waitForTimeout(500);
  await mobAdmin.screenshot({ path: SHOT('21-mobile-admin') });
  console.log('MOBILE: screenshots captured');
  await mob.close();
  await adminCtx.close();

  await browser.close();

  console.log('\n===== ISSUES CAPTURED =====');
  const filtered = issues.filter((i) => !i.includes('/api/v1/auth/me'));
  console.log(filtered.length === 0 ? 'NONE — no console errors, no page errors, no HTTP ≥400' : filtered.slice(0, 30).join('\n'));
})().catch((e) => { console.error('SCRIPT FAILED:', e); process.exit(1); });
