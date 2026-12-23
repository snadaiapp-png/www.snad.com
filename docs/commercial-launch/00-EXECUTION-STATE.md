# 00 — EXECUTION STATE (V4.0)

> Authority: SANAD WEBSITE — FINAL COMMERCIAL PRODUCT ACCEPTANCE V4.0.
> This file replaces the lost V3.x execution record. The previous
> `docs/commercial-launch/` (13 documents) was destroyed by a sandbox
> recycle before it could be pushed; its content is classified
> REPORTED_UNVERIFIED. Everything below was **measured in-session**.

## Standing gates (unchanged)

```
G1          = HOLD
PRODUCTION  = NO-GO
PAYMENTS    = OFF
NO PUSH / NO MERGE / NO PRODUCTION ACCESS / NO REAL CREDENTIAL ACCESS
SNAD PLATFORM = OUT OF SCOPE
```

## Repository truth (measured)

| Item | Value |
| --- | --- |
| Branch directive | `feat/commercial-launch-v3`, EXPECTED_HEAD `03cd24a8c5a3b3bd52b999deae2cb5611efdb34f` |
| Measured state | Branch and expected HEAD **ABSENT** locally and on remote → `REPORTED_UNVERIFIED` |
| Local working branch | `feat/commercial-launch-v3` created at `0af285c` (sandbox-persistent workspace), **local only, never pushed** |
| Remote `main` | `7c1fd76` (merged PRs #2, #3) — matches known baseline |
| PR #1 head | `a08d7bb` (`feat/supabase-postgres`, moved from `1aadf5f`) |
| App-file overlap | 26 shared files between local work and PR #1 — **content-identical** (schema, migrations, API routes, crud-factory, .env.example) |
| Prior session records | `docs/commercial-launch/` 13 docs MISSING → REPORTED_UNVERIFIED; 4 reports survive in `download/` |
| Uncommitted leftovers | backup/restore scripts mode changes + `db/custom.db` (preserved, not discarded) |

## Isolated acceptance environment (built this session)

- Embedded **PostgreSQL 19** on `127.0.0.1:54329`, database `snad_local` — local-only synthetic credentials, never printed, never connected to any remote system.
- `apps/web/.env` (gitignored) points exclusively at the local instance; root `.env` (old SQLite file URL placeholder) deliberately bypassed.
- `prisma migrate deploy` (2 migrations: init + RLS deny-by-default) + full synthetic seed (3 tenants, 8 users, 13 products, orders, quotations, tickets, leads, CMS).
- Production build served via `next start` for E2E; dev server used for interactive browsing.

## Acceptance results (this session)

| Check | Result |
| --- | --- |
| Interactive browsing (desktop 1440 + mobile 390, AR/EN, RTL/LTR) | PASS — 62 screenshots in `download/acceptance-screenshots/` |
| Commercial journeys 1–8 | ALL PASS (evidence in V4 report §5) |
| Admin save→persist→reflect tests | PASS (products, price, contact; quotation conversion; ticket handling) |
| Typecheck | PASS (exit 0) |
| Lint | PASS (exit 0, 2 non-blocking hook warnings) |
| Unit (vitest, correct env) | PASS 78/78 |
| E2E (playwright, chromium desktop+mobile) vs production build | PASS 55 (1 flaky passed on retry) |
| Production build | PASS — 153 static pages, 0 errors |
| Backup → fresh DB → migrate → restore → integrity | PASS — 1231/1231 rows, 0 FK orphans, key records intact |
| RLS | 50/50 application tables enabled (deny-by-default, app-layer tenant scoping) |
| Payments | OFF verified in code (`PAYMENTS_DISABLED` guard), UI (gateways "NOT CONNECTED"), E2E |
| Real credentials accessed | NONE (`SANAD_INITIAL_ADMIN_PASSWORD` remains MISSING) |

## Defects / open items

1. ~~Tax-rate field displays `0.15000000596046448`~~ → **FIXED this session** (`components/admin/store/products-client.tsx` rounds to 4 dp on load); verified live (field shows `0.15`) and full suite re-run green (typecheck, unit 78/78, production build, E2E 56/56).
2. SMTP unconfigured → visitor messages stored with delivery=PENDING (honest state in UI).
3. Media library empty — needs owner assets.
4. Knowledge center: CMS infrastructure live (`/p/[slug]`, admin-managed — e.g. `/p/about` 200) but no published knowledge-center section; recorded as incomplete, not shown as an available service.
5. All storefront content is synthetic seed — must be replaced before launch.

## Final classification

**READY_FOR_STAGING_REVIEW** — all authorized local work complete; stopped at the real authorization gate.

Evidence: `download/SANAD-Commercial-Acceptance-Report-V4.docx` (+ PDF), `download/acceptance-screenshots/`,
verification scripts `scripts/pg-backup-restore-verify.cjs`, `scripts/rls-check.cjs`, build log `/tmp/snad-build.log`.
