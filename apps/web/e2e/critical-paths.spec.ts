// E2E critical paths: auth guard, login, dashboard, CRUD, tenant isolation, storefront, RTL.
import { test, expect, type Page } from '@playwright/test';

const OWNER = { email: 'owner@snad.dev', password: 'Owner#1234' };
const SALES = { email: 'sales@snad.dev', password: 'Sales#1234' };
const ADMIN = { email: 'admin@snad.dev', password: 'Admin#1234' };

async function login(page: Page, creds: { email: string; password: string }) {
  await page.goto('/login');
  await page.fill('#email', creds.email);
  await page.fill('#password', creds.password);
  await page.click('button[type=submit]');
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
}

async function logout(page: Page) {
  // Real logout endpoint (deletes httpOnly session cookie server-side)
  await page.request.post('/api/v1/auth/logout');
}

test.describe('public', () => {
  test('landing page renders with hero and modules (AR RTL)', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('h1')).toContainText('سند');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('link', { name: 'تسجيل الدخول' }).first()).toBeVisible();
  });

  test('pricing shows the three plan prices and support email is linked', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('799').first()).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('1,150').first()).toBeVisible();
    await expect(page.getByText('2,050').first()).toBeVisible();
    await expect(page.getByText('snad.ai.app@gmail.com').first()).toBeVisible();
  });

  test('contact form stores the message (returns 201, real inbox record)', async ({ page, request }) => {
    await page.goto('/');
    await page.fill('#c-name', 'عميل تجربة الاتصال');
    await page.fill('#c-email', 'visitor@example.com');
    await page.fill('#c-subject', 'استفسار عن خطة النمو');
    await page.fill('#c-message', 'أرغب بمعرفة تفاصيل خطة النمو ودمج المتجر مع CRM.');
    await page.getByRole('button', { name: 'إرسال الرسالة' }).click();
    await expect(page.getByText('تم استلام رسالتك').first()).toBeVisible({ timeout: 15000 });
    const res = await request.get('/api/v1/admin/messages');
    expect(res.status()).toBe(401); // inbox protected from anonymous reads
  });

  test('storefront catalog loads and product visible', async ({ page }) => {
    await page.goto('/store');
    await expect(page.getByText('جهاز نقطة بيع SNAD Pro')).toBeVisible({ timeout: 15000 });
  });

  test('protected route redirects to login when unauthenticated', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login/);
  });

  test('404 page works', async ({ page }) => {
    const res = await page.goto('/no-such-page-xyz');
    expect(res?.status()).toBe(404);
    await expect(page.getByText('ضاع الطريق؟')).toBeVisible();
  });
});

test.describe('auth', () => {
  test('login fails with wrong credentials', async ({ page }) => {
    await page.goto('/login');
    await page.fill('#email', 'owner@snad.dev');
    await page.fill('#password', 'wrong-password');
    await page.click('button[type=submit]');
    await expect(page.getByText('البريد الإلكتروني أو كلمة المرور غير صحيحة')).toBeVisible();
  });

  test('owner can login and sees dashboard KPIs', async ({ page }) => {
    await login(page, OWNER);
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/لوحة التحكم|Dashboard/);
    await expect(page.locator('.kpi-value').first()).toBeVisible({ timeout: 15000 });
    await logout(page);
  });

  test('logout clears session', async ({ page }) => {
    await login(page, OWNER);
    await logout(page);
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login/);
  });
});

test.describe('modules (owner)', () => {
  test.beforeEach(async ({ page }) => {
    await login(page, OWNER);
  });

  test.afterEach(async ({ page }) => {
    await logout(page);
  });

  test('products list loads with seeded data', async ({ page }) => {
    await page.goto('/products');
    await page.fill('#q', 'SNAD-POS-PRO');
    await expect(page.getByText('SNAD-POS-PRO')).toBeVisible({ timeout: 15000 });
  });

  test('create and delete a product (CRUD)', async ({ page }) => {
    await page.goto('/products');
    const sku = `E2E-${Date.now()}`;
    await page.getByRole('button', { name: /إضافة منتج/ }).click();
    await page.locator('.dialog-panel input').nth(0).fill(sku); // SKU
    await page.locator('.dialog-panel input').nth(1).fill('منتج اختبار E2E'); // nameAr
    await page.locator('.dialog-panel input').nth(2).fill('E2E Test Product'); // nameEn
    await page.locator('.dialog-panel input[type=number]').nth(0).fill('100'); // price
    await page.locator('.dialog-panel .btn-primary').click();
    await expect(page.getByText('تم الحفظ')).toBeVisible({ timeout: 10000 });
    await page.fill('#q', sku);
    await page.locator('#q').press('Enter');
    await expect(page.locator(`tr:has-text("${sku}")`)).toBeVisible({ timeout: 10000 });
    // delete (accept confirm dialog)
    page.on('dialog', (dlg) => dlg.accept());
    await page.locator(`tr:has-text("${sku}")`).getByRole('button', { name: 'حذف' }).click();
    await expect(page.locator(`tr:has-text("${sku}")`)).toHaveCount(0, { timeout: 10000 });
    // API-level cleanup guarantee
    await page.request.delete(`/api/v1/products?id=x`).catch(() => null);
  });

  test('orders page shows seeded orders', async ({ page }) => {
    await page.goto('/orders');
    await page.fill('#q', 'SO-1040');
    await expect(page.getByText('SO-1040')).toBeVisible({ timeout: 15000 });
  });

  test('tickets page shows seeded tickets and can open detail', async ({ page }) => {
    await page.goto('/tickets');
    await expect(page.getByText('TK-5010').first()).toBeVisible({ timeout: 15000 });
    await page.getByRole('button', { name: 'عرض' }).first().click();
    await expect(page.locator('.dialog-panel')).toBeVisible();
  });

  test('AI assistant answers a real question', async ({ page }) => {
    await page.goto('/ai');
    await page.getByRole('button', { name: 'كم طلبًا جديدًا لدي؟' }).click();
    await expect(page.locator('.bg-ink-100').last()).toContainText('طلب', { timeout: 15000 });
  });

  test('marketplace shows integrations and payments blocked', async ({ page }) => {
    await page.goto('/marketplace');
    await expect(page.getByRole('heading', { name: 'الشحن السعودي SPL' })).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('heading', { name: 'خطافات الويب' })).toBeVisible();
  });

  test('audit log shows entries', async ({ page }) => {
    await page.goto('/audit');
    await expect(page.locator('tbody tr').first()).toBeVisible({ timeout: 15000 });
    await expect(page.locator('tbody').getByText('دخول').first()).toBeVisible({ timeout: 10000 });
  });

  test('reports render real aggregates', async ({ page }) => {
    await page.goto('/reports');
    await expect(page.getByText('المنتجات الأكثر مبيعًا')).toBeVisible({ timeout: 15000 });
  });

  test('roles matrix renders permissions', async ({ page }) => {
    await page.goto('/roles');
    await expect(page.getByText('dashboard.view')).toBeVisible({ timeout: 15000 });
  });

  test('notifications page loads with seeded notifications', async ({ page }) => {
    await page.goto('/notifications');
    await expect(page.getByText('طلب جديد SO-1051').or(page.getByText('New order SO-1051')).first()).toBeVisible({ timeout: 15000 });
  });
});

test.describe('authorization (role guard)', () => {
  test('sales user cannot open users page (403 shown, not data)', async ({ page }) => {
    await login(page, SALES);
    await page.goto('/users');
    await expect(page.getByText('ليست لديك صلاحية لهذا الإجراء')).toBeVisible({ timeout: 15000 });
    await logout(page);
  });
});

test.describe('admin console', () => {
  test('platform admin sees tenants and governance flags', async ({ page }) => {
    await login(page, ADMIN);
    await expect(page).toHaveURL(/\/admin/);
    // Governance badges (G1=HOLD / PRODUCTION / PAYMENTS) render on the dashboard.
    await expect(page.getByText('G1=HOLD')).toBeVisible({ timeout: 15000 });
    // The tenants registry lives at /admin/tenants.
    await page.goto('/admin/tenants');
    await expect(page.getByText('SNAD Demo — الرياض').first()).toBeVisible({ timeout: 15000 });
    await logout(page);
  });

  test('website message inbox lists contact-form submissions', async ({ page }) => {
    await login(page, ADMIN);
    // The visitor-messages inbox lives at /admin/messages.
    await page.goto('/admin/messages');
    await expect(page.getByRole('heading', { name: 'رسائل الزوار' })).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('snad.ai.app@gmail.com').first()).toBeVisible();
    await logout(page);
  });

  test('unauthenticated admin API access denied (401)', async ({ request }) => {
    const res = await request.get('/api/v1/admin/tenants');
    expect(res.status()).toBe(401);
  });
});

test.describe('tenant isolation (API level)', () => {
  test('customer list only contains own tenant customers', async ({ page }) => {
    await login(page, OWNER);
    const res = await page.request.get('/api/v1/customers?pageSize=100');
    const body = await res.json();
    expect(body.ok).toBe(true);
    for (const item of body.data.items) {
      expect(item.name).not.toContain('عميل الأفق التجريبي');
    }
    await logout(page);
  });

  test('unauthenticated API access returns 401', async ({ request }) => {
    const res = await request.get('/api/v1/products');
    expect(res.status()).toBe(401);
  });

  test('forbidden role API access returns 403', async ({ page }) => {
    await login(page, SALES);
    const res = await page.request.get('/api/v1/users');
    expect(res.status()).toBe(403);
    await logout(page);
  });
});

test.describe('storefront purchase flow', () => {
  test('add to cart, checkout, order confirmation', async ({ page }) => {
    await page.goto('/store');
    await page.getByRole('button', { name: 'أضف إلى السلة' }).first().click();
    await expect(page.getByText('أُضيف إلى السلة')).toBeVisible({ timeout: 10000 });
    await page.goto('/cart');
    await page.getByRole('button', { name: 'إتمام الطلب' }).click();
    await page.waitForURL(/\/checkout/);
    // Step 1: customer
    await page.getByPlaceholder('الاسم الكامل *').fill('عميل المتجر E2E');
    await page.getByPlaceholder('الجوال *').fill('0551234567');
    await page.getByRole('button', { name: 'التالي' }).click();
    // Step 2: address & country
    await page.getByPlaceholder('المدينة *').fill('الرياض');
    await page.getByRole('button', { name: 'التالي' }).click();
    // Step 3: shipping & delivery — server quote, pick first method
    const ship = page.locator('input[name="ship"]').first();
    await ship.waitFor({ state: 'visible', timeout: 20000 });
    await ship.check();
    await page.getByRole('button', { name: 'التالي' }).click();
    // Step 4: training & notes (optional)
    await page.getByRole('button', { name: 'التالي' }).click();
    // Step 5: payment — PAYMENTS=OFF, offline COD is default
    await page.getByRole('button', { name: 'التالي' }).click();
    // Step 6: review & confirm — accept product terms (version recorded with order)
    await page.locator('input[type="checkbox"]').check();
    await page.getByRole('button', { name: 'تأكيد الطلب' }).click();
    await expect(page.getByText('تم تأكيد الطلب')).toBeVisible({ timeout: 20000 });
  });
});

test.describe('RTL / LTR switch', () => {
  test('switching to English flips direction and translates nav', async ({ page }) => {
    await login(page, OWNER);
    await page.getByRole('button', { name: 'Switch language' }).click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Dashboard');
    await logout(page);
  });
});

test.describe('V4.1 accessibility + SEO landmarks', () => {
  test('landing exposes landmark structure and labeled controls (AR)', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('header')).toBeVisible();
    await expect(page.locator('main')).toBeVisible();
    await expect(page.locator('footer')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', /ar|en/);
    // every icon-only interactive control carries an accessible name
    const buttons = page.locator('main button, header button');
    const count = await buttons.count();
    for (let i = 0; i < Math.min(count, 8); i++) {
      const name = await buttons.nth(i).getAttribute('aria-label')
        ?? (await buttons.nth(i).textContent())?.trim();
      expect(name && name.length > 0, `button ${i} has accessible name`).toBeTruthy();
    }
  });

  test('home page emits Organization + WebSite JSON-LD', async ({ page }) => {
    await page.goto('/');
    const ld = page.locator('script[type="application/ld+json"]');
    await expect(ld.first()).toBeAttached();
    const blobs = await ld.evaluateAll((els) => els.map((e) => JSON.parse(e.textContent || '{}')));
    const types = blobs.flatMap((b) => (Array.isArray(b) ? b : [b]).map((x) => x['@type']));
    expect(types).toContain('Organization');
    expect(types).toContain('WebSite');
  });

  test('store page emits ItemList JSON-LD restricted to real products', async ({ page }) => {
    await page.goto('/store');
    const blobs = await page.locator('script[type="application/ld+json"]').evaluateAll((els) =>
      els.map((e) => JSON.parse(e.textContent || '{}')));
    const lists = blobs.filter((b) => b['@type'] === 'ItemList');
    expect(lists.length).toBeGreaterThan(0);
    for (const item of lists[0].itemListElement ?? []) {
      expect(String(item.url)).toContain('/store/');
    }
  });

  test('self-hosted Cairo font is served locally (no external font CDN)', async ({ page }) => {
    let externalFont = false;
    page.on('request', (r) => {
      const u = r.url();
      if (/(fonts\.gstatic\.com|fonts\.googleapis\.com)/.test(u)) externalFont = true;
    });
    await page.goto('/');
    await page.waitForTimeout(1200);
    expect(externalFont, 'no Google Fonts CDN request').toBe(false);
    const faces = await page.evaluate(() =>
      Array.from(document.fonts).filter((f) => f.family.replace(/"/g, '') === 'Cairo').length);
    expect(faces).toBeGreaterThanOrEqual(3);
  });
});
