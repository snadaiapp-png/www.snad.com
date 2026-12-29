-- ORDER 16D-R — F-AUDIT-01 + F-AUDIT-06: DB-authoritative identity plane.
--
-- Findings remediated (ORDER 16D-R, independent audit):
--   * F-AUDIT-01: the 16D policies trusted the raw `app.tenant_id` GUC as the
--     tenant label. Any code running as sanad_app (e.g. SQL injection inside a
--     storefront request) could `SELECT set_config('app.tenant_id', '*', false)`
--     and read/write ALL tenants (proven in f-audit-01-bypass-proof-BEFORE.txt,
--     probes T6/T7/T7b/T7c), and forge any specific tenant label (T7c).
--   * F-AUDIT-06: the SECURITY DEFINER auth functions executed privileged
--     operations with NO internal identity check — as sanad_app one could read
--     ANY user's password hash (sanad_auth_self_hash), mint sessions for
--     foreign users (sanad_auth_session_create), change foreign passwords,
--     create platform admins (sanad_admin_create_platform_user) and revoke
--     arbitrary users' sessions (probes T8b..T12).
--
-- Design (replaces the 16D "label GUC" model with a credential-bound one):
--   1. The GUCs now carry CREDENTIALS the application cannot mint:
--        app.session_id  — a Session row ID (Session table: ZERO sanad_app
--                          privileges; rows only minted by the SECURITY
--                          DEFINER auth plane);
--        app.store_slug  — a storefront slug, resolved DB-side to an ACTIVE
--                          storefront tenant (public-catalog equivalence).
--   2. SECURITY DEFINER ctx functions (owner sanad_ledger_owner, FORCE-RLS
--      owner policies) resolve the credentials DB-side:
--        sanad_ctx_tenant()        -> tenantId | '*' (platform role) | NULL
--        sanad_ctx_user()          -> userId | NULL
--        sanad_ctx_public_tenant() -> tenantId | NULL (ACTIVE + storefront)
--      Every policy keys on these, never on a raw app-chosen label. A forged
--      GUC value only resolves if it references a fact the DB owns.
--   3. The auth/session SECURITY DEFINER functions gain INTERNAL authorization
--      (self/platform/tenant checks resolved from the same session credential)
--      so the application role can no longer exceed the bound identity, and
--      the login hash-lookup + session-minting pair moves to a dedicated
--      sanad_authenticator login role (provisioned beside sanad_app; the app
--      role holds NO EXECUTE on them — SQL injection as sanad_app can neither
--      read password hashes nor mint sessions).
--   4. Command-matrix per table class:
--        CATALOG        — storefront-readable (session | '*' | slug plane)
--        GUEST_COMMERCE — storefront-read + guest writes (cart/checkout)
--        PRIVATE        — session plane + '*' only
--      Cross-tenant READ/WRITE/DELETE/relations are all denied for every
--      class; the slug plane is bounded to the single validated storefront.
--
-- Residuals (risk register): a stolen ACTIVE session token remains a bearer
-- credential by definition (session-hijack class, out of DB-layer scope;
-- absolute TTL + ACTIVE checks enforced DB-side, idle window app-side);
-- within-tenant plane separation (slug plane can read its own tenant's
-- commerce rows) is preserved-equivalent to the 16D behavior and documented
-- as RT16D-R-2; pgcrypto is NOT required by this migration.
--
-- Supersedes in place: every policy of 20251228230000_order16d_rls_tenancy
-- that referenced current_setting('app.tenant_id'/'app.user_id').

-- ---------------------------------------------------------------------------
-- 1) DB-authoritative context resolution (SECURITY DEFINER, STABLE, pinned
--    search_path). Owned by sanad_ledger_owner (NOLOGIN) — reads Session /
--    User / Tenant through the FORCE-RLS owner policies.
--    (The 16D migration ends by revoking schema-CREATE from the definer owner;
--    this migration needs it once more for its own function DDL — withdrawn
--    again at the end so the CI closure assertion stays green.)
-- ---------------------------------------------------------------------------
GRANT CREATE ON SCHEMA public TO sanad_ledger_owner;
SET ROLE sanad_ledger_owner;

CREATE OR REPLACE FUNCTION public.sanad_ctx_user() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT s."userId"
    FROM public."Session" s
   WHERE s."id" = current_setting('app.session_id', true)
     AND s."expiresAt" > clock_timestamp()
     AND EXISTS (SELECT 1 FROM public."User" u
                  WHERE u."id" = s."userId" AND u."status" = 'ACTIVE')
   LIMIT 1;
$f$;

CREATE OR REPLACE FUNCTION public.sanad_ctx_tenant() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT CASE
           WHEN u."tenantId" IS NOT NULL THEN u."tenantId"
           WHEN u."role" IN ('PLATFORM_ADMIN', 'SITE_EDITOR') THEN '*'
           ELSE NULL
         END
    FROM public."Session" s
    JOIN public."User" u ON u."id" = s."userId"
   WHERE s."id" = current_setting('app.session_id', true)
     AND s."expiresAt" > clock_timestamp()
     AND u."status" = 'ACTIVE'
     AND (u."tenantId" IS NULL OR EXISTS (
            SELECT 1 FROM public."Tenant" t
             WHERE t."id" = u."tenantId" AND t."status" = 'ACTIVE'))
   LIMIT 1;
$f$;

CREATE OR REPLACE FUNCTION public.sanad_ctx_public_tenant() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT t."id"
    FROM public."Tenant" t
   WHERE t."slug" = current_setting('app.store_slug', true)
     AND t."status" = 'ACTIVE'
     AND t."storefrontEnabled" = true
   LIMIT 1;
$f$;

RESET ROLE;

REVOKE ALL ON FUNCTION public.sanad_ctx_user() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sanad_ctx_tenant() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sanad_ctx_public_tenant() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sanad_ctx_user() TO sanad_app;
GRANT EXECUTE ON FUNCTION public.sanad_ctx_tenant() TO sanad_app;
GRANT EXECUTE ON FUNCTION public.sanad_ctx_public_tenant() TO sanad_app;

-- ---------------------------------------------------------------------------
-- 2) Policy replacement — every rls16d_* policy of the 16D migration is
--    dropped and re-created on the credential-bound context.
-- ---------------------------------------------------------------------------
DO $drop$ DECLARE r record; BEGIN
  FOR r IN
    SELECT schemaname, tablename, policyname
      FROM pg_policies
     WHERE schemaname = 'public' AND policyname LIKE 'rls16d_%'
  LOOP
    EXECUTE format('DROP POLICY %I ON %I.%I', r.policyname, r.schemaname, r.tablename);
  END LOOP;
END $drop$;

-- 2a) CATALOG tables — storefront-readable; writes only session/'*'.
DO $cat$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY[
    'Product','Category','Collection','Offer','Coupon','DeliveryOption',
    'ShippingZone','TrainingOption','Review'
  ]
  LOOP
    EXECUTE format($p$
      CREATE POLICY rls16dr_cat_select_%1$s ON public.%1$I TO sanad_app
        USING ("tenantId" = public.sanad_ctx_tenant()
            OR public.sanad_ctx_tenant() = '*'
            OR "tenantId" = public.sanad_ctx_public_tenant());
    $p$, t);
    EXECUTE format($p$
      CREATE POLICY rls16dr_cat_write_%1$s ON public.%1$I FOR INSERT TO sanad_app
        WITH CHECK ("tenantId" = public.sanad_ctx_tenant()
                OR public.sanad_ctx_tenant() = '*');
    $p$, t);
    EXECUTE format($p$
      CREATE POLICY rls16dr_cat_update_%1$s ON public.%1$I FOR UPDATE TO sanad_app
        USING ("tenantId" = public.sanad_ctx_tenant()
            OR public.sanad_ctx_tenant() = '*')
        WITH CHECK ("tenantId" = public.sanad_ctx_tenant()
                OR public.sanad_ctx_tenant() = '*');
    $p$, t);
    EXECUTE format($p$
      CREATE POLICY rls16dr_cat_delete_%1$s ON public.%1$I FOR DELETE TO sanad_app
        USING ("tenantId" = public.sanad_ctx_tenant()
            OR public.sanad_ctx_tenant() = '*');
    $p$, t);
  END LOOP;
END $cat$;

-- 2b) GUEST_COMMERCE tables — storefront plane reads + guest writes
--     (cart / checkout / quote requests / wishlist / notifications / store
--     events). The slug plane is bounded to the single DB-validated tenant.
--     (OrderItem has no tenantId column — it rides on parent-Order visibility
--     via the child policy in §2d.)
DO $guest$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY[
    'Customer','Cart','CartItem','Order','QuoteRequest',
    'WishlistItem','Notification','StoreEvent'
  ]
  LOOP
    EXECUTE format($p$
      CREATE POLICY rls16dr_guest_select_%1$s ON public.%1$I TO sanad_app
        USING ("tenantId" = public.sanad_ctx_tenant()
            OR public.sanad_ctx_tenant() = '*'
            OR "tenantId" = public.sanad_ctx_public_tenant());
    $p$, t);
    EXECUTE format($p$
      CREATE POLICY rls16dr_guest_insert_%1$s ON public.%1$I FOR INSERT TO sanad_app
        WITH CHECK ("tenantId" = public.sanad_ctx_tenant()
                OR public.sanad_ctx_tenant() = '*'
                OR "tenantId" = public.sanad_ctx_public_tenant());
    $p$, t);
  END LOOP;
END $guest$;

-- Guest-owned rows (cart / wishlist) may be modified from the storefront
-- plane; everything else stays session/'*' for UPDATE/DELETE.
DO $guestmut$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['Cart','CartItem','WishlistItem']
  LOOP
    EXECUTE format($p$
      CREATE POLICY rls16dr_guest_update_%1$s ON public.%1$I FOR UPDATE TO sanad_app
        USING ("tenantId" = public.sanad_ctx_tenant()
            OR public.sanad_ctx_tenant() = '*'
            OR "tenantId" = public.sanad_ctx_public_tenant())
        WITH CHECK ("tenantId" = public.sanad_ctx_tenant()
                OR public.sanad_ctx_tenant() = '*'
                OR "tenantId" = public.sanad_ctx_public_tenant());
    $p$, t);
    EXECUTE format($p$
      CREATE POLICY rls16dr_guest_delete_%1$s ON public.%1$I FOR DELETE TO sanad_app
        USING ("tenantId" = public.sanad_ctx_tenant()
            OR public.sanad_ctx_tenant() = '*'
            OR "tenantId" = public.sanad_ctx_public_tenant());
    $p$, t);
  END LOOP;
END $guestmut$;

-- 2c) PRIVATE business tables — session plane + platform '*' only.
DO $priv$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY[
    'Quotation','Invoice','Ticket','Lead','Opportunity','Integration',
    'IntegrationEvent'
  ]
  LOOP
    EXECUTE format($p$
      CREATE POLICY rls16dr_priv_use_%1$s ON public.%1$I TO sanad_app
        USING ("tenantId" = public.sanad_ctx_tenant()
            OR public.sanad_ctx_tenant() = '*')
        WITH CHECK ("tenantId" = public.sanad_ctx_tenant()
                OR public.sanad_ctx_tenant() = '*');
    $p$, t);
  END LOOP;
END $priv$;

-- 2d) Child tables (no tenantId) — isolation via parent-row visibility; the
--     parent's own policy applies inside the EXISTS subquery (unchanged from
--     the 16D model, now over credential-bound parent visibility).
DO $child$ DECLARE t text; parent text; BEGIN
  t := 'CollectionItem'; parent := 'Collection';
  EXECUTE format($p$
    CREATE POLICY rls16dr_child_use_%1$s ON public.%1$I TO sanad_app
      USING (EXISTS (SELECT 1 FROM public.%2$I p WHERE p."id" = %1$I."collectionId"))
      WITH CHECK (EXISTS (SELECT 1 FROM public.%2$I p WHERE p."id" = %1$I."collectionId"));
  $p$, t, parent);

  t := 'OrderItem'; parent := 'Order';
  EXECUTE format($p$
    CREATE POLICY rls16dr_child_use_%1$s ON public.%1$I TO sanad_app
      USING (EXISTS (SELECT 1 FROM public.%2$I p WHERE p."id" = %1$I."orderId"))
      WITH CHECK (EXISTS (SELECT 1 FROM public.%2$I p WHERE p."id" = %1$I."orderId"));
  $p$, t, parent);

  FOREACH t IN ARRAY ARRAY['ProductImage','ProductVideo'] LOOP
    parent := 'Product';
    EXECUTE format($p$
      CREATE POLICY rls16dr_child_use_%1$s ON public.%1$I TO sanad_app
        USING (EXISTS (SELECT 1 FROM public.%2$I p WHERE p."id" = %1$I."productId"))
        WITH CHECK (EXISTS (SELECT 1 FROM public.%2$I p WHERE p."id" = %1$I."productId"));
    $p$, t, parent);
  END LOOP;

  t := 'ProductRelation'; parent := 'Product';
  EXECUTE format($p$
    CREATE POLICY rls16dr_child_use_%1$s ON public.%1$I TO sanad_app
      USING (EXISTS (SELECT 1 FROM public."Product" p WHERE p."id" = %1$I."productId"
                                                        OR p."id" = %1$I."relatedId"))
      WITH CHECK (EXISTS (SELECT 1 FROM public."Product" p WHERE p."id" = %1$I."productId"
                                                        OR p."id" = %1$I."relatedId"));
  $p$, t, parent);

  t := 'QuotationItem'; parent := 'Quotation';
  EXECUTE format($p$
    CREATE POLICY rls16dr_child_use_%1$s ON public.%1$I TO sanad_app
      USING (EXISTS (SELECT 1 FROM public.%2$I p WHERE p."id" = %1$I."quotationId"))
      WITH CHECK (EXISTS (SELECT 1 FROM public.%2$I p WHERE p."id" = %1$I."quotationId"));
  $p$, t, parent);

  t := 'TicketReply'; parent := 'Ticket';
  EXECUTE format($p$
    CREATE POLICY rls16dr_child_use_%1$s ON public.%1$I TO sanad_app
      USING (EXISTS (SELECT 1 FROM public.%2$I p WHERE p."id" = %1$I."ticketId"))
      WITH CHECK (EXISTS (SELECT 1 FROM public.%2$I p WHERE p."id" = %1$I."ticketId"));
  $p$, t, parent);
END $child$;

-- 2e) Public-reference tables — readable in any context; writes only '*'
--     (platform administration via a verified platform session).
DO $pub$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY[
    'CmsPage','CmsSection','Currency','PricingPlan','ShippingMethod',
    'SiteSetting','SocialLink','SocialPost','MediaAsset','EmailTemplate',
    'TaxRate','Tenant'
  ]
  LOOP
    EXECUTE format('CREATE POLICY rls16dr_pub_select_%s ON public.%I FOR SELECT TO sanad_app USING (true);', t, t);
    EXECUTE format($p$
      CREATE POLICY rls16dr_pub_insert_%1$s ON public.%1$I FOR INSERT TO sanad_app
        WITH CHECK (public.sanad_ctx_tenant() = '*');
    $p$, t);
    EXECUTE format($p$
      CREATE POLICY rls16dr_pub_update_%1$s ON public.%1$I FOR UPDATE TO sanad_app
        USING (public.sanad_ctx_tenant() = '*')
        WITH CHECK (public.sanad_ctx_tenant() = '*');
    $p$, t);
    EXECUTE format($p$
      CREATE POLICY rls16dr_pub_delete_%1$s ON public.%1$I FOR DELETE TO sanad_app
        USING (public.sanad_ctx_tenant() = '*');
    $p$, t);
  END LOOP;
END $pub$;

-- Tenant self-update (store branding) — bound to the session-resolved tenant.
CREATE POLICY rls16dr_tenant_self_update ON public."Tenant" FOR UPDATE TO sanad_app
  USING ("id" = public.sanad_ctx_tenant())
  WITH CHECK ("id" = public.sanad_ctx_tenant());

-- 2f) AuditLog — append-only; SELECT is now tenant-scoped (RT16D-4 closure:
--     the 16D USING(true) app-domain read residual is remediated).
CREATE POLICY rls16dr_audit_select ON public."AuditLog" FOR SELECT TO sanad_app
  USING ("tenantId" = public.sanad_ctx_tenant()
      OR public.sanad_ctx_tenant() = '*');
CREATE POLICY rls16dr_audit_insert ON public."AuditLog" FOR INSERT TO sanad_app
  WITH CHECK (true);

-- 2g) Message / EmailDelivery — visitor inbox and mail-flow records (no
--     tenantId; the app process is their trust domain). INSERT stays public
--     (contact form + mail flow), SELECT/UPDATE stay app-domain — unchanged
--     from 16D, still registered (RT16D-3-class platform-plane residual).
CREATE POLICY rls16dr_message_insert ON public."Message" FOR INSERT TO sanad_app WITH CHECK (true);
CREATE POLICY rls16dr_message_select ON public."Message" FOR SELECT TO sanad_app USING (true);
CREATE POLICY rls16dr_message_update ON public."Message" FOR UPDATE TO sanad_app
  USING (true) WITH CHECK (true);
CREATE POLICY rls16dr_emaildelivery_insert ON public."EmailDelivery" FOR INSERT TO sanad_app WITH CHECK (true);
CREATE POLICY rls16dr_emaildelivery_select ON public."EmailDelivery" FOR SELECT TO sanad_app USING (true);
CREATE POLICY rls16dr_emaildelivery_update ON public."EmailDelivery" FOR UPDATE TO sanad_app
  USING (true) WITH CHECK (true);

-- 2h) EntityVersion — platform plane only ('*' session context). The 16D
--     "any non-null context" policy allowed snapshot writes under any scope;
--     entity/entityId linkage is platform data (CMS/site setting versions).
CREATE POLICY rls16dr_entityversion_use ON public."EntityVersion" FOR ALL TO sanad_app
  USING (public.sanad_ctx_tenant() = '*')
  WITH CHECK (public.sanad_ctx_tenant() = '*');

-- 2i) User — RLS-01/RLS-05 re-keyed on the credential-bound context: tenant/
--     self scope resolved by the definer ctx functions. The forgeable
--     app.user_id GUC no longer grants a self-scope escape.
CREATE POLICY rls16dr_user_select ON public."User" FOR SELECT TO sanad_app
  USING ("tenantId" = public.sanad_ctx_tenant()
      OR public.sanad_ctx_tenant() = '*'
      OR "id" = public.sanad_ctx_user());
CREATE POLICY rls16dr_user_insert ON public."User" FOR INSERT TO sanad_app
  WITH CHECK ("tenantId" = public.sanad_ctx_tenant()
         OR public.sanad_ctx_tenant() = '*');
CREATE POLICY rls16dr_user_update ON public."User" FOR UPDATE TO sanad_app
  USING ("tenantId" = public.sanad_ctx_tenant()
      OR public.sanad_ctx_tenant() = '*'
      OR "id" = public.sanad_ctx_user())
  WITH CHECK ("tenantId" = public.sanad_ctx_tenant()
         OR public.sanad_ctx_tenant() = '*'
         OR "id" = public.sanad_ctx_user());

-- User column grants: unchanged least-privilege (hash never SELECT/UPDATE-able;
-- INSERT carries the hash for the tenant-staff creation path — tenantId is
-- WITH CHECK-bound to the session-resolved tenant, and platform-role creation
-- stays inside the guarded SECURITY DEFINER function below).
REVOKE ALL ON public."User" FROM sanad_app;
GRANT SELECT (id, "tenantId", "email", "name", "role", "status", "locale", "phone", "createdAt") ON public."User" TO sanad_app;
GRANT INSERT (id, "tenantId", "email", "passwordHash", "name", "role", "status", "locale", "phone") ON public."User" TO sanad_app;
GRANT UPDATE ("name", "status", "locale", "phone") ON public."User" TO sanad_app;

-- Tenant: public read, branding update for the owning tenant.
REVOKE ALL ON public."Tenant" FROM sanad_app;
GRANT SELECT ON public."Tenant" TO sanad_app;
GRANT UPDATE ("name", "storeNameAr", "storeNameEn", "locale", "storefrontEnabled") ON public."Tenant" TO sanad_app;

-- Session — RLS-04 unchanged: ZERO direct application access.
REVOKE ALL ON public."Session" FROM sanad_app;

-- Owner-plane DML (SECURITY DEFINER functions run as this NOLOGIN owner).
GRANT SELECT, INSERT, UPDATE, DELETE ON public."Session" TO sanad_ledger_owner;
GRANT SELECT, INSERT, UPDATE ON public."User" TO sanad_ledger_owner;
GRANT SELECT, INSERT ON public."Tenant" TO sanad_ledger_owner;
GRANT SELECT, INSERT ON public."AuditLog" TO sanad_ledger_owner;
GRANT SELECT, INSERT, UPDATE ON public."NumberMigrationGate" TO sanad_ledger_owner;
GRANT SELECT ON public."Product" TO sanad_ledger_owner;
GRANT SELECT, UPDATE ON public."Quotation" TO sanad_ledger_owner; -- share-view gate
GRANT SELECT, INSERT ON public."Customer" TO sanad_ledger_owner; -- guest checkout find-or-create
GRANT SELECT, INSERT ON public."Lead" TO sanad_ledger_owner; -- smart-request lead capture

-- Number-integrity plane (RF-2 HARDENING §6) — re-asserted unchanged.
REVOKE ALL ON public."NumberLedger" FROM sanad_app;
REVOKE ALL ON public."NumberScopeState" FROM sanad_app;
REVOKE ALL ON public."DocCounter" FROM sanad_app;

-- 2j) CI/lab seeder identity — unchanged permissive policies inside RLS.
GRANT USAGE ON SCHEMA public TO sanad_seeder;
DO $seed$ DECLARE t text; BEGIN
  FOR t IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname NOT LIKE '\_prisma%'
  LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO sanad_seeder;', t);
    EXECUTE format('CREATE POLICY rls16dr_seed_%s ON public.%I TO sanad_seeder USING (true) WITH CHECK (true);', t, t);
  END LOOP;
END $seed$;

-- 2k) Owner-plane policies for the NOLOGIN definer owner.
DO $ownerpol$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY[
    'Tenant','User','Session','AuditLog','Customer','Lead',
    'NumberLedger','NumberScopeState','DocCounter','NumberMigrationGate',
    'Order','Quotation','Invoice','Ticket','QuoteRequest'
  ]
  LOOP
    EXECUTE format('CREATE POLICY rls16dr_owner_full_%s ON public.%I TO sanad_ledger_owner USING (true) WITH CHECK (true);', t, t);
  END LOOP;
END $ownerpol$;

-- ---------------------------------------------------------------------------
-- 3) Auth/session SECURITY DEFINER rework (F-AUDIT-06): internal identity
--    checks + authenticator-plane grants. Every function pins search_path.
-- ---------------------------------------------------------------------------
GRANT CREATE ON SCHEMA public TO sanad_ledger_owner;
SET ROLE sanad_ledger_owner;

-- 3a) Login lookup: returns the stored hash ONLY to the sanad_authenticator
--     plane (EXECUTE is revoked from sanad_app — SQL injection as the
--     application role cannot read password hashes at all).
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

-- 3b) Session minting: authenticator plane only (see 3a). Internal ACTIVE
--     check on the target user; the application role holds NO EXECUTE, so
--     sessions can only be created on a verified login/register flow.
CREATE OR REPLACE FUNCTION public.sanad_auth_session_create(p_token text, p_user_id text, p_ttl_ms bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public."User" u
                  WHERE u."id" = p_user_id AND u."status" = 'ACTIVE') THEN
    RAISE EXCEPTION 'USER_NOT_ACTIVE';
  END IF;
  INSERT INTO public."Session" ("id", "userId", "expiresAt", "lastSeenAt")
  VALUES (p_token, p_user_id, clock_timestamp() + (p_ttl_ms || ' milliseconds')::interval, clock_timestamp())
  ON CONFLICT ("id") DO NOTHING;
  RETURN found;
END $f$;

-- 3c) Self hash accessor: INTERNAL self-check — only the session-bound user
--     may read their own hash (the app role cannot read ANY other user's).
CREATE OR REPLACE FUNCTION public.sanad_auth_self_hash(p_user_id text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v text;
BEGIN
  IF public.sanad_ctx_user() IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;
  SELECT u."passwordHash" INTO v FROM public."User" u WHERE u."id" = p_user_id LIMIT 1;
  RETURN v;
END $f$;

-- 3d) Password change: INTERNAL self-check — the session-bound user only.
CREATE OR REPLACE FUNCTION public.sanad_auth_change_password(p_user_id text, p_new_hash text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  IF public.sanad_ctx_user() IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;
  UPDATE public."User" SET "passwordHash" = p_new_hash WHERE "id" = p_user_id;
  RETURN found;
END $f$;

-- 3e) Platform user creation: INTERNAL platform check — a verified platform
--     session ('*') is required; tenant sessions and unauthenticated calls
--     are refused. Role whitelist unchanged.
CREATE OR REPLACE FUNCTION public.sanad_admin_create_platform_user(
  p_email text, p_name text, p_role text, p_hash text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_id text;
BEGIN
  IF public.sanad_ctx_tenant() IS DISTINCT FROM '*' THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;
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

-- 3f) Mass revocation: INTERNAL check — self, same tenant, or platform '*'.
CREATE OR REPLACE FUNCTION public.sanad_auth_session_revoke_all(p_user_id text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE n integer; v_tenant text;
BEGIN
  SELECT u."tenantId" INTO v_tenant FROM public."User" u WHERE u."id" = p_user_id LIMIT 1;
  IF public.sanad_ctx_user() IS DISTINCT FROM p_user_id
     AND public.sanad_ctx_tenant() IS DISTINCT FROM '*'
     AND public.sanad_ctx_tenant() IS DISTINCT FROM v_tenant THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;
  DELETE FROM public."Session" WHERE "userId" = p_user_id;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $f$;

-- 3g) Session-count aggregate: tenant-scoped internally — platform sessions
--     may count any user; tenant sessions only their own users.
CREATE OR REPLACE FUNCTION public.sanad_session_counts(p_user_ids text[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v jsonb := '{}'::jsonb; v_ctx text := public.sanad_ctx_tenant();
BEGIN
  IF v_ctx IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;
  SELECT COALESCE(jsonb_object_agg("userId", c), '{}'::jsonb) INTO v
    FROM (SELECT s."userId", count(*)::int AS c
            FROM public."Session" s
            JOIN public."User" u ON u."id" = s."userId"
           WHERE s."userId" = ANY (p_user_ids)
             AND (v_ctx = '*' OR u."tenantId" = v_ctx)
           GROUP BY s."userId") x;
  RETURN v;
END $f$;

-- 3h) Register tenant owner: unchanged behavior (creates tenant + OWNER user);
--     the app supplies the freshly-computed hash of a password it just
--     received (no stored hash ever transits to the app).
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

-- 3i) Session lifecycle (bearer semantics unchanged): lookup/purge enforce
--     expiry + retention; revoke deletes by presented token (possession =
--     authorization, same as the cookie itself).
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

-- 3j) Public reference lookups (public data — unchanged semantics).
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

-- 3k) NEW — shared-quote VIEWED flip: the token is the authorization; only
--     SENT -> VIEWED is reachable from the public plane, idempotent.
CREATE OR REPLACE FUNCTION public.sanad_store_quotation_mark_viewed(p_number text, p_token text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE n integer;
BEGIN
  UPDATE public."Quotation"
     SET "status" = 'VIEWED', "viewedAt" = clock_timestamp()
   WHERE "quoteNo" = p_number AND "shareToken" = p_token AND "status" = 'SENT';
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n > 0;
END $f$;

-- 3l) NEW — guest checkout customer find-or-create: the slug plane can only
--     dedupe/create customers of the DB-validated storefront tenant (no
--     directory read outside it).
CREATE OR REPLACE FUNCTION public.sanad_store_customer_find_or_create(
  p_slug text, p_name text, p_email text, p_phone text, p_city text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_tenant text; v_id text;
BEGIN
  SELECT t."id" INTO v_tenant FROM public."Tenant" t
   WHERE t."slug" = p_slug AND t."status" = 'ACTIVE' AND t."storefrontEnabled" = true
   LIMIT 1;
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'STORE_NOT_AVAILABLE';
  END IF;
  IF p_email IS NOT NULL THEN
    SELECT c."id" INTO v_id FROM public."Customer" c
     WHERE c."tenantId" = v_tenant
       AND (c."email" = p_email OR (p_phone IS NOT NULL AND c."phone" = p_phone))
     LIMIT 1;
  END IF;
  IF v_id IS NULL THEN
    INSERT INTO public."Customer" ("id", "tenantId", "name", "email", "phone", "city", "status")
    VALUES ('c16dr' || md5(COALESCE(p_name, '') || COALESCE(p_email, '') || clock_timestamp()::text || 'c'), v_tenant,
            p_name, p_email, p_phone, p_city, 'ACTIVE')
    RETURNING "id" INTO v_id;
  END IF;
  RETURN v_id;
END $f$;

-- 3m) NEW — smart-request escalation lead capture: the public plane cannot
--     write the PRIVATE Lead table directly; the definer bounds the insert to
--     the DB-validated storefront tenant with fixed public fields.
CREATE OR REPLACE FUNCTION public.sanad_store_lead_create(
  p_slug text, p_name text, p_email text, p_phone text, p_notes text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_tenant text; v_id text;
BEGIN
  SELECT t."id" INTO v_tenant FROM public."Tenant" t
   WHERE t."slug" = p_slug AND t."status" = 'ACTIVE' AND t."storefrontEnabled" = true
   LIMIT 1;
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'STORE_NOT_AVAILABLE';
  END IF;
  INSERT INTO public."Lead" ("id", "tenantId", "name", "email", "phone", "source", "status", "score", "notes", "createdAt")
  VALUES ('c16dr' || md5(COALESCE(p_name, '') || clock_timestamp()::text || 'l'), v_tenant,
          left(p_name, 120), p_email, p_phone, 'WEBSITE', 'NEW', 20, left(p_notes, 500), clock_timestamp())
  RETURNING "id" INTO v_id;
  RETURN v_id;
END $f$;

-- 3n) NEW — shared quotation payload: the full read-only document behind the
--     share token (the tenant-scoped Quotation read is session-plane only, so
--     the public print view renders from this definer payload instead).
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
        'productSlug', p."slug") ORDER BY qi."createdAt", qi."id")
        FROM public."QuotationItem" qi
        LEFT JOIN public."Product" p ON p."id" = qi."productId"
       WHERE qi."quotationId" = q."id"), '[]'::jsonb)
  ) INTO v
  FROM public."Quotation" q
  WHERE q."quoteNo" = p_number AND q."shareToken" = p_token
    AND q."status" IN ('SENT','VIEWED','ACCEPTED');
  RETURN v;
END $f$;

RESET ROLE;
REVOKE CREATE ON SCHEMA public FROM sanad_ledger_owner;

-- Function privilege closure: PUBLIC never inherits anything; the app role
-- gets exactly the guarded surfaces; login lookup + session minting belong to
-- the authenticator plane ONLY (F-AUDIT-06).
REVOKE ALL ON FUNCTION public.sanad_auth_lookup_user_by_email(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sanad_auth_session_create(text, text, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sanad_auth_self_hash(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sanad_auth_change_password(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sanad_auth_register_tenant_owner(text, text, text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sanad_admin_create_platform_user(text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sanad_auth_session_lookup(text, bigint, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sanad_auth_session_revoke(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sanad_auth_session_revoke_all(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sanad_auth_session_purge(bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sanad_session_counts(text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sanad_tenant_public_by_slug(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sanad_store_product_ref(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sanad_store_quotation_ref(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sanad_store_quotation_mark_viewed(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sanad_store_customer_find_or_create(text, text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sanad_store_lead_create(text, text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sanad_store_quotation_payload(text, text) FROM PUBLIC;

-- Application plane: guarded auth surfaces + public references.
GRANT EXECUTE ON FUNCTION public.sanad_auth_self_hash(text) TO sanad_app;
GRANT EXECUTE ON FUNCTION public.sanad_auth_change_password(text, text) TO sanad_app;
GRANT EXECUTE ON FUNCTION public.sanad_auth_register_tenant_owner(text, text, text, text, text, text) TO sanad_app;
GRANT EXECUTE ON FUNCTION public.sanad_admin_create_platform_user(text, text, text, text) TO sanad_app;
GRANT EXECUTE ON FUNCTION public.sanad_auth_session_lookup(text, bigint, bigint) TO sanad_app;
GRANT EXECUTE ON FUNCTION public.sanad_auth_session_revoke(text) TO sanad_app;
GRANT EXECUTE ON FUNCTION public.sanad_auth_session_revoke_all(text) TO sanad_app;
GRANT EXECUTE ON FUNCTION public.sanad_auth_session_purge(bigint) TO sanad_app;
GRANT EXECUTE ON FUNCTION public.sanad_session_counts(text[]) TO sanad_app;
GRANT EXECUTE ON FUNCTION public.sanad_tenant_public_by_slug(text) TO sanad_app;
GRANT EXECUTE ON FUNCTION public.sanad_store_product_ref(text) TO sanad_app;
GRANT EXECUTE ON FUNCTION public.sanad_store_quotation_ref(text, text) TO sanad_app;
GRANT EXECUTE ON FUNCTION public.sanad_store_quotation_mark_viewed(text, text) TO sanad_app;
GRANT EXECUTE ON FUNCTION public.sanad_store_customer_find_or_create(text, text, text, text, text) TO sanad_app;
GRANT EXECUTE ON FUNCTION public.sanad_store_lead_create(text, text, text, text, text) TO sanad_app;
GRANT EXECUTE ON FUNCTION public.sanad_store_quotation_payload(text, text) TO sanad_app;

-- Authenticator plane: login hash lookup + session minting ONLY (provisioned
-- login role; sanad_app must hold NEITHER — fail-closed if absent). The 16D
-- migration granted both to sanad_app; CREATE OR REPLACE preserves grants, so
-- they are revoked EXPLICITLY here (F-AUDIT-06).
DO $authgrant$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sanad_authenticator') THEN
    RAISE EXCEPTION 'PROVISIONING-REQUIRED: sanad_authenticator role must exist before this migration (D5 provisioning)';
  END IF;
END $authgrant$;
REVOKE ALL ON FUNCTION public.sanad_auth_lookup_user_by_email(text) FROM sanad_app;
REVOKE ALL ON FUNCTION public.sanad_auth_session_create(text, text, bigint) FROM sanad_app;
GRANT EXECUTE ON FUNCTION public.sanad_auth_lookup_user_by_email(text) TO sanad_authenticator;
GRANT EXECUTE ON FUNCTION public.sanad_auth_session_create(text, text, bigint) TO sanad_authenticator;

-- ---------------------------------------------------------------------------
-- 4) Runtime guardrails on the application identity (unchanged, re-asserted).
-- ---------------------------------------------------------------------------
ALTER ROLE sanad_app SET statement_timeout = '30s';
ALTER ROLE sanad_app SET idle_in_transaction_session_timeout = '15s';
ALTER ROLE sanad_authenticator SET statement_timeout = '15s';
ALTER ROLE sanad_authenticator SET idle_in_transaction_session_timeout = '15s';
