import { expect, test } from '@playwright/test';

const paths = ['pricing', 'contact', 'faq', 'solutions', 'max-deals', 'ai-employees'];
for (const lang of ['ar', 'en']) {
  test('public guides in ' + lang, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'sanad_locale', value: lang, url: baseURL ?? "http://127.0.0.1:3000" }]);
    for (const path of paths) {
      const response = await page.goto('/' + path);
      expect(response?.status()).toBe(200);
      await expect(page).toHaveURL(new RegExp('/' + path + '$'));
      await expect(page.locator('html')).toHaveAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');
      await expect(page.locator('main h1')).toBeVisible();
      await expect(page.locator('nav [aria-current="page"]')).toHaveAttribute('href', '/' + path);
      if (path === 'contact') await expect(page.locator('main form')).toBeVisible();
      if (path === 'faq') {
        await page.locator('summary').first().click();
        await expect(page.locator('details[open] p')).toBeVisible();
      }
    }
  });
}

test('unknown guide does not render a public guide', async ({ page }) => {
  await page.goto('/unknown-order19-guide');
  await expect(page.locator('nav [aria-current="page"]')).toHaveCount(0);
  await expect(page.getByText('404', { exact: true })).toBeVisible();
});

test('visitor can follow a quote link without a session', async ({ page }) => {
  await page.goto('/store');
  const quote = page.locator('a[href^="/store/"][href$="#quote"]').first();
  await expect(quote).toBeVisible();
  await quote.click();
  await expect(page).toHaveURL(/\/store\/[^/?#]+#quote$/);
  await expect(page.getByRole('dialog')).toBeVisible();
});
