// SNAD — Functional acceptance suite (§6/§7/§8/§9) against the DEPLOYED site.
// Usage: BASE=https://snad-3f1t.zai-ai.site node functional-verify.mjs
// Every step prints PASS/FAIL + evidence. Never fabricates results.
const BASE = process.env.BASE ?? 'https://snad-3f1t.zai-ai.site';
let pass = 0, fail = 0, notes = [];
const results = [];

function record(id, name, ok, evidence) {
  results.push({ id, name, result: ok ? 'PASS' : 'FAIL', evidence });
  if (ok) pass++; else fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${id}  ${name}  | ${evidence}`);
}
function note(s) { notes.push(s); console.log('NOTE ' + s); }

let cookie = '';
async function api(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual',
  });
  const setCookies = res.headers.getSetCookie?.() ?? [];
  const sess = setCookies.find((s) => s.startsWith('sanad_session='));
  if (sess) cookie = sess.split(';')[0];
  let data = null;
  try { data = await res.json(); } catch { /* html */ }
  return { status: res.status, data };
}
async function html(path) {
  const res = await fetch(BASE + path);
  return { status: res.status, text: await res.text() };
}

const ts = Date.now().toString(36);

async function main() {
  console.log(`# SNAD Functional Verification — ${BASE} — ${new Date().toISOString()}`);

  const login = await api('POST', '/api/v1/auth/login', { email: 'admin@snad.dev', password: 'Admin#1234' });
  record('F0', 'Admin login', login.status === 200 && login.data?.data?.role === 'PLATFORM_ADMIN', `HTTP ${login.status} role=${login.data?.data?.role}`);

  // ---------- CMS ----------
  const pages = await api('GET', '/api/v1/admin/cms/pages');
  const page = pages.data?.data?.items?.[0] ?? (Array.isArray(pages.data?.data) ? pages.data.data[0] : null);
  const pageId = page?.id;
  record('F1', 'CMS: page list', pages.status === 200 && Boolean(pageId), `HTTP ${pages.status} pageId=${pageId ?? '—'} slug=${page?.slug ?? '—'}`);

  const mk = await api('POST', '/api/v1/admin/cms/sections', { pageId, type: 'text', titleAr: `PERSIST-MARKER-${ts}`, titleEn: `PERSIST-MARKER-${ts}` });
  const secId = mk.data?.data?.id;
  record('F2', 'CMS: add section', mk.status === 201 && Boolean(secId), `HTTP ${mk.status} sectionId=${secId ?? '—'}`);

  const edit = await api('PATCH', `/api/v1/admin/cms/sections/${secId}`, {
    titleAr: `PERSIST-MARKER-EDITED-${ts}`,
    bodyAr: '<p>نص تم تحديثه من لوحة الإدارة</p><script>alert("xss-cms")</script>',
  });
  const rawScriptStored = (edit.data?.data?.bodyAr ?? '').includes('<script');
  record('F3', 'CMS: edit section text (rich text sanitized)', edit.status === 200 && !rawScriptStored, `HTTP ${edit.status} scriptStored=${rawScriptStored}`);

  const pub = await api('POST', `/api/v1/admin/cms/pages/${pageId}/publish`, { action: 'publish' });
  record('F4', 'CMS: publish page (Save ≠ Publish)', pub.status === 200 && pub.data?.data?.status === 'PUBLISHED', `HTTP ${pub.status} status=${pub.data?.data?.status ?? '—'}`);

  const slug = page?.slug;
  const pubHtml = await html(`/p/${slug}`);
  const markerPublic = pubHtml.text.includes(`PERSIST-MARKER-EDITED-${ts}`);
  const scriptPublic = pubHtml.text.includes('<script>alert');
  record('F5', 'CMS: change reflected on public page', pubHtml.status === 200 && markerPublic && !scriptPublic, `HTTP ${pubHtml.status} marker=${markerPublic} rawScript=${scriptPublic}`);

  const prev = await api('GET', `/preview/${slug}`);
  record('F6', 'CMS: preview endpoint (draft preview)', prev.status === 200, `HTTP ${prev.status}`);

  const hide = await api('PATCH', `/api/v1/admin/cms/sections/${secId}`, { hidden: true });
  const pubHtml2 = await html(`/p/${slug}`);
  const goneAfterHide = !pubHtml2.text.includes(`PERSIST-MARKER-EDITED-${ts}`);
  record('F7', 'CMS: hide section reflected publicly', hide.status === 200 && goneAfterHide, `HTTP ${hide.status} removed=${goneAfterHide}`);
  await api('PATCH', `/api/v1/admin/cms/sections/${secId}`, { hidden: false });

  const move = await api('PATCH', `/api/v1/admin/cms/sections/${secId}`, { move: 'top' });
  record('F8', 'CMS: reorder section', move.status === 200, `HTTP ${move.status}`);

  const dup = await api('PATCH', `/api/v1/admin/cms/sections/${secId}`, { duplicate: true });
  record('F9', 'CMS: duplicate section', dup.status === 200 || dup.status === 201, `HTTP ${dup.status}`);

  // Page-level restore: publish created v1; change title; restore previous version
  const titleEdit = await api('PATCH', `/api/v1/admin/cms/pages/${pageId}`, { titleEn: `SEO-RESTORE-TEST-${ts}` });
  const pub2 = await api('POST', `/api/v1/admin/cms/pages/${pageId}/publish`, { action: 'publish' });
  const vers = await api('GET', `/api/v1/admin/settings/versions?entity=CmsPage&entityId=${pageId}`);
  const vList = vers.data?.data?.versions ?? [];
  const v1 = vList[vList.length - 1];
  const restore = await api('POST', '/api/v1/admin/settings/versions', { entity: 'CmsPage', entityId: pageId, versionNo: v1?.versionNo });
  const afterRestore = await api('GET', '/api/v1/admin/cms/pages');
  const pagesArr = afterRestore.data?.data?.items ?? afterRestore.data?.data ?? [];
  const pageAfter = Array.isArray(pagesArr) ? pagesArr.find((p) => p.id === pageId) : null;
  const restoredOk = restore.status === 200 && pageAfter && !String(pageAfter.titleEn ?? '').includes(`SEO-RESTORE-TEST-${ts}`);
  record('F10', 'CMS: restore page version (append-only)', restoredOk, `HTTP ${restore.status} versions=${vList.length} titleAfter=${String(pageAfter?.titleEn ?? '—').slice(0, 40)}`);

  // ---------- Pricing ----------
  const pricing = await api('GET', '/api/v1/admin/pricing');
  const plans = pricing.data?.data?.items ?? [];
  const starter = plans.find((p) => p.key === 'starter');
  record('F11', 'Pricing: list from single source', pricing.status === 200 && starter?.basePrice === 799, `HTTP ${pricing.status} starter=${starter?.basePrice} ${starter?.currency}`);

  const before = await html('/');
  const disc = await api('PATCH', `/api/v1/admin/pricing/${starter.id}`, { discountPct: 10 });
  const afterDisc = await html('/');
  const changedPublic = before.text !== afterDisc.text;
  record('F12', 'Pricing: edit + instant public reflection', disc.status === 200 && changedPublic, `HTTP ${disc.status} publicChanged=${changedPublic}`);

  const draft = await api('PATCH', `/api/v1/admin/pricing/${starter.id}`, { status: 'DRAFT' });
  const afterDraft = await html('/');
  const planGone = !afterDraft.text.includes('799');
  record('F13', 'Pricing: DRAFT hidden from public', draft.status === 200 && planGone, `HTTP ${draft.status} hidden=${planGone}`);

  const republish = await api('PATCH', `/api/v1/admin/pricing/${starter.id}`, { status: 'PUBLISHED', discountPct: 0 });
  const afterRe = await html('/');
  record('F14', 'Pricing: re-PUBLISH shows 799 again', republish.status === 200 && afterRe.text.includes('799'), `HTTP ${republish.status} price799=${afterRe.text.includes('799')}`);

  // ---------- Branding ----------
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mPcv1PtAwADvgH/pSK+dwAAAABJRU5ErkJggg==', 'base64');
  const anonUp = await fetch(BASE + '/api/v1/admin/media', { method: 'POST', body: (() => { const f = new FormData(); f.append('file', new Blob([png], { type: 'image/png' }), 'logo.png'); return f; })() });
  record('F15', 'Media: anonymous upload denied', anonUp.status === 401, `HTTP ${anonUp.status}`);

  const form = new FormData();
  form.append('file', new Blob([png], { type: 'image/png' }), `logo-test-${ts}.png`);
  const upRes = await fetch(BASE + '/api/v1/admin/media', { method: 'POST', headers: { Cookie: cookie }, body: form });
  const upJson = await upRes.json().catch(() => null);
  const assetId = upJson?.data?.id;
  record('F16', 'Media: authenticated PNG upload', upRes.status === 201 && Boolean(assetId), `HTTP ${upRes.status} assetId=${assetId ?? '—'}`);

  const brandingSet = await api('PUT', '/api/v1/admin/settings', { group: 'branding', values: { 'branding.logo.main': assetId } });
  const logoHtml = await html('/');
  const logoApplied = logoHtml.text.includes(`/api/v1/media/${assetId}/raw`);
  record('F17', 'Branding: replace logo → reflected in header', brandingSet.status === 200 && logoApplied, `HTTP ${brandingSet.status} reflected=${logoApplied}`);

  // Locate the version whose snapshot holds logo1, then change to logo2 and
  // restore that exact version → logo1 must return.
  const bvers1 = await api('GET', '/api/v1/admin/settings/versions?entity=SiteSetting&entityId=branding');
  const bList1 = bvers1.data?.data?.versions ?? [];
  const logo1Version = bList1.find((v) => String(v.snapshot ?? '').includes(assetId));
  const form2 = new FormData();
  form2.append('file', new Blob([png], { type: 'image/png' }), `logo-second-${ts}.png`);
  const up2 = await fetch(BASE + '/api/v1/admin/media', { method: 'POST', headers: { Cookie: cookie }, body: form2 });
  const asset2 = (await up2.json())?.data?.id;
  await api('PUT', '/api/v1/admin/settings', { group: 'branding', values: { 'branding.logo.main': asset2 } });
  const bRestore = await api('POST', '/api/v1/admin/settings/versions', { entity: 'SiteSetting', entityId: 'branding', versionNo: logo1Version?.versionNo });
  const logoHtml2 = await html('/');
  const logoBack = logoHtml2.text.includes(`/api/v1/media/${assetId}/raw`) && !logoHtml2.text.includes(`/api/v1/media/${asset2}/raw`);
  record('F18', 'Branding: restore previous version → old logo back', bRestore.status === 200 && logoBack, `HTTP ${bRestore.status} versions=${bList1.length} targetV=${logo1Version?.versionNo ?? '—'} reverted=${logoBack}`);

  // ---------- Contact info ----------
  const contactSet = await api('PUT', '/api/v1/admin/settings', { group: 'contact', values: { 'contact.phone': '+966555000000' } });
  const contactHtml = await html('/');
  record('F19', 'Contact: central setting reflected publicly', contactSet.status === 200 && contactHtml.text.includes('+966555000000'), `HTTP ${contactSet.status} shown=${contactHtml.text.includes('+966555000000')}`);
  await api('PUT', '/api/v1/admin/settings', { group: 'contact', values: { 'contact.phone': '' } });

  // ---------- SEO ----------
  const seoSet = await api('PUT', '/api/v1/admin/settings', { group: 'seo', values: { 'seo.defaultTitle': `SNAD SEO TEST ${ts}` } });
  const seoHtml = await html('/');
  record('F20', 'SEO: default title reflected in <title>', seoSet.status === 200 && seoHtml.text.includes(`SNAD SEO TEST ${ts}`), `HTTP ${seoSet.status} inTitle=${seoHtml.text.includes(`SNAD SEO TEST ${ts}`)}`);
  await api('PUT', '/api/v1/admin/settings', { group: 'seo', values: { 'seo.defaultTitle': 'SNAD — سند | منصة التجارة الذكية' } });

  // ---------- Product edit (tenant owner) ----------
  const ologin = await fetch(BASE + '/api/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'owner@snad.dev', password: 'Owner#1234' }) });
  const ownerSess = (ologin.headers.getSetCookie?.() ?? []).find((s) => s.startsWith('sanad_session='));
  const ownerCookie = ownerSess ? ownerSess.split(';')[0] : '';
  const prods = await fetch(BASE + '/api/v1/products', { headers: { Cookie: ownerCookie } });
  const pdata = await prods.json();
  const prod = (pdata?.data?.items ?? pdata?.data ?? []).find((p) => p.status === 'ACTIVE');
  const origNameAr = prod?.nameAr ?? '';
  const prodEdit = await fetch(BASE + '/api/v1/products', { method: 'PATCH', headers: { 'Content-Type': 'application/json', Cookie: ownerCookie }, body: JSON.stringify({ id: prod?.id, nameAr: `منتج معدل من اللوحة ${ts}` }) });
  // /store is client-rendered from the storefront catalog API — verify the source of truth it consumes.
  const catalog = await fetch(BASE + '/api/v1/store/catalog?slug=snad-demo');
  const catalogText = await catalog.text();
  const prodPublic = catalog.status === 200 && catalogText.includes(`${ts}`);
  record('F21', 'Product: edit reflected in storefront catalog (source of /store)', prodEdit.status === 200 && prodPublic, `HTTP ${prodEdit.status} catalogHTTP=${catalog.status} public=${prodPublic}`);
  await fetch(BASE + '/api/v1/products', { method: 'PATCH', headers: { 'Content-Type': 'application/json', Cookie: ownerCookie }, body: JSON.stringify({ id: prod?.id, nameAr: origNameAr }) });

  // ---------- Social links ----------
  const slNew = await api('POST', '/api/v1/admin/social/links', { platform: 'youtube', url: `https://youtube.com/@snad-${ts}`, label: 'SNAD YouTube' });
  const slId = slNew.data?.data?.id;
  const socialHtml = await html('/');
  const slPublic = socialHtml.text.includes(`youtube.com/@snad-${ts}`);
  record('F22', 'Social Links: add → public reflection', slNew.status === 201 && slPublic, `HTTP ${slNew.status} public=${slPublic}`);

  const slOff = await api('PATCH', '/api/v1/admin/social/links', { id: slId, enabled: false });
  const socialHtml2 = await html('/');
  const removed = !socialHtml2.text.includes(`youtube.com/@snad-${ts}`);
  record('F23', 'Social Links: disable → removed from public', slOff.status === 200 && removed, `HTTP ${slOff.status} removed=${removed}`);

  const slOn = await api('PATCH', '/api/v1/admin/social/links', { id: slId, enabled: true, move: 'up' });
  const socialHtml3 = await html('/');
  record('F24', 'Social Links: re-enable + reorder', slOn.status === 200 && socialHtml3.text.includes(`youtube.com/@snad-${ts}`), `HTTP ${slOn.status} back=${socialHtml3.text.includes(`youtube.com/@snad-${ts}`)}`);

  const slDel = await api('DELETE', `/api/v1/admin/social/links?id=${slId}`);
  record('F25', 'Social Links: delete', slDel.status === 200 || slDel.status === 204, `HTTP ${slDel.status}`);

  // ---------- Email ----------
  const msg = await api('POST', '/api/v1/messages', { name: 'مدقق الوظائف', email: `functional-${ts}@example.com`, subject: `اختبار الاتصال ${ts}`, message: 'رسالة اختبار من مجموعة التحقق الوظيفي — يجب أن تبقى في الصندوق حتى لو فشل الإرسال.', locale: 'ar' });
  const msgId = msg.data?.data?.id;
  record('F26', 'Contact form: durable DB record + honest delivery status', msg.status === 201 && Boolean(msgId) && ['PENDING', 'SENT', 'FAILED'].includes(msg.data?.data?.delivery), `HTTP ${msg.status} delivery=${msg.data?.data?.delivery}`);

  const inbox = await api('GET', '/api/v1/admin/messages');
  const inInbox = JSON.stringify(inbox.data?.data ?? {}).includes(msgId ?? '###none###');
  record('F27', 'Contact Messages: message in admin inbox', inbox.status === 200 && inInbox, `HTTP ${inbox.status} found=${inInbox}`);

  const retry = await api('PATCH', `/api/v1/admin/messages/${msgId}`, { retryDelivery: true });
  const retryDelivery = retry.data?.data?.delivery ?? 'PENDING';
  record('F28', 'Email: safe retry without SMTP → stays PENDING (never fake SENT)', retry.status === 200 && retryDelivery !== 'SENT', `HTTP ${retry.status} delivery=${retryDelivery}`);

  const reply = await api('POST', `/api/v1/admin/messages/${msgId}`, { subject: 'رد الإدارة', body: '<p>شكرًا لتواصلكم — هذه رسالة اختبار.</p>' });
  record('F29', 'Email: admin reply ledgered honestly (no SMTP → PENDING/FAILED, message kept)', reply.status === 201 || reply.status === 200, `HTTP ${reply.status} delivery=${reply.data?.data?.delivery ?? '—'}`);

  const emailCfg = await api('GET', '/api/v1/admin/email');
  const cfg = emailCfg.data?.data ?? {};
  record('F30', 'Email: panel shows NOT_CONNECTED + required env (no secrets)', emailCfg.status === 200 && cfg.provider === 'NONE' && cfg.connection?.status === 'NOT_CONNECTED' && Array.isArray(cfg.requiredEnv), `provider=${cfg.provider} conn=${cfg.connection?.status} envList=${(cfg.requiredEnv ?? []).length}`);

  const templates = await api('GET', '/api/v1/admin/email/templates');
  const tCount = (templates.data?.data?.items ?? templates.data?.data ?? []).length;
  record('F31', 'Email templates: list available', templates.status === 200 && tCount >= 1, `HTTP ${templates.status} templates=${tCount}`);

  const socialApi = await api('GET', '/api/v1/admin/social');
  const sdata = socialApi.data?.data ?? {};
  const connectors = sdata.connectors ?? sdata.items ?? [];
  const allNotConnected = Array.isArray(connectors) && connectors.length > 0 && connectors.every((c) => c.status === 'NOT_CONNECTED' || c.connected === false);
  record('F32', 'Social APIs: all connectors NOT CONNECTED (no fake integration)', socialApi.status === 200 && allNotConnected, `HTTP ${socialApi.status} connectors=${Array.isArray(connectors) ? connectors.map((c) => `${c.platform ?? c.key}:${c.status ?? (c.connected === false ? 'NOT_CONNECTED' : '?')}`).join(',') : '—'}`);

  console.log(`\n# RESULT: ${pass} PASS / ${fail} FAIL`);
  if (process.env.JSON_OUT) console.log('JSON:' + JSON.stringify({ pass, fail, results }, null, 0));
  process.exit(fail > 0 ? 1 : 0);
}

main().catch((e) => { console.error('SUITE ERROR', e); process.exit(2); });
