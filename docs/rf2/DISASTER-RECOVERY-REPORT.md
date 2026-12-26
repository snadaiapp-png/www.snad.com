# SANAD V4.1 — RF-2 DISASTER RECOVERY REPORT (Backup / Restore / Number Integrity)

**Executed evidence:** `RAW-TEST-LOGS/RF2-DR-…` (full cycle, verdict PASS; all intermediate attempts preserved in their own run folders); RF-2 HARDENING adds the automatic fail-closed restore gate (`RAW-TEST-LOGS/RFH-DR-…`).
**Design authorization boundary:** the in-DB ledger + manifest procedure + the LOCAL isolated external reference (§6) are BUILT and TESTED. A durable production external store (separate failure domain) remains DESIGN ONLY in §7 and is NOT built or connected to any production infrastructure, per the authorization's stop point.

## 1. The threat

Restoring an older backup rolls back the ledger with the database — no in-DB mechanism can know numbers issued after the backup point were used. Without protection the system resumes at the restored HWM and re-issues every number in the erased window. The RF-2 audit reproduced this end-to-end: restoring the old dump and restarting the application WITHOUT any reconciliation re-issued SO-1044 (hazard), and reconciling against a STALE manifest re-issued SO-1045.

## 2. The procedure (built + tested)

1. **Every backup writes a signed sidecar manifest** (`scripts/db-tools/sanad-dr-snapshot.mjs`): dump file + SHA256 + per-scope `{kind, scope, status, hwm, ledgerMax}` + deployment identity (`dbId`) + creation time — HMAC-signed with the reference-directory key (manifest v2). The manifest travels WITH the backup — no new service, no production wiring.
2. **Automatic fail-closed restore gate (RF-2 HARDENING §4)**: every successful allocation raises a monotonic HMAC-signed reference OUTSIDE the database. On EVERY allocation (every instance, every restart) the application compares the reference HWM with the DB-side scope HWM (via `rf2_scope_gate`). Reference ahead of the database ⇒ rollback detected ⇒ allocation REFUSED (`RESTORE_PENDING`) — **no manual command, no operator memory**; the refusal persists across restarts until privileged reconciliation.
3. **Privileged reconciliation** (`scripts/db-tools/sanad-dr-reconcile.mjs`, Test Administration only). The `apply` step raises the DB HWM to `GREATEST(db, manifest)` for EVERY manifest scope regardless of the row's current status — so `apply` works with or without a preceding `mark` (independent-review RTX-1); the UNVERIFIED→VERIFIED flip additionally requires the manifest to record VERIFIED, so an UNVERIFIED scope is never laundered by a raise (NOTE 4). The same manifest id can never be applied twice (replay journal): a NEW snapshot is required after new allocations — validates the manifest (schema → HMAC authenticity → dump SHA256 → database identity → freshness → scope identity → scope status → monotonicity → replay journal) BEFORE touching anything; then `mark` sets the affected scopes UNVERIFIED and `apply` raises each scope to `GREATEST(db hwm, manifest hwm)` with `reconciledAt/reconciledBy` recorded, and raises the external reference to the reconciled HWM. Allocation resumes **strictly above the manifest HWM**.
4. The allocator's guard treats the persistent `NumberScopeState.hwm` as first-class evidence (`GREATEST(ledger, state HWM, live docs)`), so a restored counter row consistent with a rolled-back ledger still cannot hand out a number below the reconciled HWM.

## 3. What was demonstrated (measured, not assumed)

RF-2 baseline cycle (evidence preserved):

| Step | Observation |
|---|---|
| Backup (dump by Test Administration; dump-write refusal proof for the read-only `sanad_backup` recorded) | dump 239–913 KB `-Fc`, manifest JSON written |
| 3 baseline allocations (SO-1041..1043, ledger hwm 3) → manifest 1 | manifest records `order hwm=3` for the DR tenant |
| 5 post-backup allocations (SO-1044..1048, hwm 8) → manifest 2 | newest manifest records `order hwm=8` |
| Restore of the OLD dump (full DB rollback; `pg_restore` exit 0) | restored ledger max=3, DR-tenant documents=3 — the DB cannot self-detect the rollback |
| Gate: `--mark` against the NEWEST manifest | order scope `UNVERIFIED` (manifest 8 > restored evidence 3) |
| Allocation attempt on the restored DB | **REFUSED** (`GATED_ALLOCATION=REFUSED`) — zero reuse on the protected path |
| `--apply` (reconcile to manifest HWM 8) | `VERIFIED, hwm=8, reconciledBy=test-administration` |
| Resume allocations | **SO-1049 (seq 9), SO-1050 (seq 10)** — exactly `manifest_hwm+1`; the erased window SO-1044..1048 is NEVER re-issued |
| Hazard control: the SAME restore into a discarded scratch DB **without** the gate | SO-1044 **IS re-issued** (`hazard_reuse=YES`) — proving the gate is necessary, not decorative |

RF-2 HARDENING additions: the same restore now refuses allocation AUTOMATICALLY (restore gate, no operator step), the refusal survives restarts, and reconciliation requires a fully validated manifest (missing / stale / tampered / foreign / UNVERIFIED-status / replayed manifests all refuse — see the hardening evidence `RAW-TEST-LOGS/RFH-DR-*`).

## 4. Honest limits (no absolute guarantee is claimed)

- The reconciliation is only as good as the **newest manifest**. Numbers issued after the newest manifest and before the incident fall into an **unprovable window**: the manifest cannot prove them, the restored DB cannot know them. The safe behavior for that window is the fail-closed refusal (scope stays UNVERIFIED until an operator either supplies a newer manifest or explicitly accepts the window — both are administration decisions, recorded on the scope row).
- The external reference detects a rollback only while it exists OUTSIDE the restored database. If the reference AND the manifest AND every in-DB witness are lost together (whole-host rollback), detection is impossible in principle — no system can prove a rollback from evidence that rolled back with it. The battery's `STATE_LOST_EMPTY` phase observes and records exactly this (`DISCLOSED_RESIDUAL_ALL_SOURCES_LOST`).
- The reference HMAC key lives in the reference directory (0600). An attacker who can rewrite BOTH the reference and the key defeats the local gate — that threat model (attacker with host filesystem + key access) requires the production external store of §7, not a local file.

## 5. Operational runbook (what an operator actually does)

1. Backups: existing backup schedule + `scripts/db-tools/sanad-dr-snapshot.mjs` writing the signed manifest beside every dump; keep the manifest chain.
2. Restore: restore the dump (Test Administration). **Nothing else is required for protection**: the running application refuses to allocate affected scopes automatically (restore gate). Expected and correct.
3. Reconcile: `node scripts/db-tools/sanad-dr-reconcile.mjs mark <newest-manifest>` then `apply <newest-manifest>` (Test Administration `DATABASE_URL`; the tool validates everything first and prints a JSON verdict; exit 2 = refused).
4. Verify with the printed per-scope state; the reference is raised automatically by `apply`; resume.
5. Never hand-edit `NumberScopeState`/`NumberLedger` rows outside the recorded tool; every write carries `reconciledAt/reconciledBy`.

## 6. BUILT — the local isolated external reference (integration contract)

The RF-2 HARDENING authorization allows designing and testing the rollback-detection reference LOCALLY, outside the restored database, without any production infrastructure. Contract:

- `SANAD_DR_REFERENCE_DIR` (default `<app>/.sanad-dr`) — MUST live outside the database and outside anything captured by the DB backup; restoring the database must never restore this directory.
- `reference.json` — HMAC-SHA256-signed envelope `{payload, hmac}`; payload = `{version, dbId, updatedUtc, scopes:{"kind|scope":{hwm,number,ts}}}`. Monotonic: `hwm` only ever rises (GREATEST). Written on every successful allocation (atomic tmp+rename); an append-only `reconcile-journal.log` provides replay protection for applied manifests.
- `reference.key` — 32-byte HMAC key, 0600, in the reference directory (separate from the data; SHA256 alone is NOT treated as authenticity).
- `SANAD_DR_DB_ID` — deployment identity; a reference from another deployment refuses (`RESTORE_GATE_REFERENCE_FOREIGN`).
- Verdicts: absent reference = fresh deployment (gate inactive until the first allocation creates it); corrupt/unsigned = refuse; foreign = refuse; `ref.hwm > db.hwm` = refuse `RESTORE_PENDING…`; otherwise allow.
- The reference is an advisory floor: the DB-side ledger/HWM stays authoritative; a lost reference write never fails an allocation (logged), and the reconciliation tool re-raises the reference from validated manifests.

## 7. DESIGN ONLY — production external durable HWM store (STOP point honored, NOT built)

A durable store in a SEPARATE failure domain that records every committed HWM (or an epoch tag) would shrink the unprovable window to (replication lag ≈ 0) and would also protect against the local-reference threat model. Minimal sketch: an append-only object in an owner-operated store (or a second database instance on different hardware) updated in the same request path as the ledger commit (fire-and-forget append + periodic fsync), read by the restore gate and the reconciliation tool; integrity via hash chaining; retention forever; explicit fail-closed-or-degraded policy when the store is unreachable. It requires production infrastructure decisions (where it lives, who can write it, retention, network failure handling). Per the authorization this is documented and NOT implemented, NOT wired to any production system, and no guarantee of "zero reuse under any circumstance" is claimed.
