-- ORDER 17-R3 — MIGRATION 10: quotation share payload item order (local correction)
--
-- DEFECT (owner-confirmed for R3):
--   public.sanad_store_quotation_payload(text, text) — created by migration
--   20251229120000_order16dr_identity_plane (migration 7) — aggregates the
--   quotation items with `ORDER BY qi."createdAt", qi."id"`. The QuotationItem
--   table has NO "createdAt" column (model + init migration: id, quotationId,
--   productId, qty, unitPrice, nameAr, nameEn, sku, discount, trainingName,
--   trainingPrice, options). PL/pgSQL plans the statement at first EXECUTION,
--   so migration 7 deployed cleanly but every call fails at runtime with
--   ERROR 42703 (undefined column) — the public share-token print view
--   (app/quote/[number]/page.tsx, SELECT sanad_store_quotation_payload(...))
--   500s for every token, for every quotation state.
--
-- FIX (this migration — CREATE OR REPLACE ONLY; migration 7 is NOT edited):
--   Item order becomes `ORDER BY qi."id"`. "id" is the table's primary key
--   (unique, NOT NULL), so the order is TOTAL and DETERMINISTIC for any
--   result set, and the cuid lexical prefix keeps it a faithful
--   insertion-order approximation. No new column, no backfill, no schema
--   change; formats, keys and payload shape are byte-compatible.
--
--   The same definer (created under `SET ROLE sanad_ledger_owner`) could not
--   read QuotationItem at all — migration 4 (20251226100000_rf2_number_ledger)
--   granted the ledger owner SELECT on "Tenant", "Order", "Quotation",
--   "Invoice", "Ticket", "QuoteRequest", "AuditLog" but NOT on "QuotationItem",
--   so every payload call also fails with ERROR 42501 (permission denied for
--   table QuotationItem). This migration grants SELECT-only on "QuotationItem"
--   to sanad_ledger_owner; RLS still governs every row (fail-closed policy
--   rf2_ledger_owner_read, migration 4), and sanad_app gains nothing.
--
-- PRESERVED CONTRACTS (unchanged by this migration):
--   - SECURITY DEFINER with `SET search_path = public, pg_temp` (pg_temp
--     shadow probe neutralized, unchanged);
--   - share-token verification: the payload is returned ONLY for
--     (quoteNo = p_number AND shareToken = p_token) with status IN
--     ('SENT','VIEWED','ACCEPTED') — DRAFT/REJECTED/EXPIRED and wrong tokens
--     return NULL and the page renders 404; tenant isolation is inherent
--     because the token is unguessable and scoped per document;
--   - privileges: REVOKE from PUBLIC + GRANT EXECUTE to sanad_app are
--     re-affirmed below exactly as migration 7 closed them;
--   - function ownership: CREATE OR REPLACE keeps the existing owner
--     (the migration identity that owns it since migration 7) — no owner
--     transfer, no new grants beyond the re-affirmation;
--   - migrations 1..9 are untouched (append-only correction).

CREATE OR REPLACE FUNCTION public.sanad_store_quotation_payload(p_number text, p_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v jsonb;
BEGIN
  SELECT jsonb_build_object(
    'id', q."id", 'quoteNo', q."quoteNo", 'version', q."version",
    'status', q."status", 'createdAt', q."createdAt", 'validUntil', q."validUntil",
    'customerName', q."customerName", 'company', q."company", 'email', q."email",
    'phone', q."phone", 'city', q."city", 'country', q."country",
    'source', q."source", 'viewedAt', q."viewedAt",
    'subtotal', q."subtotal", 'discount', q."discount", 'couponCode', q."couponCode",
    'shippingCost', q."shippingCost", 'trainingCost', q."trainingCost",
    'tax', q."tax", 'total', q."total", 'notes', q."notes", 'termsAr', q."termsAr",
    'items', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', qi."id", 'nameAr', qi."nameAr", 'sku', qi."sku", 'qty', qi."qty",
        'unitPrice', qi."unitPrice", 'discount', qi."discount",
        'trainingName', qi."trainingName", 'trainingPrice', qi."trainingPrice",
        'productSlug', p."slug") ORDER BY qi."id")
        FROM public."QuotationItem" qi
        LEFT JOIN public."Product" p ON p."id" = qi."productId"
       WHERE qi."quotationId" = q."id"), '[]'::jsonb)
  ) INTO v
  FROM public."Quotation" q
  WHERE q."quoteNo" = p_number AND q."shareToken" = p_token
    AND q."status" IN ('SENT','VIEWED','ACCEPTED');
  RETURN v;
END $f$;

-- The 42501 fix: the definer identity gains SELECT-ONLY on the item table.
-- The fail-closed RLS policy rf2_ledger_owner_read (migration 4) still
-- governs every row; the app identity gains nothing (its tenant-scoped
-- rls16d_child_select_quotationitem policy is untouched).
GRANT SELECT ON public."QuotationItem" TO sanad_ledger_owner;

-- Privilege closure re-affirmation (identical to migration 7's closure):
-- PUBLIC never executes the payload; the app identity executes it only
-- through the guarded share-token print view.
REVOKE ALL ON FUNCTION public.sanad_store_quotation_payload(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sanad_store_quotation_payload(text, text) TO sanad_app;
