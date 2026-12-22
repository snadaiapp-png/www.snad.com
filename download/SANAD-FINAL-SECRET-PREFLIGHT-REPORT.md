# SANAD — FINAL SECRET PREFLIGHT AFTER CREDENTIAL ROTATION — REPORT

- Directive: `SANAD — FINAL SECRET PREFLIGHT AFTER CREDENTIAL ROTATION`
- Honored: no DB writes, no bootstrap, no seed, no migrations, no source changes, no git commit/push/merge, no secret value/fragment/length ever printed.
- Standing state: `PRODUCTION=NO-GO`, `PAYMENTS=OFF`, `MERGE=NOT PERFORMED`

---

## 1) SECRET PRESENCE (values never displayed)

| Variable | Status |
| --- | --- |
| `SANAD_INITIAL_ADMIN_PASSWORD` | **MISSING** |
| `DATABASE_URL` | **PRESENT / POSTGRESQL** |
| `DIRECT_URL` | **PRESENT / POSTGRESQL** |

Runtime source: provisioned env files (`apps/web/.env`, `.env`, mode 600). Platform reset wiped the previous turn's env files — direct proof that local file storage is ephemeral.

## 2) DATABASE_URL — SESSION POOLER (owner-provided, used verbatim, not guessed)

- Host: `aws-1-eu-central-2.pooler.supabase.com` port `5432` database `postgres`
- Pooler user embeds the project ref (`postgres.jehditqhwyprirknnylk`) → **correct pooler for project `jehditqhwyprirknnylk`**
- Network: AAAA=0 / A=2 → IPv4 → **TCP :5432 OPEN from ZCode runtime** → reachable, as required
- Live authenticated connection: **ESTABLISHED** (used for §4/§5 evidence below)

## 3) DIRECT_URL — presence + network classification

- `DIRECT_URL` = PRESENT (direct endpoint `db.jehditqhwyprirknnylk.supabase.co:5432`)
- Direct endpoint resolves AAAA-only (IPv6, no A record); TCP :5432 from this runtime → BLOCKED (OSError)

```
DIRECT CONNECTION NETWORK = BLOCKED — IPV6 EGRESS UNAVAILABLE
```

Per directive: NOT counted as a credential failure; no DNS/network workarounds attempted.

## 4) READ-ONLY LIVE CONNECTION TEST (via DATABASE_URL only)

| Proof | Result |
| --- | --- |
| Connection established | **YES** (TLS on client↔pooler leg; `pg_stat_ssl.ssl=False` is the internal pooler→backend leg, normal behind PgBouncer) |
| PostgreSQL version | **17.12** |
| Current database | `postgres` |
| Current user | `postgres` |
| Server address classification | IPv6 / public (pooler backend); client IPv6 / public |
| Prisma can establish connection | **YES — twice**: (a) `prisma migrate status` (read-only): `Datasource "db": PostgreSQL … "Database schema is up to date!"` (b) Prisma 6.16.2 runtime client `$queryRaw` established and returned identical facts |
| `_prisma_migrations` exists | **YES** — 2 applied migrations, both finished: `20251222000000_init`, `20251222000100_rls_deny_by_default` (exactly the PR-branch migrations) |

All statements read-only (SELECT/catalog only). No migration run, no bootstrap, no seed.

## 5) PROJECT TARGET VERIFICATION — from actual database properties, not hostname

| Evidence | Known project state | Live DB | Match |
| --- | --- | --- | --- |
| PostgreSQL version | PostgreSQL 17 (CI service + PR pipeline) | 17.12 | ✔ |
| Migration history | 2 migrations from PR branch | exactly those 2, both finished, schema up to date | ✔ |
| Expected SANAD tables | 50 tables defined by init migration | 50/50 present, **0 missing, 0 unexpected extras** | ✔ |
| RLS deny-by-default | enabled on all tables | **RLS on 51/51** public tables (50 SANAD + `_prisma_migrations`) | ✔ |
| Supabase-managed fingerprints | auth / storage / realtime schemas | auth, realtime, storage present | ✔ |

```
SUPABASE TARGET = VERIFIED
```

## 6) SECURITY — new secrets not present in tracked files / diff / status / source / build

| Check | Result |
| --- | --- |
| Tracked files scanned (357) containing current DB password | **0** |
| `git diff HEAD` containing current DB password | **NO** |
| `git status` env files in content-exposing state (M/??/AM) | **NO** |
| `postgres://` URLs in tracked files | 3, all classified: CI localhost placeholders (ci.yml service container) + `host` template placeholder (migrate-to-postgres.mjs) — **no real credentials** |
| Build artifacts (`.next`, `dist`, `build`, `out`) | NONE (never built here) |
| Derived/generated files scanned (4,465, incl. Prisma client + node_modules) | **0** containing any current DB password |
| GitHub remote | `main = 9bbd199` (unchanged), `PR head = 1aadf5f` (unchanged, matches authoritative SHA); PR tree contains **0 tracked `.env` entries** |

**Incident found & remediated (index-only, no commit/push/merge):** the platform snapshot mechanism had committed the previous turn's provisioned `.env` into two LOCAL-only commits (`48ae82a`, `6c5322a`) on local `main`. That committed value is the **pre-rotation credential — already invalidated by the owner's rotation** (verified in-memory: current rotated password appears in 0 local commit blobs, 0 tracked files, 0 diff). `.env` was untracked (`git rm --cached`, staged deletion only); remote GitHub never received any credential.

```
REAL CREDENTIAL LEAKS = 0
LOCAL ENV FILE SECRET STORAGE = TEMPORARY
```

- `.git/info/exclude` is a repo-local guard only — **not** a Secret Store substitute.
- Platform real Environment Secrets: **not available/reachable** in this sandbox (no injection mechanism found).

---

# FINAL RESULT

```
SECRET PREFLIGHT = BLOCKED

  reason (single item):
  SANAD_INITIAL_ADMIN_PASSWORD = PRESENT required — value missing from runtime

All other conditions PASS:
  DATABASE_URL = PRESENT / POSTGRESQL ✔ (owner-provided session pooler, correct ref)
  DATABASE_URL reachable ✔ (live authenticated connection from ZCode runtime)
  Prisma connection successful ✔ (CLI migrate status + runtime $queryRaw)
  SANAD database target verified ✔ (version / migrations / tables / RLS / Supabase fingerprints)
  No credential leakage ✔ (REAL CREDENTIAL LEAKS = 0)

PRODUCTION = NO-GO
PAYMENTS = OFF
MERGE = NOT PERFORMED
```

Secret-dependent live gates are **NOT executed**, per directive.

**To unblock:** provide `SANAD_INITIAL_ADMIN_PASSWORD` into the runtime (platform Environment Secret injection if/when available, or as an owner-supplied value in the next order — noting the platform resets local env files between sessions, so re-provisioning each session is expected). Then `SECRET PREFLIGHT = PASS` → `READY FOR SECRET-DEPENDENT LIVE GATES`.
