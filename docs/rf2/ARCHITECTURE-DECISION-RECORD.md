# SANAD V4.1 — RF-2 ARCHITECTURE DECISION RECORD
## Permanent Number Integrity (NumberLedger) — owner-authorized architectural remediation

**Baseline (PRE_FIX_HEAD):** `52133cda161bf299208e2678e71c5004daeb9b64` (RF-1 POST_FIX, restored from the RF-1 evidence bundle and independently verified)
**Authorization:** SANAD V4.1 — RF-2 PERMANENT NUMBER INTEGRITY & ARCHITECTURAL REMEDIATION (Sections 1–14). Schema modification + one new migration ARE authorized for RF-2, in an isolated local dev/test environment only.

---

## 1. RF-2 root cause (verified on the restored baseline)

`DocCounter.current` is the ONLY allocation state, and it is **mutable, row-deletable cache** — not a record. Deletion of documents and/or counter rows destroys the only evidence that a number was ever issued. On the RF-1-fixed baseline the mechanism recovers a missing counter from the **live** document maximum, which is why the RF-1 evidence package honestly recorded (`BLOCKERS-AND-RESIDUAL-RISKS.md`, `reuse-observation.json`):

- counter lost + highest document deleted → that number is **re-issued** (nothing live collides);
- all documents + counter deleted → sequence restarts; all historical numbers re-issuable;
- full database restore to an older backup → every number issued after the backup point is re-issuable.

**There is no persistent High-Water Mark and no per-number allocation record anywhere in the baseline.**

## 2. Existing-structure assessment (Section 3 requirement — "no duplicate structure without justification")

| Existing structure | Holds numbers? | Survives document deletion? | Survives counter loss? | Verdict |
|---|---|---|---|---|
| `DocCounter` | counter value only | n/a | NO (row deletable, mutable) | runtime cache, not history |
| Live documents (`Order.orderNo`, …) | yes, per live row | NO | — | business state, not history |
| `AuditLog` meta | yes on app-path CREATE (orderNo/quoteNo/ticketNo/invoiceNo in meta) | rows survive doc deletion but are wiped by demo reset, tenant unlink (nullable FK → SET NULL on tenant delete), and no immutability guarantee; seed-created and store-checkout-path documents have no CREATE audit rows | — | **evidence source for backfill only — not a record** |

Conclusion: **no existing structure is a reliable historical allocation record.** A dedicated append-only ledger is therefore justified and is NOT a duplicate of the document tables: documents answer "what exists now", the ledger answers "what was ever allocated". The ledger additionally records every **burned** number (allocation committed, document creation failed) — a fact no existing table holds.

## 3. Allocation-path map (all five types, verified in code at PRE_FIX_HEAD)

| Type | Code path | Unique constraint | Scope |
|---|---|---|---|
| SO | `POST /api/v1/orders` (CRM) → `nextDocNumber(t,'order')`; store checkout → `lib/commerce/orders.ts` | `Order @@unique([tenantId, orderNo])` | per tenant |
| QT | `POST /api/v1/quotations` | `Quotation @@unique([tenantId, quoteNo, version])` | per tenant |
| INV | `POST /api/v1/orders/[id]/invoice`, `POST /api/v1/quotations/[id]` (convert) | `Invoice @@unique([tenantId, invoiceNo])` | per tenant |
| TK | `POST /api/v1/tickets` | `Ticket @@unique([tenantId, ticketNo])` | per tenant |
| SN-Q | public quote request → `quote-engine.nextRequestNumber` → `nextRequestSequence(year)` | `QuoteRequest.requestId @unique` (GLOBAL, init migration :998) | **global per year** |

Formats preserved exactly: `SO/QT/INV/TK-<OFFSET+seq>` with OFFSET 1040/2080/3090/5010; `SN-Q-<year>-<6-digit>`.

Deletion paths that destroy numbering evidence today: demo seed wipe (`prisma/seed.mjs`, demo-guard protected), direct Test-Administration SQL (the RF-1 battery scenarios), restore-from-backup. **No API endpoint deletes SO/QT/INV/TK documents.** Tenant deletion exists only in the demo wipe.

## 4. Decision

### D1 — NumberLedger (append-only allocation record) — ADOPTED

`NumberLedger { kind, scope, seq, number, tenantId, year?, source, allocatedAt }` with ONE database-level uniqueness constraint `UNIQUE (kind, scope, seq)`:

- doc kinds: `scope = tenantId`, `year = NULL` → per-tenant uniqueness, exactly matching the document constraints;
- SN-Q: `scope = '<year>'`, `year = <year>` → global-per-year uniqueness, exactly matching the global `requestId` constraint.

One constraint covers both families without partial indexes or NULL-scope semantics; table/column names follow the existing Prisma conventions (PascalCase model, quoted camelCase columns, TEXT cuid ids).

`NumberScopeState { kind, scope, status VERIFIED|UNVERIFIED, hwm, reason, sources, reconciledAt, reconciledBy }` with `UNIQUE (kind, scope)` — the per-scope integrity gate: allocation is REFUSED for any scope not explicitly VERIFIED.

Why both: the ledger row is the per-number record; the scope state is the fail-closed integrity verdict per (type, tenant/year). Neither alone can express "this scope's history is proven" vs "this scope's history is unknown".

### D2 — Allocation becomes one atomic database statement — ADOPTED

A `SECURITY DEFINER` PL/pgSQL function `allocate_doc_number(kind, tenantId)` / `allocate_request_number(year)` performs, **inside the single implicit transaction of one `SELECT` call** (Prisma `$queryRaw`): transaction-scoped advisory lock on the numbering scope (RF-2 HARDENING §3 — acquired FIRST, before any row lock; serializes scope lookup → historical-evidence check → virgin provisioning → ledger allocation so a concurrent first burst queues instead of racing; fixed lock order = no deadlock cycle; different scopes never contend) → scope-state gate → DocCounter row bootstrap from `GREATEST(ledger max, state hwm, live-doc max)` → atomic `UPDATE … RETURNING` increment → live-document collision pre-check (SN03) → counter-behind-evidence guard with conditional counter raise (SN01 — implemented as the `≤ GREATEST(...)` guard described in D3; the ADR originally called it a "ledger collision pre-check", which was imprecise — wording corrected here) → ledger INSERT. The counter increment and the ledger row commit **together or not at all** — crash between them is impossible; a burned number is permanently recorded and can never be re-issued.

This consciously supersedes the RF-1 rule "no `$transaction` anywhere": that rule belonged to the old mechanism. Section 5 of the RF-2 authorization explicitly requires atomic allocation+recording, and one raw statement IS one transaction — no Prisma `$transaction` wrapper is introduced. App-side error handling is bounded (exactly 3 attempts, deterministic), distinguishes SN01 (held by ledger → retry after function-side raise) from SN02 (scope UNVERIFIED → loud immediate failure, no retry) from SN03 (live-doc collision → anomaly recorded, scope flagged UNVERIFIED, loud failure). No catch-all; unknown errors propagate unhidden.

### D3 — Bootstrap / HWM reads from evidence, in order — ADOPTED

`GREATEST(NumberLedger max, NumberScopeState.hwm, live-document max)` — never `count(*)`. DocCounter remains a pure runtime cache: losing it is harmless (function rebuilds it from evidence), lowering it self-heals (SN01→raise→retry), and no application grant allows writing it directly. Historical numbers that parse beyond the `int` domain are evidence the ledger cannot represent: the scope refuses loudly (`DOC_NUMBER_OUT_OF_RANGE` → UNVERIFIED) instead of crashing the tenant with `integer out of range` (RF-2 HARDENING §9).

### D4 — Backfill uses only real evidence; unresolvable scopes are UNVERIFIED (fail-closed) — ADOPTED

Migration backfill (idempotent, `ON CONFLICT DO NOTHING`, deterministic md5 ids) inserts ledger rows from: (1) live documents (strict numeric parse, non-conforming numbers reported as anomalies, never invented), (2) AuditLog meta (document numbers recorded on app-path CREATEs — recovers some deleted-document numbers), (3) SN-Q `requestId` values. Scope states then compare `DocCounter.current` against the evidence HWM: `counter ≤ evidence` → VERIFIED (gaps/burned numbers below evidence are acceptable — gaps are legal); `counter > evidence` (unexplained burns or a stale-high counter from a partial restore — indistinguishable) → **UNVERIFIED: allocation refused until a privileged reconciliation**. A fresh scope with zero evidence of any kind is auto-provisioned VERIFIED at hwm 0 by the allocator itself; if ANY evidence (documents, ledger rows, counter row) exists without a scope state, the allocator refuses (SN02) instead of silently adopting it.

### D5 — Ledger immutability by database privilege, not application discipline — ADOPTED

(Independent-review hardening: every function created by this migration — including the three new `rf2_*` primitives — is explicitly REVOKEd from PUBLIC before the intended EXECUTE grants; the migration-gate verdict is recorded THROUGH the SECURITY DEFINER closer, which upserts `NumberMigrationGate` and is therefore correct both on fresh deploys and after a self-REVOKE that would otherwise strip the migration identity of its INSERT privilege.)

The application identity (`sanad_app`) receives **EXECUTE only** on the two allocator functions and the scoped verdict read primitive `rf2_scope_gate(kind, scope)` (RF-2 HARDENING §6: the app has **no direct SELECT at all** on `NumberLedger`/`NumberScopeState` — the baseline's `rf2_app_all USING (true)` read policy, under which an application session could read every tenant's ledger rows, is dropped), **and no INSERT/UPDATE/DELETE, no ownership, no SUPERUSER/CREATEDB/BYPASSRLS**. The dormant `report_number_anomaly` EXECUTE grant is revoked from `sanad_app` (zero in-app callers — fail-closed anomaly reporting stays an administration domain). All definer functions pin `SET search_path = public, pg_temp` and schema-qualify their static and dynamic (`public.%I`) references — the pg_temp shadowing probe that could hijack unqualified name resolution on the baseline no longer applies. The allocator functions are owned by a dedicated NOLOGIN role `sanad_ledger_owner`, created by the migration identity `sanad_migrator` under a one-time Test-Administration-granted membership; PostgreSQL 17's grantor-only revocation rule means the migration itself cannot always revoke it — so the migration **records the verdict in `NumberMigrationGate`**: OPEN = temporary membership survives = **release adoption blocked** until Test Administration revokes as grantor and closes the gate via `rf2_close_migration_gate()` (which refuses while any `sanad_migrator`/`sanad_tool` membership persists). Allocation privilege is therefore structurally distinct from migration privilege, and no application-privileged path can modify or delete ledger history. Backfill/reconciliation functions are EXECUTE-restricted (no PUBLIC grant).

### D6 — Restore/DR: fail-closed restore gate + manifest-gated reconciliation — ADOPTED (local external reference); PRODUCTION EXTERNAL INFRASTRUCTURE = DESIGN ONLY (STOP point honored)

A database-internal ledger cannot survive a rollback of the database itself. RF-2 HARDENING closes the audit's restart/restart-without-reconciliation hazard with an **automatic fail-closed restore gate**: every successful allocation raises a monotonic, HMAC-signed reference file that lives OUTSIDE the database (`SANAD_DR_REFERENCE_DIR`, integration contract in DISASTER-RECOVERY-REPORT.md §6). On every allocation the application compares the reference HWM against the DB-side scope HWM: reference ahead of the database ⇒ a rollback is detected ⇒ allocation REFUSES (`RESTORE_PENDING`) — **no manual step, no operator memory, and the refusal persists across restarts until privileged reconciliation raises the DB side**. The reconciliation tool (`scripts/db-tools/sanad-dr-reconcile.mjs`) validates the manifest schema, HMAC authenticity, dump SHA256, database identity, freshness, scope identity, scope status (an UNVERIFIED manifest scope is NEVER reconciled — audit NOTE 4), monotonicity and replay before it raises anything. The reference also keeps an append-only journal (replay protection) and a deployment identity (`SANAD_DR_DB_ID`); a foreign or corrupt reference refuses fail-closed.

Honest limit, unchanged: if the reference AND the manifest AND every in-DB witness are lost together (whole-host rollback), a rollback is undetectable in principle — no system can prove a rollback from evidence that rolled back with it. Closing that last gap requires a production external store (separate failure domain); per the authorization that remains a DESIGN recommendation (DISASTER-RECOVERY-REPORT.md §7) and is **NOT built or wired to any production infrastructure**.

### D7 — Demo seed — MINIMAL ADJUSTMENT (required by the new objects)

`seed.mjs` (demo reset, demo-guard protected) gains explicit `NumberLedger`/`NumberScopeState` wipes before the tenant wipe (ledger FK is ON DELETE RESTRICT — a tenant cannot be deleted out from under live ledger rows silently), and calls the idempotent backfill at the end so demo tenants receive VERIFIED scope states. Demo seeding now requires the Test Administration identity (it wipes ledger history — an administration operation), enforced by the harness and documented. Demo reset wiping its own tenant's ledger rows is the documented, guarded, explicit semantics of a full demo reset — never reachable in production mode (guard verified in every gate).

## 5. What the design guarantees (and what it does NOT)

Guaranteed under the ledger discipline: zero reuse of any number that has a ledger row, a scope-state HWM, or a live document; gaps legal; burned numbers never re-issued; fail-closed on any unresolvable history; atomicity under concurrency/crash; ledger immutability vs application privileges; tenant isolation (per-tenant ledger scopes; SN-Q global-per-year exactly matching its constraint).

NOT claimed: protection when ALL history sources are destroyed (full-DB rollback without a manifest, or ledger+state+documents+counter all deleted by an administrator) — the honest residual, carried in BLOCKERS-AND-RESIDUAL-RISKS.md; automatic restore detection without the manifest procedure (external store = design-only STOP point).

## 6. Invariants (enforced and tested — see NUMBER-INTEGRITY-INVARIANTS.md)

I1 ledger unique `(kind, scope, seq)` (database constraint) · I2 document-number constraints unchanged and still the persistence backstop · I3 allocation+record atomic · I4 ledger rows never deleted by document deletion, never modified by the application · I5 bootstrap from evidence, never from count · I6 SN-Q global per year · I7 fail-closed on UNVERIFIED · I8 bounded deterministic retries, loud failures, no masking · I9 formats and callers unchanged (`nextDocNumber`/`nextRequestSequence` signatures preserved) · I10 one numbering scope serializes at a time via transaction-scoped advisory lock; cross-scope fully parallel (HARDENING §3) · I11 the application identity cannot read ledger/state rows of any tenant directly; scoped metadata only via `rf2_scope_gate(kind, scope)` (HARDENING §6) · I12 a restore detected by the external reference refuses allocation automatically, on every instance, until privileged reconciliation (HARDENING §4) · I13 the migration gate must be CLOSED (temporary memberships provably revoked) before release adoption (HARDENING §8).

## 7. Trust model (NOTE 6 / A1, stated explicitly)

The approved identity model has ONE application database identity (`sanad_app`). Tenancy lives in application routes: every API path derives `tenantId` from the server-side session (`requireTenantUser`) — never from a client-supplied field. Within this model a caller holding `sanad_app` credentials can technically allocate/read for any tenant through SQL; the defense is (a) the app runtime is the only holder of those credentials, (b) routes never accept client tenant ids, (c) direct ledger reads are now impossible for `sanad_app` (HARDENING §6), and (d) allocation results are per-scope strings only. True per-tenant database identities (per-connection `SET ROLE` / per-tenant users) are an identity-model change: design and limits are presented in the hardening report; they are NOT implemented in this authorization.
