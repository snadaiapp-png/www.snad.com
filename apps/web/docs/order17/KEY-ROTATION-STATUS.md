# ORDER 17 §5 — KEY ROTATION STATUS RECORD (independent, secret-free)

Purpose: record the ROTATION status of every credential family that was
exposed during the earlier incident, as an independent track — because moving
tokens to an isolated folder does NOT revoke them, and no amount of sandbox
hygiene substitutes for revocation at the issuing provider.

**No secret values appear anywhere in this record** — families and statuses
only. Nothing in this repository, the evidence package, or any snapshot
contains tokens (ORDER 17 §3 protocol: no storage in project files, restore
folders, /tmp copies, or evidence archives).

## Status snapshot (collected 2026-12-31, Asia/Riyadh)

| # | Credential family | Exposed? | Rotated? | Verification method | Status |
|---|---|---|---|---|---|
| 1 | GitHub — repo token for `snadaiapp-png/www.snad.com` | YES (earlier incident) | NOT VERIFIABLE from sandbox | `gh auth status` / GitHub → Settings → Developer settings → Tokens | **AWAITING OWNER ROTATION** |
| 2 | Vercel — deploy token (project `sanad-website-staging`, team `team_kzO2MiiSbpoP0gWXojwUFSvR`) | YES (earlier incident) | NOT VERIFIABLE from sandbox | Vercel → Team Settings → Tokens | **AWAITING OWNER ROTATION** |
| 3 | Supabase — Management Access Token | YES | NOT VERIFIABLE from sandbox | Supabase → Account → Access Tokens | **AWAITING OWNER ROTATION** |
| 4 | Supabase — PostgreSQL database password | YES | NOT VERIFIABLE from sandbox | Supabase → Project Settings → Database → Reset password (then update Prisma connection URLs) | **AWAITING OWNER ROTATION** |
| 5 | Supabase — Prisma connection URL (contains embedded credentials) | YES | NOT VERIFIABLE from sandbox | re-derive after item 4 rotation | **AWAITING OWNER ROTATION** |
| 6 | Supabase — API keys (anon / service_role) | YES | NOT VERIFIABLE from sandbox | Supabase → Project Settings → API → Rotate keys | **AWAITING OWNER ROTATION** |
| 7 | Resend — API key | YES | NOT VERIFIABLE from sandbox | Resend → API Keys → Revoke + create | **AWAITING OWNER ROTATION** (email production stays NOT READY until a valid rotated key is provided — ORDER 17 §6) |
| 8 | Render — service credentials (referenced by the standing rsync routines) | NOT VERIFIED EXPOSED | NOT VERIFIABLE from sandbox | Render → Team → API keys | **VERIFY + ROTATE IF EXPOSED** (the rsync routines themselves are NOT to be modified or disabled — ORDER 17 §3) |

## Rules recorded

1. **Relocation ≠ revocation.** The earlier move of tokens into an isolated
   folder reduced exposure in THIS environment but did not prove anything
   about the validity of the exposed credentials at their providers. Only
   the rows above (verified at each provider) close the incident.
2. **Rotation verification is owner-side.** The sandbox holds no tokens and
   cannot (and must not) test old tokens against the providers. When the
   owner rotates, they update this table to `ROTATED <date>` and invalidate
   the old values at the provider.
3. **No secret ever re-enters this repository.** Replacement credentials are
   provided through a secret manager at runtime only (`VERCEL_TOKEN`,
   `SANAD_SETTLE_DATABASE_URL`, `SANAD_AUTH_DATABASE_URL`, … are read from
   the environment at invocation time; the vercel-evidence and settle tools
   print nothing secret-like).
4. **Standing routines preserved.** Nothing in this order disables or edits
   the owner's standing rsync routines, and no Render credential is used in
   any other project.

## How to close each row (owner checklist)

- GitHub: delete the exposed PAT → create a fine-grained PAT limited to
  `www.snad.com` → update the secret manager → mark row 1 `ROTATED <date>`.
- Vercel: delete the exposed token → create a scoped token → run
  `scripts/order17/vercel-evidence.mjs` (reads `VERCEL_TOKEN` at runtime) →
  mark row 2 `ROTATED <date>` and attach the evidence JSON (secret-free).
- Supabase: rotate management token, DB password (then re-derive the Prisma
  connection URL), and API keys → mark rows 3–6 `ROTATED <date>`.
- Resend: revoke the exposed key → create a new one → run the isolated
  email test (never customer-facing) → mark row 7 `ROTATED <date>`.
- Render: verify whether the service credential was exposed; rotate if so →
  mark row 8.

Rotated-by / recorded-by: `order17-harness (ZCode)` on behalf of the owner;
actual rotation performed by the owner at each provider.
