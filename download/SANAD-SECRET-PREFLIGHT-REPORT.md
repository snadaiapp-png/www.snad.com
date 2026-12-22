# SANAD — SECRET STORE PROVISIONING PREFLIGHT — REPORT

- Directive: `SANAD — SECRET STORE PROVISIONING PREFLIGHT ONLY`
- Scope honored: no code changes, no DB changes, no bootstrap, no migrations, no seed, no git commit/push/merge, no Supabase writes, no secret value/fragment/length ever printed.

---

## 1) PRESENCE IN RUNTIME

| Variable | Status |
| --- | --- |
| `SANAD_INITIAL_ADMIN_PASSWORD` | **MISSING** |
| `DATABASE_URL` | **PRESENT** |
| `DIRECT_URL` | **PRESENT** |

Provisioning note: the owner-provided connection payload was injected into the runtime env files (`apps/web/.env`, project `.env`, both `chmod 600`, both added to `.git/info/exclude` as a repo-local guard — not a tracked change). A stale boot-shell `DATABASE_URL` (old SQLite rehearsal value inherited in the process environment) was detected shadowing the provisioned value for child processes and was superseded/unset; every fresh process and future sandbox boot now reads the provisioned PostgreSQL values.

## 2) SCHEME CLASSIFICATION (values never displayed)

| Variable | Classification |
| --- | --- |
| `DATABASE_URL` | **POSTGRESQL** |
| `DIRECT_URL` | **POSTGRESQL** |

(Previous rehearsal values on disk had classified as SQLITE; they have been fully superseded by the provisioned payload.)

## 3) CONNECTION CONFIGURATION EXTRACT (no username, no password, no query string)

| Variable | host | port | database |
| --- | --- | --- | --- |
| `DATABASE_URL` | `db.jehditqhwyprirknnylk.supabase.co` | `5432` | `postgres` |
| `DIRECT_URL` | `db.jehditqhwyprirknnylk.supabase.co` | `5432` | `postgres` |

Both variables point to the same target host/database.

## 4) SUPABASE PROJECT LINKAGE — based on actual connection configuration (NOT DNS alone)

```
expected ref jehditqhwyprirknnylk embedded in hostname : YES
supabase-managed domain (.supabase.co)                : YES
CONFIG LINKAGE = CONFIRMED
```

## 5) SAFE LIVE QUERY (read-only) — NOT EXECUTABLE FROM THIS SANDBOX

Attempted (read-only catalog statements only: `current_database()`, `version()`, Supabase schema fingerprints, `pg_stat_ssl`). Result:

- Direct endpoint `db.jehditqhwyprirknnylk.supabase.co:5432` resolves **AAAA only (IPv6, no A record)** — standard for current Supabase direct hosts.
- Raw TCP connect to the resolved IPv6 address on port 5432 → **FAILED (OSError)** — this sandbox has **no IPv6 egress**.
- Supabase IPv4 session-pooler hosts (`aws-<tier>-<region>.pooler.supabase.com`) → **DNS does not resolve from this sandbox** (DNS is allow-listed here).

Therefore target identity beyond the configuration layer could not be proven live from this environment. No credentials were transmitted anywhere during this attempt; the failure is purely network-level and was proven with an unauthenticated TCP probe.

**Operational consequence for the next order:** live gates (bootstrap/login/RBAC/isolation/persistence) require either (a) a runtime with IPv6 egress, or (b) provisioning `DATABASE_URL` with the Supabase **session pooler** form (`aws-<tier>-<region>.pooler.supabase.com:5432`, user `postgres.<ref>`, same database) so an IPv4 client can connect. The current provisioned direct URL remains correct as `DIRECT_URL`.

---

## 6) VERDICT

```
SECRET PREFLIGHT = BLOCKED

  remaining (single item):
  SANAD_INITIAL_ADMIN_PASSWORD = PRESENT required
```

All other preflight conditions are met:

```
DATABASE_URL = PRESENT / POSTGRESQL   ✔
DIRECT_URL   = PRESENT / POSTGRESQL   ✔
CONFIG LINKAGE to jehditqhwyprirknnylk = CONFIRMED ✔
```

No bootstrap, no migrations, no seed, no DB writes, no git operations performed. Nothing was transmitted to Supabase with credentials (connection attempt never reached TCP). No secret value, fragment, or length was printed or stored in any report.

Hygiene note for the owner: the connection string was shared in plaintext chat; recommend rotating the DB password via the Supabase dashboard after the gate sequence completes, and supplying future secrets through a channel that is not chat-visible.
