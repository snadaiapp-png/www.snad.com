-- ORDER 16D — DB-layer tenant isolation (RLS) + restricted identity plane.
--
-- Authority: ORDER 16D §8 (RLS-01..07), §10 (Prisma/RLS binding rules).
-- Supersedes the ADR §7 "app-layer tenancy only" model, registered by ORDER 16C
-- as decision surface R-11 and mandated by ORDER 16D as a tenant-scoped RLS change.
--
-- Design (docs/commercial-launch/15-ADR-16D-DB-TENANT-RLS.md):
--   * FORCE ROW LEVEL SECURITY on every application table: the table owner no
--     longer bypasses RLS (ORDER 16D §10 prohibits owner-bypass).
--   * One login identity for the application (sanad_app — unchanged from the
--     ADR §7 trust model). Scope travels via the connection string
--     `options=-c app.tenant_id=<scope>`, set by server code from the verified
--     session — never from a client-supplied field. Scopes: "<tenantId>" |
--     "*" (platform administration) | unset (unauthenticated/public).
--   * app.tenant_id is NOT treated as sole identity proof (ORDER 16D §10): the
--     app-layer session derivation stays authoritative; the DB layer is the
--     second containment layer. Fail-closed: unset scope denies tenant data.
--   * The auth/session plane moves to SECURITY DEFINER functions owned by
--     sanad_ledger_owner (NOLOGIN, no elevated attributes): password hashes
--     are never SELECT-able by sanad_app (RLS-01); Session rows are never
--     directly readable/writable by sanad_app (RLS-04).
--   * Per-command policies: AuditLog is append-only for the app (no
--     UPDATE/DELETE policy => refused). Number tables keep ZERO application
--     privileges (RF-2 HARDENING §6 unchanged).
--   * A CI/lab-only synthetic seeder role (sanad_seeder) receives explicit
--     permissive policies so the guarded demo seed operates inside RLS.

-- ---------------------------------------------------------------------------
-- 0) Runtime guardrails on the application identity (connection hygiene)
-- ---------------------------------------------------------------------------
ALTER ROLE sanad_app SET statement_timeout = '30s';
ALTER ROLE sanad_app SET idle_in_transaction_session_timeout = '15s';

-- ---------------------------------------------------------------------------
-- 1) FORCE RLS on every application table (owner obeys RLS from now on)
-- ---------------------------------------------------------------------------
DO $force$ DECLARE t text; BEGIN
  FOR t IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'public' AND c.relkind = 'r'
             AND c.relname NOT LIKE '\_prisma%'
  LOOP
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY;', t);
  END LOOP;
END $force$;

-- ---------------------------------------------------------------------------
-- 2) Owner-plane policies for sanad_ledger_owner (NOLOGIN identity used ONLY
--    as SECURITY DEFINER owner of the auth/session functions in §9). Without
--    these, FORCE RLS would starve the definer functions themselves.
-- ---------------------------------------------------------------------------
DO $ownerpol$ DECLARE t text; BEGIN
  -- Tenant/User/Session/AuditLog: the auth-plane definer functions (§9).
  -- Number tables + evidence tables: the RF-2 SECURITY DEFINER allocator
  -- functions (allocate_doc_number/allocate_request_number/rf2_*) are owned
  -- by sanad_ledger_owner and must keep reading cross-tenant evidence and
  -- writing the ledger/cache/gate inside FORCE RLS. sanad_app is NOT granted
  -- anything on the number tables (their RF-2 §6 zero-privilege state holds:
  -- only ledger_owner policy exists, and ledger_owner is NOLOGIN).
  FOREACH t IN ARRAY ARRAY[
    'Tenant','User','Session','AuditLog',
    'NumberLedger','NumberScopeState','DocCounter','NumberMigrationGate',
    'Order','Quotation','Invoice','Ticket','QuoteRequest'
  ]
  LOOP
    EXECUTE format('CREATE POLICY rls16d_owner_full_%s ON public.%I TO sanad_ledger_owner USING (true) WITH CHECK (true);', t, t);
  END LOOP;
END $ownerpol$;

-- ---------------------------------------------------------------------------
-- 3) Tenant-scoped business tables — policies for sanad_app keyed on
--    current_setting('app.tenant_id', true) (NULL when unset => deny).
--    First: the RF-2 baseline policy rf2_app_all (USING (true) FOR sanad_app,
--    ALL commands, every table) is DROPPED — under ORDER 16D the DB layer
--    must scope application access, so the blanket permissive policy would
--    union-override every scoped policy below.
-- ---------------------------------------------------------------------------
DO $dropappall$ DECLARE t text; BEGIN
  FOR t IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname NOT LIKE '\_prisma%'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS rf2_app_all ON public.%I;', t);
  END LOOP;
END $dropappall$;

DO $tscope$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY[
    'Cart','CartItem','Category','Collection','Coupon','Customer','DeliveryOption',
    'Integration','IntegrationEvent','Invoice','Lead','Notification','Offer',
    'Opportunity','Order','Product','Quotation','QuoteRequest','Review',
    'ShippingZone','StoreEvent','Ticket','TrainingOption','WishlistItem'
  ]
  LOOP
    EXECUTE format($p$
      CREATE POLICY rls16d_tenant_select_%1$s ON public.%1$I TO sanad_app
        USING ("tenantId" = current_setting('app.tenant_id', true)
               OR current_setting('app.tenant_id', true) = '*');
    $p$, t);
    EXECUTE format($p$
      CREATE POLICY rls16d_tenant_write_%1$s ON public.%1$I TO sanad_app
        WITH CHECK ("tenantId" = current_setting('app.tenant_id', true)
               OR current_setting('app.tenant_id', true) = '*');
    $p$, t);
  END LOOP;
END $tscope$;

-- AuditLog: append-only for the application — explicitly per-command policies:
-- FOR SELECT (in-scope) + FOR INSERT; UPDATE/DELETE get NO applicable policy
-- and are refused by RLS (audit integrity).
-- Prisma INSERT..RETURNING requires the written row to be SELECT-visible for
-- the writing role in its own trust domain; audit rows are event records (no
-- PII payloads) and the admin audit UI keeps its tenant-scoped query filter.
-- The SECURITY property (immutability) holds: no UPDATE/DELETE policy exists
-- (RT16D-4 documents the app-domain read visibility residual).
CREATE POLICY rls16d_audit_select ON public."AuditLog" FOR SELECT TO sanad_app USING (true);
CREATE POLICY rls16d_audit_insert ON public."AuditLog" FOR INSERT TO sanad_app
  WITH CHECK (true);

-- ---------------------------------------------------------------------------
-- 4) Child tables without tenantId — isolation via parent-row visibility
--    (the parent's own tenant policy applies inside the EXISTS subquery).
-- ---------------------------------------------------------------------------
DO $child$ DECLARE t text; parent text; BEGIN
  t := 'CollectionItem'; parent := 'Collection';
  EXECUTE format($p$
    CREATE POLICY rls16d_child_select_%1$s ON public.%1$I TO sanad_app
      USING (EXISTS (SELECT 1 FROM public.%2$I p WHERE p."id" = %1$I."collectionId"));
  $p$, t, parent);
  EXECUTE format($p$
    CREATE POLICY rls16d_child_write_%1$s ON public.%1$I TO sanad_app
      WITH CHECK (EXISTS (SELECT 1 FROM public.%2$I p WHERE p."id" = %1$I."collectionId"));
  $p$, t, parent);

  t := 'OrderItem'; parent := 'Order';
  EXECUTE format($p$
    CREATE POLICY rls16d_child_select_%1$s ON public.%1$I TO sanad_app
      USING (EXISTS (SELECT 1 FROM public.%2$I p WHERE p."id" = %1$I."orderId"));
  $p$, t, parent);
  EXECUTE format($p$
    CREATE POLICY rls16d_child_write_%1$s ON public.%1$I TO sanad_app
      WITH CHECK (EXISTS (SELECT 1 FROM public.%2$I p WHERE p."id" = %1$I."orderId"));
  $p$, t, parent);

  FOREACH t IN ARRAY ARRAY['ProductImage','ProductVideo'] LOOP
    parent := 'Product';
    EXECUTE format($p$
      CREATE POLICY rls16d_child_select_%1$s ON public.%1$I TO sanad_app
        USING (EXISTS (SELECT 1 FROM public.%2$I p WHERE p."id" = %1$I."productId"));
    $p$, t, parent);
    EXECUTE format($p$
      CREATE POLICY rls16d_child_write_%1$s ON public.%1$I TO sanad_app
        WITH CHECK (EXISTS (SELECT 1 FROM public.%2$I p WHERE p."id" = %1$I."productId"));
    $p$, t, parent);
  END LOOP;

  t := 'ProductRelation'; parent := 'Product';
  EXECUTE format($p$
    CREATE POLICY rls16d_child_select_%1$s ON public.%1$I TO sanad_app
      USING (EXISTS (SELECT 1 FROM public."Product" p WHERE p."id" = %1$I."productId"
                                                        OR p."id" = %1$I."relatedId"));
  $p$, t, parent);
  EXECUTE format($p$
    CREATE POLICY rls16d_child_write_%1$s ON public.%1$I TO sanad_app
      WITH CHECK (EXISTS (SELECT 1 FROM public."Product" p WHERE p."id" = %1$I."productId"
                                                        OR p."id" = %1$I."relatedId"));
  $p$, t, parent);

  t := 'QuotationItem'; parent := 'Quotation';
  EXECUTE format($p$
    CREATE POLICY rls16d_child_select_%1$s ON public.%1$I TO sanad_app
      USING (EXISTS (SELECT 1 FROM public.%2$I p WHERE p."id" = %1$I."quotationId"));
  $p$, t, parent);
  EXECUTE format($p$
    CREATE POLICY rls16d_child_write_%1$s ON public.%1$I TO sanad_app
      WITH CHECK (EXISTS (SELECT 1 FROM public.%2$I p WHERE p."id" = %1$I."quotationId"));
  $p$, t, parent);

  t := 'TicketReply'; parent := 'Ticket';
  EXECUTE format($p$
    CREATE POLICY rls16d_child_select_%1$s ON public.%1$I TO sanad_app
      USING (EXISTS (SELECT 1 FROM public.%2$I p WHERE p."id" = %1$I."ticketId"));
  $p$, t, parent);
  EXECUTE format($p$
    CREATE POLICY rls16d_child_write_%1$s ON public.%1$I TO sanad_app
      WITH CHECK (EXISTS (SELECT 1 FROM public.%2$I p WHERE p."id" = %1$I."ticketId"));
  $p$, t, parent);
END $child$;

-- ---------------------------------------------------------------------------
-- 5) Public-reference tables (storefront truth): readable by the application
--    in ANY server-derived context; writes only under the '*' platform scope
--    (RLS-02/RLS-06: content edits are an authorized administration surface).
-- ---------------------------------------------------------------------------
DO $pub$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY[
    'CmsPage','CmsSection','Currency','PricingPlan','ShippingMethod',
    'SiteSetting','SocialLink','SocialPost','MediaAsset','EmailTemplate','TaxRate','Tenant'
  ]
  LOOP
    EXECUTE format('CREATE POLICY rls16d_pub_select_%s ON public.%I FOR SELECT TO sanad_app USING (true);', t, t);
    EXECUTE format($p$
      CREATE POLICY rls16d_pub_insert_%1$s ON public.%1$I FOR INSERT TO sanad_app
        WITH CHECK (current_setting('app.tenant_id', true) = '*');
    $p$, t);
    EXECUTE format($p$
      CREATE POLICY rls16d_pub_update_%1$s ON public.%1$I FOR UPDATE TO sanad_app
        USING (current_setting('app.tenant_id', true) = '*')
        WITH CHECK (current_setting('app.tenant_id', true) = '*');
    $p$, t);
    EXECUTE format($p$
      CREATE POLICY rls16d_pub_delete_%1$s ON public.%1$I FOR DELETE TO sanad_app
        USING (current_setting('app.tenant_id', true) = '*');
    $p$, t);
  END LOOP;
END $pub$;

-- Tenant rows may also be updated by the owning tenant (store branding) —
-- still column-restricted in §7 (sensitive platform fields stay '*').
CREATE POLICY rls16d_tenant_self_update ON public."Tenant" FOR UPDATE TO sanad_app
  USING ("id" = current_setting('app.tenant_id', true))
  WITH CHECK ("id" = current_setting('app.tenant_id', true));

-- ---------------------------------------------------------------------------
-- 6) Restricted-audit surfaces: visitor messages (public INSERT, platform
--    read) and email delivery records (mail-flow INSERT, platform read).
-- ---------------------------------------------------------------------------
CREATE POLICY rls16d_message_insert ON public."Message" FOR INSERT TO sanad_app WITH CHECK (true);
-- Prisma INSERT..RETURNING requires the inserted row to be SELECT-visible for
-- the writing role; the app process is the inbox's own trust domain and the
-- public API surface stays allowlist-only (RLS-07).
CREATE POLICY rls16d_message_select ON public."Message" FOR SELECT TO sanad_app USING (true);
CREATE POLICY rls16d_message_update ON public."Message" FOR UPDATE TO sanad_app
  USING (true) WITH CHECK (true); -- delivery-status bookkeeping by the mail flow
CREATE POLICY rls16d_emaildelivery_insert ON public."EmailDelivery" FOR INSERT TO sanad_app WITH CHECK (true);
CREATE POLICY rls16d_emaildelivery_select ON public."EmailDelivery" FOR SELECT TO sanad_app USING (true);
CREATE POLICY rls16d_emaildelivery_update ON public."EmailDelivery" FOR UPDATE TO sanad_app
  USING (true) WITH CHECK (true); -- delivery-status bookkeeping by the mail flow

-- EntityVersion: snapshot history of in-scope entities; the parent linkage is
-- app-layer (entity/entityId strings) — enforced in-context; residual noted as
-- RT16D-3 in the ORDER 16D risk register.
CREATE POLICY rls16d_entityversion_use ON public."EntityVersion" FOR ALL TO sanad_app
  USING (current_setting('app.tenant_id', true) IS NOT NULL)
  WITH CHECK (current_setting('app.tenant_id', true) IS NOT NULL);

-- ---------------------------------------------------------------------------
-- 7) User — RLS-01/RLS-05: tenant/self scope + column-level restrictions.
--    passwordHash is NEVER granted for SELECT/UPDATE to sanad_app; auth paths
--    use the SECURITY DEFINER functions in §9.
-- ---------------------------------------------------------------------------
CREATE POLICY rls16d_user_select ON public."User" FOR SELECT TO sanad_app
  USING ("tenantId" = current_setting('app.tenant_id', true)
         OR current_setting('app.tenant_id', true) = '*'
         OR "id" = current_setting('app.user_id', true));
CREATE POLICY rls16d_user_insert ON public."User" FOR INSERT TO sanad_app
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true)
         OR current_setting('app.tenant_id', true) = '*');
CREATE POLICY rls16d_user_update ON public."User" FOR UPDATE TO sanad_app
  USING ("tenantId" = current_setting('app.tenant_id', true)
         OR current_setting('app.tenant_id', true) = '*'
         OR "id" = current_setting('app.user_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true)
         OR current_setting('app.tenant_id', true) = '*'
         OR "id" = current_setting('app.user_id', true));

REVOKE ALL ON public."User" FROM sanad_app;
GRANT SELECT (id, "tenantId", "email", "name", "role", "status", "locale", "phone", "createdAt") ON public."User" TO sanad_app;
GRANT INSERT (id, "tenantId", "email", "passwordHash", "name", "role", "status", "locale", "phone") ON public."User" TO sanad_app;
GRANT UPDATE ("name", "status", "locale", "phone") ON public."User" TO sanad_app;

-- Tenant: public read (no secret columns), branding update for the owning
-- tenant, everything else platform-only.
REVOKE ALL ON public."Tenant" FROM sanad_app;
GRANT SELECT ON public."Tenant" TO sanad_app;
GRANT UPDATE ("name", "storeNameAr", "storeNameEn", "locale", "storefrontEnabled") ON public."Tenant" TO sanad_app;

-- Session — RLS-04: ZERO direct application access; lifecycle exclusively via
-- the SECURITY DEFINER functions in §9.
REVOKE ALL ON public."Session" FROM sanad_app;

-- Definer-plane DML for sanad_ledger_owner: the §9 auth/session functions run
-- as this NOLOGIN owner under FORCE RLS, so it needs exactly the row
-- operations they perform — nothing reaches sanad_app through this plane.
GRANT SELECT, INSERT, UPDATE, DELETE ON public."Session" TO sanad_ledger_owner;
GRANT SELECT, INSERT, UPDATE ON public."User" TO sanad_ledger_owner;
GRANT SELECT, INSERT ON public."Tenant" TO sanad_ledger_owner;
GRANT SELECT, INSERT ON public."AuditLog" TO sanad_ledger_owner;
GRANT SELECT, INSERT, UPDATE ON public."NumberMigrationGate" TO sanad_ledger_owner;
GRANT SELECT ON public."Product" TO sanad_ledger_owner; -- sanad_store_product_ref()

-- Number-integrity plane (RF-2 HARDENING §6) — unchanged and re-asserted:
REVOKE ALL ON public."NumberLedger" FROM sanad_app;
REVOKE ALL ON public."NumberScopeState" FROM sanad_app;
REVOKE ALL ON public."DocCounter" FROM sanad_app;

-- ---------------------------------------------------------------------------
-- 8) CI/lab seeder identity: explicit permissive policies (no bypass flags,
--    no superuser) so the guarded demo seed operates inside the RLS regime.
-- ---------------------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO sanad_seeder;
DO $seed$ DECLARE t text; BEGIN
  FOR t IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname NOT LIKE '\_prisma%'
  LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO sanad_seeder;', t);
    EXECUTE format('CREATE POLICY rls16d_seed_%s ON public.%I TO sanad_seeder USING (true) WITH CHECK (true);', t, t);
  END LOOP;
END $seed$;

-- ---------------------------------------------------------------------------
-- 9) Auth/session SECURITY DEFINER functions (owned by sanad_ledger_owner).
--    Every function pins search_path; all references schema-qualified.
-- ---------------------------------------------------------------------------
GRANT CREATE ON SCHEMA public TO sanad_ledger_owner;
SET ROLE sanad_ledger_owner;

CREATE OR REPLACE FUNCTION public.sanad_tenant_public_by_slug(p_slug text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v jsonb;
BEGIN
  SELECT jsonb_build_object(
    'id', t."id", 'name', t."name", 'slug', t."slug", 'status', t."status",
    'currency', t."currency", 'taxRate', t."taxRate", 'locale', t."locale",
    'plan', t."plan", 'storefrontEnabled', t."storefrontEnabled",
    'storeNameAr', t."storeNameAr", 'storeNameEn', t."storeNameEn"
  ) INTO v FROM public."Tenant" t
  WHERE t."slug" = p_slug AND t."status" = 'ACTIVE' LIMIT 1;
  RETURN v;
END $f$;

CREATE OR REPLACE FUNCTION public.sanad_auth_lookup_user_by_email(p_email text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v jsonb;
BEGIN
  SELECT jsonb_build_object(
    'id', u."id", 'tenantId', u."tenantId", 'email', u."email",
    'passwordHash', u."passwordHash", 'name', u."name", 'role', u."role",
    'status', u."status", 'locale', u."locale",
    'tenant', CASE WHEN t."id" IS NULL THEN NULL ELSE jsonb_build_object(
      'id', t."id", 'name', t."name", 'slug', t."slug", 'status', t."status",
      'currency', t."currency", 'taxRate', t."taxRate", 'locale', t."locale",
      'plan', t."plan", 'storefrontEnabled', t."storefrontEnabled",
      'storeNameAr', t."storeNameAr", 'storeNameEn', t."storeNameEn") END
  ) INTO v
  FROM public."User" u LEFT JOIN public."Tenant" t ON t."id" = u."tenantId"
  WHERE u."email" = p_email LIMIT 1;
  RETURN v;
END $f$;

CREATE OR REPLACE FUNCTION public.sanad_auth_self_hash(p_user_id text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v text;
BEGIN
  SELECT u."passwordHash" INTO v FROM public."User" u WHERE u."id" = p_user_id LIMIT 1;
  RETURN v;
END $f$;

CREATE OR REPLACE FUNCTION public.sanad_auth_change_password(p_user_id text, p_new_hash text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  UPDATE public."User" SET "passwordHash" = p_new_hash WHERE "id" = p_user_id;
  RETURN found;
END $f$;

CREATE OR REPLACE FUNCTION public.sanad_auth_register_tenant_owner(
  p_org_name text, p_slug text, p_locale text,
  p_name text, p_email text, p_password_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_tenant text; v_user text;
BEGIN
  IF EXISTS (SELECT 1 FROM public."User" u WHERE u."email" = p_email) THEN
    RAISE EXCEPTION 'EMAIL_TAKEN';
  END IF;
  INSERT INTO public."Tenant" ("id", "name", "slug", "plan", "status", "currency", "taxRate", "locale", "storefrontEnabled")
  VALUES ('c16d' || md5(p_email || clock_timestamp()::text) || 'org', p_org_name, p_slug, 'GROWTH', 'ACTIVE', 'SAR', 0, p_locale, true)
  RETURNING "id" INTO v_tenant;
  INSERT INTO public."User" ("id", "tenantId", "email", "passwordHash", "name", "role", "status", "locale")
  VALUES ('c16d' || md5(p_email || clock_timestamp()::text || 'u') || 'ow', v_tenant, p_email, p_password_hash, p_name, 'OWNER', 'ACTIVE', p_locale)
  RETURNING "id" INTO v_user;
  RETURN jsonb_build_object('tenantId', v_tenant, 'userId', v_user, 'slug', p_slug);
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'SLUG_TAKEN';
END $f$;

CREATE OR REPLACE FUNCTION public.sanad_admin_create_platform_user(
  p_email text, p_name text, p_role text, p_hash text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_id text;
BEGIN
  IF EXISTS (SELECT 1 FROM public."User" u WHERE u."email" = p_email) THEN
    RAISE EXCEPTION 'EMAIL_TAKEN';
  END IF;
  IF p_role NOT IN ('SITE_EDITOR', 'PLATFORM_ADMIN') THEN
    RAISE EXCEPTION 'ROLE_NOT_ALLOWED';
  END IF;
  INSERT INTO public."User" ("id", "tenantId", "email", "passwordHash", "name", "role", "status")
  VALUES ('c16d' || md5(p_email || clock_timestamp()::text || 'p') || 'ad', NULL, p_email, p_hash, p_name, p_role, 'ACTIVE')
  RETURNING "id" INTO v_id;
  RETURN v_id;
END $f$;

CREATE OR REPLACE FUNCTION public.sanad_auth_session_create(p_token text, p_user_id text, p_ttl_ms bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  INSERT INTO public."Session" ("id", "userId", "expiresAt", "lastSeenAt")
  VALUES (p_token, p_user_id, clock_timestamp() + (p_ttl_ms || ' milliseconds')::interval, clock_timestamp())
  ON CONFLICT ("id") DO NOTHING;
  RETURN found;
END $f$;

CREATE OR REPLACE FUNCTION public.sanad_auth_session_lookup(p_token text, p_idle_ms bigint, p_retention_ms bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE
  v_user_id text; v_expires timestamptz; v_last_seen timestamptz; v_created timestamptz;
  v_status text; v_tenant_status text; v jsonb; v_now timestamptz := clock_timestamp();
BEGIN
  DELETE FROM public."Session"
   WHERE "expiresAt" < v_now
      OR ("lastSeenAt" IS NOT NULL AND "lastSeenAt" < v_now - (p_retention_ms || ' milliseconds')::interval)
      OR ("lastSeenAt" IS NULL AND "createdAt" < v_now - (p_retention_ms || ' milliseconds')::interval);

  SELECT s."userId", s."expiresAt", s."lastSeenAt", s."createdAt"
    INTO v_user_id, v_expires, v_last_seen, v_created
    FROM public."Session" s WHERE s."id" = p_token LIMIT 1;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF v_expires < v_now THEN
    DELETE FROM public."Session" WHERE "id" = p_token; RETURN NULL;
  END IF;
  IF COALESCE(v_last_seen, v_created) < v_now - (p_idle_ms || ' milliseconds')::interval THEN
    DELETE FROM public."Session" WHERE "id" = p_token; RETURN NULL; -- idle timeout: revoke silently
  END IF;
  UPDATE public."Session" SET "lastSeenAt" = v_now WHERE "id" = p_token;

  SELECT u."status", t."status" INTO v_status, v_tenant_status
    FROM public."User" u LEFT JOIN public."Tenant" t ON t."id" = u."tenantId"
   WHERE u."id" = v_user_id LIMIT 1;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF v_status <> 'ACTIVE' OR (v_tenant_status IS NOT NULL AND v_tenant_status <> 'ACTIVE') THEN
    RETURN NULL;
  END IF;

  SELECT jsonb_build_object(
    'id', u."id", 'email', u."email", 'name', u."name", 'role', u."role",
    'tenantId', u."tenantId", 'locale', u."locale",
    'tenant', CASE WHEN t."id" IS NULL THEN NULL ELSE jsonb_build_object(
      'id', t."id", 'name', t."name", 'slug', t."slug", 'status', t."status",
      'currency', t."currency", 'taxRate', t."taxRate", 'locale', t."locale",
      'plan', t."plan", 'storefrontEnabled', t."storefrontEnabled",
      'storeNameAr', t."storeNameAr", 'storeNameEn', t."storeNameEn") END
  ) INTO v FROM public."User" u LEFT JOIN public."Tenant" t ON t."id" = u."tenantId"
  WHERE u."id" = v_user_id LIMIT 1;
  RETURN v;
END $f$;

CREATE OR REPLACE FUNCTION public.sanad_auth_session_revoke(p_token text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE n integer;
BEGIN
  DELETE FROM public."Session" WHERE "id" = p_token;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $f$;

CREATE OR REPLACE FUNCTION public.sanad_auth_session_revoke_all(p_user_id text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE n integer;
BEGIN
  DELETE FROM public."Session" WHERE "userId" = p_user_id;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $f$;

CREATE OR REPLACE FUNCTION public.sanad_auth_session_purge(p_retention_ms bigint)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE n integer; v_now timestamptz := clock_timestamp();
BEGIN
  DELETE FROM public."Session"
   WHERE "expiresAt" < v_now
      OR ("lastSeenAt" IS NOT NULL AND "lastSeenAt" < v_now - (p_retention_ms || ' milliseconds')::interval)
      OR ("lastSeenAt" IS NULL AND "createdAt" < v_now - (p_retention_ms || ' milliseconds')::interval);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $f$;

CREATE OR REPLACE FUNCTION public.sanad_session_counts(p_user_ids text[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v jsonb := '{}'::jsonb;
BEGIN
  SELECT COALESCE(jsonb_object_agg("userId", c), '{}'::jsonb) INTO v
    FROM (SELECT s."userId", count(*)::int AS c
            FROM public."Session" s
           WHERE s."userId" = ANY (p_user_ids)
           GROUP BY s."userId") x;
  RETURN v;
END $f$;

CREATE OR REPLACE FUNCTION public.sanad_store_product_ref(p_slug text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v jsonb;
BEGIN
  SELECT jsonb_build_object('id', p."id", 'tenantId', p."tenantId") INTO v
    FROM public."Product" p
   WHERE p."slug" = p_slug AND p."status" = 'ACTIVE' LIMIT 1;
  RETURN v;
END $f$;

CREATE OR REPLACE FUNCTION public.sanad_store_quotation_ref(p_number text, p_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v jsonb;
BEGIN
  SELECT jsonb_build_object('id', q."id", 'tenantId', q."tenantId") INTO v
    FROM public."Quotation" q
   WHERE q."quoteNo" = p_number AND q."shareToken" = p_token
     AND q."status" IN ('SENT','VIEWED','ACCEPTED') LIMIT 1;
  RETURN v;
END $f$;

RESET ROLE;
REVOKE CREATE ON SCHEMA public FROM sanad_ledger_owner;

REVOKE ALL ON FUNCTION public.sanad_tenant_public_by_slug(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sanad_auth_lookup_user_by_email(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sanad_auth_self_hash(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sanad_auth_change_password(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sanad_auth_register_tenant_owner(text, text, text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sanad_admin_create_platform_user(text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sanad_auth_session_create(text, text, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sanad_auth_session_lookup(text, bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sanad_auth_session_revoke(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sanad_auth_session_revoke_all(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sanad_auth_session_purge(bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sanad_session_counts(text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sanad_store_product_ref(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sanad_store_quotation_ref(text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.sanad_tenant_public_by_slug(text) TO sanad_app;
GRANT EXECUTE ON FUNCTION public.sanad_auth_lookup_user_by_email(text) TO sanad_app;
GRANT EXECUTE ON FUNCTION public.sanad_auth_self_hash(text) TO sanad_app;
GRANT EXECUTE ON FUNCTION public.sanad_auth_change_password(text, text) TO sanad_app;
GRANT EXECUTE ON FUNCTION public.sanad_auth_register_tenant_owner(text, text, text, text, text, text) TO sanad_app;
GRANT EXECUTE ON FUNCTION public.sanad_admin_create_platform_user(text, text, text, text) TO sanad_app;
GRANT EXECUTE ON FUNCTION public.sanad_auth_session_create(text, text, bigint) TO sanad_app;
GRANT EXECUTE ON FUNCTION public.sanad_auth_session_lookup(text, bigint, bigint) TO sanad_app;
GRANT EXECUTE ON FUNCTION public.sanad_auth_session_revoke(text) TO sanad_app;
GRANT EXECUTE ON FUNCTION public.sanad_auth_session_revoke_all(text) TO sanad_app;
GRANT EXECUTE ON FUNCTION public.sanad_auth_session_purge(bigint) TO sanad_app;
GRANT EXECUTE ON FUNCTION public.sanad_session_counts(text[]) TO sanad_app;
GRANT EXECUTE ON FUNCTION public.sanad_store_product_ref(text) TO sanad_app;
GRANT EXECUTE ON FUNCTION public.sanad_store_quotation_ref(text, text) TO sanad_app;
