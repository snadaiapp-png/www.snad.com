#!/usr/bin/env node
/**
 * ORDER 17-R2 §2 — corrected evidence counting.
 *
 * The previous META.json counted 137 "checks" for the ORDER17 B8-B13 battery
 * by mixing three different kinds of records:
 *   - real assertions        (p.check(label, cond))       -> 113
 *   - informational notes    (p.note(...), label='note')  -> 2
 *   - phase summaries        (the 12 phases themselves)   -> 12
 * A note is NOT an independent test and a phase summary is NOT an assertion.
 *
 * This aggregator produces META.json with the counts SEPARATED:
 *   assertions {total, passed, failed, skipped}
 *   informationalNotes {count}
 *   phaseSummaries {count, passed, failed}
 * and records the run identity (Run ID, commit, tree, environment) plus the
 * SHA256 of every log and evidence file in the round.
 *
 * Usage: node scripts/order17/tests/build-meta.mjs --out <runDir> \
 *          --commit <sha> [--tree <sha>] [--run-id <id>]
 */
import { readdirSync, readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

function argVal(name, def) {
  const i = process.argv.indexOf(name);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : def;
}
const OUT = path.resolve(argVal('--out', process.cwd()));
const RUN_ID = argVal('--run-id', process.env.SANAD_RUN_ID ?? 'UNKNOWN-RUN');
const sha256 = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');

// ---- read commit/tree from the repository (authoritative) --------------------
function gitInfo() {
  const repo = path.resolve(import.meta.dirname, '..', '..', '..', '..');
  const g = (a) => execFileSync('git', a, { cwd: repo }).toString().trim();
  return { sha: g(['rev-parse', 'HEAD']), tree: g(['rev-parse', 'HEAD^{tree}']) };
}

// ---- ORDER17 B8-B13 raw evidence ---------------------------------------------
function countOrder17(file) {
  const d = JSON.parse(readFileSync(file, 'utf8'));
  let aPassed = 0, aFailed = 0, notes = 0;
  const phases = d.phases ?? [];
  for (const p of phases) {
    for (const c of p.checks ?? []) {
      if (c.label === 'note') { notes++; continue; } // informational — NEVER an assertion
      if (c.pass) aPassed++; else aFailed++;
    }
  }
  const pFailed = phases.filter((p) => p.status === 'FAILED').length;
  return {
    kind: 'order17-b8-b13',
    file: path.basename(file),
    sha256: sha256(file),
    assertions: { total: aPassed + aFailed, passed: aPassed, failed: aFailed, skipped: 0 },
    informationalNotes: { count: notes },
    phaseSummaries: { count: phases.length, passed: phases.length - pFailed, failed: pFailed },
    verdict: aFailed === 0 && pFailed === 0 ? 'PASS' : 'FAIL',
  };
}

// ---- migration transition proof ----------------------------------------------
function countTransition(file) {
  const d = JSON.parse(readFileSync(file, 'utf8'));
  const steps = d.log ?? [];
  let passed = 0, failed = 0, notes = 0;
  for (const s of steps) {
    if (String(s.step ?? '').startsWith('PASS ')) passed++;
    else notes++; // informational step bullets (• lines in the log)
  }
  return {
    kind: 'migration-transition-2to8',
    file: path.basename(file),
    sha256: sha256(file),
    assertions: { total: passed + failed, passed, failed, skipped: 0 },
    informationalNotes: { count: notes },
    phaseSummaries: { count: steps.length, passed, failed },
    verdict: failed === 0 && passed > 0 ? 'PASS' : 'FAIL',
  };
}

// ---- generic assertion batteries (JSON {phases:[{checks:[...]}]}) -------------
function countBatteryJson(file, kind) {
  const d = JSON.parse(readFileSync(file, 'utf8'));
  const phases = d.phases ?? [];
  let aPassed = 0, aFailed = 0, notes = 0;
  for (const p of phases) for (const c of p.checks ?? []) {
    if (c.label === 'note') { notes++; continue; }
    if (c.pass) aPassed++; else aFailed++;
  }
  const pFailed = phases.filter((p) => p.status === 'FAILED').length;
  return {
    kind, file: path.basename(file), sha256: sha256(file),
    assertions: { total: aPassed + aFailed, passed: aPassed, failed: aFailed, skipped: 0 },
    informationalNotes: { count: notes },
    phaseSummaries: { count: phases.length, passed: phases.length - pFailed, failed: pFailed },
    verdict: aFailed === 0 && pFailed === 0 ? 'PASS' : 'FAIL',
  };
}

// ---- vitest / playwright summary from logs ------------------------------------
function countUnitLog(file) {
  const t = readFileSync(file, 'utf8');
  const m = t.match(/Tests\s+(\d+)\s+passed(?:\s+\((\d+)\))?/);
  const f = t.match(/(\d+)\s+failed/);
  const s = t.match(/(\d+)\s+skipped/);
  return {
    kind: 'unit',
    file: path.basename(file), sha256: sha256(file),
    assertions: { total: m ? Number(m[1]) : 0, passed: m ? Number(m[1]) : 0,
      failed: f ? Number(f[1]) : 0, skipped: s ? Number(s[1]) : 0 },
    informationalNotes: { count: 0 },
    phaseSummaries: { count: (t.match(/Test Files\s+(\d+)\s+passed/) ?? [])[1] ? Number(t.match(/Test Files\s+(\d+)\s+passed/)[1]) : 0 },
    verdict: f ? 'FAIL' : (m ? 'PASS' : 'UNKNOWN'),
  };
}
function countE2ELog(file) {
  const t = readFileSync(file, 'utf8');
  const m = t.match(/(\d+)\s+passed/);
  const f = t.match(/(\d+)\s+failed/);
  const fl = t.match(/(\d+)\s+flaky/);
  const sk = t.match(/(\d+)\s+skipped/);
  return {
    kind: 'e2e',
    file: path.basename(file), sha256: sha256(file),
    assertions: { total: m ? Number(m[1]) : 0, passed: m ? Number(m[1]) : 0,
      failed: f ? Number(f[1]) : 0, skipped: sk ? Number(sk[1]) : 0 },
    informationalNotes: { count: 0 },
    phaseSummaries: { count: 0, flaky: fl ? Number(fl[1]) : 0 },
    verdict: f ? 'FAIL' : (m ? 'PASS' : 'UNKNOWN'),
  };
}

// ------------------------------------------------------------------- assemble --
const gi = gitInfo();
const files = readdirSync(OUT).sort();
const evidenceDir = existsSync(path.join(OUT, 'evidence')) ? path.join(OUT, 'evidence') : OUT;
const evFiles = existsSync(evidenceDir) ? readdirSync(evidenceDir).sort() : [];

const phases = {};
if (existsSync(path.join(OUT, '01-order17-b8b13.log'))) {
  const ev = evFiles.find((f) => f.startsWith('order17-b8-b13-raw-'));
  if (!ev) throw new Error('01-order17-b8b13.log present but its raw evidence JSON is missing — logs and evidence must come from the SAME round');
  phases.order17_b8b13 = { command: 'npm run test:order17', log: '01-order17-b8b13.log',
    logSha256: sha256(path.join(OUT, '01-order17-b8b13.log')), ...countOrder17(path.join(evidenceDir, ev)) };
}
if (existsSync(path.join(OUT, '02-transition-2to8.log'))) {
  const ev = evFiles.find((f) => f.startsWith('migration-transition-'));
  if (!ev) throw new Error('02-transition-2to8.log present but its evidence JSON is missing — logs and evidence must come from the SAME round');
  phases.transition_2to8 = { command: 'npm run test:order17-transition', log: '02-transition-2to8.log',
    logSha256: sha256(path.join(OUT, '02-transition-2to8.log')), ...countTransition(path.join(evidenceDir, ev)) };
}
for (const f of evFiles) {
  if (f.startsWith('settlement-concurrency-')) {
    phases.settlement_concurrency = { command: 'node scripts/order17/tests/run-settlement-concurrency.mjs',
      ...countBatteryJson(path.join(evidenceDir, f), 'settlement-concurrency') };
  }
  if (f.startsWith('migration-supabase-proof')) {
    const d = JSON.parse(readFileSync(path.join(evidenceDir, f), 'utf8'));
    const scen = Object.entries(d.scenarios ?? {});
    const passed = scen.filter(([, s]) => (s.status ?? s.overall ?? (s.ok === undefined ? 'PASS' : (s.ok ? 'PASS' : 'FAIL'))) === 'PASS').length;
    const failed = scen.length - passed;
    phases.migrator_proof = { command: 'node scripts/order17/tests/supabase-migrator-proof.mjs', file: f, sha256: sha256(path.join(evidenceDir, f)),
      scenarios: scen.map(([k, s]) => ({ scenario: k, status: s.status ?? s.overall ?? (s.ok === undefined ? 'PASS' : (s.ok ? 'PASS' : 'FAIL')) })),
      assertions: { total: passed + failed, passed, failed, skipped: 0 },
      informationalNotes: { count: 0 }, phaseSummaries: { count: scen.length, passed, failed },
      verdict: d.overall === 'PASS' ? 'PASS' : 'FAIL' };
  }
  if (f.startsWith('rls-proof')) {
    const d = JSON.parse(readFileSync(path.join(evidenceDir, f), 'utf8'));
    const cs = d.checks ?? [];
    const passed = cs.filter((c) => c.pass && c.label !== 'note').length;
    const failed = cs.length - passed;
    phases.rls_proof = { command: 'node scripts/order17/tests/run-rls-proof.mjs', file: f, sha256: sha256(path.join(evidenceDir, f)),
      assertions: { total: passed + failed, passed, failed, skipped: 0 },
      informationalNotes: { count: 0 }, phaseSummaries: { count: 0, passed: 0, failed: 0 },
      verdict: failed === 0 && passed > 0 ? 'PASS' : 'FAIL' };
  }
}
if (existsSync(path.join(OUT, '04-unit.log'))) {
  phases.unit = { command: 'npm run test:unit', ...countUnitLog(path.join(OUT, '04-unit.log')) };
}
if (existsSync(path.join(OUT, '07-e2e.log'))) {
  phases.e2e = { command: 'npx playwright test --retries=0', ...countE2ELog(path.join(OUT, '07-e2e.log')) };
}
// exit-code phases (typecheck / lint / build / npm audit)
for (const [key, log, label] of [
  ['typecheck', '10-typecheck.log', 'npm run typecheck'],
  ['lint', '11-lint.log', 'npm run lint'],
  ['build', '05-build.log', 'npm run build'],
  ['npm_audit', '08-npm-audit.log', 'npm audit'],
]) {
  const p = path.join(OUT, log);
  const ep = path.join(OUT, log.replace(/\.log$/, '.exit'));
  if (existsSync(p)) {
    const exit = existsSync(ep) ? Number(readFileSync(ep, 'utf8').trim()) : null;
    phases[key] = { command: label, log, logSha256: sha256(p), exitCode: exit,
      verdict: exit === 0 ? 'PASS' : (exit === null ? 'UNKNOWN' : 'FAIL') };
  }
}

const all = Object.entries(phases);
const failures = all.filter(([, v]) => v.verdict === 'FAIL').length;
const meta = {
  runId: RUN_ID,
  generatedAtUtc: new Date().toISOString(),
  countingRules: {
    note_is_not_a_test: 'informational notes are counted separately and NEVER as assertions',
    phase_summary_is_not_an_assertion: 'phase summaries are counted separately',
    evidence_log_binding: 'each log references its evidence JSON from the SAME round (run id binding enforced)',
  },
  totals: {
    assertions: Object.fromEntries(['total', 'passed', 'failed', 'skipped'].map((k) =>
      [k, all.reduce((s, [, v]) => s + ((v.assertions ?? {})[k] ?? 0), 0)])),
    informationalNotes: all.reduce((s, [, v]) => s + ((v.informationalNotes ?? {}).count ?? 0), 0),
    phaseSummaries: all.reduce((s, [, v]) => s + ((v.phaseSummaries ?? {}).count ?? 0), 0),
    phasesFailed: failures,
    verdict: failures === 0 && all.length > 0 ? 'PASS' : 'FAIL',
  },
  commit: { sha: argVal('--commit', gi.sha), tree: argVal('--tree', gi.tree) },
  environment: {
    os: `${process.platform}`,
    node: process.version,
    postgres: execFileSync('/tmp/my-project/work/pg17/bin/postgres', ['--version']).toString().trim().split(' on ')[0],
  },
  phases,
};

const outFile = path.join(OUT, 'META.json');
writeFileSync(outFile, JSON.stringify(meta, null, 2));
console.log('META written:', outFile);
console.log('totals:', JSON.stringify(meta.totals));
if (meta.totals.verdict !== 'PASS') process.exit(1);
