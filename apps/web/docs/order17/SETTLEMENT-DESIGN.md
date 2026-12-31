# ORDER 17 — Settlement Design for DOC_COUNTER_ABOVE_EVIDENCE (B1)

Status: IMPLEMENTED + PROVEN on an isolated local PostgreSQL 17 (see
`scripts/order17/tests/run-b8-b13.mjs`, raw evidence in the ORDER17-EVIDENCE
package). NOT applied to any cloud database. PRODUCTION = NO-GO. No permanent
settlement on Supabase before owner approval.

## 1. Problem

`rf2_backfill_scopes()` (migration 5) marks a numbering scope UNVERIFIED with
reason `DOC_COUNTER_ABOVE_EVIDENCE` when the runtime `DocCounter.current` is
greater than the provable evidence High-Water Mark (documents ∪ ledger ∪
state HWM). This is exactly the state of the owner-certified restored backup:

| kind    | rows | numbers            | seq range | counter | state      |
|---------|------|--------------------|-----------|---------|------------|
| order   | 18   | SO-1040..SO-1057   | 0..17     | 18      | UNVERIFIED |
| invoice | 8    | INV-3090..INV-3097 | 0..7      | 8       | UNVERIFIED |
| ticket  | 4    | TK-5010..TK-5013   | 0..3      | 4       | UNVERIFIED |
| quote   | 6 (5 distinct) | QT-2080..QT-2084 | 0..4 | 6 | UNVERIFIED |
| quoteRequest:2025 | 3 | SN-Q-2025-000001..000003 | 1..3 | 3 | VERIFIED |

The counter may exceed the evidence because numbers could have been consumed
outside the recovered evidence (allocations whose documents are absent from
the backup). While the scope is UNVERIFIED the allocator refuses (fail-closed)
— correct, but the platform cannot issue numbers until the state is settled by
a privileged, auditable procedure. That procedure is this design.

## 2. Policy — CONSERVATIVE UPPER BOUND (owner-approved, ORDER 17 §4)

1. **The counter is trusted as the upper bound and is NEVER lowered.** A
   number that may have been used outside the recovered evidence must never
   be re-issued.
2. **The skipped range is recorded, permanently.** The seq range
   `(evidence max, counter]` — the numbers the allocator will jump over — is
   written to the append-only `NumberLedger` with source `SETTLEMENT_BURN`.
   This is a NEW, transparent audit record of the settlement DECISION (with
   `settledBy`, `settledAtUtc`, evidence stats) — not an invented historical
   document. Effect: the allocator's evidence-maximum guard keeps the burned
   numbers un-issuable even if a counter row is later lost, lowered, or
   restored stale (proven in harness phase C/R).
3. **Every conforming document number missing from the ledger is backfilled**
   with source `SETTLEMENT_DOCS`, `ON CONFLICT DO NOTHING` — existing ledger
   rows are never modified; the ledger stays append-only.
4. **The scope flips UNVERIFIED → VERIFIED** with `reason = NULL`,
   `hwm = GREATEST(hwm_before, evidence maxima)` (never lowered), a
   `SETTLEMENT` audit block merged into `sources`, and `reconciledAt /
   reconciledBy` stamped.
5. **Documents, versions, numbers and unique constraints are NEVER touched.**
   The document fingerprint (canonical JSON of every document row, SHA-256)
   is identical before and after settlement (proven).
6. **Insufficient or inconsistent evidence → typed REFUSED verdict, zero
   mutations.** The function never guesses (proven: 4 negative cases).

### Expected numbers after settlement (computed, never hardcoded)

The allocator jumps to `GREATEST(counter + 1, evidence max + 1)`; the burned
range is `(evidence max, counter]`:

| kind    | burns (retired forever) | first allocation after settlement |
|---------|-------------------------|-----------------------------------|
| order   | 18 → **SO-1058**        | seq 19 → **SO-1059** |
| invoice | 8 → **INV-3098**        | seq 9 → **INV-3099** |
| ticket  | 4 → **TK-5014**         | seq 5 → **TK-5015** |
| quote   | 5,6 → **QT-2085, QT-2086** | seq 7 → **QT-2087** |

These match the owner-certified expectations exactly; the harness computes
them from evidence and only then cross-checks the literals (no literal ever
enters issuance logic).

## 3. Architecture (B2 — independent, auditable)

* **Migration 8** `20251231000000_order17_settlement_function` — additive:
  creates the SECURITY DEFINER function
  `settle_doc_counter_scope(p_kind, p_scope, p_settled_by)` owned by
  `sanad_ledger_owner`; no data changes; guard refuses to install before the
  seven historical migrations are complete. **Historical migrations 1–7 are
  untouched (B3).**
* **Privilege model** — Test Administration only (ADR D7 precedent, same as
  `rf2_backfill_scopes`): no EXECUTE grant to `sanad_app` /
  `sanad_authenticator`; PUBLIC revoked. The application can neither reach
  nor clear the settlement (proven in the closure verification).
* **Tool** `scripts/order17/settle.mjs` — standalone CLI: dry-run mode wraps
  the real call in a transaction that always ROLLBACKs (zero effects);
  `--apply` commits one transaction; `--report` is read-only. Connection
  string comes from the environment only, is never printed or stored
  (ORDER 17 §3 token protocol); remote targets require
  `SANAD_SETTLE_ALLOW_REMOTE=1` so a production settle is always deliberate.
* **Atomicity** — the caller wraps the single-statement call in its own
  transaction; any error rolls back everything (proven by the
  atomic-abort phase).

## 4. Refusal matrix (B6/B7 — fail-closed)

| verdict | condition | mutations |
|---|---|---|
| REFUSED_STATE_ABSENT | no scope state row | none |
| ALREADY_CONSISTENT | scope already VERIFIED (idempotent re-run, B9) | none |
| REFUSED_STATE_NOT_SETTLEABLE | UNVERIFIED for any other reason (e.g. LIVE_DOCUMENT_HOLDS_ALLOCATED_NUMBER) | none |
| REFUSED_INVALID_FORMAT | unparseable document-like numbers exist (negative fixture; kept out of the certified state per ORDER 17 §1) | none |
| REFUSED_EVIDENCE_GAP | missing seq below docmax (incomplete backup) | none |
| REFUSED_INVALID_REVISION_CHAIN | duplicate quotation numbers not forming a valid V1=ORIGINAL(rootId NULL) → Vn(rootId=V1.id) chain, versions 1..N | none |
| REFUSED_DUPLICATE_NUMBER | duplicate numbers on kinds with no revision model | none |
| REFUSED_UNTRUSTED_LEDGER | ledger row whose number disagrees with its seq | none |
| REFUSED_HWM_UNPROVABLE | state HWM exceeds all ledger/document evidence | none |
| REFUSED_COUNTER_ABSENT | no runtime counter row | none |
| REFUSED_STATE_STALE | counter no longer above the evidence maximum | none |
| REFUSED_SEQ_BELOW_OFFSET / REFUSED_SEQ_OUT_OF_RANGE | parsed seq < 0 or > int range | none |

`quoteRequest` scopes are settleable by the same function (1-based SN-Q
seq semantics); the certified 2025 scope is already consistent and is proven
untouched (`ALREADY_CONSISTENT`).

## 5. What was proven (B8–B12) — run-b8-b13.mjs, isolated local PG 17

* **M** — 8 migrations on a NEW clean DB with all roles pre-provisioned;
  privilege closure; NumberMigrationGate CLOSED. Separately: transition proof
  from the 2 original migrations to all 8 — no `migrate resolve`, no
  historical-migration edits (`run-transition-proof.mjs`).
* **F** — corrected certified fixture built through the REAL backfill;
  §1 table asserted cell-by-cell (rows/min/max/distinct/counter/invalid=0/
  gaps=0, QT-2084 V1/V2 chain, quoteRequest VERIFIED hwm=3).
* **D** — dry-run settlement: real function, rolled back atomically, zero
  persistent effects.
* **S** — settlement applied ×4: VERIFIED, HWMs preserved, counters untouched,
  burns recorded (order [18], invoice [8], ticket [4], quote [5,6]),
  document fingerprint identical before/after (B5).
* **A** — first allocations as the real application identity:
  SO-1059 / INV-3099 / QT-2087 / TK-5015 (computed from evidence, then
  cross-checked) + SN-Q-2025-000004 continuity on the already-VERIFIED scope.
* **I** — idempotent re-run (B9): ALREADY_CONSISTENT ×4, ledger and state
  fingerprints unchanged.
* **V** — versioning after settlement (B10): V3 of QT-2084 via the engine
  rules (version 3, rootId → V1 root) — same number, chain intact, no new
  number consumed; next quote allocation continues at QT-2088.
* **C** — concurrency (B11): 16 parallel allocators — all distinct numbers,
  distinct seqs, ledger grew by exactly N, HWM advanced; counter-loss
  self-heal (-1 path) never re-issues a live number.
* **R** — disaster recovery (B12): rebuild to the restored-backup state →
  allocation refused fail-closed BEFORE settlement → atomic-abort proof
  (settlement + deliberate constraint break rolled back, zero residue) →
  real settlement → same burned range → same first allocations
  (numbering continuity, determinism of the conservative settlement). The
  original DR mechanism (external-reference restore gate, HMAC-signed HWM
  file outside the DB) is untouched by this design and remains the
  pre-allocation gate at the application layer (B12 preservation).
* **L** — out-of-band restore artifact holding the next number → allocator
  self-heals above it without collision; settlement refuses to clear a
  LIVE_DOCUMENT_HOLDS_ALLOCATED_NUMBER state (B6).
* **N** — negative tests on a SEPARATE tenant (never mixed with the certified
  state): unparseable legacy (`SO-OLD-77`) → REFUSED_INVALID_FORMAT; gap →
  REFUSED_EVIDENCE_GAP; broken revision chain →
  REFUSED_INVALID_REVISION_CHAIN; corrupt planted ledger row →
  REFUSED_UNTRUSTED_LEDGER; all states remain UNVERIFIED with zero
  mutations; application allocation stays refused.
* **X** — cross-tenant isolation (no numbering data moves between tenants) +
  unique constraints still enforced (23505 on orderNo, ledger
  (kind,scope,seq), quotation (tenant,quoteNo,version)).

## 6. Explicit non-goals / guardrails

* The settlement is NOT applied to Supabase. Applying it to the cloud
  database requires owner approval and is a deliberate
  `SANAD_SETTLE_ALLOW_REMOTE=1` Test-Administration operation.
* No historical migration was edited; no `migrate resolve` was used anywhere.
* No secrets, tokens, or connection strings are stored in any project file,
  evidence package, or /tmp copy (ORDER 17 §3).
* Nothing here constitutes a production deployment: PRODUCTION = NO-GO,
  PAYMENTS = OFF, PUBLIC DEPLOYMENT = HOLD, COMMERCIAL LAUNCH = HOLD.
