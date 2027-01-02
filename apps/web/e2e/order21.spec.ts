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
