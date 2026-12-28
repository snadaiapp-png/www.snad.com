# 13 — COMMERCIAL ACCEPTANCE REPORT

> **V4.1 UPDATE (2026-12-24):** This file preserves the V4.0 acceptance record below.
> The current authoritative commercial report is the **V4.1 Final Version
> Consolidation** report: `download/SANAD-Commercial-Acceptance-Report-V4.1.pdf`
> (+ DOCX), with the actual test log in `download/TEST-LOG-V4.1.md`.
> V4.1 re-ran the full acceptance package on the unified version (typecheck,
> unit 91/91, API 48/48, E2E 64/64, build 153 pages, backup/restore 1186/1186,
> RLS 51/51, payments OFF ×4) and completed the 11 missing V3.1 functions.


> Deliverable of directive **SANAD WEBSITE — FINAL COMMERCIAL PRODUCT ACCEPTANCE V4.0**.
> Human-readable formatted version: `download/SANAD-Commercial-Acceptance-Report-V4.docx` (+ PDF).
> Screenshots: `download/acceptance-screenshots/` (62 files).
> Companion: `00-EXECUTION-STATE.md`, `11-OWNER-DECISIONS.md`.

## 1. Verdict

```
FINAL CLASSIFICATION = READY_FOR_STAGING_REVIEW
PRODUCTION = NO-GO          (unchanged)
PAYMENTS   = OFF            (verified in code + UI + E2E)
G1         = HOLD           (unchanged)
```

The site was **actually run** in an isolated environment (local PostgreSQL 19,
synthetic data), **actually browsed** via automation (not file checks), and every
claim below is backed by a measured artifact from this session.

## 2. What was verified live (evidence-based)

### 2.1 Public site & store (desktop + mobile, AR/EN, RTL/LTR)
- Home: hero, 7-stage commerce cycle, modules, why-SNAD, plans, working contact form. 62 screenshots.
- Store: filters (category/collection/availability/type/max price/offers), 5 currencies, GCC+international shipping, offer badges (−20/−15/−10%).
- Product page: gallery, training options with surcharges, quote/cart/WhatsApp/call/support actions, 5 tabs.
- **Real server-time offer countdown** (11-day countdown rendered from server clock).
- Mobile 390px: no horizontal overflow anywhere, correct RTL.
- Language switch persists; `dir` flips correctly (verified `ar/rtl` ↔ `en/ltr`).

### 2.2 Commercial journeys (all 8 PASS)
| # | Journey | Evidence |
| --- | --- | --- |
| 1 | Visitor searches product & requests quote | Quote request `SN-Q-2026-000003` (source CART) |
| 2 | Customer registers & tracks order | Org registration → auto `/dashboard`; order status page `SO-1052` phone-verified |
| 3 | Customer contacts sales/support | Message row persisted (status NEW, delivery PENDING) |
| 4 | Admin adds & publishes product | `SNAD-TEST-001` created → published → **reflected on public store** |
| 5 | Admin edits price/offer | 1499→1299 saved → **reflected immediately** |
| 6 | Admin converts opportunity → quote | `SN-Q-2026-000003` → **QT-2084 V1** (status CONVERTED) |
| 7 | Admin handles ticket | `TK-5010` replied + resolved in-ticket |
| 8 | AI recommendation from own data | "Best seller: Cloud Subscription yearly ×8" + co-purchase recommendation engine (rules-based, no external services) |

### 2.3 Checkout integrity
- 6-step wizard; shipping/delivery with real fees; VAT math exact: 586.50 + 25.00 + 87.98 = **699.48 SAR** on `SO-1052`.
- Payment step: COD / bank transfer / invoice terms only; electronic gateways rendered explicitly **NOT CONNECTED** (Credit card / Apple Pay / Mada).
- Order result page: execution timer gated on admin action, terms version recorded (v1), notes carried through.

### 2.4 Admin acceptance (save → persist → reflect)
Products CRUD/publish, pricing read-from-DB-only, offers/coupons/shipping/delivery/training/settings, quotation workflow (طلب→مراجعة→مسودة→اعتماد→إرسال→عرض→قبول/رفض/انتهاء, V2/V3 versioning), tokenized customer print view, branding (9 logo slots, append-only versions), CMS, SEO, contact info (write → public reflect verified), users/roles (code-defined, server-enforced), tenants, audit log. Role-filtered sidebars verified for OWNER/SUPPORT/PLATFORM_ADMIN.

## 3. Technical verification (final candidate)

| Check | Environment | Result |
| --- | --- | --- |
| `tsc --noEmit` | isolated local | PASS (0) |
| `next lint` | isolated local | PASS (0), 2 warnings |
| `vitest run` | isolated local, correct env | **78/78 PASS** |
| `playwright` (desktop+mobile) vs **production build** | `next start` | **56/56 PASS** (final round, incl. the VAT-display fix) |
| `next build` | isolated local | PASS, 153 pages |
| Migrations on fresh DB | local PG | PASS (init + RLS deny-by-default) |
| Backup → restore (51 tables, 1231 rows) | logical dump → fresh DB → migrate → insert | **PASS** — counts match, 0 FK orphans, `SO-1052`/`QT-2084`/`SN-Q-2026-000003` intact, Prisma client runs on restored DB |
| Constraints | restored DB | 113 PK / 50 FK / 48 UQ |
| RLS | local DB | 50/50 application tables, deny-by-default |
| Payments | code + UI + E2E | OFF (no gateway deps in package.json) |

## 4. PR dependency review (read-only) & unified merge plan

Measured: PR #2 and #3 merged into main `7c1fd76`; open: #4 (gate fix, 1 file, based on current main), #5 (CI rewrite +390 lines), #6 (governance, disjoint), #1 (PostgreSQL, 26+ app files, behind main by 5, content-identical to local verified work). Merge-tree test: **8 conflict hunks in `ci.yml` between #1 and #5**.

**Plan (requires owner authorization, nothing executed):**
1. Merge **#4** (clean, 1 workflow file).
2. Merge **#6** (governance only, disjoint).
3. Merge **#5** (provider-aware CI baseline).
4. Merge **#1** last: rebase onto new main; resolve ci.yml by folding the PostgreSQL job into the new baseline; reconcile staging gates.
5. `feat/commercial-launch-v3` (local-only) = content-identical to #1 app files → after #1 lands, rebase onto integrated main and drop sandbox-noise snapshot commits.

## 5. Implemented fixes, known defects & incomplete items

**Implemented this session (verified):**
1. Tax-rate field float artifact (`0.15000000596046448` → displays `0.15`): fixed in `components/admin/store/products-client.tsx` (round to 4 dp on load); verified live; full suite re-run green (typecheck, unit 78/78, production build, E2E 56/56).
2. PostgreSQL backup/restore verification path built (previous tooling was SQLite-era): `scripts/pg-backup-restore-verify.cjs` → PASS.

**Open:**

| Item | Severity | Owner? |
| --- | --- | --- |
| SMTP unconfigured → messages stored, delivery PENDING (honest UI) | medium | owner+dev |
| Media library empty | medium | owner |
| Knowledge center: CMS infra live (`/p/[slug]` admin-managed, `/p/about` 200) but no published knowledge-center section — not presented as an available service | medium | owner→dev |
| All content synthetic seed — not presented as live services | high pre-launch | owner→dev |
| Real super-admin bootstrap blocked on missing secret (secure channel required) | high pre-launch | owner |
| Prior session docs lost with sandbox | low | recorded REPORTED_UNVERIFIED |

Solutions-by-activity: implemented as published store collections (AI Solutions, Retail Essentials), filterable and admin-managed.

## 6. Owner input required
See `11-OWNER-DECISIONS.md` (single consolidated list; no secrets in chat).

## 7. Path to staging & launch
1. Owner supplies §6 items + approves merge plan.
2. Execute merges (D1), rebase commercial branch (D2).
3. Load real catalog/media/policies via admin panel (verify reflect).
4. `bootstrap-admin` on staging with securely-provided secret.
5. Configure SMTP; re-verify message delivery.
6. Re-run this verification suite on staging → owner staging review.
7. Production decision remains **NO-GO** until explicit owner authorization; payments activation is a separate later decision.

## 8. Evidence inventory
- `download/acceptance-screenshots/` — 62 PNG (desktop 1440px, mobile 390px, AR/EN).
- `download/SANAD-Commercial-Acceptance-Report-V4.docx` / `.pdf` — formatted Arabic report.
- `scripts/pg-backup-restore-verify.cjs`, `scripts/rls-check.cjs` — verification tooling (local-only).
- Build/test logs: `/tmp/snad-build.log` (BUILD_EXIT=0), playwright `55 passed`.
- Prior-session reports preserved: `download/SANAD-*-REPORT.md` (4 files).
