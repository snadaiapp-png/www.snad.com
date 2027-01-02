import { test, expect } from '@playwright/test';

test('recovery is discoverable and honest without a configured sender', async ({ page, request }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: /نسيت كلمة المرور|Forgot password/ }).click();
  await expect(page.locator('#password')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /إرسال رمز الاستعادة|Send recovery code/ })).toBeVisible();
  if (process.env.SANAD_RECOVERY_ENABLED !== '1') {
    const res = await request.post('/api/v1/auth/recovery', { data: { action: 'request', email: 'test21@example.invalid' } });
    expect(res.status()).toBe(503);
    expect((await res.json()).error.code).toBe('RECOVERY_UNAVAILABLE');
  }
  await page.getByRole('button', { name: /العودة للدخول|Back to login/ }).click();
  await expect(page.locator('#password')).toBeVisible();
});

test('commercial contact page links to privacy without exposing drafts', async ({ page }) => {
  await page.goto('/contact');
  await expect(page.getByRole('link', { name: /طلبات الخصوصية|Privacy inquiries/ })).toHaveAttribute('href', /^mailto:/);
  await expect(page.locator('body')).not.toContainText('contact.privacyDraft');
});

test('platform operator saves commercial settings across reloads in disposable CI', async ({ page, baseURL }) => {
  const db = new URL(process.env.DATABASE_URL || 'postgres://localhost/none');
  test.skip(!process.env.CI || !['localhost', '127.0.0.1'].includes(db.hostname) ||
    db.pathname !== '/sanad_ci' || baseURL !== 'http://127.0.0.1:3000' || !!process.env.SNAD_E2E_EXTERNAL,
    'Only the isolated CI server and fixture database may run the write test');
  const login = await page.request.post('/api/v1/auth/login', {
    data: { email: 'admin@snad.dev', password: 'Admin#1234' },
  });
  expect(login.ok()).toBeTruthy();
  await page.goto('/admin/settings/contact');
  const days = page.locator('[id="contact.rfqDays"]');
  const draft = page.locator('[id="contact.privacyDraft"]');
  await expect(days).toBeVisible();
  await expect(page.locator('[id="contact.mailDays"]')).toHaveValue('180');
  await days.fill('90');
  await draft.fill('Internal CI text only');
  const saved = page.waitForResponse(r => r.url().endsWith('/api/v1/admin/settings') && r.request().method() === 'PUT');
  await page.locator('button[form="site-settings"]').click();
  expect((await saved).status()).toBe(200);
  await page.reload();
  await expect(days).toHaveValue('90');
  await expect(draft).toHaveValue('Internal CI text only');
  await page.goto('/contact');
  await expect(page.locator('body')).not.toContainText('Internal CI text only');
});
