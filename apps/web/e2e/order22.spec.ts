import { test, expect } from '@playwright/test';

for(const lang of ['ar','en']){
  test('guided selection '+lang,async({page,context,baseURL})=>{
    await context.addCookies([{name:'sanad_locale',value:lang,url:baseURL||'http://127.0.0.1:3000'}]);
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.goto('/');
    const options=page.locator('#finder .sn-options button');
    await expect(options).toHaveCount(8);
    await expect(page.locator('html')).toHaveAttribute('dir',lang==='ar'?'rtl':'ltr');
    await expect(page.locator('main')).not.toContainText('LIVE');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
    await options.nth(3).click();
    for(let i=0;i<3;i++)await options.first().click();
    await expect(page.locator('.sn-result .btn-primary')).toBeVisible();
    await page.locator('.sn-finder-foot button').last().click();
    await expect(options).toHaveCount(8);
  });
}
test('store saves locally and compares',async({page})=>{
  await page.goto('/store');
  const buttons=page.locator('li .sn-choices button');
  await buttons.first().click();
  await buttons.nth(1).click();
  await expect(buttons.nth(1)).toHaveAttribute('aria-pressed','true');
  await page.reload();
  await expect(buttons.first()).toHaveAttribute('aria-pressed','true');
});
test('experience preview and restore in disposable CI', async ({ page, baseURL }) => {
  const db = new URL(process.env.DATABASE_URL || 'postgres://localhost/none');
  test.skip(!process.env.CI || !['localhost', '127.0.0.1'].includes(db.hostname) ||
    db.pathname !== '/sanad_ci' || baseURL !== 'http://127.0.0.1:3000' || !!process.env.SNAD_E2E_EXTERNAL,
    'Only the isolated CI server and fixture database may run the write test');
  const login = await page.request.post('/api/v1/auth/login', {
    data: { email: 'admin@snad.dev', password: 'Admin#1234' },
  });
  expect(login.ok()).toBeTruthy();
  const editor=page.locator('.sn-editor');
  async function reopen(){
    await page.goto('/admin');
    await editor.locator('summary').click();
  }
  async function publish(){
    await editor.getByRole('button',{name:/معاينة|Preview/}).click();
    await editor.getByRole('button',{name:/نشر التعديلات|Publish changes/}).click();
    await expect(editor.getByText(/حُفظت التغييرات|Changes saved/)).toBeVisible();
  }
  await reopen();
  const title=editor.locator('input.input').first();
  const initial=await title.inputValue();
  try{
    await title.fill('سند للاختبار');
    await publish();
    await reopen();
    await expect(title).toHaveValue('سند للاختبار');
  }finally{
    await editor.locator('select').first().selectOption('default');
    await expect(title).toHaveValue(initial);
    await publish();
  }
});
