# SANAD V4.1 — RF-2 NUMBER INTEGRITY INVARIANTS

**POST_FIX_HEAD:** recorded in `POST_FIX_HEAD` (this package) · **PRE_FIX_HEAD:** `52133cda161bf299208e2678e71c5004daeb9b64`

Every invariant below is enforced by a database mechanism (not application discipline) and exercised by RAW-TEST-LOGS. "Enforcer" = the thing that makes a violation impossible; "Evidence" = where the proof lives.

## I1 — A number can be allocated at most once per scope (database authority)

- Enforcer: `NumberLedger` UNIQUE `(kind, scope, seq)` — one row per allocated number; the allocator inserts the row **in the same transaction** as the counter increment. Scope = `tenantId` for SO/QT/INV/TK (matches `@@unique([tenantId, …])`); scope = `'<year>'` for SN-Q (matches the GLOBAL `requestId` unique index).
- Evidence: CONC 20/50/100 (300 parallel cold allocations, zero duplicates in responses AND in ledger); CONCWARM (five types × 20 parallel); MULTITENANT (per-tenant ledger scopes; identical numbers across tenants are the documented tenant-scoped scheme — within-tenant uniqueness asserted).
- Backstop: the existing document UNIQUE constraints still refuse a duplicate persisted document even if every application layer were bypassed.

## I2 — Allocation and record are atomic (crash-safe)

- Enforcer: one `SELECT * FROM allocate_*()` call = one implicit PostgreSQL transaction: counter increment + ledger INSERT + HWM advance commit **together or not at all**. No Prisma `$transaction` wrapper is involved.
- Evidence: CRASH phase (SIGKILL mid-burst → restart → every persisted document covered by the ledger, zero duplicates, zero reuse, allocation continues above every issued number); ROLLBACK phase (pre-allocation failure burns nothing; post-allocation failure burns the number permanently — recorded, never re-issued).

## I3 — Deleted documents never erase the evidence a number was used

- Enforcer: the ledger row has no FK to the document — deleting the document leaves the row; no code path (application or migration) deletes ledger rows on document deletion; the `NumberLedger.tenantId` FK is ON DELETE RESTRICT so a tenant cannot be deleted out from under live history silently.
- Evidence: DELHIGH / DELHIGH_COLD (highest document deleted with counter intact / counter deleted — allocation strictly above the deleted maximum, zero reuse across full issuance history); GAPS / GAPS_COLD (mid-range deletions); LEDGER_ONLY (ALL documents + counter deleted — ledger alone continues the sequence).

## I4 — The application cannot modify or delete the record

- Enforcer: `sanad_app` holds SELECT-only on `NumberLedger`/`NumberScopeState` (grants + RLS policies), no INSERT/UPDATE/DELETE anywhere, `DocCounter` writes revoked (pure runtime cache managed by the allocator), no SUPERUSER/CREATEDB/BYPASSRLS/ownership. The only ledger write path reachable by the application is the SECURITY DEFINER allocator (INSERT-only semantics; no UPDATE/DELETE statement exists in it). `report_number_anomaly` is EXECUTE-granted but can only move a scope toward fail-closed (UNVERIFIED), never back.
- Evidence: least-privilege phase of the gate (app UPDATE/DELETE ledger/state/counter → permission denied ×4; anomaly reporter works, fail-closed direction verified); migration re-applies cleanly from a bare provisioned cluster.
- Note: PostgreSQL 17 revokes role memberships only by the original grantor — the one-time `sanad_migrator`→`sanad_ledger_owner` membership is therefore closed by an explicit, recorded Test-Administration `REVOKE` immediately after deploy (runbook; executed and logged in every harness run).

## I5 — Recovery comes from evidence, never from counts

- Enforcer: allocator bootstrap uses `GREATEST(ledger max, NumberScopeState.hwm, live-document max)` with strict numeric parsing (`^<PREFIX>-([0-9]+)$` — non-conforming numbers never drive the sequence). `count(*)` appears nowhere in the allocation path.
- Evidence: ORIG re-test (RF-1 dataset: max_before=1055 count_before=15 deleted=5 count_after=10 max_after=1055 → exact SO-1056/SO-1057 continuation); STALE (counter forced 5 below evidence → SN01 → atomic raise → first genuinely free number, zero 500s); WARM (contiguous +1 continuation, HWM advances with every allocation).

## I6 — SN-Q remains global-per-year and annual

- Enforcer: `allocate_request_number(year)` scopes the ledger by `'<year>'` and the runtime cache row by `quoteRequest:<year>` on the anchor tenant; global uniqueness matches the `requestId` unique index.
- Evidence: ANNUAL (isolated faked clock, host untouched: virgin year → 000001; 30 parallel at a frozen boundary → contiguous 000001..000030; return-to-present control proves 2026 independence); SNQREISSUE (highest SN-Q + annual counter deleted → ledger prevents re-issue).

## I7 — Unknown history fails closed

- Enforcer: `NumberScopeState.status` — allocation REFUSES (`NUMBER_SCOPE_UNVERIFIED`) unless the scope is explicitly VERIFIED. UNVERIFIED is produced by: backfill finding `DocCounter.current` above provable evidence; the allocator finding out-of-band evidence without a scope state; the live-document collision guard (SN03); post-restore manifest reconciliation (DR).
- Evidence: STATE_LOST (state+ledger+counter deleted, documents remain → allocation refused loudly, no number issued, ledger/counter unmoved); STATE_LOST_EMPTY (ALL sources destroyed → fresh restart is possible and the re-issue of the historical range is OBSERVED and recorded as DISCLOSED_RESIDUAL — never claimed away); smoke anomaly-reporter flip.

## I8 — Bounded deterministic retries; loud failures; no masking

- Enforcer: exactly 3 attempts; allocator signals `-1` (held → retry after in-call atomic raise) / `-2` (integrity anomaly → typed `NumberScopeUnverifiedError`) / RAISE (fail-closed gate, raised strictly before any write). No catch-all; unknown errors propagate. The app-side format is cross-checked against the allocator's number (`DOC_ALLOCATOR_FORMAT_MISMATCH`).
- Evidence: STALE (heals within the budget); STATE_LOST (loud 500 on a deliberately sabotaged scope — the only numbering-related 500s in the entire battery, all in non-healthy deliberately-sabotaged states, per the acceptance criterion's "healthy operation" scope).

## I9 — Formats, callers, and constraints unchanged

- Enforcer: `nextDocNumber`/`nextRequestSequence` signatures unchanged; all five creation paths untouched; document tables and their UNIQUE constraints untouched; historical migrations untouched.
- Evidence: gate typecheck/lint/build/unit 91/91/API 48/48/E2E 64/64 with zero test-count change; FRESH exact offsets (SO-1041/QT-2081/INV-3091/TK-5011); SN-Q format assertion.

## Residual (disclosed, not guaranteed)

No mechanism inside one database can protect against a full-DB rollback that also erases the ledger. With the backup-manifest discipline (DISASTER-RECOVERY-REPORT.md) the restored state is forced fail-closed and reconciled to the manifest HWM — zero reuse under the procedure. When **all** history sources are lost (no manifest + all evidence deleted), no guarantee exists; STATE_LOST_EMPTY records exactly what happens, honestly.

## I10 — §3 Scope-level serialization (RF-2 HARDENING)

- Enforcer: every allocator takes `pg_advisory_xact_lock(hashtextextended('rf2:alloc:'|kind|':'|scope))` BEFORE the state lookup — scope lookup, historical-evidence check, virgin provisioning and ledger allocation can no longer interleave inside one scope; the lock is acquired first (fixed ordering, no deadlock cycle) and released at commit; different scopes never contend.
- Evidence: the baseline reproduced 6–22 transient `NUMBER_SCOPE_UNVERIFIED` refusals in 40-way virgin-tenant races (RAW-TEST-LOGS/RFH-CHAR-01); at the hardened head the same 40-way and HTTP 20/50/100 multi-instance cold bursts produce zero refusals (RAW-TEST-LOGS/RFH-CONC-*, RFH-COLD-*).

## I11 — §6 Tenant isolation of ledger reads (RF-2 HARDENING)

- Enforcer: `sanad_app` has NO direct privilege on `NumberLedger`/`NumberScopeState` (baseline `rf2_app_all USING(true)` read policy dropped + grants revoked). Scoped verdict metadata is available only through `rf2_scope_gate(kind, scope)` — the caller supplies its own session-derived scope; SN-Q year scopes return their own verdict without exposing any tenant data.
- Evidence: baseline `sanad_app` read 30 foreign ledger rows + 5 scope states (RAW-TEST-LOGS/RFH-CHAR-05); hardened head: permission denied (RAW-TEST-LOGS/RFH-SECDEF-*).

## I12 — §4 Automatic fail-closed restore gate (RF-2 HARDENING)

- Enforcer: monotonic HMAC-signed reference outside the DB consulted on every allocation; ref.hwm > db.hwm ⇒ RESTORE_PENDING refusal — automatic, mandatory, restart-persistent, on every instance; lifted only by privileged reconciliation (validated manifest; reference raised with the DB).
- Evidence: baseline restore + restart re-issued SO-1044 without any operator step (RFH-CHAR-09) and a stale manifest reconciled to re-issue SO-1045 (RFH-CHAR-10); hardened head refuses automatically and resumes strictly above the newest manifest HWM after `mark`+`apply` (RAW-TEST-LOGS/RFH-DR-*) with missing/stale/tampered/foreign/UNVERIFIED/replayed manifests all refused (RFH-MANIFEST-*).

## I13 — §8 Migration privilege closure gate (RF-2 HARDENING)

- Enforcer: the migration attempts the one-time membership self-REVOKE, re-checks, and records the verdict in `NumberMigrationGate`: OPEN ⇒ release adoption BLOCKED; `rf2_close_migration_gate()` (Test Administration path) refuses to close while `sanad_migrator`/`sanad_tool` memberships persist.
- Evidence: PG17 grantor-only REVOKE failure observed on the baseline (self-revoke is a no-op warning; RAW-TEST-LOGS/RFH-CHAR-12); hardened head: deploy with lingering membership leaves the gate OPEN and the adoption check fails; the grantor REVOKE + `rf2_close_migration_gate()` closes it (RAW-TEST-LOGS/RFH-MIG-*).

## Residual (disclosed, not guaranteed)

No mechanism inside one database can protect against a full-DB rollback that also erases the ledger. With the automatic restore gate (external reference) + signed-manifest reconciliation (DISASTER-RECOVERY-REPORT.md §6) a rollback is detected automatically and the restored state is forced fail-closed until reconciliation — zero reuse under the procedure. When **all** history sources are lost together (reference + manifests + all in-DB evidence), no guarantee exists; STATE_LOST_EMPTY records exactly what happens, honestly.
