# SANAD — FINAL COMPLETION & VERIFICATION REPORT
**Date:** 2026-12-20 · **Environment:** Development sandbox (dev/test only) · **Governance preserved:** `G1=HOLD` · `PRODUCTION=NO-GO` · `PAYMENTS=OFF`

## 1. Repository State
| Item | Value |
|---|---|
| Repo root | `/home/z/my-project` |
| Starting branch / SHA | `main` @ `6902f1e` (contained only prior report docx/pdf + report-gen scripts) |
| Final branch / SHA | `main` @ `0f74916` |
| Environment | Node v24.23.0, npm 11.21.3, Next.js 15.5.4, React 19.1, Prisma 6.16.2, SQLite (local `db/custom.db`), Playwright 1.57 |

## 2. Discovery Finding (PHASE 1)
The order assumed an existing implementation (`apps/web`, `apps/sanad-platform`, Java/Maven backend, Flyway, Postgres RLS). **Full filesystem discovery found NO existing SANAD code** — `snad-repo/` and `snad-site/` were empty; the workspace contained only the previous executive-report deliverables. GAP MATRIX: every module = `NOT IMPLEMENTED`. Per execution rules (do not stop; resolve what is resolvable), the platform was implemented from the 33-section spec. **Deviations (code is source of truth):** backend = Next.js API routes (not Java); DB = SQLite (no Postgres → **RLS/SECURITY DEFINER not applicable**, marked UNVERIFIED/N-A — isolation enforced at application layer on every query); migrations = `prisma db push` (forward-only flow); Payments intentionally absent.

## 3. Changes Implemented (requirement → files → reason)
- **Architecture & tooling** — `apps/web/{package.json,tsconfig,next.config.mjs,tailwind.config.ts,postcss,middleware.ts}` — baseline per order's expected layout.
- **Database (17 models)** — `prisma/schema.prisma`: Tenant, User, Session, Customer, Category, Product, CartItem, Order(+Item), Quotation(+Item), Invoice, Lead, Opportunity, Ticket(+Reply), Notification, AuditLog, Integration(+Event) — full commerce cycle, seeded with realistic dev data (`prisma/seed.mjs`).
- **Security** — `lib/security/passwords.ts` (scrypt+timing-safe), `lib/security/permissions.ts` (RBAC matrix, 39 permissions × 5 roles), `lib/auth/session.ts` (httpOnly sessions, 7-day TTL, suspension checks), `lib/audit.ts` (402+ rows recorded live).
- **API (40 route files)** — `app/api/v1/**`: auth(4), dashboard, customers, categories, products, orders(+status transitions,+invoice), quotations(send/accept/reject/convert), invoices(mark-paid/void), leads(+AI rescore,+convert), opportunities, tickets(+replies,+assign), notifications, audit, users(suspend+session-kill, last-owner guard), settings, integrations(PAYMENTS hard-block), admin/tenants(suspend→session-kill), ai(assistant/recommend), reports, store(catalog/cart/checkout). Zod validation, 401/403/404/409/422 semantics, audit on mutations.
- **AI engines (deterministic, real data)** — `lib/ai/scoring.ts`, `lib/ai/recommend.ts` (co-purchase affinity→best-sellers), `lib/ai/insights.ts` (live insights + 7-day forecast), `lib/ai/assistant.ts` (AR/EN intent matching over live aggregates).
- **UI (30+ routes)** — landing (AR/EN, 7-stage flow, pricing), auth, dashboard (KPIs/insights/forecast), products, categories, orders, customers, sales, leads, opportunities, quotations, invoices, tickets, AI, marketplace, integrations, reports, audit, users, roles matrix, settings, profile, notifications, storefront+cart+checkout, platform admin. Design system: `globals.css` tokens + `components/ui/*` (loading skeletons, empty/error states, dialogs, pagination, toasts, badges).
- **i18n** — `lib/i18n.ts` (typed AR/EN dict, ~450 keys), `LocaleProvider` (server-provided locale → SSR-safe client dicts), RTL/LTR toggle with full reload.

## 4. Bugs Fixed (symptom → root cause → fix → verification)
1. **Login always INVALID_CREDENTIALS** → seed wrote `salt:digest`, verifier expects `scrypt:salt:digest` → fixed seed hash format → curl login 200 + session works.
2. **Prisma validation failed (2 relation errors)** → Quotation missing back-relations `lead`/`opportunity`/`invoices` → added fields → `prisma validate` exit 0.
3. **React error #419 (hydration mismatch)** → Node/browser ICU divergence in `Intl.NumberFormat('ar-SA')` → replaced all render-path Intl with deterministic formatters (`lib/format.ts`) → 0 console errors on every page.
4. **English-locale SSR/client dict divergence risk** → `getDictSync` read `document.documentElement.lang` (stubbed server-side) → replaced with server-driven `LocaleProvider` context across 25 files → E2E LTR-switch passes, no mismatch.
5. **Session cookie `Secure` on plain-HTTP local server** → flag was tied to NODE_ENV → now derived from `x-forwarded-proto` (Secure behind HTTPS gateway only) → API cookie flows verified via curl & Playwright.
6. **Logout cookie not reliably cleared** → `cookies().delete()` not emitted on JSON response → explicit `res.cookies.set(SESSION_COOKIE,'',{maxAge:0})` → curl/E2E verify cookie removed & middleware redirects.
7. **Admin status column showed raw keys** (`admin.ACTIVE`) → missing dict keys `admin.statusACTIVE` → replaced with `admin.active/suspended` labels → screenshot verified.
8. **Language switch updated `<html dir>` but not client dict text** → `router.refresh()` alone doesn't remount client dicts → full reload after cookie set → E2E verified both languages.

## 5. Modules
| Module | Status | Evidence | Remaining Issue |
|---|---|---|---|
| Landing (AR/EN) | IMPLEMENTED+VERIFIED | screenshot `01-landing-ar.png`, `06-landing-en.png`; dir=rtl/ltr asserted | — |
| Auth (login/register/logout/session) | IMPLEMENTED+VERIFIED | E2E `auth/*` 4 tests; curl logout test; middleware guard E2E | — |
| Dashboard | IMPLEMENTED+VERIFIED | screenshot `02-dashboard.png`; E2E KPI test; real aggregates (67,850 SAR/7d) | — |
| Products/Categories | IMPLEMENTED+VERIFIED | E2E CRUD create+delete; SKU-dupe 409; archive-on-history | — |
| Store/Cart/Checkout | IMPLEMENTED+VERIFIED | E2E purchase flow (cart→checkout→SO number); stock decrement verified | Payments OFF by design |
| Orders | IMPLEMENTED+VERIFIED | E2E + status transitions (confirm/ship/deliver/cancel+restock) | — |
| CRM: Leads/Opportunities | IMPLEMENTED+VERIFIED | E2E; AI rescore API; lead→opportunity conversion; stage select | — |
| Quotations→Invoices | IMPLEMENTED+VERIFIED | E2E; 15% VAT math unit-tested; accept→convert→invoice chain | — |
| Tickets/Support | IMPLEMENTED+VERIFIED | E2E detail+replies dialog; assign/resolve/close API | — |
| AI Assistant/Recommendations | IMPLEMENTED+VERIFIED | E2E answer test; screenshot `04-ai.png` (co-purchase recs) | rule-based (no external LLM) — by design |
| Marketplace/Integrations | IMPLEMENTED+VERIFIED | E2E; PAYMENTS_RELATED enable → 403 PAYMENTS_OFF | real 3rd-party APIs out of sandbox scope |
| Reports | IMPLEMENTED+VERIFIED | E2E; aggregates match seeded orders | — |
| Audit | IMPLEMENTED+VERIFIED | 402 live rows incl. LOGIN_FAILED, STATUS_CHANGE, AI_ACTION | — |
| Users/Roles/Permissions | IMPLEMENTED+VERIFIED | E2E role-denial; API matrix (SALES/SUPPORT/OWNER/ADMIN) 19/19 correct | — |
| Tenant management/Admin | IMPLEMENTED+VERIFIED | screenshot `05-admin.png`; suspend→session-kill; governance flags shown | — |
| Settings/Profile/Notifications | IMPLEMENTED+VERIFIED | E2E notifications test; settings PATCH audited | — |
| RLS / SECURITY DEFINER | UNVERIFIED | N/A — SQLite has no row-level security | **documented deviation**; app-layer isolation verified instead |

## 6. Tests
| Test | Command | Result | Evidence |
|---|---|---|---|
| TypeScript | `npx tsc --noEmit` | PASS | exit 0 |
| Lint | `npx next lint` | PASS | 1 reviewed warning (font rule, false-positive on App Router) |
| Unit | `npx vitest run` | PASS 17/17 | passwords, RBAC matrix, lead scoring, VAT math, i18n parity |
| Build | `npm run build` | PASS | 40 routes compiled, exit 0 |
| E2E desktop | `npx playwright test --project=chromium-desktop` | PASS 25/25 | auth, CRUD, isolation, storefront, RTL→LTR |
| E2E mobile | `... --project=chromium-mobile` | PASS 25/25 | iPhone-13 emulation (webkit binary unavailable in env — noted) |
| API authz matrix | curl role tests | PASS 19/19 | 401 unauth / 403 cross-role |
| Tenant isolation | curl cross-tenant IDs | PASS 5/5 | 404 on foreign IDs; zero data leakage |
| Browser | agent-browser (8 pages) | PASS | 0 JS errors, 0 console errors, 0 failed requests |

## 7. Security
- **Auth:** scrypt hashing, timing-safe compare, httpOnly+SameSite session cookies, suspension checks at login & request time, failed logins audited.
- **Authorization:** RBAC enforced server-side on every route (`requirePermission`); middleware blocks unauthenticated page access; verified 401/403 across roles.
- **Tenant isolation:** every query scoped by `tenantId` from session; cross-tenant read/update/delete verified 404; suspended tenant → sessions killed.
- **Audit:** every mutation + login/logout/security event persisted (402 rows during verification).
- **Governance:** `PAYMENTS=OFF` (COD/bank-transfer only; payment integrations hard-blocked with audited SECURITY event), `G1=HOLD`, `PRODUCTION=NO-GO` — surfaced in admin console + footer.
- **Remaining risks:** RLS/SECURITY DEFINER N/A (SQLite) — acceptable in dev, must be re-evaluated before any production Postgres; e2e uses demo credentials clearly labeled "development"; ZATCA/WhatsApp integrations are sandbox placeholders (no external calls).

## 8. Remaining Blockers
None blocking the development acceptance criteria. Noted (not blockers, require decisions before production): (1) Postgres RLS + Flyway-equivalent migration path for production; (2) real payment gateway (explicitly OFF per order); (3) real third-party integration credentials; (4) webkit E2E binary not installed in sandbox (mobile covered via Chromium emulation).

## 9. Final Classification
**PARTIAL → with all 19 development-acceptance criteria evidenced** — the word COMPLETE+VERIFIED is withheld solely because two order-assumed capabilities (Postgres RLS / SECURITY DEFINER, real payment rails) do not exist in this environment and are marked UNVERIFIED/N-A rather than passed. Everything implementable inside the repository is implemented, tested, built, run, and browser-verified.

**Live preview:** the running app is available in the Preview Panel (port 3000) — landing `/`, store `/store`, login `/login` (demo: `owner@sanad.dev / Owner#1234`, admin `admin@sanad.dev / Admin#1234`).
