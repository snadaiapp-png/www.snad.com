# ORDER 16D-R — Residual Risk Register (final HEAD)

> F-AUDIT-07 deliverable. Mandated status vocabulary: **REMEDIATED**,
> **OPEN**, **DOCUMENTED — PENDING OWNER ACCEPTANCE**, **ACCEPTED BY OWNER**
> (only with explicit written approval evidence). Receiving a report is NOT
> acceptance; no ACCEPTED-BY-OWNER row exists in this register because no
> explicit written approval for a residual risk exists in the execution
> environment. Basis: fresh verification at the final HEAD of
> `order16d/independent-audit-remediation` (the superseded V3 register's
> statuses do not carry over — see the RTM continuity note, doc 16).

| ID | Risk | Status | Basis / exposure analysis | What would close it |
| --- | --- | --- | --- | --- |
| RT16D-1 | Forgeable `app.tenant_id` GUC → cross-tenant read/write/relations | **REMEDIATED** | Identity model replaced (credential-bound contexts); 14/14 attack probes DENIED as the real app role (BEFORE: 8 bypasses) | — (closed by the 16D-R identity-plane commit) |
| RT16D-3 | EntityVersion scoped by context-presence only | **REMEDIATED** (DB layer) | Policy is platform-'*' only now; the app-layer entity/entityId linkage remains application logic (not a tenant-boundary control) | — |
| RT16D-4 | AuditLog / Message / EmailDelivery read scope | **PARTIALLY REMEDIATED → split** | AuditLog SELECT tenant-scoped (closed). Message/EmailDelivery keep app-domain SELECT/UPDATE (no tenantId columns; INSERT..RETURNING visibility) → continues as RT16D-R-3 | see RT16D-R-3 |
| RT12D-1 | A role may ALTER its own role settings (inherent PostgreSQL capability) | **DOCUMENTED — PENDING OWNER ACCEPTANCE** | Hygiene guardrails (`statement_timeout`, `idle_in_transaction_session_timeout`) are not a security boundary; unchanged from 16D | Owner acceptance, or a session-proxy that holds role settings |
| RT16D-R-1 | Possession of another tenant's ACTIVE session token (bearer compromise) | **DOCUMENTED — PENDING OWNER ACCEPTANCE** | DB layer resolves tenant from the Session row itself; a stolen token is session-hijacking by definition — out of DB-layer scope. Mitigations at HEAD: absolute TTL + user/tenant ACTIVE checks enforced DB-side, idle window + retention purge app-side, revocation functions, token = 256-bit random | Owner acceptance; optional: DB-enforced idle expiry parameterization |
| RT16D-R-2 | Slug plane can read its own tenant's guest-commerce rows (cart/checkout surfaces) | **DOCUMENTED — PENDING OWNER ACCEPTANCE** | Within-tenant plane separation, equivalent to the 16D behavior; NOT a cross-tenant bypass (private tables stay session-plane). Guest-owned rows are keyed by cookie secrets checked app-side | Owner acceptance; optional: per-cart-key GUC binding for row-level guest ownership |
| RT16D-R-3 | Message / EmailDelivery rows readable in the app domain | **DOCUMENTED — PENDING OWNER ACCEPTANCE** | No tenantId (platform-plane visitor inbox + mail flow); INSERT..RETURNING visibility requires read-back; content is visitor-submitted messages and delivery metadata | Owner acceptance; optional: definer-based inbox accessors |
| RT16D-R-4 | Password verification runs app-side (scrypt); authenticator plane reads the hash for login | **DOCUMENTED — PENDING OWNER ACCEPTANCE** | The application identity can NEVER read hashes (EXECUTE revoked); only the authenticator plane may, during login, within the same process host as DATABASE_URL. Format-preserving (no hash migration); pgcrypto path still available if the owner mandates server-side verify | Owner acceptance; or pgcrypto/bcrypt migration (ADR-16D §Alternatives records the trade-off) |
| RT16D-R-5 | npm advisory feed volatility (advisories republished mid-remediation; `npm audit` naive fix pointers may reference unachievable versions — e.g. `@prisma/client@8.0.1` does not exist) | **DOCUMENTED — PENDING OWNER ACCEPTANCE** | Final audit = 0 findings at HEAD; overrides are pinned to first-patched versions (effect 3.22.1, mysql2 3.27.0, postcss 8.5.35 incl. the next-vendored copy). Re-runs of `npm audit` after future feed updates must be re-evaluated, not blindly forced | Routine CI dependency re-audit with human review of any new finding |
| RT16D-R-6 | Production deployment surfaces (hosting, DNS, SMTP, real catalog) | **OPEN — OUT OF SCOPE (standing constraints)** | PRODUCTION=NO-GO, PUBLIC_DEPLOYMENT=NOT_AUTHORIZED, PAYMENTS=OFF remain governing; V4.1 owner-input items (C1/C2, B1–B3) unchanged | Owner decisions + authorized deployment order (separate order) |
| F-PM-01 | CI runtime identity gap | **REMEDIATED** (16D) / **extended** (16D-R) | Restricted identities everywhere + authenticator exclusivity assertions in the closure step | — |

**Acceptance posture:** 6 REMEDIATED (incl. all audit-mandated fixes), 6
DOCUMENTED — PENDING OWNER ACCEPTANCE, 1 OPEN (out-of-scope production
surface), 0 ACCEPTED-BY-OWNER (no explicit written approval exists in this
environment — none is claimed), 0 OPEN within the remediation scope.
