# SANAD V4.1 — RF-2 MIGRATION AND BACKFILL REPORT

**Migration:** `apps/web/prisma/migrations/20251226100000_rf2_number_ledger/migration.sql` (the ONLY schema/migration change of RF-2)
**Applied by:** `prisma migrate deploy` as `sanad_migrator` (runtime `DATABASE_URL` = `sanad_app`, migration `DIRECT_URL` = `sanad_migrator` — separated identities per Section 8).

## 1. What the migration creates (auditable inventory)

| Object | Kind | Owner after migration |
|---|---|---|
| `NumberLedger` (+ UNIQUE `(kind,scope,seq)`, 2 indexes, FK RESTRICT to Tenant) | table | `sanad_ledger_owner` (NOLOGIN) |
| `NumberScopeState` (+ UNIQUE `(kind,scope)`, index, FK RESTRICT to Tenant) | table | `sanad_ledger_owner` (NOLOGIN) |
| `allocate_doc_number(text,text)` | SECURITY DEFINER function | `sanad_ledger_owner` |
| `allocate_request_number(int)` | SECURITY DEFINER function | `sanad_ledger_owner` |
| `report_number_anomaly(text,text,text)` | SECURITY DEFINER function | `sanad_ledger_owner` |
| `rf2_backfill_scopes()` | SECURITY DEFINER function | `sanad_ledger_owner` |
| RLS enabled on every public table + policies `rf2_app_all` / `rf2_backup_read` / `rf2_audit_read` / `rf2_ledger_owner_read` (+ `rf2_ledger_owner_all` on DocCounter) | RLS | — |
| Grant matrix (Section 8) | ACL | — |

Provisioning guard (fail-closed): the migration REFUSES to run unless `sanad_ledger_owner`, `sanad_app`, `sanad_backup`, `sanad_auditor` exist and the migration identity holds the one-time membership; it hands the membership back as its final statement (PostgreSQL 17 requires the original grantor for the revoke — the deployment runbook closes it explicitly and the harness records the step: `MEMBERSHIP_REVOKED_BY_ADMIN`/`MEMBERSHIP_ALREADY_CLEAN` in every orchestrator log). The temporary schema-CREATE capability needed for the ownership transfer is granted and withdrawn inside the same migration.

## 2. Historical data extraction (sources actually used)

1. **Live documents** — `Order/Quotation/Invoice/Ticket` numbers matching the strict format `^(SO|QT|INV|TK)-[0-9]+$` → ledger rows with `seq = numeric − OFFSET` (`source=BACKFILL_DOCS`). SN-Q: `requestId` matching `^SN-Q-[0-9]{4}-[0-9]{6}$` → `scope=<year>`, `source=BACKFILL_DOCS`.
2. **AuditLog meta** — entity-appropriate `orderNo/quoteNo/invoiceNo/ticketNo/requestId` JSON keys → ledger rows `source=BACKFILL_AUDIT` (recovers numbers of DELETED documents whose creation was audited).
3. **DocCounter** — compared against the evidence maximum, per scope: `counter ≤ evidence` → `VERIFIED` (gaps are legal); `counter > evidence` → `UNVERIFIED` with reason `DOC_COUNTER_ABOVE_EVIDENCE` (unexplained burns vs stale-high counter are indistinguishable → fail-closed until reconciliation).

**Nothing is invented.** Non-conforming numbers (e.g. test artifacts like `QT-TEST-1`) are listed as `anomalies` in the backfill report and never produce a ledger row. If a tenant held ONLY non-conforming numbers, its scope stays state-less → the allocator refuses (`NUMBER_SCOPE_UNVERIFIED`) — an honest fail-closed, not silent adoption.

## 3. Proofs required by Section 6 — executed in this run

| Proof | Result | Evidence |
|---|---|---|
| Migration integrity on an EMPTY database | PASS — deploy on a fresh cluster: 4 migrations applied, 2 tables + 4 functions, 0 scope states (nothing to backfill) | gate phase 11 (migration validation, fresh DB); DR run's `dr-migrate.log` baseline |
| Migration integrity on a POPULATED database | PASS — deploy on the seeded database: backfill inserted ledger rows for every seeded document, all demo scopes VERIFIED | gate phase 11 (populated DB); seed logs `RF-2 number ledger backfill: {verifiedScopes: 5, unverifiedScopes: 0, anomalies: 0}` |
| NO data loss | PASS — document/row counts identical pre/post migration (the migration only ADDS objects; the backfill only INSERTs with `ON CONFLICT DO NOTHING`) | gate phase 11 checks |
| NO modification of existing document numbers | PASS — the migration contains zero UPDATE/DELETE on business tables | migration SQL audit (Section-5 only) |
| NO re-allocation of known historical numbers | PASS — backfilled scopes resume strictly above their evidence HWM (battery ORIG/GAPS/WARM phases continue at max+1) | battery session RAW-TEST-LOGS |
| Backfill idempotency (safe re-run) | PASS — `rf2_backfill_scopes()` executed twice; second call returns identical scope set/statuses; `ON CONFLICT DO NOTHING` + deterministic md5 ids guarantee no duplication/mutation | gate phase 11 (idempotency check) |
| UNVERIFIED classification honored | PASS — a scope whose counter exceeds evidence refuses allocation until privileged reconciliation | battery STATE_LOST; gate LP phase |

## 4. Deployment notes (documented, not executed against any production system)

- Role provisioning precedes the migration (Test Administration): the four roles + the one-time membership WITH ADMIN OPTION + `CREATE` on `public` for `sanad_migrator`.
- `prisma migrate deploy` runs the whole script in ONE transaction; the membership hand-back warning under PostgreSQL 17 is expected and non-fatal — the recorded admin `REVOKE` completes the separation.
- Demo/dev seeding now requires the Test Administration identity (the demo reset wipes ledger history by explicit design; the production-mode guard refuses it regardless of identity — verified in every gate).

## 5. RF-2 HARDENING additions to this migration path (20251226200000_rf2_hardening)

- §9 overflow safety: backfill parses historical numbers through `bigint` and range-checks BEFORE any `::int` cast — a conforming-shape out-of-range number (e.g. `SO-3000000000`) is REPORTED as an `OUT_OF_RANGE` anomaly and the deploy completes, where the baseline aborted the whole populated-DB deploy (reproduced on BASELINE: migration aborted, `NumberLedger` absent; RAW-TEST-LOGS/RFH-CHAR-03). The allocator fails closed with `DOC_NUMBER_OUT_OF_RANGE` (loud UNVERIFIED) instead of an int-out-of-range crash.
- §9 complete anomaly report (v2): every non-NULL document number that is not strictly conforming is reported with a reason — `MALFORMED` (right prefix, wrong body), `FOREIGN_PREFIX` (e.g. `FOO-1` — invisible on the baseline, RAW-TEST-LOGS/RFH-CHAR-04), `OUT_OF_RANGE`. Report shape is versioned (`report_version: 2`); idempotency and "never invent" unchanged.
- §8 closure gate: `NumberMigrationGate` records the temporary-membership verdict (OPEN ⇒ adoption blocked) at migration end; `rf2_close_migration_gate()` closes it only when no `sanad_migrator`/`sanad_tool` membership survives (PG17 grantor-only REVOKE failure is now a hard, observable adoption blocker instead of a runbook warning).
- §6/§7 privilege closure: app read policies/grants on the ledger tables dropped; dormant `report_number_anomaly` EXECUTE revoked; `rf2_scope_gate`/`rf2_migration_gate_status` exposed instead; `search_path = public, pg_temp` + schema-qualified references on every definer function.
