# 11 — OWNER DECISIONS & INPUT (V4.1 — single consolidated list)

> المخرَج 4 من V4.1 §6: قائمة واحدة مختصرة لكل ما يحتاجه المالك فعليًا.
> **لا تُطلب أسرار داخل المحادثة** — القيم الحساسة فقط عبر قناة آمنة متفق عليها.
> كل البنود تحدَّث بعد اكتمال V4.1 (النسخة الموحدة `6dd4df0`).

## A. Commercial data (chat-safe, plain text)

| # | Item | Needed for | Status today |
| --- | --- | --- | --- |
| A1 | Legal entity name, CR number, VAT number, official address | Policies, invoices, footer | Synthetic seed only |
| A2 | Real product/service catalog with prices (and which items are quote-only) | Storefront truth | 12 synthetic products |
| A3 | Real product images / videos | Media library (currently empty) | — |
| A4 | Commercial policies text (terms, warranty, returns, shipping/delivery) | Terms versioning (recorded with orders) | seed v1 only |
| A5 | Official contact channels (phone, WhatsApp business, social links) | Contact info + product actions | test phone written during acceptance test — replace |

## B. Hosting & domain

| # | Item | Needed for | Status |
| --- | --- | --- | --- |
| B1 | Decision: staging + production provider | Deployment | Pending |
| B2 | `www.snad.com` DNS control / delegation | Launch | Pending |
| B3 | PostgreSQL provisioning choice (Supabase project confirmed earlier vs other) | PR #1 path | Supabase ref known, credentials to be provided securely |

## C. External services (credentials via SECURE CHANNEL ONLY — never chat)

| # | Item | Needed for | Status |
| --- | --- | --- | --- |
| C1 | SMTP provider + credentials | Visitor messages delivery (currently PENDING, honest UI state) | Not configured |
| C2 | Super admin secret `SANAD_INITIAL_ADMIN_PASSWORD` (min 12 chars) + admin email `snadaiapp@gmail.com` | `bootstrap-admin` on staging | MISSING — the only blocker for the real admin gate |
| C3 | Optional integrations (WhatsApp business, analytics) | Growth features | Gateways intentionally OFF |

Payment gateway credentials are **NOT** requested: PAYMENTS=OFF is a standing
governance decision and no gateway SDK exists in the codebase.

## D. Authorizations (explicit decisions)

| # | Decision needed | Default while silent |
| --- | --- | --- |
| D1 | Approve merge plan **#4 → #6 → #5 → #1** (ci.yml conflict in #1×#5 resolved by folding the PostgreSQL job into the provider-aware baseline) | No merge executed |
| D2 | Authorize branch `feat/commercial-launch-v3` handling: after PR #1 merges, rebase onto integrated `main`; drop sandbox-noise snapshot commits | Branch stays local, never pushed |
| D3 | Approve staging deployment + staging review session | PRODUCTION = NO-GO |
| D4 | Confirm governance boundary: GitHub App development and governance-test lab remain suspended | Suspended |
| D5 | (V4.1 NEW) Authorize pushing the unified branch **after** the merge plan completes + final secret scan; approve one-time Supabase DB password rotation (see adoption plan §2) | No push; no rotation |

## E. Deliberately NOT requested

- Any password/secret/token inside the conversation (C1/C2 use a secure channel).
- Any change to branch protection rules (forbidden by directive).
- Any payment gateway activation (PAYMENTS=OFF until a separate explicit decision).
