-- SNAD — RF-2 PERMANENT NUMBER INTEGRITY (owner-authorized architectural remediation)
--
-- Scope of this migration (the only schema/migration change authorized for RF-2):
--   1. "NumberLedger"      — append-only record of every allocated number
--                            UNIQUE (kind, scope, seq) is the DB-level authority;
--                            doc kinds scope=tenantId; SN-Q scope='<year>' (global).
--   2. "NumberScopeState"  — per-scope integrity verdict + persistent High-Water Mark;
--                            UNVERIFIED scopes refuse allocation (fail-closed).
--   3. SECURITY DEFINER allocator functions (owned by sanad_ledger_owner, NOLOGIN):
--                            allocate_doc_number / allocate_request_number /
--                            report_number_anomaly / rf2_backfill_scopes.
--   4. Privilege separation (Section 8): RLS policies + grants — application
--                            runtime gets SELECT-only on the ledger tables and
--                            EXECUTE-only on the allocators; no PUBLIC grants;
--                            migration identity loses its one-time membership
--                            at the end (self-cleaning separation).
--   5. Backfill from REAL evidence only (live documents, AuditLog meta, SN-Q
--                            requestId). Numbers are never invented; scopes whose
--                            history cannot be proven become UNVERIFIED.
--
-- Nothing else changes: document tables, their UNIQUE constraints, DocCounter
-- (now a pure runtime cache), formats, and the historical migrations are untouched.

-- ---------------------------------------------------------------------------
-- 0) Provisioning guard (fail-closed): roles are administration concerns, but
--    this migration refuses to run half-provisioned.
-- ---------------------------------------------------------------------------
DO $guard$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sanad_ledger_owner') THEN
    RAISE EXCEPTION 'RF2_PROVISIONING_REQUIRED: role sanad_ledger_owner (NOLOGIN) must be created by Test Administration before this migration (see docs/rf2/ARCHITECTURE-DECISION-RECORD.md D5)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sanad_app') THEN
    RAISE EXCEPTION 'RF2_PROVISIONING_REQUIRED: role sanad_app missing';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sanad_backup') THEN
    RAISE EXCEPTION 'RF2_PROVISIONING_REQUIRED: role sanad_backup missing';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sanad_auditor') THEN
    RAISE EXCEPTION 'RF2_PROVISIONING_REQUIRED: role sanad_auditor missing';
  END IF;
  IF NOT pg_has_role('sanad_ledger_owner', 'member') THEN
    RAISE EXCEPTION 'RF2_PROVISIONING_REQUIRED: the migration identity must hold a one-time membership in sanad_ledger_owner (GRANT sanad_ledger_owner TO <migration-role> WITH ADMIN OPTION) — the membership is revoked by this migration''s final statement';
  END IF;
END
$guard$;

-- temporary capability for the function ownership transfer below (withdrawn
-- immediately after the transfer — self-cleaning, same pattern as the membership)
GRANT CREATE ON SCHEMA public TO sanad_ledger_owner;

-- ---------------------------------------------------------------------------
-- 1) Tables
-- ---------------------------------------------------------------------------
CREATE TABLE "NumberLedger" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "number" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "year" INTEGER,
    "source" TEXT NOT NULL DEFAULT 'APP',
    "allocatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "NumberLedger_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "NumberLedger_kind_scope_seq_key" ON "NumberLedger"("kind", "scope", "seq");
CREATE INDEX "NumberLedger_tenantId_kind_idx" ON "NumberLedger"("tenantId", "kind");
CREATE INDEX "NumberLedger_kind_scope_idx" ON "NumberLedger"("kind", "scope");
ALTER TABLE "NumberLedger" ADD CONSTRAINT "NumberLedger_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "NumberScopeState" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'UNVERIFIED',
    "hwm" INTEGER NOT NULL DEFAULT 0,
    "reason" TEXT,
    "sources" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reconciledAt" TIMESTAMP(3),
    "reconciledBy" TEXT,
    CONSTRAINT "NumberScopeState_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "NumberScopeState_kind_scope_key" ON "NumberScopeState"("kind", "scope");
CREATE INDEX "NumberScopeState_tenantId_idx" ON "NumberScopeState"("tenantId");
ALTER TABLE "NumberScopeState" ADD CONSTRAINT "NumberScopeState_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- 2) Functions — SECURITY DEFINER, owned by sanad_ledger_owner (NOLOGIN).
--    Created by the migration identity, then ownership is transferred — this
--    avoids granting schema-CREATE to the ledger-owner service role.
--    Signal protocol (no exceptions on retryable/integrity paths, so no state
--    change is ever rolled back by the signal itself):
--      seq = -1  → number held by ledger (counter raised atomically inside the
--                  same call — caller retries within its bounded budget)
--      seq = -2  → live document holds the allocated number (integrity anomaly;
--                  scope marked UNVERIFIED — caller fails loudly)
--      RAISE     → NUMBER_SCOPE_UNVERIFIED / INVALID_* / NUMBER_NO_TENANT —
--                  loud failures raised BEFORE any write (nothing to roll back)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION allocate_doc_number(p_kind text, p_tenant_id text)
RETURNS TABLE (out_seq int, out_number text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  v_pref text; v_off int; v_tbl text; v_col text;
  v_state_status text; v_state_hwm int;
  v_ledgermax int; v_docmax_full bigint; v_docmax int;
  v_cur int; v_number text; v_taken boolean;
BEGIN
  IF p_kind NOT IN ('order','quote','invoice','ticket') THEN
    RAISE EXCEPTION 'INVALID_KIND: %', p_kind;
  END IF;
  IF p_tenant_id IS NULL OR btrim(p_tenant_id) = '' THEN
    RAISE EXCEPTION 'INVALID_TENANT';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "Tenant" WHERE id = p_tenant_id) THEN
    RAISE EXCEPTION 'INVALID_TENANT';
  END IF;

  v_pref := CASE p_kind WHEN 'order' THEN 'SO' WHEN 'quote' THEN 'QT'
                        WHEN 'invoice' THEN 'INV' ELSE 'TK' END;
  v_off  := CASE p_kind WHEN 'order' THEN 1040 WHEN 'quote' THEN 2080
                        WHEN 'invoice' THEN 3090 ELSE 5010 END;
  v_tbl  := CASE p_kind WHEN 'order' THEN 'Order' WHEN 'quote' THEN 'Quotation'
                        WHEN 'invoice' THEN 'Invoice' ELSE 'Ticket' END;
  v_col  := CASE p_kind WHEN 'order' THEN 'orderNo' WHEN 'quote' THEN 'quoteNo'
                        WHEN 'invoice' THEN 'invoiceNo' ELSE 'ticketNo' END;

  -- ---- scope state gate (fail-closed; strictly before any write) ------------
  SELECT s.status, s.hwm INTO v_state_status, v_state_hwm
    FROM "NumberScopeState" s WHERE s.kind = p_kind AND s.scope = p_tenant_id;
  IF NOT FOUND THEN
    -- A scope may be auto-provisioned VERIFIED only when it carries ZERO
    -- evidence of any kind (no ledger rows, no counter row, no documents).
    IF EXISTS (SELECT 1 FROM "NumberLedger" WHERE "NumberLedger".kind = p_kind AND "NumberLedger".scope = p_tenant_id)
       OR EXISTS (SELECT 1 FROM "DocCounter" WHERE "tenantId" = p_tenant_id AND counter = p_kind)
       OR EXISTS (SELECT 1 FROM "NumberScopeState" WHERE kind = p_kind AND scope = p_tenant_id) THEN
      RAISE EXCEPTION 'NUMBER_SCOPE_UNVERIFIED';
    END IF;
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I WHERE "tenantId" = $1 AND %I LIKE $2)',
                   v_tbl, v_col) INTO v_taken USING p_tenant_id, v_pref || '-%';
    IF v_taken THEN
      RAISE EXCEPTION 'NUMBER_SCOPE_UNVERIFIED';
    END IF;
    INSERT INTO "NumberScopeState" ("id","kind","scope","tenantId","status","hwm","reason","sources")
      VALUES ('nss_' || md5(p_kind || ':' || p_tenant_id), p_kind, p_tenant_id, p_tenant_id, 'VERIFIED', 0, NULL,
              '{"origin":"FRESH"}')
      ON CONFLICT ("kind","scope") DO NOTHING;
    SELECT status, hwm INTO v_state_status, v_state_hwm
      FROM "NumberScopeState" WHERE kind = p_kind AND scope = p_tenant_id;
  END IF;
  IF v_state_status IS NULL OR v_state_status <> 'VERIFIED' THEN
    RAISE EXCEPTION 'NUMBER_SCOPE_UNVERIFIED';
  END IF;

  -- ---- evidence maximums (never a row count) -------------------------------
  SELECT max(l.seq) INTO v_ledgermax FROM "NumberLedger" l WHERE l.kind = p_kind AND l.scope = p_tenant_id;
  -- strict numeric parse in SQL: substring('^<PREF>-([0-9]+)$') — non-conforming
  -- numbers yield NULL and never drive the sequence (same rule as the app parser)
  EXECUTE format(
    'SELECT max((substring(%I from ''^%s-([0-9]+)$''))::bigint) FROM %I WHERE "tenantId" = $1 AND %I LIKE $2',
    v_col, v_pref, v_tbl, v_col)
    INTO v_docmax_full USING p_tenant_id, v_pref || '-%';
  v_docmax := CASE WHEN v_docmax_full IS NULL THEN 0 ELSE (v_docmax_full - v_off)::int END;

  -- ---- atomic increment on the runtime cache row (bootstrap inside) --------
  LOOP
    UPDATE "DocCounter" SET "current" = "current" + 1
      WHERE "tenantId" = p_tenant_id AND counter = p_kind
      RETURNING "current" INTO v_cur;
    EXIT WHEN FOUND;
    INSERT INTO "DocCounter" ("id","tenantId","counter","current")
      VALUES ('dc_rf2_' || md5(p_tenant_id || ':' || p_kind), p_tenant_id, p_kind,
              GREATEST(COALESCE(v_ledgermax, 0), COALESCE(v_state_hwm, 0), COALESCE(v_docmax, 0)))
      ON CONFLICT ("tenantId", counter) DO NOTHING;
  END LOOP;

  -- ---- guard 1: counter behind the known HWM (lost/lowered/restore-stale) --
  -- The known maximum is the GREATEST of ALL persistent evidence: the ledger,
  -- the scope-state High-Water Mark, and the live documents. A restored or
  -- lowered counter row consistent with a ROLLED-BACK ledger is still behind
  -- the state HWM — it must raise before any number is handed out.
  IF v_cur <= GREATEST(COALESCE(v_ledgermax, 0), COALESCE(v_state_hwm, 0), COALESCE(v_docmax, 0)) THEN
    SELECT GREATEST(COALESCE(v_ledgermax, 0), COALESCE(v_state_hwm, 0), COALESCE(v_docmax, 0)) INTO v_ledgermax;
    UPDATE "DocCounter" SET "current" = v_ledgermax
      WHERE "tenantId" = p_tenant_id AND counter = p_kind AND "current" < v_ledgermax;
    RETURN QUERY SELECT -1::int, NULL::text;
    RETURN;
  END IF;

  -- ---- guard 2: live document holds this number (integrity anomaly) --------
  v_number := v_pref || '-' || (v_off + v_cur)::text;
  EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I WHERE "tenantId" = $1 AND %I = $2)', v_tbl, v_col)
    INTO v_taken USING p_tenant_id, v_number;
  IF v_taken THEN
    UPDATE "NumberScopeState"
      SET "status" = 'UNVERIFIED', "reason" = 'LIVE_DOCUMENT_HOLDS_ALLOCATED_NUMBER', "updatedAt" = now()
      WHERE "NumberScopeState".kind = p_kind AND "NumberScopeState".scope = p_tenant_id;
    RETURN QUERY SELECT -2::int, NULL::text;
    RETURN;
  END IF;

  -- ---- allocation + record: one transaction, commit together ----------------
  INSERT INTO "NumberLedger" ("id","kind","scope","seq","number","tenantId","year","source")
    VALUES ('nl_' || md5(p_kind || ':' || p_tenant_id || ':' || v_cur::text),
            p_kind, p_tenant_id, v_cur, v_number, p_tenant_id, NULL, 'APP');
  -- advance the persistent High-Water Mark in the SAME transaction (it must
  -- survive counter/ledger loss and document deletion)
  UPDATE "NumberScopeState" SET "hwm" = GREATEST("NumberScopeState".hwm, v_cur), "updatedAt" = now()
    WHERE "NumberScopeState".kind = p_kind AND "NumberScopeState".scope = p_tenant_id;

  RETURN QUERY SELECT v_cur, v_number;
  RETURN;
END
$fn$;

CREATE OR REPLACE FUNCTION allocate_request_number(p_year int)
RETURNS TABLE (out_seq int, out_request_id text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  v_anchor text; v_key text; v_scope text;
  v_state_status text; v_state_hwm int;
  v_ledgermax int; v_docmax bigint; v_cur int; v_number text; v_taken boolean;
BEGIN
  IF p_year IS NULL OR p_year < 2000 OR p_year > 2999 THEN
    RAISE EXCEPTION 'INVALID_YEAR: %', p_year;
  END IF;
  SELECT id INTO v_anchor FROM "Tenant" ORDER BY "createdAt" ASC, id ASC LIMIT 1;
  IF v_anchor IS NULL THEN
    RAISE EXCEPTION 'NUMBER_NO_TENANT';
  END IF;
  v_key := 'quoteRequest:' || p_year::text;
  v_scope := p_year::text;

  -- ---- scope state gate (fail-closed; strictly before any write) ------------
  SELECT s.status, s.hwm INTO v_state_status, v_state_hwm
    FROM "NumberScopeState" s WHERE s.kind = 'quoteRequest' AND s.scope = v_scope;
  IF NOT FOUND THEN
    IF EXISTS (SELECT 1 FROM "NumberLedger" WHERE "NumberLedger".kind = 'quoteRequest' AND "NumberLedger".scope = v_scope)
       OR EXISTS (SELECT 1 FROM "DocCounter" WHERE counter = v_key)
       OR EXISTS (SELECT 1 FROM "QuoteRequest" WHERE "requestId" LIKE 'SN-Q-' || p_year::text || '-%') THEN
      RAISE EXCEPTION 'NUMBER_SCOPE_UNVERIFIED';
    END IF;
    INSERT INTO "NumberScopeState" ("id","kind","scope","tenantId","status","hwm","reason","sources")
      VALUES ('nss_' || md5('quoteRequest:' || v_scope), 'quoteRequest', v_scope, v_anchor, 'VERIFIED', 0, NULL,
              '{"origin":"FRESH"}')
      ON CONFLICT ("kind","scope") DO NOTHING;
    SELECT status, hwm INTO v_state_status, v_state_hwm
      FROM "NumberScopeState" WHERE kind = 'quoteRequest' AND scope = v_scope;
  END IF;
  IF v_state_status IS NULL OR v_state_status <> 'VERIFIED' THEN
    RAISE EXCEPTION 'NUMBER_SCOPE_UNVERIFIED';
  END IF;

  SELECT max(l.seq) INTO v_ledgermax FROM "NumberLedger" l WHERE l.kind = 'quoteRequest' AND l.scope = v_scope;
  SELECT max((substring("requestId" from '^SN-Q-[0-9]{4}-([0-9]{6})$'))::bigint)
    INTO v_docmax FROM "QuoteRequest" WHERE "requestId" LIKE 'SN-Q-' || p_year::text || '-%';

  -- ---- atomic increment on the anchor-tenant cache row ----------------------
  LOOP
    UPDATE "DocCounter" SET "current" = "current" + 1
      WHERE "tenantId" = v_anchor AND counter = v_key
      RETURNING "current" INTO v_cur;
    EXIT WHEN FOUND;
    INSERT INTO "DocCounter" ("id","tenantId","counter","current")
      VALUES ('dc_rf2_' || md5(v_anchor || ':' || v_key), v_anchor, v_key,
              GREATEST(COALESCE(v_ledgermax, 0), COALESCE(v_state_hwm, 0), COALESCE(v_docmax, 0)))
      ON CONFLICT ("tenantId", counter) DO NOTHING;
  END LOOP;

  IF v_cur <= GREATEST(COALESCE(v_ledgermax, 0), COALESCE(v_state_hwm, 0), COALESCE(v_docmax, 0)) THEN
    SELECT GREATEST(COALESCE(v_ledgermax, 0), COALESCE(v_state_hwm, 0), COALESCE(v_docmax, 0)) INTO v_ledgermax;
    UPDATE "DocCounter" SET "current" = v_ledgermax
      WHERE "tenantId" = v_anchor AND counter = v_key AND "current" < v_ledgermax;
    RETURN QUERY SELECT -1::int, NULL::text;
    RETURN;
  END IF;

  v_number := 'SN-Q-' || p_year::text || '-' || lpad(v_cur::text, 6, '0');
  SELECT EXISTS (SELECT 1 FROM "QuoteRequest" WHERE "requestId" = v_number) INTO v_taken;
  IF v_taken THEN
    UPDATE "NumberScopeState"
      SET "status" = 'UNVERIFIED', "reason" = 'LIVE_DOCUMENT_HOLDS_ALLOCATED_NUMBER', "updatedAt" = now()
      WHERE "NumberScopeState".kind = 'quoteRequest' AND "NumberScopeState".scope = v_scope;
    RETURN QUERY SELECT -2::int, NULL::text;
    RETURN;
  END IF;

  INSERT INTO "NumberLedger" ("id","kind","scope","seq","number","tenantId","year","source")
    VALUES ('nl_' || md5('quoteRequest:' || v_scope || ':' || v_cur::text),
            'quoteRequest', v_scope, v_cur, v_number, v_anchor, p_year, 'APP');
  -- advance the persistent High-Water Mark in the SAME transaction
  UPDATE "NumberScopeState" SET "hwm" = GREATEST("NumberScopeState".hwm, v_cur), "updatedAt" = now()
    WHERE "NumberScopeState".kind = 'quoteRequest' AND "NumberScopeState".scope = v_scope;

  RETURN QUERY SELECT v_cur, v_number;
  RETURN;
END
$fn$;

CREATE OR REPLACE FUNCTION report_number_anomaly(p_kind text, p_scope text, p_reason text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  IF p_kind NOT IN ('order','quote','invoice','ticket','quoteRequest') THEN
    RAISE EXCEPTION 'INVALID_KIND: %', p_kind;
  END IF;
  UPDATE "NumberScopeState"
    SET "status" = 'UNVERIFIED', "reason" = p_reason, "updatedAt" = now()
    WHERE "NumberScopeState".kind = p_kind AND "NumberScopeState".scope = p_scope;
  IF FOUND THEN RETURN true; END IF;
  INSERT INTO "NumberScopeState" ("id","kind","scope","tenantId","status","hwm","reason","sources")
    VALUES ('nss_' || md5(p_kind || ':' || p_scope), p_kind, p_scope,
            CASE WHEN p_kind = 'quoteRequest'
                 THEN COALESCE((SELECT id FROM "Tenant" ORDER BY "createdAt" ASC, id ASC LIMIT 1), '')
                 ELSE p_scope END,
            'UNVERIFIED', 0, p_reason,
            jsonb_build_object('origin','ANOMALY_REPORT'))
    ON CONFLICT ("kind","scope") DO UPDATE
      SET "status" = 'UNVERIFIED', "reason" = EXCLUDED."reason", "updatedAt" = now();
  RETURN true;
END
$fn$;

CREATE OR REPLACE FUNCTION rf2_backfill_scopes()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  v_report jsonb; v_anomalies jsonb; v_unverified bigint; v_verified bigint;
BEGIN
  -- Evidence rule: live documents, AuditLog meta, SN-Q requestId. Strict numeric
  -- formats only; anything else is reported as an anomaly and NEVER invented.
  -- All inserts are ON CONFLICT DO NOTHING → idempotent; re-running never
  -- mutates existing ledger or state rows.

  INSERT INTO "NumberLedger" ("id","kind","scope","seq","number","tenantId","year","source")
  SELECT 'nl_' || md5('docs:order:' || t."tenantId" || ':' || t."orderNo"),
         'order', t."tenantId", (substring(t."orderNo" from '^SO-([0-9]+)$'))::int - 1040,
         t."orderNo", t."tenantId", NULL, 'BACKFILL_DOCS'
  FROM "Order" t WHERE t."orderNo" ~ '^SO-[0-9]+$'
  ON CONFLICT ("kind","scope","seq") DO NOTHING;

  INSERT INTO "NumberLedger" ("id","kind","scope","seq","number","tenantId","year","source")
  SELECT 'nl_' || md5('docs:quote:' || t."tenantId" || ':' || t."quoteNo"),
         'quote', t."tenantId", (substring(t."quoteNo" from '^QT-([0-9]+)$'))::int - 2080,
         t."quoteNo", t."tenantId", NULL, 'BACKFILL_DOCS'
  FROM "Quotation" t WHERE t."quoteNo" ~ '^QT-[0-9]+$'
  ON CONFLICT ("kind","scope","seq") DO NOTHING;

  INSERT INTO "NumberLedger" ("id","kind","scope","seq","number","tenantId","year","source")
  SELECT 'nl_' || md5('docs:invoice:' || t."tenantId" || ':' || t."invoiceNo"),
         'invoice', t."tenantId", (substring(t."invoiceNo" from '^INV-([0-9]+)$'))::int - 3090,
         t."invoiceNo", t."tenantId", NULL, 'BACKFILL_DOCS'
  FROM "Invoice" t WHERE t."invoiceNo" ~ '^INV-[0-9]+$'
  ON CONFLICT ("kind","scope","seq") DO NOTHING;

  INSERT INTO "NumberLedger" ("id","kind","scope","seq","number","tenantId","year","source")
  SELECT 'nl_' || md5('docs:ticket:' || t."tenantId" || ':' || t."ticketNo"),
         'ticket', t."tenantId", (substring(t."ticketNo" from '^TK-([0-9]+)$'))::int - 5010,
         t."ticketNo", t."tenantId", NULL, 'BACKFILL_DOCS'
  FROM "Ticket" t WHERE t."ticketNo" ~ '^TK-[0-9]+$'
  ON CONFLICT ("kind","scope","seq") DO NOTHING;

  -- SN-Q (global per year)
  INSERT INTO "NumberLedger" ("id","kind","scope","seq","number","tenantId","year","source")
  SELECT 'nl_' || md5('docs:snq:' || t."requestId"),
         'quoteRequest', substring(t."requestId" from '^SN-Q-([0-9]{4})-'),
         (substring(t."requestId" from '^SN-Q-[0-9]{4}-([0-9]{6})$'))::int,
         t."requestId", t."tenantId", substring(t."requestId" from '^SN-Q-([0-9]{4})-')::int, 'BACKFILL_DOCS'
  FROM "QuoteRequest" t WHERE t."requestId" ~ '^SN-Q-[0-9]{4}-[0-9]{6}$'
  ON CONFLICT ("kind","scope","seq") DO NOTHING;

  -- Audit evidence: app-path operations carried the document number in meta.
  INSERT INTO "NumberLedger" ("id","kind","scope","seq","number","tenantId","year","source")
  SELECT 'nl_' || md5('audit:order:' || a.id), 'order', a."tenantId",
         (substring(a.meta::jsonb->>'orderNo' from '^SO-([0-9]+)$'))::int - 1040,
         a.meta::jsonb->>'orderNo', a."tenantId", NULL, 'BACKFILL_AUDIT'
  FROM "AuditLog" a
  WHERE a.entity = 'Order' AND a."tenantId" IS NOT NULL AND a.meta IS NOT NULL
        AND a.meta::jsonb->>'orderNo' ~ '^SO-[0-9]+$'
  ON CONFLICT ("kind","scope","seq") DO NOTHING;

  INSERT INTO "NumberLedger" ("id","kind","scope","seq","number","tenantId","year","source")
  SELECT 'nl_' || md5('audit:quote:' || a.id), 'quote', a."tenantId",
         (substring(a.meta::jsonb->>'quoteNo' from '^QT-([0-9]+)$'))::int - 2080,
         a.meta::jsonb->>'quoteNo', a."tenantId", NULL, 'BACKFILL_AUDIT'
  FROM "AuditLog" a
  WHERE a.entity = 'Quotation' AND a."tenantId" IS NOT NULL AND a.meta IS NOT NULL
        AND a.meta::jsonb->>'quoteNo' ~ '^QT-[0-9]+$'
  ON CONFLICT ("kind","scope","seq") DO NOTHING;

  INSERT INTO "NumberLedger" ("id","kind","scope","seq","number","tenantId","year","source")
  SELECT 'nl_' || md5('audit:invoice:' || a.id), 'invoice', a."tenantId",
         (substring(a.meta::jsonb->>'invoiceNo' from '^INV-([0-9]+)$'))::int - 3090,
         a.meta::jsonb->>'invoiceNo', a."tenantId", NULL, 'BACKFILL_AUDIT'
  FROM "AuditLog" a
  WHERE a.entity = 'Invoice' AND a."tenantId" IS NOT NULL AND a.meta IS NOT NULL
        AND a.meta::jsonb->>'invoiceNo' ~ '^INV-[0-9]+$'
  ON CONFLICT ("kind","scope","seq") DO NOTHING;

  INSERT INTO "NumberLedger" ("id","kind","scope","seq","number","tenantId","year","source")
  SELECT 'nl_' || md5('audit:ticket:' || a.id), 'ticket', a."tenantId",
         (substring(a.meta::jsonb->>'ticketNo' from '^TK-([0-9]+)$'))::int - 5010,
         a.meta::jsonb->>'ticketNo', a."tenantId", NULL, 'BACKFILL_AUDIT'
  FROM "AuditLog" a
  WHERE a.entity = 'Ticket' AND a."tenantId" IS NOT NULL AND a.meta IS NOT NULL
        AND a.meta::jsonb->>'ticketNo' ~ '^TK-[0-9]+$'
  ON CONFLICT ("kind","scope","seq") DO NOTHING;

  INSERT INTO "NumberLedger" ("id","kind","scope","seq","number","tenantId","year","source")
  SELECT 'nl_' || md5('audit:snq:' || a.id), 'quoteRequest',
         substring(a.meta::jsonb->>'requestId' from '^SN-Q-([0-9]{4})-'),
         (substring(a.meta::jsonb->>'requestId' from '^SN-Q-[0-9]{4}-([0-9]{6})$'))::int,
         a.meta::jsonb->>'requestId', a."tenantId",
         substring(a.meta::jsonb->>'requestId' from '^SN-Q-([0-9]{4})-')::int, 'BACKFILL_AUDIT'
  FROM "AuditLog" a
  WHERE a.entity = 'QuoteRequest' AND a."tenantId" IS NOT NULL AND a.meta IS NOT NULL
        AND a.meta::jsonb->>'requestId' ~ '^SN-Q-[0-9]{4}-[0-9]{6}$'
  ON CONFLICT ("kind","scope","seq") DO NOTHING;

  -- Scope states: HWM = ledger max (documents+audit are inside the ledger now).
  -- DocCounter above evidence (unexplained burns vs stale-high counter —
  -- indistinguishable from stored evidence) → UNVERIFIED, fail-closed until
  -- privileged reconciliation.
  INSERT INTO "NumberScopeState" ("id","kind","scope","tenantId","status","hwm","reason","sources")
  SELECT 'nss_' || md5(s.kind || ':' || s.scope), s.kind, s.scope,
         CASE WHEN s.kind = 'quoteRequest'
              THEN COALESCE((SELECT id FROM "Tenant" ORDER BY "createdAt" ASC, id ASC LIMIT 1), s.scope)
              ELSE s.scope END,
         CASE WHEN COALESCE(c.cur, 0) <= s.hwm THEN 'VERIFIED' ELSE 'UNVERIFIED' END,
         s.hwm,
         CASE WHEN COALESCE(c.cur, 0) > s.hwm THEN 'DOC_COUNTER_ABOVE_EVIDENCE' ELSE NULL END,
         jsonb_build_object('BACKFILL_DOCS', s.nd, 'BACKFILL_AUDIT', s.na, 'counter', c.cur)
  FROM (
    SELECT l.kind, l.scope, max(l.seq) AS hwm,
           count(*) FILTER (WHERE l.source = 'BACKFILL_DOCS') AS nd,
           count(*) FILTER (WHERE l.source = 'BACKFILL_AUDIT') AS na
    FROM "NumberLedger" l GROUP BY l.kind, l.scope
  ) s
  LEFT JOIN (
    SELECT 'order' AS kind, "tenantId" AS scope, max("current") AS cur FROM "DocCounter" WHERE counter = 'order' GROUP BY "tenantId"
    UNION ALL SELECT 'quote', "tenantId", max("current") FROM "DocCounter" WHERE counter = 'quote' GROUP BY "tenantId"
    UNION ALL SELECT 'invoice', "tenantId", max("current") FROM "DocCounter" WHERE counter = 'invoice' GROUP BY "tenantId"
    UNION ALL SELECT 'ticket', "tenantId", max("current") FROM "DocCounter" WHERE counter = 'ticket' GROUP BY "tenantId"
    UNION ALL SELECT 'quoteRequest', substring(counter from '^quoteRequest:(.+)$'), max("current")
      FROM "DocCounter" WHERE counter LIKE 'quoteRequest:%' GROUP BY substring(counter from '^quoteRequest:(.+)$')
  ) c ON c.kind = s.kind AND c.scope = s.scope
  ON CONFLICT ("kind","scope") DO NOTHING;

  -- Anomalies: document-like numbers that do NOT conform to the strict format
  -- (never inserted, never invented; reported for reconciliation).
  SELECT jsonb_agg(DISTINCT x) INTO v_anomalies FROM (
    SELECT 'order:' || t."orderNo" AS x FROM "Order" t
      WHERE t."orderNo" LIKE 'SO-%' AND t."orderNo" !~ '^SO-[0-9]+$'
    UNION ALL SELECT 'quote:' || t."quoteNo" FROM "Quotation" t
      WHERE t."quoteNo" LIKE 'QT-%' AND t."quoteNo" !~ '^QT-[0-9]+$'
    UNION ALL SELECT 'invoice:' || t."invoiceNo" FROM "Invoice" t
      WHERE t."invoiceNo" LIKE 'INV-%' AND t."invoiceNo" !~ '^INV-[0-9]+$'
    UNION ALL SELECT 'ticket:' || t."ticketNo" FROM "Ticket" t
      WHERE t."ticketNo" LIKE 'TK-%' AND t."ticketNo" !~ '^TK-[0-9]+$'
    UNION ALL SELECT 'quoteRequest:' || t."requestId" FROM "QuoteRequest" t
      WHERE t."requestId" LIKE 'SN-Q-%' AND t."requestId" !~ '^SN-Q-[0-9]{4}-[0-9]{6}$'
  ) q;

  SELECT count(*) FILTER (WHERE s.status = 'UNVERIFIED'), count(*) FILTER (WHERE s.status = 'VERIFIED')
    INTO v_unverified, v_verified FROM "NumberScopeState" s;

  v_report := jsonb_build_object(
    'scopes', (SELECT jsonb_agg(jsonb_build_object('kind', s.kind, 'scope', s.scope, 'status', s.status, 'hwm', s.hwm)) FROM "NumberScopeState" s),
    'unverified', v_unverified, 'verified', v_verified,
    'anomalies', COALESCE(v_anomalies, '[]'::jsonb));
  RETURN v_report;
END
$fn$;

ALTER FUNCTION allocate_doc_number(text, text) OWNER TO sanad_ledger_owner;
ALTER FUNCTION allocate_request_number(int) OWNER TO sanad_ledger_owner;
ALTER FUNCTION report_number_anomaly(text, text, text) OWNER TO sanad_ledger_owner;
ALTER FUNCTION rf2_backfill_scopes() OWNER TO sanad_ledger_owner;

-- ---------------------------------------------------------------------------
-- 3) RLS + policies + grants (Section 8 least privilege)
--    (executed while the migration identity still owns the ledger tables —
--    ownership passes to sanad_ledger_owner at the end of this section)
-- ---------------------------------------------------------------------------
DO $rls$
DECLARE t text;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS rf2_app_all ON %I', t);
    EXECUTE format('CREATE POLICY rf2_app_all ON %I FOR ALL TO sanad_app USING (true) WITH CHECK (true)', t);
    EXECUTE format('DROP POLICY IF EXISTS rf2_backup_read ON %I', t);
    EXECUTE format('CREATE POLICY rf2_backup_read ON %I FOR SELECT TO sanad_backup USING (true)', t);
    EXECUTE format('DROP POLICY IF EXISTS rf2_audit_read ON %I', t);
    EXECUTE format('CREATE POLICY rf2_audit_read ON %I FOR SELECT TO sanad_auditor USING (true)', t);
    -- SECURITY DEFINER allocators/backfill run as sanad_ledger_owner, which owns
    -- ONLY the ledger tables — evidence reads (documents/audit/tenant/counter)
    -- need explicit SELECT policies, otherwise deny-by-default would blind them.
    EXECUTE format('DROP POLICY IF EXISTS rf2_ledger_owner_read ON %I', t);
    EXECUTE format('CREATE POLICY rf2_ledger_owner_read ON %I FOR SELECT TO sanad_ledger_owner USING (true)', t);
  END LOOP;
  -- the allocator (ledger_owner) writes DocCounter rows (not its own table)
  EXECUTE 'DROP POLICY IF EXISTS rf2_ledger_owner_all ON "DocCounter"';
  EXECUTE 'CREATE POLICY rf2_ledger_owner_all ON "DocCounter" FOR ALL TO sanad_ledger_owner USING (true) WITH CHECK (true)';
END
$rls$;

GRANT USAGE ON SCHEMA public TO sanad_app, sanad_backup, sanad_auditor, sanad_ledger_owner;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;

-- Application runtime: full DML on business tables (via grants + explicit RLS
-- policies — no ownership bypass, no BYPASSRLS), SELECT-only on the ledger.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO sanad_app;
REVOKE ALL ON "NumberLedger", "NumberScopeState", "DocCounter", "_prisma_migrations" FROM sanad_app;
GRANT SELECT ON "NumberLedger", "NumberScopeState" TO sanad_app;

-- Backup / audit identities: read-only (policies + grants, still no writes)
GRANT SELECT ON ALL TABLES IN SCHEMA public TO sanad_backup;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO sanad_auditor;

-- Allocator owner: reads document evidence + audit evidence, drives the cache
GRANT SELECT ON "Tenant", "Order", "Quotation", "Invoice", "Ticket", "QuoteRequest", "AuditLog" TO sanad_ledger_owner;
GRANT SELECT, INSERT, UPDATE ON "DocCounter" TO sanad_ledger_owner;

-- Allocator entry points for the application (the ONLY ledger write path the
-- application can reach). Backfill EXECUTE stays with Test Administration
-- (superuser bypasses the PUBLIC revoke) — no grant to any application-facing role.
-- The grants are executed AS the function owner (membership in the owner role
-- confers privileges, but ownership acts require SET ROLE).
SET ROLE sanad_ledger_owner;
GRANT EXECUTE ON FUNCTION allocate_doc_number(text, text) TO sanad_app;
GRANT EXECUTE ON FUNCTION allocate_request_number(int) TO sanad_app;
GRANT EXECUTE ON FUNCTION report_number_anomaly(text, text, text) TO sanad_app;
RESET ROLE;

-- Ledger tables pass to the dedicated NOLOGIN owner: SECURITY DEFINER functions
-- running as sanad_ledger_owner then own the tables they write (owner bypasses
-- RLS on its own tables — the SELECT-only policies above govern everyone else).
ALTER TABLE "NumberLedger" OWNER TO sanad_ledger_owner;
ALTER TABLE "NumberScopeState" OWNER TO sanad_ledger_owner;

-- transfers done → the temporary schema-CREATE capability is withdrawn
-- (the ledger-owner service role stays NOLOGIN with no schema-CREATE privilege)
REVOKE CREATE ON SCHEMA public FROM sanad_ledger_owner;

-- ---------------------------------------------------------------------------
-- 4) Backfill (idempotent; the report is re-producible by re-running the
--    function — that property is itself proven in the migration gate)
-- ---------------------------------------------------------------------------
SELECT rf2_backfill_scopes();

-- ---------------------------------------------------------------------------
-- 5) Self-cleaning separation attempt: the migration identity gives back its
--    one-time membership in the ledger-owner role. PostgreSQL 17 only allows a
--    membership to be revoked by its ORIGINAL GRANTOR, so when Test
--    Administration provisioned the membership this statement records a
--    warning instead of failing — the deployment runbook therefore closes the
--    separation explicitly right after the deploy:
--        REVOKE sanad_ledger_owner FROM <migration-role>;  -- as Test Administration
--    The harness executes and records this step on every run.
-- ---------------------------------------------------------------------------
DO $sep$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sanad_migrator')
     AND pg_has_role('sanad_migrator', 'sanad_ledger_owner', 'member') THEN
    REVOKE sanad_ledger_owner FROM sanad_migrator;
  END IF;
END
$sep$;
