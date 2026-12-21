# SNAD — Intelligent Commerce Platform

SNAD is a multi-tenant, bilingual (Arabic/RTL-first + English) commerce platform:
public Storefront, Store Admin Control Center, CMS, CRM, AI assistants, and a full
commerce engine (products, media, pricing, offers, coupons, multi-currency,
shipping, delivery timers, quotations, orders, customers, analytics, RBAC, audit).

**Status: `PAYMENTS_MODE=OFF`.** Payment collection is disabled platform-wide until
a separate, explicit authorization. Checkout runs in Quote/Inquiry mode and payment
providers display `NOT CONNECTED` until real gateway credentials are provided.

## Project structure

```
apps/web/                  Next.js 15 App Router application (the whole platform)
  app/                     Routes: public storefront, /admin control center,
                           /api/v1 (store + admin APIs), authenticated dashboard
  components/              UI modules: storefront, commerce, admin, ui
  lib/                     Engines: pricing, quotations, currency, shipping,
                           orders, search, recommendations, tracking, checkout,
                           appearance, RBAC permissions, audit, mail, sessions
  prisma/                  schema.prisma (SQLite for dev/test),
                           schema.postgres.prisma (future PostgreSQL),
                           seed.mjs (DEVELOPMENT-ONLY demo data)
  tests/unit/              Vitest unit tests
  e2e/                     Playwright critical-path tests
  scripts/                 bootstrap-admin.mjs, api-tests.mjs,
                           browser-verify.mjs, migrate-to-postgres.mjs
```

## Requirements

- Node.js >= 20 (verified with Node 24)
- npm >= 10

## Install

```bash
git clone https://github.com/snadaiapp-png/www.snad.com.git
cd www.snad.com/apps/web
npm ci          # or: npm install
```

## Environment variables

Copy `apps/web/.env.example` to `apps/web/.env` and fill in real values there.
Variable names used by the project (full annotated list in `.env.example`):

- `DATABASE_URL` — required (SQLite for dev/test, e.g. `file:./db/custom.db`)
- `SANAD_INITIAL_ADMIN_EMAIL`, `SANAD_INITIAL_ADMIN_PASSWORD` (and optional
  `SANAD_INITIAL_ADMIN_NAME` / `SANAD_INITIAL_ADMIN_ROLE` / `SANAD_INITIAL_ADMIN_RESET`)
  — bootstraps the first Super Admin; no defaults exist
- `SANAD_SEED_DEMO` — development-only demo seed guard
- `PAYMENTS_MODE` — must stay `OFF`
- `NEXT_PUBLIC_SITE_URL`, `SUPPORT_EMAIL`
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` — optional
- `SOCIAL_X_ACCESS_TOKEN`, `SOCIAL_LINKEDIN_*`, `SOCIAL_INSTAGRAM_*` — optional

No secret values are committed anywhere in this repository. `.gitignore` blocks
`.env` files, databases, build outputs, and local artifacts.

## Prisma setup (dev/test SQLite)

```bash
npx prisma generate
npx prisma db push --skip-generate
node prisma/seed.mjs        # DEVELOPMENT-ONLY demo data
```

The seed explicitly refuses to create demo accounts when `NODE_ENV=production`
unless `SANAD_SEED_DEMO=1` is set (disposable dev/staging environments only).
In production, create the single Super Admin with `scripts/bootstrap-admin.mjs`
driven by `SANAD_INITIAL_ADMIN_*` environment variables.

## Development start

```bash
npm run dev                 # http://localhost:3000
```

## Test

```bash
npm run typecheck           # tsc --noEmit
npm run lint                # next lint
npm run test:unit           # Vitest unit tests
npm run test:e2e            # Playwright critical paths
                            # (needs: npx playwright install chromium + app running)
```

## Build

```bash
npm run build               # prisma generate && next build (output: standalone)
```

## Production start

```bash
npm run start               # next start (requires a completed build + configured environment)
```

Standalone variant (after `npm run build`):

```bash
PORT=3000 DATABASE_URL=file:/absolute/path/to/snad.db node .next/standalone/server.js
```

## Security notes

- Never commit `.env` files, tokens, passwords, or API keys.
- `PAYMENTS_MODE=OFF` — no payment gateway is connected; enabling real payments
  requires explicit, separate authorization.
- Demo credentials produced by the dev seed are DEVELOPMENT-ONLY and are never
  created automatically in production environments.
