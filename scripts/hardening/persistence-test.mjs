// SNAD — §14 Restart/Persistence acceptance test against the DEPLOYED site.
// 1) create marker content, 2) verify it is live, 3) (externally redeploy),
// 4) re-check. MODE=verify checks AFTER a redeploy; MODE=create before it.
const BASE = process.env.BASE ?? 'https://snad-3f1t.zai-ai.site';
const MODE = process.env.MODE ?? 'create';
import fs from 'node:fs';
const MARKER_FILE = '/tmp/snad-persist-marker.txt';

const ts = Date.now().toString(36);
let cookie = '';
async function api(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual',
  });
  for (const c of res.headers.getSetCookie?.() ?? []) {
    if (c.startsWith('sanad_session=')) cookie = c.split(';')[0];
  }
  let data = null;
  try { data = await res.json(); } catch {}
  return { status: res.status, data };
}

async function main() {
  if (MODE === 'create') {
    const login = await api('POST', '/api/v1/auth/login', { email: 'admin@snad.dev', password: 'Admin#1234' });
    if (login.status !== 200) { console.error('login failed', login.status); process.exit(2); }
    const pages = await api('GET', '/api/v1/admin/cms/pages');
    const page = pages.data?.data?.items?.[0];
    const mk = await api('POST', '/api/v1/admin/cms/sections', { pageId: page.id, type: 'text', titleAr: `PERSIST-MARKER-${ts}`, titleEn: `PERSIST-MARKER-${ts}` });
    if (mk.status !== 201) { console.error('section create failed', mk.status, JSON.stringify(mk.data)); process.exit(2); }
    const pub = await api('POST', `/api/v1/admin/cms/pages/${page.id}/publish`, { action: 'publish' });
    const html = await (await fetch(`${BASE}/p/${page.slug}`)).text();
    const visible = html.includes(`PERSIST-MARKER-${ts}`);
    fs.writeFileSync(MARKER_FILE, `PERSIST-MARKER-${ts}\n${page.id}\n${page.slug}\n`);
    console.log(`CREATED marker=PERSIST-MARKER-${ts} sectionHTTP=${mk.status} publishHTTP=${pub.status} publicVisible=${visible}`);
    process.exit(visible ? 0 : 1);
  } else {
    const marker = fs.readFileSync(MARKER_FILE, 'utf8').split('\n');
    const markerTitle = marker[0], slug = marker[2];
    const html = await (await fetch(`${BASE}/p/${slug}`)).text();
    const stillThere = html.includes(markerTitle);
    console.log(`VERIFY after redeploy: marker=${markerTitle} stillVisible=${stillThere}`);
    if (stillThere) {
      console.log('PERSISTENCE: PASS — data survived restart/redeploy');
      process.exit(0);
    } else {
      console.log('PERSISTENCE: FAIL — NON-PERSISTENT DATABASE (data lost after redeploy)');
      process.exit(1);
    }
  }
}
main().catch((e) => { console.error(e); process.exit(2); });
