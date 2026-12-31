-- ORDER 17 — B1/B2: privileged settlement function for scopes whose runtime
-- DocCounter sits ABOVE the proven evidence High-Water Mark
-- (NumberScopeState.reason = 'DOC_COUNTER_ABOVE_EVIDENCE' → UNVERIFIED,
-- fail-closed). This state arises when a recovered/consolidated database
-- carries a counter that may include allocations whose documents are not
-- present in the recovered evidence (burns that cannot be explained from the
-- backup alone).
--
-- Settlement policy (ORDER 17 §4 — CONSERVATIVE UPPER BOUND):
--   * The runtime counter is TRUSTED as the upper bound and is NEVER lowered
--     (a number that may have been used outside the recovered evidence must
--     never be re-issued).
--   * The seq range strictly between the proven evidence maximum and the
--     counter is recorded in the append-only NumberLedger with source
--     'SETTLEMENT_BURN' — a transparent, NEW audit record of the settlement
--     DECISION (not an invented historical document). Burned numbers are
--     permanently retired: the allocator's evidence-maximum guard then keeps
--     them un-issuable even if a counter row is later lost or lowered.
--   * Every conforming historical document number missing from the ledger is
--     backfilled with source 'SETTLEMENT_DOCS' (ON CONFLICT DO NOTHING —
--     existing ledger rows are never modified; the ledger stays append-only).
--   * Scope state flips UNVERIFIED → VERIFIED with reason=NULL, hwm =
--     GREATEST(hwm_before, evidence maxima) (never lowered), and a 'SETTLEMENT'
--     block merged into `sources` documenting the decision, the evidence and
--     the burned sequences. reconciledAt/reconciledBy are stamped.
--   * Documents, versions, numbers and unique constraints are NEVER touched.
--     Historical migrations are NEVER touched (this is a new, additive
--     migration carrying NO data changes).
--   * Insufficient or inconsistent evidence → typed REFUSED_* verdict with
--     ZERO mutations (fail-closed). The function never guesses.
--
-- Invocation model: Test Administration ONLY (ADR D7 precedent — the same
-- trust model as rf2_backfill_scopes). No EXECUTE grant is given to any
-- application-facing role; the application can neither reach nor clear this
-- state. The caller wraps the single-statement call in its own transaction;
-- any error rolls the settlement back atomically.
--
-- Guard: this migration refuses to install on a database that has not
-- completed the seven historical migrations (defense in depth).
--
-- ORDER 17-R CORRECTION (installability proof, non-superuser management
-- identity): the previous revision assumed the deploying identity still held
-- the one-time sanad_ledger_owner membership when it reached ALTER FUNCTION
-- OWNER. That assumption holds for a superuser deploy and for a STAGED
-- deploy, but a single-shot deploy of migrations 1..8 as a non-superuser
-- Supabase-like identity fails: migrations 4 and 5 SELF-REVOKE the one-time
-- membership at their ends (by design), so migration 8 reached ALTER OWNER
-- without membership and died on a generic PostgreSQL error. Correction:
--   * the guard below now VERIFIES the membership explicitly and fails with
--     an actionable message BEFORE any object is created;
--   * a post-install verification block proves ownership/privileges after
--     success (fail-closed);
--   * the temporary-privilege contract is documented here.
-- Temporary-privilege contract (ADR D5/D7 model — all five properties hold):
--   SPECIFIC   : exactly one role membership (sanad_ledger_owner) for exactly
--                the migrating role, WITH ADMIN OPTION, nothing else;
--   DOCUMENTED : this header + SANAD-ORDER17-R-MIGRATION-REVIEW.md runbook;
--   MINIMAL    : no superuser, no CREATEROLE, no CREATEDB, no BYPASSRLS is
--                ever granted; CREATE on public comes from database
--                ownership on Supabase (pg_database_owner), not from a grant;
--   REVOCABLE  : closed by the post-deploy closure (REVOKE as the grantor or
--                as the ADMIN OPTION holder — PG16+/17 semantics), also
--                self-revoked by migrations 4 and 5 for their own windows;
--   VERIFIED   : the guard below verifies presence BEFORE the change, the
--                post-install block verifies the result AFTER success, and
--                the closure sequence verifies absence after revocation.
-- Supabase-like operator sequence (non-superuser, db-owner migrator):
--   1) Test Administration provisions the gate roles (cluster-wide) and
--      grants sanad_ledger_owner TO sanad_migrator WITH ADMIN OPTION;
--   2) deploy migrations 1..7 (migration 4 self-revokes the membership;
--      migrations 5..7 need none);
--   3) Test Administration re-grants the membership;
--   4) deploy migration 8 (this file);
--   5) closure: REVOKE the membership and run rf2_close_migration_gate()
--      (must return CLOSED) — verified by the ORDER 17-R proof harness.
-- Ownership-transfer window (same pattern the historical migrations use
-- internally — rf2_number_ledger GRANT/REVOKE pair, rf2_hardening pair,
-- identity-plane pair): ALTER ... OWNER TO requires the NEW owner to hold
-- CREATE on the object's schema. sanad_ledger_owner does NOT hold it between
-- migrations (by design), so this migration grants it immediately before the
-- ALTER and revokes it immediately after — SPECIFIC, MINIMAL, REVOCABLE,
-- VERIFIED, and self-sufficient for both a superuser deploy (CI) and a
-- non-superuser Supabase-like deploy (db-owner migrator, whose CREATE on
-- public via pg_database_owner carries the grant option needed to issue
-- this temporary GRANT — proven by the ORDER 17-R proof harness).
-- SHA256 history: old 557eedccf7f4ce406949e8d62e66de4ffaf93b388e070a56d6e62ef4386699e1
--                 (corrected below — never applied to any permanent environment,
--                  CLOUD APPLY = HOLD by owner authorization)

DO $guard$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sanad_ledger_owner') THEN
    RAISE EXCEPTION 'RF2_PROVISIONING_REQUIRED: role sanad_ledger_owner (NOLOGIN) must exist (ADR D5)';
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
  IF (SELECT count(*) FROM "_prisma_migrations"
      WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) < 7 THEN
    RAISE EXCEPTION 'ORDER17_SETTLEMENT_INSTALL_REFUSED: the seven historical migrations must be applied first';
  END IF;
  -- ORDER 17-R: the deploying identity must hold the one-time membership NOW
  -- (migrations 4 and 5 self-revoked theirs; a superuser passes trivially).
  IF NOT pg_has_role('sanad_ledger_owner', 'member') THEN
    RAISE EXCEPTION 'ORDER17_MEMBERSHIP_REQUIRED: the migration identity does not hold its one-time membership in sanad_ledger_owner — have Test Administration GRANT sanad_ledger_owner TO <migration-role> WITH ADMIN OPTION before deploying this migration (staged Supabase runbook); the membership is revoked again by the post-deploy closure';
  END IF;
END
$guard$;

CREATE OR REPLACE FUNCTION settle_doc_counter_scope(
  p_kind text,
  p_scope text,
  p_settled_by text
)
RETURNS TABLE (out_verdict text, out_detail jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  -- kind mapping ---------------------------------------------------------------
  v_pref text; v_off int; v_tbl text; v_col text; v_is_request boolean := false;
  -- scope state ------------------------------------------------------------------
  v_state_id text; v_status text; v_hwm int; v_reason text; v_sources text;
  v_tenant_ok boolean;
  -- document evidence --------------------------------------------------------------
  v_pat text; v_rx text;
  v_doc_rows bigint; v_doc_distinct int; v_docmax bigint;
  v_seqs bigint[]; v_missing bigint[]; v_neg bigint[]; v_toobig bigint[];
  v_invalid_count bigint; v_invalid_sample text[];
  v_dup_numbers text[]; v_fam_checked int := 0;
  -- revision family scratch ----------------------------------------------------------
  v_fam text; v_minv int; v_maxv int; v_distinct_v int; v_famrows bigint;
  v_root_id text; v_root_ok boolean;
  -- ledger / counter ------------------------------------------------------------------
  v_ledger_rows bigint; v_ledgermax int; v_bad_ledger jsonb;
  v_counter int;
  -- settlement ------------------------------------------------------------------------
  v_evidencemax int; v_burns bigint[]; v_burn_inserted int := 0; v_doc_inserted int := 0;
  v_hwm_after int; v_next_seq int; v_next_number text;
  v_anchor text;
  v_before jsonb; v_detail jsonb;
BEGIN
  ------------------------------------------------------------------ inputs --
  IF p_kind IS NULL OR btrim(p_kind) = '' THEN
    RAISE EXCEPTION 'INVALID_KIND';
  END IF;
  IF p_scope IS NULL OR btrim(p_scope) = '' THEN
    RAISE EXCEPTION 'INVALID_SCOPE';
  END IF;
  IF p_settled_by IS NULL OR btrim(p_settled_by) = '' THEN
    RAISE EXCEPTION 'INVALID_SETTLED_BY: settlement must record who settled the scope';
  END IF;

  IF p_kind = 'quoteRequest' THEN
    -- global SN-Q year scope: no numeric offset, 6-digit seq inside the id
    v_is_request := true;
    v_tbl := 'QuoteRequest'; v_col := 'requestId';
    IF p_scope !~ '^[0-9]{4}$' THEN
      RAISE EXCEPTION 'INVALID_SCOPE: quoteRequest scope is the 4-digit year';
    END IF;
    v_pat := 'SN-Q-' || p_scope || '-%';
    v_rx  := '^SN-Q-' || p_scope || '-([0-9]{6})$';
  ELSIF p_kind IN ('order','quote','invoice','ticket') THEN
    v_pref := CASE p_kind WHEN 'order' THEN 'SO' WHEN 'quote' THEN 'QT'
                          WHEN 'invoice' THEN 'INV' ELSE 'TK' END;
    v_off  := CASE p_kind WHEN 'order' THEN 1040 WHEN 'quote' THEN 2080
                          WHEN 'invoice' THEN 3090 ELSE 5010 END;
    v_tbl  := CASE p_kind WHEN 'order' THEN 'Order' WHEN 'quote' THEN 'Quotation'
                          WHEN 'invoice' THEN 'Invoice' ELSE 'Ticket' END;
    v_col  := CASE p_kind WHEN 'order' THEN 'orderNo' WHEN 'quote' THEN 'quoteNo'
                          WHEN 'invoice' THEN 'invoiceNo' ELSE 'ticketNo' END;
    v_pat  := v_pref || '-%';
    v_rx   := '^' || v_pref || '-([0-9]+)$';
  ELSE
    RAISE EXCEPTION 'INVALID_KIND: %', p_kind;
  END IF;

  ------------------------------------------------------------- scope state --
  -- ORDER 17-R2 §3: FOR UPDATE serializes concurrent settlements of the SAME
  -- scope: the second worker blocks here until the first commits, then re-reads
  -- the committed row (READ COMMITTED EvalPlanQual) and sees VERIFIED ->
  -- ALREADY_CONSISTENT. Without the row lock two workers could both proceed on
  -- the stale UNVERIFIED snapshot; burns stayed correct only via the ledger
  -- unique constraint (second worker reported SETTLED with 0 inserted rows).
  SELECT s.id, s.status, s.hwm, s.reason, s.sources
    INTO v_state_id, v_status, v_hwm, v_reason, v_sources
    FROM "NumberScopeState" s WHERE s.kind = p_kind AND s.scope = p_scope
    FOR UPDATE;
  IF NOT FOUND THEN
    v_detail := jsonb_build_object('policy', 'CONSERVATIVE_UPPER_BOUND',
      'why', 'no scope state row exists; fresh-scope auto-provisioning owns that path — nothing to settle');
    RETURN QUERY SELECT 'REFUSED_STATE_ABSENT'::text, v_detail;
    RETURN;
  END IF;
  v_before := jsonb_build_object('status', v_status, 'hwm', v_hwm,
                                 'reason', v_reason, 'sources', v_sources);
  IF v_status = 'VERIFIED' THEN
    v_detail := jsonb_build_object('state_before', v_before,
      'why', 'scope already VERIFIED — settlement is a no-op (idempotent re-run)');
    RETURN QUERY SELECT 'ALREADY_CONSISTENT'::text, v_detail;
    RETURN;
  END IF;
  IF v_status <> 'UNVERIFIED' OR v_reason IS DISTINCT FROM 'DOC_COUNTER_ABOVE_EVIDENCE' THEN
    v_detail := jsonb_build_object('state_before', v_before,
      'why', 'this tool settles ONLY UNVERIFIED scopes whose reason is DOC_COUNTER_ABOVE_EVIDENCE; every other cause requires its own privileged procedure');
    RETURN QUERY SELECT 'REFUSED_STATE_NOT_SETTLEABLE'::text, v_detail;
    RETURN;
  END IF;

  ------------------------------------------------------- tenant existence --
  IF v_is_request THEN
    SELECT EXISTS (SELECT 1 FROM "Tenant") INTO v_tenant_ok;
  ELSE
    SELECT EXISTS (SELECT 1 FROM "Tenant" WHERE id = p_scope) INTO v_tenant_ok;
  END IF;
  IF NOT v_tenant_ok THEN
    RETURN QUERY SELECT 'REFUSED_TENANT_ABSENT'::text, jsonb_build_object('scope', p_scope);
    RETURN;
  END IF;

  ------------------------------------------------------ document evidence --
  -- strict numeric parse (never a row count); non-conforming numbers never
  -- drive the sequence — they REFUSE the settlement (ORDER 17 §2 B7).
  IF v_is_request THEN
    SELECT count(*),
           count(*) FILTER (WHERE "requestId" LIKE v_pat AND "requestId" !~ v_rx),
           coalesce((array_agg(DISTINCT "requestId")
                     FILTER (WHERE "requestId" LIKE v_pat AND "requestId" !~ v_rx))[1:5],
                    ARRAY[]::text[]),
           coalesce(array_agg(DISTINCT (substring("requestId" from v_rx))::bigint),
                    ARRAY[]::bigint[])
      INTO v_doc_rows, v_invalid_count, v_invalid_sample, v_seqs
      FROM "QuoteRequest" WHERE "requestId" LIKE v_pat;
  ELSE
    EXECUTE format(
      'SELECT count(*),
              count(*) FILTER (WHERE %I LIKE %L AND %I !~ %L),
              coalesce((array_agg(DISTINCT %I)
                        FILTER (WHERE %I LIKE %L AND %I !~ %L))[1:5], ARRAY[]::text[]),
              coalesce(array_agg(DISTINCT ((substring(%I from %L))::bigint - %s)), ARRAY[]::bigint[])
         FROM %I WHERE "tenantId" = %L AND %I LIKE %L',
      v_col, v_pat, v_col, v_rx,
      v_col, v_col, v_pat, v_col, v_rx,
      v_col, v_rx, v_off, v_tbl, p_scope, v_col, v_pat)
      INTO v_doc_rows, v_invalid_count, v_invalid_sample, v_seqs;
  END IF;

  IF v_invalid_count > 0 THEN
    v_detail := jsonb_build_object('state_before', v_before,
      'evidence', jsonb_build_object('invalid_format_count', v_invalid_count,
                                     'invalid_format_sample', to_jsonb(v_invalid_sample)),
      'why', 'unparseable document-like numbers present: settlement refuses rather than guess (ORDER 17 §2)');
    RETURN QUERY SELECT 'REFUSED_INVALID_FORMAT'::text, v_detail;
    RETURN;
  END IF;

  v_doc_distinct := COALESCE(array_length(v_seqs, 1), 0);
  SELECT max(u.s) INTO v_docmax FROM unnest(v_seqs) AS u(s);
  -- range sanity: negative or int-overflow sequences are anomalies, never data
  -- (ORDER 17-R2 §3: each class gets its own FILTER — previously v_neg collected
  -- BOTH classes, making REFUSED_SEQ_OUT_OF_RANGE unreachable and misreporting
  -- overflow sequences as BELOW_OFFSET; the refusal was always fail-closed,
  -- only the verdict semantics were wrong)
  SELECT array_agg(u.s) FILTER (WHERE u.s < 0),
         array_agg(u.s) FILTER (WHERE u.s > 2147483647)
    INTO v_neg, v_toobig FROM unnest(v_seqs) AS u(s);
  IF v_neg IS NOT NULL THEN
    RETURN QUERY SELECT 'REFUSED_SEQ_BELOW_OFFSET'::text,
      jsonb_build_object('offending_seqs', to_jsonb(v_neg));
    RETURN;
  END IF;
  IF v_toobig IS NOT NULL THEN
    RETURN QUERY SELECT 'REFUSED_SEQ_OUT_OF_RANGE'::text,
      jsonb_build_object('offending_seqs', to_jsonb(v_toobig));
    RETURN;
  END IF;
  v_docmax := CASE WHEN v_docmax IS NULL THEN 0 ELSE v_docmax::int END;

  -- evidence completeness: every seq in 0..docmax must be present (gaps = 0)
  -- (doc kinds are 0-based from the offset; SN-Q request ids are 1-based)
  SELECT array_agg(g.s) INTO v_missing
    FROM generate_series(CASE WHEN v_is_request THEN 1 ELSE 0 END, v_docmax::bigint) AS g(s)
   WHERE NOT (g.s = ANY(v_seqs));
  IF v_missing IS NOT NULL THEN
    v_detail := jsonb_build_object('state_before', v_before,
      'evidence', jsonb_build_object('docmax', v_docmax, 'missing_seqs', to_jsonb(v_missing)),
      'why', 'document evidence has gaps: the recovered backup is incomplete — settlement refuses (ORDER 17 §2)');
    RETURN QUERY SELECT 'REFUSED_EVIDENCE_GAP'::text, v_detail;
    RETURN;
  END IF;

  --------------------------------------------------- duplicates / revisions --
  IF v_is_request THEN
    SELECT count(*) INTO v_famrows FROM (
      SELECT "requestId" FROM "QuoteRequest"
       WHERE "requestId" LIKE v_pat
       GROUP BY "requestId" HAVING count(*) > 1) d;
    IF v_famrows > 0 THEN
      RETURN QUERY SELECT 'REFUSED_DUPLICATE_NUMBER'::text,
        jsonb_build_object('duplicate_count', v_famrows);
      RETURN;
    END IF;
  ELSIF p_kind = 'quote' THEN
    -- multi-row numbers are legal ONLY as valid revision families:
    -- exactly one ORIGINAL (version = 1, rootId IS NULL) and every revision
    -- (version > 1) chaining rootId to that ORIGINAL, same tenant, versions 1..N
    FOR v_fam IN
      SELECT q."quoteNo" FROM "Quotation" q
       WHERE q."tenantId" = p_scope AND q."quoteNo" LIKE 'QT-%'
       GROUP BY q."quoteNo" HAVING count(*) > 1
    LOOP
      v_fam_checked := v_fam_checked + 1;
      SELECT min("version"), max("version"), count(DISTINCT "version"), count(*)
        INTO v_minv, v_maxv, v_distinct_v, v_famrows
        FROM "Quotation" WHERE "tenantId" = p_scope AND "quoteNo" = v_fam;
      IF v_minv <> 1 OR v_maxv <> v_famrows OR v_distinct_v <> v_famrows THEN
        RETURN QUERY SELECT 'REFUSED_INVALID_REVISION_CHAIN'::text,
          jsonb_build_object('quoteNo', v_fam, 'versions_min', v_minv,
                             'versions_max', v_maxv, 'rows', v_famrows,
                             'why', 'versions must be exactly 1..N, one row per version');
        RETURN;
      END IF;
      SELECT id, ("rootId" IS NULL) INTO v_root_id, v_root_ok
        FROM "Quotation"
       WHERE "tenantId" = p_scope AND "quoteNo" = v_fam AND "version" = 1;
      IF NOT v_root_ok THEN
        RETURN QUERY SELECT 'REFUSED_INVALID_REVISION_CHAIN'::text,
          jsonb_build_object('quoteNo', v_fam,
            'why', 'ORIGINAL (version=1) must have rootId NULL');
        RETURN;
      END IF;
      IF EXISTS (SELECT 1 FROM "Quotation"
                  WHERE "tenantId" = p_scope AND "quoteNo" = v_fam
                    AND "version" > 1 AND ("rootId" IS NULL OR "rootId" <> v_root_id)) THEN
        RETURN QUERY SELECT 'REFUSED_INVALID_REVISION_CHAIN'::text,
          jsonb_build_object('quoteNo', v_fam,
            'why', 'every revision must chain rootId to the ORIGINAL row id');
        RETURN;
      END IF;
    END LOOP;
  END IF;

  IF p_kind IN ('order','invoice','ticket') THEN
    EXECUTE format(
      'SELECT coalesce(array_agg(no), ARRAY[]::text[]) FROM (
         SELECT %I AS no FROM %I WHERE "tenantId" = %L AND %I LIKE %L
         GROUP BY %I HAVING count(*) > 1) d',
      v_col, v_tbl, p_scope, v_col, v_pat, v_col)
      INTO v_dup_numbers;
    IF array_length(v_dup_numbers, 1) > 0 THEN
      RETURN QUERY SELECT 'REFUSED_DUPLICATE_NUMBER'::text,
        jsonb_build_object('duplicates', to_jsonb(v_dup_numbers),
        'why', 'these document kinds have no revision model — one row per number');
      RETURN;
    END IF;
  END IF;

  ------------------------------------------------------------ ledger trust --
  SELECT count(*), max(seq) INTO v_ledger_rows, v_ledgermax
    FROM "NumberLedger" l WHERE l.kind = p_kind AND l.scope = p_scope;
  -- every ledger row must agree with the canonical number format for its seq
  IF v_is_request THEN
    SELECT jsonb_agg(jsonb_build_object('seq', l.seq, 'number', l.number))
      INTO v_bad_ledger FROM "NumberLedger" l
     WHERE l.kind = p_kind AND l.scope = p_scope
       AND l.number IS DISTINCT FROM 'SN-Q-' || p_scope || '-' || lpad(l.seq::text, 6, '0');
  ELSE
    SELECT jsonb_agg(jsonb_build_object('seq', l.seq, 'number', l.number))
      INTO v_bad_ledger FROM "NumberLedger" l
     WHERE l.kind = p_kind AND l.scope = p_scope
       AND l.number IS DISTINCT FROM v_pref || '-' || (v_off + l.seq)::text;
  END IF;
  IF v_bad_ledger IS NOT NULL THEN
    RETURN QUERY SELECT 'REFUSED_UNTRUSTED_LEDGER'::text,
      jsonb_build_object('offending_rows', v_bad_ledger,
      'why', 'a ledger row whose number disagrees with its seq is corrupt evidence (ORDER 17 §2)');
    RETURN;
  END IF;

  -- scope HWM must be provable from ledger/document evidence (never invented)
  IF v_hwm > GREATEST(COALESCE(v_docmax, 0), COALESCE(v_ledgermax, 0)) THEN
    RETURN QUERY SELECT 'REFUSED_HWM_UNPROVABLE'::text,
      jsonb_build_object('state_hwm', v_hwm, 'docmax', v_docmax, 'ledgermax', v_ledgermax,
      'why', 'the scope HWM claims numbers with no document or ledger evidence');
    RETURN;
  END IF;

  ---------------------------------------------------------- runtime counter --
  IF v_is_request THEN
    SELECT id INTO v_anchor FROM "Tenant" ORDER BY "createdAt" ASC, id ASC LIMIT 1;
    SELECT c."current" INTO v_counter FROM "DocCounter" c
     WHERE c."tenantId" = v_anchor AND c.counter = 'quoteRequest:' || p_scope;
  ELSE
    SELECT c."current" INTO v_counter FROM "DocCounter" c
     WHERE c."tenantId" = p_scope AND c.counter = p_kind;
  END IF;
  IF v_counter IS NULL THEN
    RETURN QUERY SELECT 'REFUSED_COUNTER_ABSENT'::text,
      jsonb_build_object('why', 'no runtime counter row although the scope state claims DOC_COUNTER_ABOVE_EVIDENCE');
    RETURN;
  END IF;
  IF v_counter <= GREATEST(COALESCE(v_docmax, 0), COALESCE(v_ledgermax, 0), COALESCE(v_hwm, 0)) THEN
    RETURN QUERY SELECT 'REFUSED_STATE_STALE'::text,
      jsonb_build_object('counter', v_counter, 'docmax', v_docmax,
                         'ledgermax', v_ledgermax, 'hwm', v_hwm,
      'why', 'counter is no longer above the evidence maximum — the UNVERIFIED state is stale; re-run the backfill report instead');
    RETURN;
  END IF;

  ------------------------------------------------------------- settlement --
  v_evidencemax := GREATEST(COALESCE(v_docmax, 0), COALESCE(v_ledgermax, 0));
  -- conservative burn range: (evidence max … counter] — numbers the allocator
  -- will skip because it jumps to counter+1; recorded permanently
  -- ORDER 17-R2 §3 (large-range reservation control): the burn range is
  -- CAPPED — a counter racing far above the evidence (corruption, restore
  -- bug, malicious edit) must NOT turn settlement into an unbounded bulk
  -- insert. The refusal is fail-closed and actionable: the operator re-verifies
  -- the evidence and, if the gap is genuinely legitimate, burns it in staged
  -- privileged batches (its own procedure), never through this tool.
  IF (v_counter::bigint - v_evidencemax::bigint) > 100000 THEN
    RETURN QUERY SELECT 'REFUSED_BURN_RANGE_EXCESSIVE'::text,
      jsonb_build_object('burn_range_size', (v_counter::bigint - v_evidencemax::bigint),
        'cap', 100000, 'evidencemax', v_evidencemax, 'counter', v_counter,
        'why', 'burn range exceeds the controlled cap — settlement refuses rather than bulk-insert an unbounded audit range (ORDER 17-R2 §3)');
    RETURN;
  END IF;
  SELECT array_agg(g.s) INTO v_burns
    FROM generate_series(v_evidencemax::bigint + 1, v_counter::bigint) AS g(s);
  v_hwm_after := GREATEST(COALESCE(v_hwm, 0), v_evidencemax);

  -- 1) backfill missing document ledger rows (append-only; existing rows never modified)
  IF v_is_request THEN
    INSERT INTO "NumberLedger" ("id","kind","scope","seq","number","tenantId","year","source")
    SELECT 'nl_' || md5(p_kind || ':' || p_scope || ':SETTLEMENT_DOCS:' || s.seq::text),
           p_kind, p_scope, s.seq::int,
           'SN-Q-' || p_scope || '-' || lpad(s.seq::text, 6, '0'),
           v_anchor, p_scope::int, 'SETTLEMENT_DOCS'
      FROM (SELECT DISTINCT (substring("requestId" from v_rx))::bigint AS seq
              FROM "QuoteRequest" WHERE "requestId" LIKE v_pat) s
    ON CONFLICT ("kind","scope","seq") DO NOTHING;
    GET DIAGNOSTICS v_doc_inserted = ROW_COUNT;
  ELSE
    EXECUTE format(
      'WITH ins AS (
         INSERT INTO "NumberLedger" ("id","kind","scope","seq","number","tenantId","year","source")
         SELECT ''nl_'' || md5(%L || '':'' || %L || '':SETTLEMENT_DOCS:'' || s.seq::text),
                %L, %L, s.seq::int, %L || (%s + s.seq)::text, %L, NULL, ''SETTLEMENT_DOCS''
           FROM (SELECT DISTINCT ((substring(%I from %L))::bigint - %s) AS seq
                   FROM %I WHERE "tenantId" = %L AND %I LIKE %L) s
         ON CONFLICT ("kind","scope","seq") DO NOTHING
         RETURNING 1)
       SELECT count(*) FROM ins',
      p_kind, p_scope, p_kind, p_scope, v_pref, v_off, p_scope,
      v_col, v_rx, v_off, v_tbl, p_scope, v_col, v_pat)
      INTO v_doc_inserted;
  END IF;

  -- 2) record the conservative burns permanently (append-only audit of the DECISION)
  IF v_is_request THEN
    INSERT INTO "NumberLedger" ("id","kind","scope","seq","number","tenantId","year","source")
    SELECT 'nl_' || md5(p_kind || ':' || p_scope || ':SETTLEMENT_BURN:' || u.s::text),
           p_kind, p_scope, u.s::int,
           'SN-Q-' || p_scope || '-' || lpad(u.s::text, 6, '0'),
           v_anchor, p_scope::int, 'SETTLEMENT_BURN'
      FROM unnest(COALESCE(v_burns, ARRAY[]::bigint[])) AS u(s)
    ON CONFLICT ("kind","scope","seq") DO NOTHING;
  ELSE
    INSERT INTO "NumberLedger" ("id","kind","scope","seq","number","tenantId","year","source")
    SELECT 'nl_' || md5(p_kind || ':' || p_scope || ':SETTLEMENT_BURN:' || u.s::text),
           p_kind, p_scope, u.s::int, v_pref || '-' || (v_off + u.s)::text, p_scope, NULL, 'SETTLEMENT_BURN'
      FROM unnest(COALESCE(v_burns, ARRAY[]::bigint[])) AS u(s)
    ON CONFLICT ("kind","scope","seq") DO NOTHING;
  END IF;
  GET DIAGNOSTICS v_burn_inserted = ROW_COUNT;

  -- 3) flip the scope state VERIFIED; hwm never lowered; full audit block
  UPDATE "NumberScopeState" s
     SET status = 'VERIFIED',
         hwm = v_hwm_after,
         reason = NULL,
         sources = (COALESCE(NULLIF(s.sources, '')::jsonb, '{}'::jsonb)
                    || jsonb_build_object('SETTLEMENT', jsonb_build_object(
                        'policy', 'CONSERVATIVE_UPPER_BOUND',
                        'settledBy', p_settled_by,
                        'settledAtUtc', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                        'tool', 'settle_doc_counter_scope@20251231000000_order17_settlement_function',
                        'evidence', jsonb_build_object(
                          'doc_rows', v_doc_rows, 'distinct_numbers', v_doc_distinct,
                          'docmax', v_docmax, 'invalid_format', v_invalid_count, 'gaps', 0,
                          'ledger_rows_before', v_ledger_rows, 'ledgermax_before', v_ledgermax,
                          'revision_families_checked', v_fam_checked),
                        'counter_preserved', v_counter,
                        'burned_seqs', to_jsonb(COALESCE(v_burns, ARRAY[]::bigint[])),
                        'burned_numbers', (SELECT coalesce(jsonb_agg(
                            CASE WHEN v_is_request
                                 THEN 'SN-Q-' || p_scope || '-' || lpad(u.b::text, 6, '0')
                                 ELSE v_pref || '-' || (v_off + u.b)::text END), '[]'::jsonb)
                            FROM unnest(COALESCE(v_burns, ARRAY[]::bigint[])) AS u(b)))))::text,
         "reconciledAt" = now(),
         "reconciledBy" = p_settled_by,
         "updatedAt" = now()
   WHERE s.id = v_state_id;

  v_next_seq := GREATEST(v_counter + 1, v_evidencemax + 1);
  IF v_is_request THEN
    v_next_number := 'SN-Q-' || p_scope || '-' || lpad(v_next_seq::text, 6, '0');
  ELSE
    v_next_number := v_pref || '-' || (v_off + v_next_seq)::text;
  END IF;

  v_detail := jsonb_build_object(
    'policy', 'CONSERVATIVE_UPPER_BOUND',
    'state_before', v_before,
    'state_after', jsonb_build_object('status', 'VERIFIED', 'hwm', v_hwm_after, 'reason', NULL),
    'evidence', jsonb_build_object(
      'doc_rows', v_doc_rows, 'distinct_numbers', v_doc_distinct, 'docmax', v_docmax,
      'invalid_format', v_invalid_count, 'gaps', 0,
      'ledger_rows_before', v_ledger_rows, 'ledgermax_before', v_ledgermax,
      'revision_families_checked', v_fam_checked),
    'counter_preserved', v_counter,
    'ledger_doc_rows_inserted', v_doc_inserted,
    'ledger_burn_rows_inserted', v_burn_inserted,
    'burned_seqs', to_jsonb(COALESCE(v_burns, ARRAY[]::bigint[])),
    'expected_next', jsonb_build_object('seq', v_next_seq, 'number', v_next_number));

  RETURN QUERY SELECT 'SETTLED'::text, v_detail;
  RETURN;
END
$fn$;

-- Temporary CREATE-on-public window for the NEW owner (ownership-transfer
-- requirement), identical to the pattern inside migrations 4/5/7:
GRANT CREATE ON SCHEMA public TO sanad_ledger_owner;

ALTER FUNCTION settle_doc_counter_scope(text, text, text) OWNER TO sanad_ledger_owner;

-- Test-Administration-only entry point (ADR D7): no EXECUTE for any
-- application-facing role, no PUBLIC grant (PUBLIC was already revoked for
-- functions by the RF-2 migration; restated for audit clarity).
REVOKE ALL ON FUNCTION settle_doc_counter_scope(text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION settle_doc_counter_scope(text, text, text) FROM sanad_app;

-- the ownership-transfer window closes immediately (self-cleaning):
REVOKE CREATE ON SCHEMA public FROM sanad_ledger_owner;

-- ORDER 17-R — post-install verification (fail-closed, verified after
-- success): ownership, SECURITY DEFINER, and the app-unreachable contract
-- are proven INSIDE the migration, not assumed.
DO $order17verify$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_roles r ON r.oid = p.proowner
     WHERE p.proname = 'settle_doc_counter_scope'
       AND r.rolname = 'sanad_ledger_owner') THEN
    RAISE EXCEPTION 'ORDER17_VERIFY_FAILED: settle_doc_counter_scope is not owned by sanad_ledger_owner';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc
     WHERE proname = 'settle_doc_counter_scope' AND prosecdef) THEN
    RAISE EXCEPTION 'ORDER17_VERIFY_FAILED: settle_doc_counter_scope must be SECURITY DEFINER';
  END IF;
  IF has_function_privilege('sanad_app', 'settle_doc_counter_scope(text, text, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'ORDER17_VERIFY_FAILED: sanad_app must not hold EXECUTE on the settlement tool';
  END IF;
  IF has_function_privilege('public', 'settle_doc_counter_scope(text, text, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'ORDER17_VERIFY_FAILED: PUBLIC must not hold EXECUTE on the settlement tool';
  END IF;
  IF has_schema_privilege('sanad_ledger_owner', 'public', 'CREATE') THEN
    RAISE EXCEPTION 'ORDER17_VERIFY_FAILED: the temporary CREATE on public must be revoked from sanad_ledger_owner after the ownership transfer';
  END IF;
END
$order17verify$;
