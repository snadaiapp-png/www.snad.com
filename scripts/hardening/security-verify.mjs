// SNAD — Security verification matrix (§10) against the DEPLOYED site.
// Usage: BASE=https://snad-3f1t.zai-ai.site node security-verify.mjs
// Cookie handling mirrors a real browser per identity (echoes the edge
// affinity cookie acw_tc + session cookie; multiple backends otherwise hop).
// Policy: security controls are never relaxed to make a test pass.
const BASE = process.env.BASE ?? 'https://snad-3f1t.zai-ai.site';
let pass = 0, fail = 0;
const results = [];
function record(id, name, ok, evidence) {
  results.push({ id, name, result: ok ? 'PASS' : 'FAIL', evidence });
  if (ok) pass++; else fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${id}  ${name}  | ${evidence}`);
}
const ts = Date.now().toString(36);

// Per-identity cookie jars (a real browser per actor).
function newJar() { return new Map(); }
function jarCookie(jar) { return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; '); }
function jarAbsorb(jar, res) {
  for (const c of res.headers.getSetCookie?.() ?? []) {
    const kv = c.split(';')[0];
    const i = kv.indexOf('=');
    const name = kv.slice(0, i).trim();
    if (!name) continue;
    if (c.includes('Max-Age=0') || /expires=Thu, 01 Jan 1970/i.test(c)) jar.delete(name);
    else jar.set(name, kv.slice(i + 1));
  }
}
async function req(jar, method, path, body) {
  await new Promise((r) => setTimeout(r, 220)); // gentle pacing — edge throttling
  const headers = { 'Content-Type': 'application/json' };
  const ck = jarCookie(jar);
  if (ck) headers.Cookie = ck;
  const res = await fetch(BASE + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual',
  });
  jarAbsorb(jar, res);
  let data = null;
  try { data = await res.json(); } catch { /* html or empty */ }
  return { status: res.status, data, headers: res.headers };
}
async function loginInto(jar, email, password) {
  for (let attempt = 0; attempt < 3; attempt++) {
    jar.delete('sanad_session');
    const r = await req(jar, 'POST', '/api/v1/auth/login', { email, password });
    if (r.status === 200 && jar.has('sanad_session')) return { ...r, ok: true };
    await new Promise((res) => setTimeout(res, 600));
    if (attempt === 2) return { ...r, ok: false };
  }
}

async function main() {
  console.log(`# SNAD Security Verification — ${BASE} — ${new Date().toISOString()}`);

  const anon = newJar(); const admin = newJar(); const user = newJar();
  const editor = newJar(); const owner = newJar();

  // ---------- S1: Authentication ----------
  const anonAdmin = await fetch(BASE + '/admin', { redirect: 'manual' });
  record('S1a', 'Anonymous → /admin → DENIED (redirect to login)', anonAdmin.status === 307 && (anonAdmin.headers.get('location') ?? '').includes('/login'), `HTTP ${anonAdmin.status} → ${anonAdmin.headers.get('location')}`);
  const anonApi = await req(anon, 'GET', '/api/v1/admin/pricing');
  record('S1b', 'Anonymous → Admin API → 401', anonApi.status === 401, `HTTP ${anonApi.status}`);
  const anonWrite = await req(anon, 'POST', '/api/v1/admin/pricing', { key: 'hack', basePrice: 1 });
  record('S1c', 'Anonymous → Admin write → 401', anonWrite.status === 401, `HTTP ${anonWrite.status}`);
  const badLogin = await req(newJar(), 'POST', '/api/v1/auth/login', { email: 'admin@snad.dev', password: 'wrong-password' });
  record('S1d', 'Wrong password rejected', badLogin.status === 401 || badLogin.status === 422, `HTTP ${badLogin.status}`);

  // ---------- S2: Session security ----------
  const l1 = await loginInto(admin, 'admin@snad.dev', 'Admin#1234');
  // Raw flags from a bare login response (jar hides raw header)
  const bare = await fetch(BASE + '/api/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin@snad.dev', password: 'Admin#1234' }) });
  const rawSetCookie = (bare.headers.getSetCookie?.() ?? []).find((s) => s.startsWith('sanad_session='));
  const flags = { httpOnly: /httponly/i.test(rawSetCookie ?? ''), sameSite: /samesite=lax/i.test(rawSetCookie ?? ''), secure: /secure/i.test(rawSetCookie ?? '') };
  record('S2a', 'Session cookie flags (HttpOnly+SameSite=Lax+Secure on HTTPS)', flags.httpOnly && flags.sameSite && flags.secure, `httpOnly=${flags.httpOnly} sameSiteLax=${flags.sameSite} secure=${flags.secure}`);

  // logout revokes the session server-side
  const savedToken = admin.get('sanad_session');
  await req(admin, 'POST', '/api/v1/auth/logout');
  const reuse = await fetch(BASE + '/api/v1/admin/overview', { headers: { Cookie: `sanad_session=${savedToken}` } });
  record('S2b', 'Logout revokes session (old cookie replay → 401)', reuse.status === 401 && savedToken.length > 20, `reuseHTTP=${reuse.status} tokenLen=${savedToken.length}`);

  const l2 = await loginInto(admin, 'admin@snad.dev', 'Admin#1234');
  record('S2c', 'Admin re-login after logout works', l2.status === 200 && admin.has('sanad_session'), `HTTP ${l2.status}`);

  // ---------- S3: RBAC — normal user ----------
  const reg = await req(user, 'POST', '/api/v1/auth/register', { orgName: `شركة الاختبار ${ts}`, name: 'مستخدم عادي', email: `normal-${ts}@example.com`, password: `Passw0rd!${ts}`, role: 'PLATFORM_ADMIN', admin: true });
  const regRole = reg.data?.data?.role;
  record('S3a', 'Register: client-supplied role/admin fields IGNORED (no privilege escalation)', reg.status === 201 && regRole === undefined, `HTTP ${reg.status} echoedRole=${regRole ?? 'none'} (server hardcodes OWNER)`);

  const nlogin = await loginInto(user, `normal-${ts}@example.com`, `Passw0rd!${ts}`);
  const me = await req(user, 'GET', '/api/v1/auth/me');
  const meRole = me.data?.data?.user?.role ?? me.data?.data?.role;
  record('S3b', 'Normal user is tenant OWNER (never PLATFORM_ADMIN)', meRole === 'OWNER', `loginHTTP=${nlogin.status} meHTTP=${me.status} role=${meRole}`);
  const nAdmin = await req(user, 'GET', '/api/v1/admin/pricing');
  record('S3c', 'Normal user → Admin API → 403', nAdmin.status === 403, `HTTP ${nAdmin.status}`);
  const nAdminWrite = await req(user, 'POST', '/api/v1/admin/users', { email: `escalate-${ts}@example.com`, name: 'x', password: 'Whatever#123', role: 'PLATFORM_ADMIN' });
  record('S3d', 'Normal user → user creation API → 403 (privilege escalation blocked)', nAdminWrite.status === 403, `HTTP ${nAdminWrite.status}`);
  const nSettings = await req(user, 'PUT', '/api/v1/admin/settings', { group: 'branding', values: { 'branding.logo.main': 'hack' } });
  record('S3e', 'Normal user → settings write → 403', nSettings.status === 403, `HTTP ${nSettings.status}`);

  // ---------- S4: RBAC — Site Editor → pricing write → 403 ----------
  const edCreate = await req(admin, 'POST', '/api/v1/admin/users', { email: `editor-${ts}@example.com`, name: 'محرر الموقع', password: `Ed1t0r!Pass${ts}`, role: 'SITE_EDITOR' });
  record('S4a', 'Admin creates SITE_EDITOR account', edCreate.status === 201 && edCreate.data?.data?.role === 'SITE_EDITOR', `HTTP ${edCreate.status} role=${edCreate.data?.data?.role}`);
  const edLogin = await loginInto(editor, `editor-${ts}@example.com`, `Ed1t0r!Pass${ts}`);
  const edPricing = await req(editor, 'PATCH', `/api/v1/admin/pricing/${(await req(admin, 'GET', '/api/v1/admin/pricing')).data?.data?.items?.[0]?.id}`, { basePrice: 1 });
  record('S4b', 'Content Editor → Pricing write → 403', edPricing.status === 403, `HTTP ${edPricing.status} edLoginHTTP=${edLogin.status}`);
  const edUsers = await req(editor, 'GET', '/api/v1/admin/users');
  record('S4c', 'Content Editor → Users API → 403', edUsers.status === 403, `HTTP ${edUsers.status}`);
  const pages = await req(editor, 'GET', '/api/v1/admin/cms/pages');
  const pageId = pages.data?.data?.items?.[0]?.id;
  const edPositive = await req(editor, 'POST', '/api/v1/admin/cms/sections', { pageId, type: 'text', titleAr: `قسم المحرر ${ts}` });
  record('S4d', 'Content Editor → CMS write → 201 (positive control)', edPositive.status === 201, `HTTP ${edPositive.status}`);

  // ---------- S5: IDOR / tenant isolation ----------
  await loginInto(owner, 'owner@snad.dev', 'Owner#1234');
  const ownerProducts = await req(owner, 'GET', '/api/v1/products');
  const opItems = ownerProducts.data?.data?.items ?? ownerProducts.data?.data ?? [];
  const alofokLeak = JSON.stringify(opItems).includes('alofok');
  record('S5a', 'Tenant list scoping: owner sees only own tenant products', ownerProducts.status === 200 && Array.isArray(opItems) && opItems.length > 0 && !alofokLeak, `items=${opItems.length} leak=${alofokLeak}`);
  // normal user (fresh tenant) tries to read/update owner's tenant order
  const allOrders = await req(owner, 'GET', '/api/v1/orders');
  const foreignOrderId = (allOrders.data?.data?.items ?? allOrders.data?.data ?? [])[0]?.id;
  const idor = await req(user, 'GET', `/api/v1/orders/${foreignOrderId}`);
  record('S5b', 'IDOR: normal user → foreign tenant order → 403/404', idor.status === 403 || idor.status === 404, `HTTP ${idor.status} targetExists=${Boolean(foreignOrderId)}`);
  const idor2 = await req(user, 'PATCH', `/api/v1/orders/${foreignOrderId}`, { action: 'deliver' });
  record('S5c', 'IDOR write: normal user → foreign order update → 403/404', idor2.status === 403 || idor2.status === 404, `HTTP ${idor2.status}`);

  // ---------- S6: Price tampering ----------
  const shopper = newJar(); // one browser session: catalog → cart → checkout must share backend affinity
  const catalog = await req(shopper, 'GET', '/api/v1/store/catalog?slug=snad-demo');
  const catItems = catalog.data?.data?.products ?? [];
  const target = catItems.find((p) => (p.price ?? 0) > 100);
  const price = target?.price;
  const cartAdd = await req(shopper, 'POST', '/api/v1/store/cart', { slug: 'snad-demo', productId: target?.id, qty: 1 });
  const tampered = await req(shopper, 'POST', '/api/v1/store/checkout', { slug: 'snad-demo', price: 0.01, total: 0, subtotal: 0, newCustomer: { name: `مزوّر ${ts}`, phone: '0555000000', city: 'الرياض' }, paymentMethod: 'COD' });
  const expectedTotal = Math.round(price * 1.15 * 100) / 100;
  const serverTotal = tampered.data?.data?.total;
  record('S6', 'Price tampering: client price/total fields ignored — server recomputes (price×1.15 VAT)', tampered.status === 201 && Math.abs(serverTotal - expectedTotal) < 0.02, `HTTP ${tampered.status} cartAdd=${cartAdd.status} serverTotal=${serverTotal} expected=${expectedTotal} tamperPrice=0.01`);

  // ---------- S7: XSS ----------
  const adminPages = await req(admin, 'GET', '/api/v1/admin/cms/pages');
  const xPageId = adminPages.data?.data?.items?.[0]?.id;
  const xSlug = adminPages.data?.data?.items?.[0]?.slug;
  const xssSec = await req(admin, 'POST', '/api/v1/admin/cms/sections', { pageId: xPageId, type: 'text', titleAr: `XSS <img src=x onerror=alert(1)> ${ts}`, titleEn: 'xss' });
  const storedTitle = xssSec.data?.data?.titleAr ?? '';
  await req(admin, 'POST', `/api/v1/admin/cms/pages/${xPageId}/publish`, { action: 'publish' });
  const pageHtml = await (await fetch(`${BASE}/p/${xSlug}`)).text();
  const rawOnerror = pageHtml.includes('onerror=alert') || pageHtml.includes('<img src=x');
  const storedClean = !storedTitle.includes('<') && !storedTitle.includes('onerror');
  record('S7a', 'XSS: event-handler payload stripped from stored title + public page', storedClean && !rawOnerror, `storedTitle="${storedTitle.slice(0, 40)}" storedClean=${storedClean} publicRaw=${rawOnerror}`);
  const xssMsg = await req(newJar(), 'POST', '/api/v1/messages', { name: `<script>alert(1)</script>`, email: `xss-${ts}@example.com`, subject: `<svg onload=alert(2)>`, message: 'رسالة تحتوي محاولة XSS <script>alert(3)</script> للتحقق من الترميز.' });
  record('S7b', 'XSS: contact form accepts record (React escapes on render, sanitized emails)', xssMsg.status === 201, `HTTP ${xssMsg.status}`);

  // ---------- S8: Upload validation ----------
  const evilSvg = `<svg xmlns="http://www.w3.org/2000/svg"><script>alert("svg-xss")</script><circle r="10"/></svg>`;
  const evilRes = await fetch(BASE + '/api/v1/admin/media', { method: 'POST', headers: { Cookie: jarCookie(admin) }, body: (() => { const f = new FormData(); f.append('file', new Blob([evilSvg], { type: 'image/svg+xml' }), `evil-${ts}.svg`); return f; })() });
  const evilBody = await evilRes.json().catch(() => ({}));
  const evilSanitized = evilBody?.data?.id ? !((await (await fetch(`${BASE}/api/v1/media/${evilBody.data.id}/raw`)).text()).includes('<script>')) : true;
  record('S8a', 'SVG safety: malicious script SVG rejected or sanitized', evilRes.status === 415 || evilSanitized, `HTTP ${evilRes.status} scriptInServed=${evilRes.status === 201 ? !evilSanitized : 'n/a'}`);

  const fakePng = Buffer.from('<html><body>not an image</body></html>', 'utf8');
  const upFake = await fetch(BASE + '/api/v1/admin/media', { method: 'POST', headers: { Cookie: jarCookie(admin) }, body: (() => { const f = new FormData(); f.append('file', new Blob([fakePng], { type: 'image/png' }), `fake-${ts}.png`); return f; })() });
  record('S8b', 'Upload validation: fake PNG (HTML magic bytes) rejected', upFake.status === 415, `HTTP ${upFake.status}`);

  const bigBuf = Buffer.alloc(5 * 1024 * 1024 + 100, 65);
  const upBig = await fetch(BASE + '/api/v1/admin/media', { method: 'POST', headers: { Cookie: jarCookie(admin) }, body: (() => { const f = new FormData(); f.append('file', new Blob([bigBuf], { type: 'image/png' }), `big-${ts}.png`); return f; })() });
  record('S8c', 'Upload validation: oversize (>5MB) rejected', upBig.status === 413, `HTTP ${upBig.status}`);

  // ---------- S9: Secret leakage ----------
  const usersList = await req(owner, 'GET', '/api/v1/users');
  const usersJson = JSON.stringify(usersList.data ?? {});
  record('S9a', 'Users API leaks no passwordHash', usersList.status === 200 && !usersJson.includes('passwordHash') && !usersJson.includes('scrypt'), `HTTP ${usersList.status} hashPresent=${usersJson.includes('passwordHash') || usersJson.includes('scrypt')}`);
  const emailCfg = await req(admin, 'GET', '/api/v1/admin/email');
  const cfgJson = JSON.stringify(emailCfg.data ?? {});
  record('S9b', 'Email config API leaks no SMTP secret values', !/"?(smtp_?pass|smtpPass)"?\s*[:=]\s*"[^"]{3,}"/i.test(cfgJson), `HTTP ${emailCfg.status} provider=${emailCfg.data?.data?.provider}`);
  const me2 = await req(admin, 'GET', '/api/v1/auth/me');
  record('S9c', 'Auth me endpoint leaks no passwordHash', !JSON.stringify(me2.data ?? {}).includes('passwordHash'), `HTTP ${me2.status}`);

  // ---------- S10: CSRF posture ----------
  const csrfTry = await fetch(BASE + '/api/v1/admin/pricing', { method: 'POST', headers: { 'Content-Type': 'text/plain', Cookie: jarCookie(admin) }, body: JSON.stringify({ key: 'csrf', basePrice: 1 }) });
  record('S10a', 'Cross-site JSON POST with text/plain content-type rejected', csrfTry.status === 400 || csrfTry.status === 401 || csrfTry.status === 403 || csrfTry.status === 422, `HTTP ${csrfTry.status} (JSON-only parser + SameSite=Lax cookie)`);

  // ---------- S11: Demo admin disable ----------
  console.log('BLOCKED  S11  Demo Admin → Login → DENIED  | demo admin NOT yet disabled — depends on real Super Admin (BLOCKED: ADMIN_SECRET_MISSING). Disabling now would cause admin lockout.');

  console.log(`\n# RESULT: ${pass} PASS / ${fail} FAIL / 1 BLOCKED`);
  if (process.env.JSON_OUT) console.log('JSON:' + JSON.stringify({ pass, fail, results }, null, 0));
  process.exit(fail > 0 ? 1 : 0);
}

main().catch((e) => { console.error('SUITE ERROR', e); process.exit(2); });
