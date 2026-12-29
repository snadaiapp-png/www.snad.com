// ORDER 16D-R — F-AUDIT-03: runtime smoke with HARD status assertions.
//
// The pre-16D-R smoke evidence (final-smoke.txt) recorded "product-page: 404".
// Root cause investigated (ORDER 16D-R): the ad-hoc smoke list probed the
// V4.1-era URL /product/<slug>, which does not exist at HEAD — the public
// product page is /store/<slug> (app/store/[slug]/page.tsx). The product page
// itself was NOT broken (E2E storefront-catalog + JSON-LD tests pass on the
// same route). The real defect was the smoke process itself: it could report
// PASS while a mandatory path returned 404. This runner makes the expected
// HTTP status an assertion: any mismatch (or unreachable base URL) is a FAIL
// and exits non-zero — smoke PASS can no longer mask a failed mandatory path.
//
// Usage: node scripts/smoke-runtime.mjs --base http://127.0.0.1:3000 [--slug snad-demo]
// Exits 0 iff every probe returned its expected status.
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    base: { type: 'string', default: process.env.SMOKE_BASE_URL ?? 'http://127.0.0.1:3000' },
    slug: { type: 'string', default: 'snad-demo' },
  },
});

const results = [];
let failed = 0;

async function probe(name, path, expected, { redirect = 'manual' } = {}) {
  let actual = 0;
  let err = '';
  try {
    const res = await fetch(`${values.base}${path}`, { redirect });
    actual = res.status;
    try { await res.text(); } catch { /* body read best-effort */ }
  } catch (e) {
    err = String(e?.cause?.code ?? e?.message ?? e);
  }
  const ok = actual === expected;
  if (!ok) failed++;
  results.push({ name, path, expected, actual, ok, err: err || null });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(28)} ${path}  expected=${expected} actual=${actual}${err ? ` (${err})` : ''}`);
  return ok;
}

// Resolve a LIVE product slug through the catalog API — the smoke list never
// carries stale URL fixtures again (the F-AUDIT-03 root cause).
let productSlug = null;
try {
  const res = await fetch(`${values.base}/api/v1/store/catalog?slug=${encodeURIComponent(values.slug)}`);
  const body = await res.json().catch(() => null);
  const items = body?.data?.items ?? body?.data?.products ?? [];
  productSlug = items.find((p) => p?.slug)?.slug ?? null;
  console.log(`INFO  catalog returned ${Array.isArray(items) ? items.length : 0} items; product slug = ${productSlug ?? 'NONE'}`);
  if (!productSlug) {
    console.log('FAIL  mandatory catalog path: no product slug resolvable — seeded storefront data missing');
    failed++;
  }
} catch (e) {
  console.log(`FAIL  catalog API unreachable: ${e?.cause?.code ?? e?.message ?? e}`);
  failed++;
}

// Mandatory public paths — expected statuses are assertions, not observations.
await probe('home', '/', 200);
await probe('storefront', '/store', 200);
if (productSlug) await probe('product-page', `/store/${encodeURIComponent(productSlug)}`, 200);
await probe('store-catalog-api', `/api/v1/store/catalog?slug=${encodeURIComponent(values.slug)}`, 200);
await probe('cart-page', '/cart', 200);
await probe('checkout-page', '/checkout', 200);
await probe('login-page', '/login', 200);
await probe('auth-me-unauthenticated', '/api/v1/auth/me', 401);
await probe('admin-api-unauthenticated', '/api/v1/orders', 401);
// Private dashboard must not leak to anonymous visitors (redirect to login).
await probe('dashboard-anonymous', '/dashboard', 307);

console.log('---');
const total = results.length;
console.log(`SMOKE ${failed === 0 ? 'PASS' : 'FAIL'} — ${total - failed}/${total} probes matched their expected HTTP status`);
process.exit(failed === 0 ? 0 : 1);
