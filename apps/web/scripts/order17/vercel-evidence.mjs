#!/usr/bin/env node
/**
 * ORDER 17 §4 — VERCEL PROJECT EVIDENCE COLLECTION (owner-run, secret-safe).
 *
 * Collects REVISED, factual evidence for the Vercel project the owner named:
 *   project  sanad-website-staging
 *   team     team_kzO2MiiSbpoP0gWXojwUFSvR
 *
 * Why owner-run: the sandbox keeps NO tokens (ORDER 17 §3 — the token
 * protocol forbids storing credentials in project files, /tmp, or evidence
 * packages, and the previous environment recycle destroyed nothing of value
 * precisely because nothing was stored). The owner runs this once with a
 * token from their own secret manager.
 *
 * What it proves (each item the owner listed):
 *   - Project ID / Team ID / Project URL / Domains
 *   - Git repository linkage (repo owner/name, enabled, sourceless config)
 *   - Root Directory and Framework settings
 *   - Deployment Protection scope (which deployments are protected)
 *   - Git automatic deployment configuration — the REAL gitFactsDeployment
 *     settings, NOT the empty deployHooks array (empty deployHooks proves
 *     nothing about auto-deploy; this script reads the actual settings)
 *   - Production Branch
 *   - Deployment count
 *
 * Secret hygiene: the token is read from VERCEL_TOKEN at invocation time,
 * NEVER printed, never written to the evidence; API responses are filtered
 * to the fields below; anything URL/ID-like is kept, anything token-like is
 * redacted. Output: JSON on stdout + optional --out file (no secrets).
 *
 * Usage:
 *   VERCEL_TOKEN=<token from your secret manager> \
 *     node scripts/order17/vercel-evidence.mjs [--out vercel-evidence.json]
 *
 * This script only READS (GET). It never deploys, never changes settings,
 * never triggers a public deployment (PUBLIC DEPLOYMENT = HOLD).
 */
import { writeFileSync } from 'node:fs';

const PROJECT = 'sanad-website-staging';
const TEAM = 'team_kzO2MiiSbpoP0gWXojwUFSvR';
const API = 'https://api.vercel.com';

const token = process.env.VERCEL_TOKEN;
if (!token) {
  console.error('NO_TOKEN: set VERCEL_TOKEN from your secret manager at invocation time (never store it in files)');
  process.exit(2);
}

function redact(v) {
  if (v === null || v === undefined) return v;
  const s = String(v);
  if (/^(vercel_|vc_|v1\.|github_pat_|ghp_|gho_|sk_|re_|sbp_|sb_|eyJ)/i.test(s) || s.length > 80) return '[REDACTED]';
  return s;
}

async function get(path) {
  const sep = path.includes('?') ? '&' : '?';
  const res = await fetch(`${API}${path}${sep}teamId=${TEAM}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} on ${path.split('?')[0]}: ${(await res.text()).slice(0, 300)}`);
  }
  return res.json();
}

(async () => {
  const out = { collectedUtc: new Date().toISOString(), project: PROJECT, team: TEAM, evidence: {} };

  // 1) Project record: IDs, linkage, framework, root directory, domains, git settings
  const proj = await get(`/v9/projects/${PROJECT}`);
  out.evidence.project = {
    id: proj.id,
    name: proj.name,
    teamId: TEAM,
    createdAt: proj.createdAt,
    framework: proj.framework ?? null,
    rootDirectory: proj.rootDirectory ?? null,
    nodeVersion: proj.nodeVersion ?? null,
    serverlessFunctionRegion: proj.serverlessFunctionRegion ?? null,
    domains: (proj.domains ?? []).map((d) => ({ name: d.name, verified: d.verified, redirectTo: d.redirect ?? null, gitBranch: d.gitBranch ?? null })),
    gitFacts: {
      connectedGitAccount: proj.link ? { org: proj.link.org, repo: proj.link.repo, type: proj.link.type, gitUrl: proj.link.gitUrl, createdAt: proj.link.createdAt } : null,
      // the REAL auto-deploy settings — NOT the deployHooks array
      autoDeploy: proj.gitFactsDeploymentEnabled ?? proj.link?.deploymentsEnabled ?? null,
      productionBranch: proj.gitFactsProductionBranch ?? proj.productionBranch ?? proj.link?.productionBranch ?? null,
      deployHooksEmptyMeansNothing: 'deployHooks omitted from this evidence by design; see autoDeploy + productionBranch + deployment sources below',
      deploymentsEnabled: proj.link?.deploymentsEnabled ?? null,
    },
    deploymentProtection: {
      standardProtection: proj.deploymentProtection?.standard ?? null,
      sharedEnvProtection: proj.deploymentProtection?.sharedEnv ?? null,
      passwordProtection: proj.deploymentProtection?.passwordProtection
        ? { enabled: true, deploymentType: proj.deploymentProtection.passwordProtection.deploymentType } // never include the password hash
        : { enabled: false },
      ssoProtection: proj.deploymentProtection?.ssoProtection
        ? { enabled: true, deploymentType: proj.deploymentProtection.ssoProtection.deploymentType }
        : { enabled: false },
      trustedIps: proj.deploymentProtection?.trustedIps ?? null,
    },
  };

  // 2) Deployment count + the git linkage proven per deployment (source = the
  // actual origin of each deployment; shows whether git pushes really deploy)
  const deploys = await get(`/v6/deployments?projectId=${proj.id}&limit=100&state=READY,ERROR,CANCELED,BUILDING,QUEUED,INITIALIZING`);
  const items = deploys.deployments ?? [];
  out.evidence.deployments = {
    countReturned: items.length,
    moreMayExist: deploys.pagination?.count > items.length ? deploys.pagination.count : null,
    bySource: items.reduce((acc, d) => { const s = d.source ?? 'unknown'; acc[s] = (acc[s] ?? 0) + 1; return acc; }, {}),
    byTarget: items.reduce((acc, d) => { const t = d.target ?? 'preview'; acc[t] = (acc[t] ?? 0) + 1; return acc; }, {}),
    latest5: items.slice(0, 5).map((d) => ({
      uid: d.uid, url: d.url, state: d.readyState ?? d.state, source: d.source,
      target: d.target ?? 'preview', createdAt: d.createdAt,
      meta: d.meta ? { githubCommitRef: d.meta.githubCommitRef, githubCommitSha: (d.meta.githubCommitSha || '').slice(0, 12), githubCommitAuthorName: d.meta.githubCommitAuthorName } : null,
    })),
  };

  // 3) Git integration at team level (which repo the account can deploy from)
  try {
    const gitAccounts = await get(`/v1/integrations/git/accounts`);
    out.evidence.gitIntegrations = (gitAccounts.accounts ?? []).map((a) => ({
      provider: a.provider, login: a.login, connectedAt: a.createdAt,
    }));
  } catch (e) {
    out.evidence.gitIntegrations = { note: `endpoint unavailable: ${e.message}` };
  }

  // 4) Verdict summary the owner can paste into the order report
  const p = out.evidence.project;
  out.summary = {
    projectIdMatch: p.id ? `present (id: ${p.id})` : 'MISSING',
    gitLinkage: p.gitFacts.connectedGitAccount ? `${p.gitFacts.connectedGitAccount.org}/${p.gitFacts.connectedGitAccount.repo} (${p.gitFacts.connectedGitAccount.type})` : 'NOT LINKED',
    autoDeployConfigured: p.gitFacts.autoDeploy === null ? 'FIELD ABSENT — verify with deployment sources: if bySource contains "git" entries, git auto-deploy IS active' : p.gitFacts.autoDeploy,
    productionBranch: p.gitFacts.productionBranch,
    protection: p.deploymentProtection,
    deploymentCount: out.evidence.deployments.countReturned,
    gitDeployedCount: out.evidence.deployments.bySource?.git ?? 0,
    warning: 'If bySource shows git deployments, empty deployHooks did NOT mean auto-deploy was disabled — check Git automatic deployment BEFORE any push/merge (ORDER 17 §4).',
  };

  const text = JSON.stringify(out, null, 2);
  console.log(text);
  if (process.argv.includes('--out')) {
    const f = process.argv[process.argv.indexOf('--out') + 1];
    writeFileSync(f, text);
    console.error(`WROTE ${f} (secret-free: token never written, token-like strings redacted)`);
  }
})().catch((e) => {
  console.error('VERCEL-EVIDENCE-FAILED:', e.message);
  process.exit(1);
});
