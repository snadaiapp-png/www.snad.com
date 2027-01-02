import { test, expect } from '@playwright/test';

test('store checkout follows the selected profile', async ({ page, request }) => {
  await page.goto('/store');
  await expect(page.locator('a[href$="#quote"]').first()).toBeVisible();
  await expect(page.locator('body')).not.toContainText(/تحويل بنكي|عند الاستلام|bank transfer|cash on delivery/i);
  const sandbox = process.env.SANAD_OFFLINE_SANDBOX === '1';
  await page.goto('/checkout');
  if (sandbox) {
    await expect(page).toHaveURL(/\/checkout$/);
    return;
  }
  await expect(page).toHaveURL(/\/cart$/);
  await expect(page.locator('input[name="pay"]')).toHaveCount(0);
  const settings = await request.get('/api/v1/store/settings?slug=snad-demo');
  expect(settings.ok()).toBe(true);
  const { data } = await settings.json();
  expect(data.paymentMethods).toEqual([]);
  expect(data.settings.paymentsMode).toBe('OFF');
  for (const paymentMethod of ['COD', 'BANK_TRANSFER', 'INVOICE']) {
    const result = await request.post('/api/v1/store/checkout', { data: { paymentMethod } });
    expect(result.status()).toBe(403);
    expect((await result.json()).error.code).toBe('RFQ_ONLY');
  }
});
