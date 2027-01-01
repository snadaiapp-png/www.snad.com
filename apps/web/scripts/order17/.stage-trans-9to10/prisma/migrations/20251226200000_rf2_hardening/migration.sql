-- SNAD — RF-2 CONSOLIDATED HARDENING & RELEASE CLOSURE (owner-authorized)
-- BASELINE_HEAD = 9b9c0c7e64699e87a7276d58f1a71eb89a839387
--
-- This migration closes the confirmed findings of the RF-2 Final Independent
-- Release Gate. Historical migrations are NOT modified. Scope:
--
--   §3  Cold-bootstrap race closed at the root: every allocator takes a
--       transaction-scoped advisory lock on its numbering scope BEFORE the
--       state lookup — scope lookup / historical evidence / virgin
--       provisioning / concurrent ledger allocation can no longer interleave
--       within one scope. Lock ordering is fixed (advisory lock first), so no
--       deadlock cycle exists. Availability of the whole system is preserved:
--       different scopes never contend on the same lock.
--   §6  Tenant isolation: the application identity loses ALL direct access to
--       NumberLedger / NumberScopeState (no policy, no grant). The scoped
--       verdict metadata an instance may need is exposed ONLY through
--       rf2_scope_gate(kind, scope) — the caller supplies its own
--       session-derived scope and receives nothing else. SN-Q global scope is
--       unchanged (allocation stays global by design; no tenant data shown).
--   §7  SECURITY DEFINER hardening: search_path pinned to `public, pg_temp`
--       (pg_temp can no longer shadow unqualified references — verified by the
--       shadow probe that reproduced resolution hijacking on the baseline),
--       dynamic SQL schema-qualified (public.%I), dormant EXECUTE grant on
--       report_number_anomaly revoked from sanad_app (no in-app caller).
--       No SUPERUSER / NOCREATEDB / NOBYPASSRLS is granted anywhere.
--   §8  Migration privilege closure: the NumberMigrationGate table records the
--       one-time migrator membership verdict. The migration attempts the
--       self-REVOKE, then re-checks: any surviving membership (PG17
--       grantor-only rule) leaves the gate OPEN — release adoption is BLOCKED
--       until Test Administration revokes as grantor and closes the gate via
--       rf2_close_migration_gate(). A failing REVOKE therefore provably
--       prevents release adoption.
--   §9  Integer overflow no longer blocks: backfill parses through bigint and
--       range-checks BEFORE any int cast (out-of-range conforming-shape
--       historical numbers are REPORTED as anomalies, never abort the deploy;
--       the allocator fails closed with an explicit loud reason instead of an
--       int-out-of-range crash). The anomaly report now covers ALL
--       non-conforming document numbers, including foreign prefixes (FOO-1).
--
-- Nothing else changes: document tables, UNIQUE constraints, DocCounter
-- semantics, number formats, callers, and historical migrations are untouched.
-- PAYMENTS stays OFF; no deployment, push, merge, or production connection
-- happens as part of this change.

-- ---------------------------------------------------------------------------
-- 1) NumberMigrationGate — records the temporary-membership closure verdict
--    (§8). The application has NO privileges on this table; its status is
--    exposed read-only through rf2_migration_gate_status().
-- ---------------------------------------------------------------------------
CREATE TABLE "NumberMigrationGate" (
    "gate" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "reason" TEXT,
    "evidence" JSONB,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "NumberMigrationGate_pkey" PRIMARY KEY ("gate")
);

-- ---------------------------------------------------------------------------
-- 2) Allocator v2 — §3 serialization + §7 search_path hardening + §9 guards.
--    Behavior and signal protocol are UNCHANGED from the RF-2 baseline
--    (seq = -1 ledger-held with counter raise; seq = -2 live-document hold →
--    UNVERIFIED; RAISE for gates) — all callers and formats preserved.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION allocate_doc_number(p_kind text, p_tenant_id text)
RETURNS TABLE (out_seq int, out_number text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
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
  IF NOT EXISTS (SELECT 1 FROM public."Tenant" WHERE id = p_tenant_id) THEN
    RAISE EXCEPTION 'INVALID_TENANT';
  END IF;

  -- ---- §3: serialize the whole numbering scope for this transaction --------
  -- Acquired FIRST, before any row lock → fixed lock ordering → no deadlock.
  -- Transaction-scoped: released at commit/rollback; concurrent first-burst
  -- callers queue here instead of racing the provisioning window.
  PERFORM pg_advisory_xact_lock(hashtextextended('rf2:alloc:' || p_kind || ':' || p_tenant_id, 0));

  v_pref := CASE p_kind WHEN 'order' THEN 'SO' WHEN 'quote' THEN 'QT'
                        WHEN 'invoice' THEN 'INV' ELSE 'TK' END;
  v_off  := CASE p_kind WHEN 'order' THEN 1040 WHEN 'quote' THEN 2080
                        WHEN 'invoice' THEN 3090 ELSE 5010 END;
  v_tbl  := CASE p_kind WHEN 'order' THEN 'Order' WHEN 'quote' THEN 'Quotation'
                        WHEN 'invoice' THEN 'Invoice' ELSE 'Ticket' END;
  v_col  := CASE p_kind WHEN 'order' THEN 'orderNo' WHEN 'quote' THEN 'quoteNo'
                        WHEN 'invoice' THEN 'invoiceNo' ELSE 'ticketNo' END;

  -- ---- scope state gate (fail-closed; strictly before any write) ------------
  SELECT s."status", s."hwm" INTO v_state_status, v_state_hwm
    FROM public."NumberScopeState" s WHERE s."kind" = p_kind AND s."scope" = p_tenant_id;
  IF NOT FOUND THEN
    -- A scope may be auto-provisioned VERIFIED only when it carries ZERO
    -- evidence of any kind (no ledger rows, no counter row, no documents).
    -- Inside the advisory lock this window is exclusive: a concurrent caller
    -- waits here and re-reads the committed state instead of refusing.
    IF EXISTS (SELECT 1 FROM public."NumberLedger" WHERE "NumberLedger"."kind" = p_kind AND "NumberLedger"."scope" = p_tenant_id)
       OR EXISTS (SELECT 1 FROM public."DocCounter" WHERE "tenantId" = p_tenant_id AND counter = p_kind)
       OR EXISTS (SELECT 1 FROM public."NumberScopeState" WHERE "kind" = p_kind AND "scope" = p_tenant_id) THEN
      RAISE EXCEPTION 'NUMBER_SCOPE_UNVERIFIED';
    END IF;
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I WHERE "tenantId" = $1 AND %I LIKE $2)',
                   v_tbl, v_col) INTO v_taken USING p_tenant_id, v_pref || '-%';
    IF v_taken THEN
      RAISE EXCEPTION 'NUMBER_SCOPE_UNVERIFIED';
    END IF;
    INSERT INTO public."NumberScopeState" ("id","kind","scope","tenantId","status","hwm","reason","sources")
      VALUES ('nss_' || md5(p_kind || ':' || p_tenant_id), p_kind, p_tenant_id, p_tenant_id, 'VERIFIED', 0, NULL,
              '{"origin":"FRESH"}')
      ON CONFLICT ("kind","scope") DO NOTHING;
    SELECT "status", "hwm" INTO v_state_status, v_state_hwm
      FROM public."NumberScopeState" WHERE "kind" = p_kind AND "scope" = p_tenant_id;
  END IF;
  IF v_state_status IS NULL OR v_state_status <> 'VERIFIED' THEN
    RAISE EXCEPTION 'NUMBER_SCOPE_UNVERIFIED';
  END IF;

  -- ---- evidence maximums (never a row count) -------------------------------
  SELECT max(l."seq") INTO v_ledgermax FROM public."NumberLedger" l WHERE l."kind" = p_kind AND l."scope" = p_tenant_id;
  -- strict numeric parse in SQL: substring('^<PREF>-([0-9]+)$') — non-conforming
  -- numbers yield NULL and never drive the sequence (same rule as the app parser)
  EXECUTE format(
    'SELECT max((substring(%I from ''^%s-([0-9]+)$''))::bigint) FROM public.%I WHERE "tenantId" = $1 AND %I LIKE $2',
    v_col, v_pref, v_tbl, v_col)
    INTO v_docmax_full USING p_tenant_id, v_pref || '-%';
  -- §9: range-check through bigint BEFORE any int cast. Conforming-shape
  -- evidence beyond the int domain cannot be represented in the ledger — the
  -- scope refuses loudly (fail-closed) instead of crashing the whole deploy or
  -- tenant with `integer out of range`.
  IF v_docmax_full IS NOT NULL AND (v_docmax_full - v_off) > 2147483647 THEN
    UPDATE public."NumberScopeState"
      SET "status" = 'UNVERIFIED', "reason" = 'DOC_NUMBER_OUT_OF_RANGE', "updatedAt" = now()
      WHERE "NumberScopeState"."kind" = p_kind AND "NumberScopeState"."scope" = p_tenant_id;
    RAISE EXCEPTION 'NUMBER_SCOPE_UNVERIFIED: DOC_NUMBER_OUT_OF_RANGE';
  END IF;
  v_docmax := CASE WHEN v_docmax_full IS NULL THEN 0
                   ELSE GREATEST((v_docmax_full - v_off)::bigint, 0)::int END;

  -- ---- atomic increment on the runtime cache row (bootstrap inside) --------
  LOOP
    UPDATE public."DocCounter" SET "current" = "current" + 1
      WHERE "tenantId" = p_tenant_id AND counter = p_kind
      RETURNING "current" INTO v_cur;
    EXIT WHEN FOUND;
    INSERT INTO public."DocCounter" ("id","tenantId","counter","current")
      VALUES ('dc_rf2_' || md5(p_tenant_id || ':' || p_kind), p_tenant_id, p_kind,
              GREATEST(COALESCE(v_ledgermax, 0), COALESCE(v_state_hwm, 0), COALESCE(v_docmax, 0)))
      ON CONFLICT ("tenantId", counter) DO NOTHING;
  END LOOP;

  -- ---- guard 1: counter behind the known HWM (lost/lowered/restore-stale) --
  IF v_cur <= GREATEST(COALESCE(v_ledgermax, 0), COALESCE(v_state_hwm, 0), COALESCE(v_docmax, 0)) THEN
    SELECT GREATEST(COALESCE(v_ledgermax, 0), COALESCE(v_state_hwm, 0), COALESCE(v_docmax, 0)) INTO v_ledgermax;
    UPDATE public."DocCounter" SET "current" = v_ledgermax
      WHERE "tenantId" = p_tenant_id AND counter = p_kind AND "current" < v_ledgermax;
    RETURN QUERY SELECT -1::int, NULL::text;
    RETURN;
  END IF;

  -- ---- guard 2: live document holds this number (integrity anomaly) --------
  v_number := v_pref || '-' || (v_off + v_cur)::text;
  EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I WHERE "tenantId" = $1 AND %I = $2)', v_tbl, v_col)
    INTO v_taken USING p_tenant_id, v_number;
  IF v_taken THEN
    UPDATE public."NumberScopeState"
      SET "status" = 'UNVERIFIED', "reason" = 'LIVE_DOCUMENT_HOLDS_ALLOCATED_NUMBER', "updatedAt" = now()
      WHERE "NumberScopeState"."kind" = p_kind AND "NumberScopeState"."scope" = p_tenant_id;
    RETURN QUERY SELECT -2::int, NULL::text;
    RETURN;
  END IF;

  -- ---- allocation + record: one transaction, commit together ----------------
  INSERT INTO public."NumberLedger" ("id","kind","scope","seq","number","tenantId","year","source")
    VALUES ('nl_' || md5(p_kind || ':' || p_tenant_id || ':' || v_cur::text),
            p_kind, p_tenant_id, v_cur, v_number, p_tenant_id, NULL, 'APP');
  UPDATE public."NumberScopeState" SET "hwm" = GREATEST("NumberScopeState"."hwm", v_cur), "updatedAt" = now()
    WHERE "NumberScopeState"."kind" = p_kind AND "NumberScopeState"."scope" = p_tenant_id;

  RETURN QUERY SELECT v_cur, v_number;
  RETURN;
END
$fn$;

CREATE OR REPLACE FUNCTION allocate_request_number(p_year int)
RETURNS TABLE (out_seq int, out_request_id text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_anchor text; v_key text; v_scope text;
  v_state_status text; v_state_hwm int;
  v_ledgermax int; v_docmax bigint; v_cur int; v_number text; v_taken boolean;
BEGIN
  IF p_year IS NULL OR p_year < 2000 OR p_year > 2999 THEN
    RAISE EXCEPTION 'INVALID_YEAR: %', p_year;
  END IF;
  -- §3: serialize the annual scope (global SN-Q sequence) for this transaction.
  PERFORM pg_advisory_xact_lock(hashtextextended('rf2:alloc:quoteRequest:' || p_year::text, 0));

  SELECT id INTO v_anchor FROM public."Tenant" ORDER BY "createdAt" ASC, id ASC LIMIT 1;
  IF v_anchor IS NULL THEN
    RAISE EXCEPTION 'NUMBER_NO_TENANT';
  END IF;
  v_key := 'quoteRequest:' || p_year::text;
  v_scope := p_year::text;

  -- ---- scope state gate (fail-closed; strictly before any write) ------------
  SELECT s."status", s."hwm" INTO v_state_status, v_state_hwm
    FROM public."NumberScopeState" s WHERE s."kind" = 'quoteRequest' AND s."scope" = v_scope;
  IF NOT FOUND THEN
    IF EXISTS (SELECT 1 FROM public."NumberLedger" WHERE "NumberLedger"."kind" = 'quoteRequest' AND "NumberLedger"."scope" = v_scope)
       OR EXISTS (SELECT 1 FROM public."DocCounter" WHERE counter = v_key)
       OR EXISTS (SELECT 1 FROM public."QuoteRequest" WHERE "requestId" LIKE 'SN-Q-' || p_year::text || '-%') THEN
      RAISE EXCEPTION 'NUMBER_SCOPE_UNVERIFIED';
    END IF;
    INSERT INTO public."NumberScopeState" ("id","kind","scope","tenantId","status","hwm","reason","sources")
      VALUES ('nss_' || md5('quoteRequest:' || v_scope), 'quoteRequest', v_scope, v_anchor, 'VERIFIED', 0, NULL,
              '{"origin":"FRESH"}')
      ON CONFLICT ("kind","scope") DO NOTHING;
    SELECT "status", "hwm" INTO v_state_status, v_state_hwm
      FROM public."NumberScopeState" WHERE "kind" = 'quoteRequest' AND "scope" = v_scope;
  END IF;
  IF v_state_status IS NULL OR v_state_status <> 'VERIFIED' THEN
    RAISE EXCEPTION 'NUMBER_SCOPE_UNVERIFIED';
  END IF;

  SELECT max(l."seq") INTO v_ledgermax FROM public."NumberLedger" l WHERE l."kind" = 'quoteRequest' AND l."scope" = v_scope;
  SELECT max((substring("requestId" from '^SN-Q-[0-9]{4}-([0-9]{6})$'))::bigint)
    INTO v_docmax FROM public."QuoteRequest" WHERE "requestId" LIKE 'SN-Q-' || p_year::text || '-%';
  -- §9: the SN-Q seq IS the int domain value itself; a conforming requestId
  -- beyond the int domain cannot be represented — refuse loudly.
  IF v_docmax IS NOT NULL AND v_docmax > 2147483647 THEN
    UPDATE public."NumberScopeState"
      SET "status" = 'UNVERIFIED', "reason" = 'DOC_NUMBER_OUT_OF_RANGE', "updatedAt" = now()
      WHERE "NumberScopeState"."kind" = 'quoteRequest' AND "NumberScopeState"."scope" = v_scope;
    RAISE EXCEPTION 'NUMBER_SCOPE_UNVERIFIED: DOC_NUMBER_OUT_OF_RANGE';
  END IF;

  -- ---- atomic increment on the anchor-tenant cache row ----------------------
  LOOP
    UPDATE public."DocCounter" SET "current" = "current" + 1
      WHERE "tenantId" = v_anchor AND counter = v_key
      RETURNING "current" INTO v_cur;
    EXIT WHEN FOUND;
    INSERT INTO public."DocCounter" ("id","tenantId","counter","current")
      VALUES ('dc_rf2_' || md5(v_anchor || ':' || v_key), v_anchor, v_key,
              GREATEST(COALESCE(v_ledgermax, 0), COALESCE(v_state_hwm, 0), COALESCE(v_docmax, 0)))
      ON CONFLICT ("tenantId", counter) DO NOTHING;
  END LOOP;

  IF v_cur <= GREATEST(COALESCE(v_ledgermax, 0), COALESCE(v_state_hwm, 0), COALESCE(v_docmax, 0)) THEN
    SELECT GREATEST(COALESCE(v_ledgermax, 0), COALESCE(v_state_hwm, 0), COALESCE(v_docmax, 0)) INTO v_ledgermax;
    UPDATE public."DocCounter" SET "current" = v_ledgermax
      WHERE "tenantId" = v_anchor AND counter = v_key AND "current" < v_ledgermax;
    RETURN QUERY SELECT -1::int, NULL::text;
    RETURN;
  END IF;

  v_number := 'SN-Q-' || p_year::text || '-' || lpad(v_cur::text, 6, '0');
  SELECT EXISTS (SELECT 1 FROM public."QuoteRequest" WHERE "requestId" = v_number) INTO v_taken;
  IF v_taken THEN
    UPDATE public."NumberScopeState"
      SET "status" = 'UNVERIFIED', "reason" = 'LIVE_DOCUMENT_HOLDS_ALLOCATED_NUMBER', "updatedAt" = now()
      WHERE "NumberScopeState"."kind" = 'quoteRequest' AND "NumberScopeState"."scope" = v_scope;
    RETURN QUERY SELECT -2::int, NULL::text;
    RETURN;
  END IF;

  INSERT INTO public."NumberLedger" ("id","kind","scope","seq","number","tenantId","year","source")
    VALUES ('nl_' || md5('quoteRequest:' || v_scope || ':' || v_cur::text),
            'quoteRequest', v_scope, v_cur, v_number, v_anchor, p_year, 'APP');
  UPDATE public."NumberScopeState" SET "hwm" = GREATEST("NumberScopeState"."hwm", v_cur), "updatedAt" = now()
    WHERE "NumberScopeState"."kind" = 'quoteRequest' AND "NumberScopeState"."scope" = v_scope;

  RETURN QUERY SELECT v_cur, v_number;
  RETURN;
END
$fn$;

-- ---------------------------------------------------------------------------
-- 3) §6 scoped verdict read primitive: the ONLY ledger-metadata surface left
--    for the application identity. Returns the caller-requested scope's
--    status + High-Water Mark (number metadata, no tenant business data).
--    Tenant derivation stays server-side (sessions); SN-Q scopes are global
--    year scopes by design and return their own verdict without exposing any
--    tenant data.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION rf2_scope_gate(p_kind text, p_scope text)
RETURNS TABLE (out_status text, out_hwm int)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  IF p_kind NOT IN ('order','quote','invoice','ticket','quoteRequest') THEN
    RAISE EXCEPTION 'INVALID_KIND: %', p_kind;
  END IF;
  IF p_scope IS NULL OR btrim(p_scope) = '' THEN
    RAISE EXCEPTION 'INVALID_SCOPE';
  END IF;
  SELECT s."status", s."hwm" INTO out_status, out_hwm
    FROM public."NumberScopeState" s WHERE s."kind" = p_kind AND s."scope" = p_scope;
  IF NOT FOUND THEN
    out_status := NULL; out_hwm := NULL;
  END IF;
  -- RETURNS TABLE is a SET-returning signature: the OUT variables only
  -- materialize a row via RETURN QUERY (a bare RETURN emits an empty set —
  -- the same plpgsql semantics corrected in the RF-2 allocators).
  RETURN QUERY SELECT out_status, out_hwm;
  RETURN;
END
$fn$;

-- §8: migration gate status (read-only, for adoption checks and health views)
CREATE OR REPLACE FUNCTION rf2_migration_gate_status()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  RETURN COALESCE(
    (SELECT jsonb_build_object('gate', g."gate", 'status', g."status", 'reason', g."reason",
                               'evidence', g."evidence", 'updatedAt', g."updatedAt")
       FROM public."NumberMigrationGate" g WHERE g."gate" = 'TEMPORARY_MEMBERSHIP'),
    '{"gate":"TEMPORARY_MEMBERSHIP","status":"ABSENT"}'::jsonb);
END
$fn$;

-- ---------------------------------------------------------------------------
-- 4) §8 closure primitive: ONLY Test Administration (via this definer) closes
--    the migration gate, and ONLY while no temporary membership survives.
--    Refuses (gate stays OPEN) while sanad_migrator / sanad_tool still hold
--    sanad_ledger_owner — the REVOKE-failure path provably blocks adoption.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION rf2_close_migration_gate()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_held bigint;
  v_detail jsonb;
BEGIN
  SELECT count(*), COALESCE(jsonb_agg(DISTINCT g.rolname), '[]'::jsonb)
    INTO v_held, v_detail
    FROM pg_auth_members m
    JOIN pg_roles g ON g.oid = m.member
    JOIN pg_roles r ON r.oid = m.roleid
   WHERE r.rolname = 'sanad_ledger_owner' AND g.rolname IN ('sanad_migrator','sanad_tool');
  IF v_held > 0 THEN
    INSERT INTO public."NumberMigrationGate" ("gate","status","reason","evidence","updatedAt")
    VALUES ('TEMPORARY_MEMBERSHIP', 'OPEN', 'TEMPORARY_MEMBERSHIP_STILL_HELD',
            jsonb_build_object('held_memberships', v_held, 'holders', v_detail, 'utc', now()::text), now())
    ON CONFLICT ("gate") DO UPDATE
      SET "status" = 'OPEN', "reason" = 'TEMPORARY_MEMBERSHIP_STILL_HELD',
          "evidence" = jsonb_build_object('held_memberships', v_held, 'holders', v_detail, 'utc', now()::text),
          "updatedAt" = now();
    RETURN jsonb_build_object(
      'closed', false, 'held_memberships', v_held, 'holders', v_detail,
      'error', 'RF2_TEMPORARY_MEMBERSHIP_UNCLOSED: Test Administration must REVOKE sanad_ledger_owner from the listed roles (as the grantor — PG17 grantor-only rule) and re-run rf2_close_migration_gate()');
  END IF;
  INSERT INTO public."NumberMigrationGate" ("gate","status","reason","evidence","updatedAt")
  VALUES ('TEMPORARY_MEMBERSHIP', 'CLOSED', NULL,
          jsonb_build_object('closed_via', 'rf2_close_migration_gate', 'utc', now()::text), now())
  ON CONFLICT ("gate") DO UPDATE
    SET "status" = 'CLOSED', "reason" = NULL,
        "evidence" = jsonb_build_object('closed_via', 'rf2_close_migration_gate', 'utc', now()::text),
        "updatedAt" = now();
  RETURN jsonb_build_object('closed', true);
END
$fn$;

-- ---------------------------------------------------------------------------
-- 5) report_number_anomaly v2 (§7: hardened search_path; unchanged semantics)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION report_number_anomaly(p_kind text, p_scope text, p_reason text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  IF p_kind NOT IN ('order','quote','invoice','ticket','quoteRequest') THEN
    RAISE EXCEPTION 'INVALID_KIND: %', p_kind;
  END IF;
  UPDATE public."NumberScopeState"
    SET "status" = 'UNVERIFIED', "reason" = p_reason, "updatedAt" = now()
    WHERE "NumberScopeState"."kind" = p_kind AND "NumberScopeState"."scope" = p_scope;
  IF FOUND THEN RETURN true; END IF;
  INSERT INTO public."NumberScopeState" ("id","kind","scope","tenantId","status","hwm","reason","sources")
    VALUES ('nss_' || md5(p_kind || ':' || p_scope), p_kind, p_scope,
            CASE WHEN p_kind = 'quoteRequest'
                 THEN COALESCE((SELECT id FROM public."Tenant" ORDER BY "createdAt" ASC, id ASC LIMIT 1), '')
                 ELSE p_scope END,
            'UNVERIFIED', 0, p_reason,
            jsonb_build_object('origin','ANOMALY_REPORT'))
    ON CONFLICT ("kind","scope") DO UPDATE
      SET "status" = 'UNVERIFIED', "reason" = EXCLUDED."reason", "updatedAt" = now();
  RETURN true;
END
$fn$;

-- ---------------------------------------------------------------------------
-- 6) rf2_backfill_scopes v2 (§9): overflow-safe + complete anomaly report.
--    Report shape v2: anomalies are objects {kind, scope, number, reason};
--    reasons: MALFORMED | FOREIGN_PREFIX | OUT_OF_RANGE. Idempotency and the
--    "never invent, never lower, never count" rules are unchanged.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION rf2_backfill_scopes()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_report jsonb; v_anomalies jsonb; v_overflow jsonb; v_unverified bigint; v_verified bigint;
BEGIN
  -- Evidence rule: live documents, AuditLog meta, SN-Q requestId. Strict numeric
  -- formats only; anything else is REPORTED (never inserted, never invented).
  -- §9: parse through bigint and range-check BEFORE any int cast — a single
  -- anomalous historical row REPORTS instead of aborting the whole deploy.

  INSERT INTO public."NumberLedger" ("id","kind","scope","seq","number","tenantId","year","source")
  SELECT 'nl_' || md5('docs:order:' || t."tenantId" || ':' || t."orderNo"),
         'order', t."tenantId", ((substring(t."orderNo" from '^SO-([0-9]+)$'))::bigint - 1040)::int,
         t."orderNo", t."tenantId", NULL, 'BACKFILL_DOCS'
  FROM public."Order" t
  WHERE t."orderNo" ~ '^SO-[0-9]+$'
    AND (substring(t."orderNo" from '^SO-([0-9]+)$'))::bigint - 1040 BETWEEN 0 AND 2147483647
  ON CONFLICT ("kind","scope","seq") DO NOTHING;

  INSERT INTO public."NumberLedger" ("id","kind","scope","seq","number","tenantId","year","source")
  SELECT 'nl_' || md5('docs:quote:' || t."tenantId" || ':' || t."quoteNo"),
         'quote', t."tenantId", ((substring(t."quoteNo" from '^QT-([0-9]+)$'))::bigint - 2080)::int,
         t."quoteNo", t."tenantId", NULL, 'BACKFILL_DOCS'
  FROM public."Quotation" t
  WHERE t."quoteNo" ~ '^QT-[0-9]+$'
    AND (substring(t."quoteNo" from '^QT-([0-9]+)$'))::bigint - 2080 BETWEEN 0 AND 2147483647
  ON CONFLICT ("kind","scope","seq") DO NOTHING;

  INSERT INTO public."NumberLedger" ("id","kind","scope","seq","number","tenantId","year","source")
  SELECT 'nl_' || md5('docs:invoice:' || t."tenantId" || ':' || t."invoiceNo"),
         'invoice', t."tenantId", ((substring(t."invoiceNo" from '^INV-([0-9]+)$'))::bigint - 3090)::int,
         t."invoiceNo", t."tenantId", NULL, 'BACKFILL_DOCS'
  FROM public."Invoice" t
  WHERE t."invoiceNo" ~ '^INV-[0-9]+$'
    AND (substring(t."invoiceNo" from '^INV-([0-9]+)$'))::bigint - 3090 BETWEEN 0 AND 2147483647
  ON CONFLICT ("kind","scope","seq") DO NOTHING;

  INSERT INTO public."NumberLedger" ("id","kind","scope","seq","number","tenantId","year","source")
  SELECT 'nl_' || md5('docs:ticket:' || t."tenantId" || ':' || t."ticketNo"),
         'ticket', t."tenantId", ((substring(t."ticketNo" from '^TK-([0-9]+)$'))::bigint - 5010)::int,
         t."ticketNo", t."tenantId", NULL, 'BACKFILL_DOCS'
  FROM public."Ticket" t
  WHERE t."ticketNo" ~ '^TK-[0-9]+$'
    AND (substring(t."ticketNo" from '^TK-([0-9]+)$'))::bigint - 5010 BETWEEN 0 AND 2147483647
  ON CONFLICT ("kind","scope","seq") DO NOTHING;

  -- SN-Q (global per year)
  INSERT INTO public."NumberLedger" ("id","kind","scope","seq","number","tenantId","year","source")
  SELECT 'nl_' || md5('docs:snq:' || t."requestId"),
         'quoteRequest', substring(t."requestId" from '^SN-Q-([0-9]{4})-'),
         (substring(t."requestId" from '^SN-Q-[0-9]{4}-([0-9]{6})$'))::int,
         t."requestId", t."tenantId", substring(t."requestId" from '^SN-Q-([0-9]{4})-')::int, 'BACKFILL_DOCS'
  FROM public."QuoteRequest" t
  WHERE t."requestId" ~ '^SN-Q-[0-9]{4}-[0-9]{6}$'
    AND (substring(t."requestId" from '^SN-Q-[0-9]{4}-([0-9]{6})$'))::bigint <= 2147483647
  ON CONFLICT ("kind","scope","seq") DO NOTHING;

  -- Audit evidence: app-path operations carried the document number in meta.
  INSERT INTO public."NumberLedger" ("id","kind","scope","seq","number","tenantId","year","source")
  SELECT 'nl_' || md5('audit:order:' || a.id), 'order', a."tenantId",
         ((substring(a.meta::jsonb->>'orderNo' from '^SO-([0-9]+)$'))::bigint - 1040)::int,
         a.meta::jsonb->>'orderNo', a."tenantId", NULL, 'BACKFILL_AUDIT'
  FROM public."AuditLog" a
  WHERE a.entity = 'Order' AND a."tenantId" IS NOT NULL AND a.meta IS NOT NULL
        AND a.meta::jsonb->>'orderNo' ~ '^SO-[0-9]+$'
        AND (substring(a.meta::jsonb->>'orderNo' from '^SO-([0-9]+)$'))::bigint - 1040 BETWEEN 0 AND 2147483647
  ON CONFLICT ("kind","scope","seq") DO NOTHING;

  INSERT INTO public."NumberLedger" ("id","kind","scope","seq","number","tenantId","year","source")
  SELECT 'nl_' || md5('audit:quote:' || a.id), 'quote', a."tenantId",
         ((substring(a.meta::jsonb->>'quoteNo' from '^QT-([0-9]+)$'))::bigint - 2080)::int,
         a.meta::jsonb->>'quoteNo', a."tenantId", NULL, 'BACKFILL_AUDIT'
  FROM public."AuditLog" a
  WHERE a.entity = 'Quotation' AND a."tenantId" IS NOT NULL AND a.meta IS NOT NULL
        AND a.meta::jsonb->>'quoteNo' ~ '^QT-[0-9]+$'
        AND (substring(a.meta::jsonb->>'quoteNo' from '^QT-([0-9]+)$'))::bigint - 2080 BETWEEN 0 AND 2147483647
  ON CONFLICT ("kind","scope","seq") DO NOTHING;

  INSERT INTO public."NumberLedger" ("id","kind","scope","seq","number","tenantId","year","source")
  SELECT 'nl_' || md5('audit:invoice:' || a.id), 'invoice', a."tenantId",
         ((substring(a.meta::jsonb->>'invoiceNo' from '^INV-([0-9]+)$'))::bigint - 3090)::int,
         a.meta::jsonb->>'invoiceNo', a."tenantId", NULL, 'BACKFILL_AUDIT'
  FROM public."AuditLog" a
  WHERE a.entity = 'Invoice' AND a."tenantId" IS NOT NULL AND a.meta IS NOT NULL
        AND a.meta::jsonb->>'invoiceNo' ~ '^INV-[0-9]+$'
        AND (substring(a.meta::jsonb->>'invoiceNo' from '^INV-([0-9]+)$'))::bigint - 3090 BETWEEN 0 AND 2147483647
  ON CONFLICT ("kind","scope","seq") DO NOTHING;

  INSERT INTO public."NumberLedger" ("id","kind","scope","seq","number","tenantId","year","source")
  SELECT 'nl_' || md5('audit:ticket:' || a.id), 'ticket', a."tenantId",
         ((substring(a.meta::jsonb->>'ticketNo' from '^TK-([0-9]+)$'))::bigint - 5010)::int,
         a.meta::jsonb->>'ticketNo', a."tenantId", NULL, 'BACKFILL_AUDIT'
  FROM public."AuditLog" a
  WHERE a.entity = 'Ticket' AND a."tenantId" IS NOT NULL AND a.meta IS NOT NULL
        AND a.meta::jsonb->>'ticketNo' ~ '^TK-[0-9]+$'
        AND (substring(a.meta::jsonb->>'ticketNo' from '^TK-([0-9]+)$'))::bigint - 5010 BETWEEN 0 AND 2147483647
  ON CONFLICT ("kind","scope","seq") DO NOTHING;

  INSERT INTO public."NumberLedger" ("id","kind","scope","seq","number","tenantId","year","source")
  SELECT 'nl_' || md5('audit:snq:' || a.id), 'quoteRequest',
         substring(a.meta::jsonb->>'requestId' from '^SN-Q-([0-9]{4})-'),
         (substring(a.meta::jsonb->>'requestId' from '^SN-Q-[0-9]{4}-([0-9]{6})$'))::int,
         a.meta::jsonb->>'requestId', a."tenantId",
         substring(a.meta::jsonb->>'requestId' from '^SN-Q-([0-9]{4})-')::int, 'BACKFILL_AUDIT'
  FROM public."AuditLog" a
  WHERE a.entity = 'QuoteRequest' AND a."tenantId" IS NOT NULL AND a.meta IS NOT NULL
        AND a.meta::jsonb->>'requestId' ~ '^SN-Q-[0-9]{4}-[0-9]{6}$'
        AND (substring(a.meta::jsonb->>'requestId' from '^SN-Q-[0-9]{4}-([0-9]{6})$'))::bigint <= 2147483647
  ON CONFLICT ("kind","scope","seq") DO NOTHING;

  -- Scope states: HWM = ledger max (documents+audit are inside the ledger now).
  -- DocCounter above evidence (unexplained burns vs stale-high counter —
  -- indistinguishable from stored evidence) → UNVERIFIED, fail-closed until
  -- privileged reconciliation.
  INSERT INTO public."NumberScopeState" ("id","kind","scope","tenantId","status","hwm","reason","sources")
  SELECT 'nss_' || md5(s.kind || ':' || s.scope), s.kind, s.scope,
         CASE WHEN s.kind = 'quoteRequest'
              THEN COALESCE((SELECT id FROM public."Tenant" ORDER BY "createdAt" ASC, id ASC LIMIT 1), s.scope)
              ELSE s.scope END,
         CASE WHEN COALESCE(c.cur, 0) <= s.hwm THEN 'VERIFIED' ELSE 'UNVERIFIED' END,
         s.hwm,
         CASE WHEN COALESCE(c.cur, 0) > s.hwm THEN 'DOC_COUNTER_ABOVE_EVIDENCE' ELSE NULL END,
         jsonb_build_object('BACKFILL_DOCS', s.nd, 'BACKFILL_AUDIT', s.na, 'counter', c.cur)
  FROM (
    SELECT l."kind", l."scope", max(l."seq") AS hwm,
           count(*) FILTER (WHERE l."source" = 'BACKFILL_DOCS') AS nd,
           count(*) FILTER (WHERE l."source" = 'BACKFILL_AUDIT') AS na
    FROM public."NumberLedger" l GROUP BY l."kind", l."scope"
  ) s
  LEFT JOIN (
    SELECT 'order' AS kind, "tenantId" AS scope, max("current") AS cur FROM public."DocCounter" WHERE counter = 'order' GROUP BY "tenantId"
    UNION ALL SELECT 'quote', "tenantId", max("current") FROM public."DocCounter" WHERE counter = 'quote' GROUP BY "tenantId"
    UNION ALL SELECT 'invoice', "tenantId", max("current") FROM public."DocCounter" WHERE counter = 'invoice' GROUP BY "tenantId"
    UNION ALL SELECT 'ticket', "tenantId", max("current") FROM public."DocCounter" WHERE counter = 'ticket' GROUP BY "tenantId"
    UNION ALL SELECT 'quoteRequest', substring(counter from '^quoteRequest:(.+)$'), max("current")
      FROM public."DocCounter" WHERE counter LIKE 'quoteRequest:%' GROUP BY substring(counter from '^quoteRequest:(.+)$')
  ) c ON c.kind = s.kind AND c.scope = s.scope
  ON CONFLICT ("kind","scope") DO NOTHING;

  -- §9 anomaly report v2 — COMPLETE: every document number that is not NULL and
  -- not strictly conforming is reported, with a precise reason:
  --   MALFORMED       right prefix, wrong body (SO-, SO-abc, SO-1041-2 …)
  --   FOREIGN_PREFIX  a foreign or absent prefix (FOO-1, "x", empty …)
  --   OUT_OF_RANGE    conforming shape beyond the int representable domain
  -- Foreign-prefix numbers cannot collide (different prefix/table) but they
  -- are now VISIBLE to reconciliation instead of silently ignored.
  SELECT coalesce(jsonb_agg(x), '[]'::jsonb) INTO v_anomalies FROM (
    SELECT DISTINCT * FROM (
    SELECT jsonb_build_object('kind','order','scope',t."tenantId",'number',t."orderNo",
           'reason', CASE WHEN t."orderNo" LIKE 'SO-%' THEN 'MALFORMED' ELSE 'FOREIGN_PREFIX' END) AS x
      FROM public."Order" t
     WHERE t."orderNo" IS NOT NULL AND t."orderNo" NOT LIKE 'SO-%' OR (t."orderNo" LIKE 'SO-%' AND t."orderNo" !~ '^SO-[0-9]+$')
    UNION ALL
    SELECT jsonb_build_object('kind','order','scope',t."tenantId",'number',t."orderNo",'reason','OUT_OF_RANGE')
      FROM public."Order" t
     WHERE t."orderNo" ~ '^SO-[0-9]+$'
       AND (substring(t."orderNo" from '^SO-([0-9]+)$'))::bigint - 1040 NOT BETWEEN 0 AND 2147483647
    UNION ALL
    SELECT jsonb_build_object('kind','quote','scope',t."tenantId",'number',t."quoteNo",
           'reason', CASE WHEN t."quoteNo" LIKE 'QT-%' THEN 'MALFORMED' ELSE 'FOREIGN_PREFIX' END)
      FROM public."Quotation" t
     WHERE t."quoteNo" IS NOT NULL AND t."quoteNo" NOT LIKE 'QT-%' OR (t."quoteNo" LIKE 'QT-%' AND t."quoteNo" !~ '^QT-[0-9]+$')
    UNION ALL
    SELECT jsonb_build_object('kind','quote','scope',t."tenantId",'number',t."quoteNo",'reason','OUT_OF_RANGE')
      FROM public."Quotation" t
     WHERE t."quoteNo" ~ '^QT-[0-9]+$'
       AND (substring(t."quoteNo" from '^QT-([0-9]+)$'))::bigint - 2080 NOT BETWEEN 0 AND 2147483647
    UNION ALL
    SELECT jsonb_build_object('kind','invoice','scope',t."tenantId",'number',t."invoiceNo",
           'reason', CASE WHEN t."invoiceNo" LIKE 'INV-%' THEN 'MALFORMED' ELSE 'FOREIGN_PREFIX' END)
      FROM public."Invoice" t
     WHERE t."invoiceNo" IS NOT NULL AND t."invoiceNo" NOT LIKE 'INV-%' OR (t."invoiceNo" LIKE 'INV-%' AND t."invoiceNo" !~ '^INV-[0-9]+$')
    UNION ALL
    SELECT jsonb_build_object('kind','invoice','scope',t."tenantId",'number',t."invoiceNo",'reason','OUT_OF_RANGE')
      FROM public."Invoice" t
     WHERE t."invoiceNo" ~ '^INV-[0-9]+$'
       AND (substring(t."invoiceNo" from '^INV-([0-9]+)$'))::bigint - 3090 NOT BETWEEN 0 AND 2147483647
    UNION ALL
    SELECT jsonb_build_object('kind','ticket','scope',t."tenantId",'number',t."ticketNo",
           'reason', CASE WHEN t."ticketNo" LIKE 'TK-%' THEN 'MALFORMED' ELSE 'FOREIGN_PREFIX' END)
      FROM public."Ticket" t
     WHERE t."ticketNo" IS NOT NULL AND t."ticketNo" NOT LIKE 'TK-%' OR (t."ticketNo" LIKE 'TK-%' AND t."ticketNo" !~ '^TK-[0-9]+$')
    UNION ALL
    SELECT jsonb_build_object('kind','ticket','scope',t."tenantId",'number',t."ticketNo",'reason','OUT_OF_RANGE')
      FROM public."Ticket" t
     WHERE t."ticketNo" ~ '^TK-[0-9]+$'
       AND (substring(t."ticketNo" from '^TK-([0-9]+)$'))::bigint - 5010 NOT BETWEEN 0 AND 2147483647
    UNION ALL
    SELECT jsonb_build_object('kind','quoteRequest','scope',substring(t."requestId" from '^SN-Q-([0-9]{4})-'),'number',t."requestId",
           'reason', CASE WHEN t."requestId" LIKE 'SN-Q-%' THEN 'MALFORMED' ELSE 'FOREIGN_PREFIX' END)
      FROM public."QuoteRequest" t
     WHERE t."requestId" IS NOT NULL AND t."requestId" NOT LIKE 'SN-Q-%' OR (t."requestId" LIKE 'SN-Q-%' AND t."requestId" !~ '^SN-Q-[0-9]{4}-[0-9]{6}$')
    UNION ALL
    SELECT jsonb_build_object('kind','quoteRequest','scope',substring(t."requestId" from '^SN-Q-([0-9]{4})-'),'number',t."requestId",'reason','OUT_OF_RANGE')
      FROM public."QuoteRequest" t
     WHERE t."requestId" ~ '^SN-Q-[0-9]{4}-[0-9]{6}$'
       AND (substring(t."requestId" from '^SN-Q-[0-9]{4}-([0-9]{6})$'))::bigint > 2147483647
    ) d
  ) q;

  SELECT count(*) FILTER (WHERE s."status" = 'UNVERIFIED'), count(*) FILTER (WHERE s."status" = 'VERIFIED')
    INTO v_unverified, v_verified FROM public."NumberScopeState" s;

  v_report := jsonb_build_object(
    'report_version', 2,
    'scopes', (SELECT jsonb_agg(jsonb_build_object('kind', s."kind", 'scope', s."scope", 'status', s."status", 'hwm', s."hwm")) FROM public."NumberScopeState" s),
    'unverified', v_unverified, 'verified', v_verified,
    'anomalies', COALESCE(v_anomalies, '[]'::jsonb));
  RETURN v_report;
END
$fn$;

-- ---------------------------------------------------------------------------
-- 7) Ownership transfer (same model as the RF-2 baseline migration: the NEW
--    owner needs CREATE on the schema for ALTER ... OWNER TO, so the capability
--    is granted here and withdrawn again after the transfers)
-- ---------------------------------------------------------------------------
GRANT CREATE ON SCHEMA public TO sanad_ledger_owner;
ALTER FUNCTION allocate_doc_number(text, text) OWNER TO sanad_ledger_owner;
ALTER FUNCTION allocate_request_number(int) OWNER TO sanad_ledger_owner;
ALTER FUNCTION rf2_scope_gate(text, text) OWNER TO sanad_ledger_owner;
ALTER FUNCTION rf2_migration_gate_status() OWNER TO sanad_ledger_owner;
ALTER FUNCTION rf2_close_migration_gate() OWNER TO sanad_ledger_owner;
ALTER FUNCTION report_number_anomaly(text, text, text) OWNER TO sanad_ledger_owner;
ALTER FUNCTION rf2_backfill_scopes() OWNER TO sanad_ledger_owner;

ALTER TABLE "NumberMigrationGate" OWNER TO sanad_ledger_owner;

-- transfers done → the temporary schema-CREATE capability is withdrawn again
-- (the ledger-owner service role stays NOLOGIN with no schema-CREATE privilege)
REVOKE CREATE ON SCHEMA public FROM sanad_ledger_owner;

-- ---------------------------------------------------------------------------
-- 8) §6 tenant isolation: the application identity loses ALL direct access to
--    the ledger tables (drop the USING(true) policies + revoke the grants).
--    RLS on the new table + policies for backup/audit/owner identities.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS rf2_app_all ON "NumberLedger";
DROP POLICY IF EXISTS rf2_app_all ON "NumberScopeState";
REVOKE ALL ON "NumberLedger", "NumberScopeState" FROM sanad_app;
REVOKE ALL ON "NumberMigrationGate" FROM sanad_app;

ALTER TABLE "NumberMigrationGate" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rf2_backup_read ON "NumberMigrationGate";
CREATE POLICY rf2_backup_read ON "NumberMigrationGate" FOR SELECT TO sanad_backup USING (true);
DROP POLICY IF EXISTS rf2_audit_read ON "NumberMigrationGate";
CREATE POLICY rf2_audit_read ON "NumberMigrationGate" FOR SELECT TO sanad_auditor USING (true);
DROP POLICY IF EXISTS rf2_ledger_owner_read ON "NumberMigrationGate";
CREATE POLICY rf2_ledger_owner_read ON "NumberMigrationGate" FOR SELECT TO sanad_ledger_owner USING (true);
GRANT SELECT ON "NumberMigrationGate" TO sanad_backup, sanad_auditor;

-- ---------------------------------------------------------------------------
-- 9) §7 grants: entry points only; dormant EXECUTE removed; no PUBLIC grants;
--    no SUPERUSER/CREATEDB/BYPASSRLS anywhere.
-- ---------------------------------------------------------------------------
-- the three NEW functions above would otherwise inherit the default PUBLIC
-- EXECUTE (the baseline blanket REVOKE only covered functions that existed
-- then) — revoke PUBLIC first, then grant the intended entry points explicitly
REVOKE ALL ON FUNCTION rf2_scope_gate(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION rf2_migration_gate_status() FROM PUBLIC;
REVOKE ALL ON FUNCTION rf2_close_migration_gate() FROM PUBLIC;
REVOKE ALL ON FUNCTION allocate_doc_number(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION allocate_request_number(int) FROM PUBLIC;
REVOKE ALL ON FUNCTION report_number_anomaly(text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION rf2_backfill_scopes() FROM PUBLIC;
SET ROLE sanad_ledger_owner;
GRANT EXECUTE ON FUNCTION allocate_doc_number(text, text) TO sanad_app;
GRANT EXECUTE ON FUNCTION allocate_request_number(int) TO sanad_app;
GRANT EXECUTE ON FUNCTION rf2_scope_gate(text, text) TO sanad_app;
GRANT EXECUTE ON FUNCTION rf2_migration_gate_status() TO sanad_app;
REVOKE EXECUTE ON FUNCTION report_number_anomaly(text, text, text) FROM sanad_app;
RESET ROLE;

-- ---------------------------------------------------------------------------
-- 10) §9 idempotent backfill re-run (report v2; re-running never mutates)
-- ---------------------------------------------------------------------------
SELECT rf2_backfill_scopes();

-- ---------------------------------------------------------------------------
-- 11) §8 closure attempt + gate recording. The self-REVOKE succeeds only when
--     the migration identity is its own grantor; under the PG17 grantor-only
--     rule (membership granted by Test Administration) it is a no-op warning —
--     so the migration re-checks and RECORDS the verdict: OPEN = release
--     adoption BLOCKED until the grantor revokes and rf2_close_migration_gate()
--     confirms. A REVOKE failure therefore provably prevents adoption.
-- ---------------------------------------------------------------------------
-- The verdict is recorded THROUGH rf2_close_migration_gate() (SECURITY DEFINER,
-- owned by sanad_ledger_owner): it re-checks every temporary membership itself
-- and writes its own table — so the recording works whether or not the
-- self-REVOKE above succeeded (a successful self-REVOKE would otherwise strip
-- the migration identity of the INSERT privilege before the verdict row was
-- written and abort the whole migration).
DO $sep$
BEGIN
  BEGIN
    REVOKE sanad_ledger_owner FROM sanad_migrator;
  EXCEPTION WHEN OTHERS THEN NULL; END;
  BEGIN
    REVOKE sanad_ledger_owner FROM sanad_tool;
  EXCEPTION WHEN OTHERS THEN NULL; END;
  PERFORM rf2_close_migration_gate();
END
$sep$;
