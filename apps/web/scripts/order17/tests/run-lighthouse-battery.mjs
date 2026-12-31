#!/usr/bin/env node
/**
 * ORDER 17-R2 §5 — Lighthouse battery: 3 rounds per main page (lab metrics).
 * Targets the LOCAL production build on :3000 (isolated, seeded DB).
 * Pages: /, /store, /p/<first-product-slug>, /login, /cart
 * Rounds: 3 mobile runs per page (+1 desktop round for / and /store).
 * Output: per-run JSON (full Lighthouse report) + a compact summary with
 * median/variance per page, and the status of the owner-listed a11y audits.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { homedir } from 'node:os';

function argVal(name, def) {
  const i = process.argv.indexOf(name);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : def;
}
const BASE = argVal('--base', 'http://127.0.0.1:3000');
const OUT = argVal('--out', path.resolve(import.meta.dirname, '..', '..', '..', '..', '..', 'download', 'LIGHTHOUSE-EVIDENCE'));
const ROUNDS = 3;
mkdirSync(OUT, { recursive: true });

function chromePath() {
  const base = path.join(homedir(), '.cache', 'ms-playwright');
  if (existsSync(base)) {
    const dirs = readdirSync(base).filter((d) => d.startsWith('chromium-') && !d.includes('headless')).sort().reverse();
    for (const d of dirs) {
      const p = path.join(base, d, 'chrome-linux64', 'chrome');
      if (existsSync(p)) return p;
    }
  }
  return 'chrome';
}
const CHROME = argVal('--chrome', chromePath());

function median(arr) { const s = [...arr].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }

const WATCHED_AUDITS = ['color-contrast', 'label-content-name-mismatch', 'target-size', 'landmark-one-main', 'td-has-header', 'meta-description'];

async function productSlug() {
  try { const j = JSON.parse(readFileSync('/tmp/lh-slug.json', 'utf8')); return j.slug; } catch { return null; }
}

const slug = await productSlug();
const PAGES = [
  { id: 'home', path: '/' },
  { id: 'store', path: '/store' },
  ...(slug ? [{ id: 'product', path: `/p/${slug}` }] : []),
  { id: 'login', path: '/login' },
  { id: 'cart', path: '/cart' },
];

const runs = [];
for (const pg of PAGES) {
  for (let i = 1; i <= ROUNDS; i++) {
    const out = path.join(OUT, `lh-${pg.id}-m${i}.json`);
    console.log(`[lh] ${pg.id} mobile round ${i} -> ${path.basename(out)}`);
    try {
      execFileSync('npx', ['lighthouse', BASE + pg.path, '--output=json', `--output-path=${out}`,
        '--only-categories=performance,accessibility,best-practices,seo', '--form-factor=mobile',
        '--screenEmulation.mobile', `--chrome-flags=--headless=new --no-sandbox --disable-dev-shm-usage`,
        '--quiet'], { stdio: ['ignore', 'ignore', 'pipe'], timeout: 180000, env: { ...process.env, CHROME_PATH: CHROME } });
      const rep = JSON.parse(readFileSync(out, 'utf8'));
      const a = rep.audits;
      runs.push({
        page: pg.id, path: pg.path, round: i, form: 'mobile',
        file: path.basename(out),
        perf: Math.round((rep.categories.performance?.score ?? 0) * 100),
        a11y: Math.round((rep.categories['accessibility']?.score ?? 0) * 100),
        bp: Math.round((rep.categories['best-practices']?.score ?? 0) * 100),
        seo: Math.round((rep.categories.seo?.score ?? 0) * 100),
        cls: a['cumulative-layout-shift']?.numericValue ?? 0,
        lcp: a['largest-contentful-paint']?.numericValue ?? 0,
        tbt: a['total-blocking-time']?.numericValue ?? 0,
        fcp: a['first-contentful-paint']?.numericValue ?? 0,
        watched: Object.fromEntries(WATCHED_AUDITS.map((w) => [w, a[w] ? (a[w].score ?? 1) >= 1 ? 'pass' : `fail(${a[w].score})` : 'n/a'])),
      });
    } catch (e) {
      runs.push({ page: pg.id, path: pg.path, round: i, form: 'mobile', error: String(e.message).slice(0, 200) });
    }
  }
}
// desktop rounds for the two primary surfaces
for (const pg of [PAGES[0], PAGES[1]]) {
  const out = path.join(OUT, `lh-${pg.id}-d1.json`);
  console.log(`[lh] ${pg.id} desktop round 1`);
  try {
    execFileSync('npx', ['lighthouse', BASE + pg.path, '--output=json', `--output-path=${out}`,
      '--only-categories=performance,accessibility,best-practices,seo', '--preset=desktop',
      `--chrome-flags=--headless=new --no-sandbox --disable-dev-shm-usage`, '--quiet'],
      { stdio: ['ignore', 'ignore', 'pipe'], timeout: 180000, env: { ...process.env, CHROME_PATH: CHROME } });
    const rep = JSON.parse(readFileSync(out, 'utf8'));
    const a = rep.audits;
    runs.push({
      page: pg.id, path: pg.path, round: 1, form: 'desktop', file: path.basename(out),
      perf: Math.round((rep.categories.performance?.score ?? 0) * 100),
      a11y: Math.round((rep.categories['accessibility']?.score ?? 0) * 100),
      bp: Math.round((rep.categories['best-practices']?.score ?? 0) * 100),
      seo: Math.round((rep.categories.seo?.score ?? 0) * 100),
      cls: a['cumulative-layout-shift']?.numericValue ?? 0,
      lcp: a['largest-contentful-paint']?.numericValue ?? 0,
      tbt: a['total-blocking-time']?.numericValue ?? 0,
      fcp: a['first-contentful-paint']?.numericValue ?? 0,
      watched: Object.fromEntries(WATCHED_AUDITS.map((w) => [w, a[w] ? (a[w].score ?? 1) >= 1 ? 'pass' : `fail(${a[w].score})` : 'n/a'])),
    });
  } catch (e) {
    runs.push({ page: pg.id, path: pg.path, round: 1, form: 'desktop', error: String(e.message).slice(0, 200) });
  }
}

const summary = { run: 'LIGHTHOUSE-BATTERY', base: BASE, chrome: CHROME, startedUtc: new Date().toISOString(),
  finishedUtc: new Date().toISOString(), environment: { formFactor: 'mobile emulation (default) + desktop preset', rounds: ROUNDS }, runs };
for (const pg of PAGES) {
  const m = runs.filter((r) => r.page === pg.id && r.form === 'mobile' && r.perf !== undefined);
  if (m.length) {
    summary[pg.id] = {
      rounds: m.length,
      perf_median: median(m.map((r) => r.perf)), perf_values: m.map((r) => r.perf),
      a11y_median: median(m.map((r) => r.a11y)), cls_median: median(m.map((r) => r.cls)),
      lcp_median: median(m.map((r) => r.lcp)), tbt_median: median(m.map((r) => r.tbt)),
      seo_median: median(m.map((r) => r.seo)), bp_median: median(m.map((r) => r.bp)),
      spread: { perf_min: Math.min(...m.map((r) => r.perf)), perf_max: Math.max(...m.map((r) => r.perf)) },
    };
  }
}
const file = path.join(OUT, `lighthouse-summary-${Date.now()}.json`);
writeFileSync(file, JSON.stringify(summary, null, 2));
console.log('\n===== LIGHTHOUSE SUMMARY =====');
for (const pg of PAGES) if (summary[pg.id]) console.log(pg.id, JSON.stringify(summary[pg.id]));
console.log('RAW EVIDENCE:', file);
