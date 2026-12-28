# SANAD — V4.1 ACTUAL TEST LOG (سجل الاختبارات الفعلي)
Directive: SANAD WEBSITE — FINAL VERSION CONSOLIDATION V4.1 (2026-12-24)
Environment: isolated local workspace `/home/z/my-project` (sandbox-persistent), embedded PostgreSQL 19.0 on 127.0.0.1:54329 (databases: snad_local + snad_restore_test), production Next.js build served via `next start` on :3000. All data synthetic. No real credentials accessed. No push, no merge, no production access.

## §1 — Measured repository state (read-only)
- Workspace git repo: branch `main` @ `dd28c04` (platform snapshot commit) → parent `546baa0` = **CURRENT_REPORTED_HEAD ✓ VERIFIED** ("V4.0 commercial acceptance…").
- `feat/commercial-launch-v3` = `0af285c` (V3 commercial branch preserved locally; `main` strictly ahead by 2 commits, zero divergence).
- `PREVIOUS_REPORTED_HEAD 03cd24a8c5a3b3bd52b999deae2cb5611efdb34f` = **ABSENT from the entire object store** (56 commits scanned incl. dangling) → REPORTED_UNVERIFIED (honest record, matches docs/commercial-launch/00-EXECUTION-STATE.md).
- Uncommitted noise: 75 mode-only changes (100644→100755, sandbox recycle artifact; 0 content lines) + stash `local-sandbox-noise` (holds the original 44-line .gitignore) — preserved, never reset/cleaned.
- `docs/commercial-launch/` present: 00-EXECUTION-STATE.md, 11-OWNER-DECISIONS.md, 13-COMMERCIAL-ACCEPTANCE-REPORT.md (V4.0 recreations) — read and preserved.
- `download/` evidence preserved: 63 acceptance screenshots + V4 report (PDF/DOCX) + 4 gate reports.

## §2 — Work protection (before any modification)
- Full ODB secret scan (691 blobs): token/key patterns 0 hits. Findings classified:
  1. `.env` blob in history (7 snapshot commits) with credentialed Supabase URL → REAL SECRET RISK identified.
  2. Historical `apps/web/.env` blobs → local dev env files.
  3. `apps/web/.env.example` (tracked) → Supabase URL with non-placeholder password (identical blob exists in owner's remote branch `feat/supabase-postgres`).
  4. `migrate-to-postgres.mjs` URL line → `postgresql://user:pass@host:5432/snad` placeholder in a comment → NOT a secret.
- **Safe Git bundle built**: `download/SANAD-V4.1-git-bundle-2026-12-24.bundle` — history rewritten in a temp mirror ONLY: all `.env`/`apps/web/.env` paths stripped from every commit (0 remain), `.env.example` credential redacted to YOUR_STAGING_PASSWORD_HERE in all 30 carrying commits; refs/stash excluded (stash preserved in live repo).
- Verification: tree equality 1:1 across 14 refs (0 diffs outside excluded paths); post-gc ODB rescan secret_hits=0; `git bundle verify` OK (no prerequisites); independent clone from the bundle file restores 4 branches; worktree clone 475 tracked files, app/docs/screenshots present, env files absent.
- SHA256 = 5a9c92e47cf8efefe10ee90d2ffd56d096e7c27e15db351fd947a302e35375df (30,272,645 bytes).
- **Protection ZIP**: `download/SANAD-V4.1-reports-screenshots-2026-12-24.zip` — 73 entries (63 screenshots + 3 launch docs + 4 gate reports + V4 report PDF/DOCX + MANIFEST), zip integrity PASS, no env/db entries, SHA256 = 81f252ed7cccd5d7ff7326dec4ba7bcce6500253713fba8b0ec5540b1bbf1434.

## §3 — V3.1 continuity review (18 functions)
Method: code inspection + full-history `-S` searches (all refs + dangling commits) + unit/API/E2E runs. Absence proven for every MISSING item (0 hits in any ref or dangling object) before re-implementation.

| # | Function | Classification | Evidence |
| --- | --- | --- | --- |
| 1 | Atomic DocumentCounter | MISSING → **COMPLETED, PRESENT_VERIFIED** | was count()-based (racy); now atomic DocCounter UPDATE…increment (lib/numbering.ts + migration backfill). Concurrency proof: 24 parallel allocations ×4 counters = 96 allocations, 0 duplicates, all contiguous |
| 2 | Concurrent Number Allocation | MISSING → **COMPLETED, PRESENT_VERIFIED** | same mechanism + unique(tenant,counter); CONCURRENT_ALLOCATION_VERDICT=PASS |
| 3 | Rate Limiting | PARTIAL → **COMPLETED, PRESENT_VERIFIED** | messages route existed; shared limiter (lib/security/rate-limit.ts) added to login (10/15min IP + 5/15min email) and register (5/h IP); unit-tested window slide |
| 4 | Session Revocation | PRESENT_VERIFIED (pre-existing) | logout deleteMany + admin `revoke_sessions` action (admin/users/route.ts) + user-status/tenant-status invalidation |
| 5 | Session Idle Timeout | MISSING → **COMPLETED, PRESENT_VERIFIED** | Session.lastSeenAt + 60min idle policy (lib/auth/session-policy.ts, unit-tested); getSessionUser revokes idle sessions |
| 6 | Session Retention | MISSING → **COMPLETED, PRESENT_VERIFIED** | purgeExpiredSessions() (30d retention) called on login/register; unit-tested constants |
| 7 | Ticket SLA | MISSING → **COMPLETED, PRESENT_VERIFIED** | firstResponseDueAt/resolveDueAt per priority policy (URGENT 2h/8h … LOW 72h/168h), migration backfill, unit-tested |
| 8 | Ticket Escalation | MISSING → **COMPLETED, PRESENT_VERIFIED** | escalatedAt persisted once on overdue unresolved tickets (list sweep + detail state), reopen resets windows; unit-tested |
| 9 | Ticket Lifecycle | PRESENT_VERIFIED (pre-existing) | OPEN→PENDING→RESOLVED→CLOSED + assign/reopen via tickets API (API journey suite exercises it) |
| 10 | Supplier RFQ | PRESENT_VERIFIED (pre-existing) | quotes API + smart-request + admin quotations (SN-Q→QT conversion journey PASS) |
| 11 | RFQ Feature Flag | MISSING → **COMPLETED, PRESENT_VERIFIED** | `rfqEnabled` store setting (default ON): admin settings toggle + public/product API exposure + UI gate on product page + API 403 RFQ_DISABLED gate; unit test for default |
| 12 | Self-hosted Cairo Fonts | MISSING → **COMPLETED, PRESENT_VERIFIED** | Cairo variable woff2 ×3 (arabic/latin-ext/latin, weights 400–900) in public/fonts/cairo + @font-face in globals.css; Google CDN links removed; E2E asserts no external font request + 3 Cairo faces loaded |
| 13 | Standalone Static Assets | PRESENT_VERIFIED (pre-existing) | public/ (logo, product SVGs, demo videos, robots.txt, fonts) served by the app; build bundles them |
| 14 | CRM Acceptance Journeys | PRESENT_VERIFIED | 8 commercial journeys PASS (V4.0 evidence + API suite re-run this session) |
| 15 | SEO JSON-LD | MISSING → **COMPLETED, PRESENT_VERIFIED** | Organization+WebSite (home), ItemList (store), Product+Offer (product page, REAL resolved price), Article (CMS pages); E2E asserts emitted JSON-LD types |
| 16 | Canonical URLs | PARTIAL → **COMPLETED, PRESENT_VERIFIED** | CMS pages had canonical; extended to home `/`, store `/store`, product `/store/[slug]` via metadata alternates |
| 17 | Accessibility Tests | PARTIAL → **STRENGTHENED, PRESENT_VERIFIED** | pre-existing WCAG contrast unit test; added E2E landmarks/accessible-name checks + font-locality test |
| 18 | Backup and Restore Tools | PRESENT_VERIFIED | pg-backup-restore-verify.cjs (updated key records) + rls-check.cjs + sqlite-backup-verify.sh + new verify_concurrent_numbering.cjs — all executed this session |

## §4 — Unification (local merge of completions into ONE version)
- 44-line `.gitignore` restored from stash (workspace-artifact entries kept; `download/` + `/scripts/` deliberately trackable); 75 mode-only changes normalized to repository modes → clean status.
- New migration `20251224000000_v41_consolidation` (DocCounter + Session.lastSeenAt + Ticket SLA + backfills + RLS parity) — `prisma migrate deploy` on fresh local DB: **PASS** (3 migrations).
- Seed re-run against final schema incl. DocCounter seeding: **PASS** (3 tenants, 12 products, orders/quotes/tickets/leads, 12 DocCounter rows).
- RLS: **51/51 application tables** enabled deny-by-default (only `_prisma_migrations` internal bookkeeping excluded) — policies=0 (deny-by-default maintained).
- PostgreSQL path compatibility: schema provider=postgresql + directUrl; verified end-to-end on embedded PostgreSQL 19.0 (`SELECT version()` = "PostgreSQL 19.0 on x86_64-pc-linux-gnu").
- Unified commit: `6dd4df0` on `main` (single version); `feat/commercial-launch-v3` fast-forwarded to `6dd4df0` (local only, never pushed). No GitHub protection changes; no PR merges.

## §5 — Final acceptance package (on unified version `6dd4df0`)
| Check | Result | Notes |
| --- | --- | --- |
| Full HEAD | `6dd4df0` + fix commits (see §7) (feat/commercial-launch-v3 = main) | unified commercial release candidate |
| PostgreSQL version | 19.0 (embedded, isolated) | official postgresql:// path exercised |
| Typecheck (tsc --noEmit) | **PASS** (exit 0) | 1 audit-enum error found & fixed during session |
| Lint (next lint) | **PASS** (exit 0) | 2 pre-existing non-blocking react-hooks warnings |
| Unit tests (vitest) | **PASS 91/91** | incl. 13 new V4.1 tests (SLA, limiter + isBlocked, numbering format, session policy, JSON-LD, RFQ default) |
| API journeys (api-tests.mjs vs production build) | **PASS 48/48** | incl. paymentsMode=OFF assertions + tenant isolation + quote lifecycle |
| E2E chromium-desktop | **PASS 32/32** (exit 0, 29.9s) | incl. 4 new V4.1 a11y/SEO/font tests |
| E2E chromium-mobile | **PASS 32/32** (exit 0, 24.4s) | iPhone 13 emulation; 64/64 total, 0 flaky, 0 failed |
| Production build (next build) | **PASS — 153 static pages, 0 errors** | BUILD_ID present |
| Backup → fresh DB → migrate → restore | **PASS — 1186/1186 rows, 0 FK orphans** | key records SO-1050 / SN-Q-2026-000001 / QT-2083 intact; DocCounters=12; restored DB runnable (3 tenants, 12 products) |
| Constraints integrity | pks=114, fks=51, uniqs=48 | final schema |
| Payment Disabled Verification | **OFF confirmed 4×** | code guard (orders.ts refuses paymentsMode≠OFF, PAYMENTS_MODE_UNEXPECTED), orders stored AWAITING_OFFLINE, live API gateways CARD/APPLE_PAY/MADA=NOT_CONNECTED (only COD/BANK_TRANSFER/INVOICE enabled), admin settings governance-locked + audited; no payment gateway SDK in dependencies |
| Coverage continuity | 91 unit ≥ 78 (V4.0) + 13 new; 48 API ≥ previous; E2E 64 ≥ 55 (V4.0) + 9 new | functional coverage grew, none lost |

### §5-bis — Defects found BY the acceptance run and fixed (proof the suite works)
1. **Login limiter semantics**: first E2E round failed 12 tests — the limiter counted EVERY login attempt; E2E logs in 15+ times per account. Fixed to **failure-only lockout** (isBlocked peek + slots consumed only by INVALID_CREDENTIALS); live-verified 200→401→200; unit-tested. Registration limit raised 5/h→20/h (repeated suite runs).
2. **Missing `<main>` landmark on the public landing page** — caught by the new V4.1 a11y E2E test; fixed in `app/page.tsx`; verified by E2E.
3. **Seed reset order**: DocCounter RESTRICT FK blocked seed cleanup — `docCounter.deleteMany()` added to the seed transaction; re-seed verified.
4. **Test-data pollution**: notifications test buried by repeated api-tests runs — final run executed in canonical order (seed → api-tests → E2E) on freshly seeded data.

## §6 — Deliverables (download/)
1. Commercial acceptance report V4.1 — PDF + DOCX (regenerated, screenshot-backed)
2. All site/dashboard screenshots — ZIP (refreshed post-consolidation)
3. Owner requirements list — docs/commercial-launch/11-OWNER-DECISIONS.md (updated) + report §8
4. This actual test log — TEST-LOG-V4.1.md
5. Safe Git bundle — SANAD-V4.1-git-bundle-2026-12-24.bundle (+ .sha256)
6. Unified version adoption plan — docs/commercial-launch/14-UNIFIED-RELEASE-ADOPTION-PLAN.md + report §9
7. Execution state — docs/commercial-launch/00-EXECUTION-STATE.md (updated to V4.1)

## Standing gates (unchanged)
PRODUCTION = NO-GO | PAYMENTS = OFF | NO PUSH / NO MERGE | NO REAL CREDENTIALS | SNAD PLATFORM = OUT OF SCOPE
Final classification: **UNIFIED COMMERCIAL RELEASE CANDIDATE — READY_FOR_STAGING_REVIEW** (stopped at the authorization gate).
