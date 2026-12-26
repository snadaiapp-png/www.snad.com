# SANAD V4.1 — RF-2 DISASTER RECOVERY REPORT (Backup / Restore / Number Integrity)

**Executed evidence:** `RAW-TEST-LOGS/RF2-DR-…` (full cycle, verdict PASS; all intermediate attempts preserved in their own run folders)
**Design authorization boundary:** the in-DB ledger + file-sidecar manifest procedure below is what was BUILT and TESTED. A durable external HWM store is presented as DESIGN ONLY in §6 and was NOT built or connected to production, per the authorization's stop point.

## 1. The threat

Restoring an older backup rolls back the ledger with the database — no in-DB mechanism can know numbers issued after the backup point were used. Without protection the system resumes at the restored HWM and re-issues every number in the erased window.

## 2. The procedure (built + tested)

1. **Every backup writes a sidecar manifest** (`rf2-dr-snapshot.sh`): dump file + SHA256 + per-scope `{kind, scope, status, hwm, ledger_max}`. The manifest is ordinary operational metadata that travels WITH the backup — no new service, no production wiring.
2. **After ANY restore, before resuming allocation**, the operator runs the reconciliation tool (`rf2-dr-reconcile.sh --mark <newest-manifest>`): every scope whose manifest HWM exceeds what the restored database can prove is set `UNVERIFIED` → the allocator refuses (`NUMBER_SCOPE_UNVERIFIED`) → **fail-closed**.
3. **Reconciliation** (`--apply`, Test Administration only): each scope is set `VERIFIED` at `GREATEST(db hwm, manifest hwm)` with `reconciledAt/reconciledBy` recorded on the row (auditable). Allocation then resumes **strictly above the manifest HWM**.
4. The allocator's guard treats the persistent `NumberScopeState.hwm` as first-class evidence (`GREATEST(ledger, state HWM, live docs)`), so a restored counter row that is consistent with a rolled-back ledger still cannot hand out a number below the reconciled HWM.

## 3. What was demonstrated (measured, not assumed)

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

## 4. Honest limits (no absolute guarantee is claimed)

- The reconciliation is only as good as the **newest manifest**. Numbers issued after the newest manifest and before the incident fall into an **unprovable window**: the manifest cannot prove them, the restored DB cannot know them. The safe behavior for that window is the fail-closed refusal (scope stays UNVERIFIED until an operator either supplies a newer manifest or explicitly accepts the window — both are administration decisions, recorded on the scope row).
- If ALL history sources are lost (no manifests AND no ledger AND no documents), no mechanism — in-DB or file-based — can prevent re-issue. The battery's `STATE_LOST_EMPTY` phase observes and records exactly this (`DISCLOSED_RESIDUAL_ALL_SOURCES_LOST`), and the DR hazard demonstration shows the unguarded restore re-issuing.

## 5. Operational runbook (what an operator actually does)

1. Backups: existing backup schedule + `rf2-dr-snapshot.sh` (or equivalent) writing the manifest beside every dump; keep the manifest chain.
2. Restore: restore the dump (Test Administration), then IMMEDIATELY `rf2-dr-reconcile.sh --mark <newest-manifest>`.
3. Allocation is now refused on affected scopes — expected and correct.
4. Reconcile: `rf2-dr-reconcile.sh --apply <newest-manifest>`; verify with the printed per-scope state; resume.
5. Never hand-edit `NumberScopeState`/`NumberLedger` rows outside the recorded tool; every write carries `reconciledAt/reconciledBy`.

## 6. DESIGN ONLY — external durable HWM store (STOP point honored, NOT built)

A durable store that records every committed HWM (or an epoch tag) OUTSIDE the database would turn "newest manifest" into "newest committed value" and shrink the unprovable window to (replication lag ≈ 0). Minimal sketch: a single append-only file or object-store object updated in the same request path as the ledger commit (fire-and-forget append + periodic fsync), read by the reconciliation tool; integrity via hash chaining; retention forever. It requires production infrastructure decisions (where it lives, who can write it, retention, failure handling when the store is unreachable — fail-closed or degraded). Per the authorization this is documented and NOT implemented, NOT wired to any production system, and no guarantee of "zero reuse under any circumstance" is claimed.
