// ORDER 17-R3 — quotation share view E2E (migration-10 unblocks the public page).
// Four tests × three device projects (desktop / mobile / tablet) = 12 runs.
// Each test provisions its OWN quotation through the public + admin API chain
// (quote request → conversion → SENT with share token) so the SENT → VIEWED
// flip contract is exercised per project without cross-test interference.
import { test, expect, type APIRequestContext } from '@playwright/test';

const ADMIN = { email: 'admin@snad.dev', password: 'Admin#1234' };

async function adminCookie(request: APIRequestContext): Promise<string> {
  const res = await request.post('/api/v1/auth/login', { data: ADMIN });
  expect(res.status()).toBe(200);
  const setCookie = res.headers()['set-cookie'] ?? '';
  const m = setCookie.match(/sanad_session=[^;]+/);
  expect(m, 'admin session cookie minted').toBeTruthy();
  return m![0];
}

/** Creates a fresh SENT quotation with a share token; returns quoteNo + token. */
async function provisionSharedQuote(request: APIRequestContext, tag: string) {
  const admin = await adminCookie(request);

  const catalog = await request.get('/api/v1/store/catalog?slug=snad-demo');
  expect(catalog.status()).toBe(200);
  const products = (await catalog.json())?.data?.products ?? [];
  expect(products.length, 'catalog has a product').toBeGreaterThan(0);

  const qr = await request.post('/api/v1/store/quotes', { data: {
    slug: 'snad-demo', source: 'PRODUCT',
    items: [{ productId: products[0].id, qty: 2 }],
    customer: { name: 'E2E Share ' + tag, phone: '0500' + String(1000000 + Math.floor(Math.random() * 8999999)).slice(0, 7) },
    notes: 'quotation share view E2E (R3)',
  } });
  expect(qr.status(), 'quote request accepted').toBe(201);
  const requestId = (await qr.json())?.data?.requestId;

  const inbox = await request.get('/api/v1/admin/store/quotations?kind=requests', { headers: { cookie: admin } });
  expect(inbox.status()).toBe(200);
  const row = (await inbox.json())?.data?.items?.find((x: { requestId?: string }) => x.requestId === requestId);
  expect(row, 'request row resolved in the admin inbox').toBeTruthy();

  const conv = await request.post('/api/v1/admin/store/quotations', { headers: { cookie: admin }, data: { fromRequestId: row!.id } });
  expect(conv.status(), 'conversion creates the QT document').toBe(201);
  const quotation = (await conv.json())?.data?.quotation ?? (await conv.json())?.data;
  expect(quotation?.quoteNo, 'ledger quote number minted').toBeTruthy();

  // the quotation state machine is DRAFT → APPROVED → SENT (never DRAFT→SENT)
  const approve = await request.patch('/api/v1/admin/store/quotations', { headers: { cookie: admin }, data: { id: quotation.id, action: 'transition', status: 'APPROVED' } });
  expect(approve.status(), 'transition to APPROVED persisted').toBe(200);
  const send = await request.patch('/api/v1/admin/store/quotations', { headers: { cookie: admin }, data: { id: quotation.id, action: 'transition', status: 'SENT' } });
  expect(send.status(), 'transition to SENT persisted').toBe(200);

  const docs = await request.get('/api/v1/admin/store/quotations?kind=documents', { headers: { cookie: admin } });
  const doc = (await docs.json())?.data?.items?.find((x: { id?: string }) => x.id === quotation.id);
  expect(doc?.shareToken, 'share token minted for the SENT document').toBeTruthy();
  return { quoteNo: quotation.quoteNo as string, token: doc.shareToken as string, id: quotation.id as string, admin };
}

test.describe('quotation share view (R3)', () => {
  test('share view renders the real quotation document (migration-10 unblocks the page)', async ({ page, request }) => {
    const { quoteNo, token } = await provisionSharedQuote(request, 'render');
    const res = await page.goto(`/quote/${quoteNo}?token=${token}`);
    expect(res?.status(), 'the share page renders 200 (no 42703/500)').toBe(200);
    await expect(page.locator('main')).toBeVisible(); // R3 a11y: real <main> landmark on the printable quote page
    await expect(page.getByText(quoteNo).first()).toBeVisible();
  });

  test('first public view flips SENT → VIEWED (persisted through the guarded definer)', async ({ page, request }) => {
    const { quoteNo, token, id, admin } = await provisionSharedQuote(request, 'flip');
    const res = await page.goto(`/quote/${quoteNo}?token=${token}`);
    expect(res?.status()).toBe(200);
    // the guarded definer flip is idempotent-safe and persisted — verify via the admin plane
    const docs = await request.get('/api/v1/admin/store/quotations?kind=documents', { headers: { cookie: admin } });
    const doc = (await docs.json())?.data?.items?.find((x: { id?: string }) => x.id === id);
    expect(doc?.status, 'the public view flipped the document to VIEWED').toBe('VIEWED');
    expect(doc?.viewedAt, 'viewedAt persisted').toBeTruthy();
  });

  test('tokenless share URL answers 404 (token-gate security contract)', async ({ request }) => {
    const { quoteNo } = await provisionSharedQuote(request, 'tokenless');
    const res = await request.get(`/quote/${quoteNo}`); // no token at all
    expect(res.status(), 'tokenless URL must never render a document').toBe(404);
  });

  test('wrong token answers 404 (forged tokens never render a document)', async ({ request }) => {
    const { quoteNo } = await provisionSharedQuote(request, 'forged');
    const res = await request.get(`/quote/${quoteNo}?token=${'f'.repeat(32)}`);
    expect(res.status(), 'a forged token must never render a document').toBe(404);
  });
});
