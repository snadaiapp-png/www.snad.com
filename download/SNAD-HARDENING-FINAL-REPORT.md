# SNAD — FINAL DEPLOYMENT HARDENING & ADMIN ACTIVATION REPORT

**Date:** 2026-12-20 · **Deployment URL:** https://snad-3f1t.zai-ai.site
**Starting SHA:** `c15f2dc032f68c7809d178c0edf4560a22e8b6ce` (branch `main`)
**Final SHA:** `94289d68de050de938f979876e74ed5954b0e272`
**Final live Deployment ID:** `2134507529925849088` (site `2134494952739074048`)
**Rule compliance:** G1=HOLD · PRODUCTION=NO-GO · PAYMENTS=OFF (verified on the dashboard governance badges + integrations API)

---

## 1. Super Admin (`snad.ai.app@gmail.com`) — **BLOCKED: ADMIN_SECRET_MISSING**

- `SANAD_INITIAL_ADMIN_PASSWORD` is **empty** in `.env`, absent from the process environment, no secret store exists in this sandbox, and the ZCode Sites platform has **no environment-injection mechanism** (`zcode-site` CLI has no env command; packaging secrets is refused by design).
- Per the explicit protocol, **no password was invented**. The account was therefore not created.
- **Mechanism fully proven** on a throwaway DB with an ephemeral password (created → login scheme scrypt verified → idempotent re-run "no duplicate" → wrong password "left untouched" → short password rejected exit 2 → hash-only storage, throwaway DB deleted):
  - `scripts/bootstrap-admin.mjs` accepts `SANAD_INITIAL_ADMIN_ROLE=SUPER_ADMIN` (mapped to the architecture's super role `PLATFORM_ADMIN`, labeled "Super Admin" in `lib/security/permissions.ts`).
  - `start.sh` runs the bootstrap automatically when both secrets are present in the environment at boot.
- **To unblock:** provide `SANAD_INITIAL_ADMIN_PASSWORD` (≥12 chars) via the deployment environment; the account is then created automatically at next boot, and only after that is the demo admin disabled (lockout-safe order).

## 2. Demo Admin — **PARTIAL (BLOCKED for disable step)**

- **Seed guard implemented + tested**: `prisma/seed.mjs` no longer creates demo users (or their dependent tickets/replies/audit rows) when `NODE_ENV=production` unless `SANAD_SEED_DEMO=1`. Evidence: production-mode scratch seed → `users=0` while pricing/CMS/products still seed; dev-mode → full demo.
- **Login-page exposure removed**: the demo-credentials helper box (all demo passwords, one-click apply) now renders on localhost only — verified absent from the deployed login page HTML.
- **Disable test (`Demo Admin → Login → DENIED`)**: BLOCKED — disabling before the real Super Admin works would cause admin lockout (explicitly forbidden by the order). The demo platform admin (`admin@snad.dev` / `Admin#1234`, disclosed seed fixture) remains the only admin on the demo deployment.

## 3. Persistent Database — **FAIL (empirical) — remediation BLOCKED**

- **Options examined**: no managed Postgres/MySQL in the sandbox or the ZCode Sites runtime; no DB binaries (`psql`/`initdb` absent); `$DATA_DIR` is documented *temporary, lost on restart*; the deploy CLI offers no env/secret injection; external hosted DBs (Neon/Supabase/Turso) require a connection string that cannot be delivered to the cloud runtime.
- **Migration tooling delivered and validated offline**: `prisma/schema.postgres.prisma` (Prisma-validate PASS) + `scripts/migrate-to-postgres.mjs` (FK-safe order, ID-preserving copy, exits 2 without `POSTGRES_URL`).
- **§14 Acceptance test executed on the live deployment**: marker `PERSIST-MARKER-mxvcjjnc` created via admin → publicly visible → redeploy (`2134506368300773376`) → marker **gone**.
  → **FAIL — NON-PERSISTENT DATABASE** (data: CMS content, pricing edits, messages, users, branding, settings, audit logs — all reset to the packaged seed on redeploy).
- **To unblock:** provision a PostgreSQL endpoint + deliver its connection string as an environment secret to the deployment, then run the prepared migration and switch `DATABASE_URL`.

## 4. Email Integration — **BLOCKED (credentials not delivered)**

- No SMTP credentials exist (`SMTP_HOST` empty). The honest pipeline was proven end-to-end on the deployment:
  - Contact form → **durable DB record** (`PENDING`) → admin inbox listing → safe retry (stays PENDING, never fake SENT) → admin reply ledgered honestly.
  - Admin Email panel: `provider=NONE`, `connection=NOT_CONNECTED`, `requiredEnv` listed, **no secret values returned**.
- Message loss prevention verified: messages persist in DB even when SMTP fails (delivery status ledgered).

## 5. Social Media Control Center — **Links: PASS · APIs: BLOCKED**

- **Social Links** (Add/Edit/Enable/Disable/Reorder/Delete) — all verified live on the deployed site with immediate public reflection (header/footer) — 5 checks PASS.
- **API Integrations** (Instagram, X, TikTok, LinkedIn, YouTube): all five connectors report **`NOT_CONNECTED`** — honest state, no fake integration, no tokens exist.

## 6. Criteria Table

| Criterion | Result | Evidence |
|---|---|---|
| Build | **PASS** | `npm run build` exit 0 (×4 this session); typecheck exit 0; lint exit 0; unit tests 40/40 |
| Super Admin | **BLOCKED** | `ADMIN_SECRET_MISSING` — mechanism proven locally; env-only bootstrap hook live in `start.sh` |
| Demo Admin Disabled | **BLOCKED** | lockout-safe order; seed guard + login-page removal PASS; disable awaits Super Admin |
| Persistent DB | **FAIL** | §14 test: marker visible → redeploy `2134506368300773376` → gone |
| CMS | **PASS** | functional F1–F10 (add/edit/publish/preview/hide/reorder/duplicate/restore) 10/10 on deployment |
| Branding | **PASS** | F16–F18: upload → logo replace → public header → version restore → old logo back |
| Pricing | **PASS** | F11–F14: single source 799/1150/2050, edit→public reflection, DRAFT hides, re-PUBLISH restores |
| Contact | **PASS** | F19: central contact setting → public reflection; `snad.ai.app@gmail.com` central everywhere |
| Email Delivery | **BLOCKED** | no SMTP creds; PENDING/FAILED honesty + retry + DB persistence proven (F26–F31) |
| Social Links | **PASS** | F22–F25 CRUD + reorder + public reflection |
| Social APIs | **BLOCKED** | all 5 connectors `NOT_CONNECTED` (F32) — official-API-only, no fake states |
| RBAC | **PASS** | S3a–S4d: role escalation via register ignored; Normal→Admin 403; **SITE_EDITOR→Pricing write 403** (+ CMS write 201 positive control) |
| Security | **PASS** | S1–S10: 29/29 (auth guards, session flags HttpOnly+SameSite+**Secure**, logout revocation, IDOR read+write 404, **price tampering ignored (server recomputes 3450×1.15=3967.5)**, XSS stripped at CREATE+PATCH, SVG sanitization, fake-PNG 415, oversize 413, no secret leakage, CSRF posture) |
| Secret Scan | **PASS** | 0 tracked `.env` (untracked + gitignored, commit `d8b4caa`); 0 `.env` in standalone/stage; no key/cred values in repo, build, stage, or deployment logs; git history note below |
| Restart Persistence | **FAIL** | same empirical evidence as Persistent DB |
| Browser E2E | **PASS** | 21/21: 4 public pages + form login + 14 admin modules (dashboard/CMS/media/branding/pricing/messages/email/social/SEO/users/roles/tenants/contact/audit) — 0 console errors, 0 failed requests, 0 hydration failures, 0 unexpected 4xx/5xx, RTL ✓, mobile ✓ (screenshots in `download/admin-evidence/hardening/`) |

**Local E2E suite:** 56/56 PASS (2 stale admin-IA tests fixed — navigation updated, assertion strength preserved).

## 7. Security fixes shipped this session

1. **Stored-XSS gap closed**: CMS section **CREATE** now strips HTML tags from titles (parity with PATCH) — verified `storedTitle="XSS mxvci5hm"` with `<img onerror>` payload rejected.
2. **Session cookie `Secure`** on production hosts even when the edge proxy omits `x-forwarded-proto` (`lib/auth/session.ts` hardening).
3. **Demo credentials removed from the deployed login page** (localhost-only helper).
4. **Version restore extended** to `CmsPage` and `PricingPlan` (append-only, whitelisted columns, restore creates a NEW version).
5. **Git hygiene**: `.env` files untracked + ignored; `.zcode-site/` stage untracked (old snapshot in local-only history contained 0 sessions / 0 plaintext secrets — hashes of disclosed demo accounts only).

## 8. Deployment lineage (this session)

| # | Deployment ID | Purpose |
|---|---|---|
| 1 | `2134494955352125440` | initial publish (previous order) |
| 2 | `2134500984542490624` | hardening build #1 |
| 3 | `2134501936829853696` | + version restore |
| 4 | `2134504370142736384` | + Secure cookies |
| 5 | `2134505983506935808` | + CMS create sanitization |
| 6 | `2134506228446035968` / `2134506368300773376` | §14 persistence test pair |
| 7 | **`2134507529925849088`** | **FINAL — login hardening; all suites green** |

## 9. Remaining blockers (full disclosure)

1. `SANAD_INITIAL_ADMIN_PASSWORD` not delivered → Super Admin creation + demo-admin disable **BLOCKED**.
2. Persistent database endpoint + secret delivery → **BLOCKED** (migration tooling ready; §14 FAIL recorded).
3. SMTP credentials → real email delivery **BLOCKED** (honest PENDING/FAILED pipeline proven).
4. Social platform OAuth/API tokens → **BLOCKED** (connectors honestly `NOT_CONNECTED`).

## FINAL CLASSIFICATION

**PARTIAL — EXTERNAL CREDENTIALS BLOCKED**

Every internally-controllable item is implemented and verified green (CMS, Branding, Pricing, Contact, Social Links, RBAC, security matrix, secret scan, build, browser E2E). The only remaining gaps require externally-delivered credentials/endpoints (Super Admin password secret, PostgreSQL connection string, SMTP credentials, social OAuth tokens) — none were invented, none were placed in source, `.env`, Git, or the package. Payments remain OFF; production rollout remains G1=HOLD.
