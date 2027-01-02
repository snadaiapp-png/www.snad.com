-- Provision once using the database administrator after the identity-plane migrations.
-- The runtime receives only EXECUTE. No grants on User, Session or reset rows.
BEGIN;
CREATE SCHEMA sanad_recovery AUTHORIZATION sanad_ledger_owner;
REVOKE ALL ON SCHEMA sanad_recovery FROM PUBLIC;
SET LOCAL ROLE sanad_ledger_owner;
CREATE TABLE sanad_recovery.challenge (
  uid text PRIMARY KEY, digest text NOT NULL UNIQUE, prior text NOT NULL,
  issued timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON sanad_recovery.challenge FROM PUBLIC, sanad_app, sanad_authenticator;
ALTER TABLE sanad_recovery.challenge ENABLE ROW LEVEL SECURITY;
ALTER TABLE sanad_recovery.challenge FORCE ROW LEVEL SECURITY;
CREATE POLICY recovery_owner ON sanad_recovery.challenge TO sanad_ledger_owner USING (true) WITH CHECK (true);

CREATE FUNCTION sanad_recovery.issue(address text, fingerprint text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE recipient text;
BEGIN
  IF fingerprint IS NULL OR fingerprint !~ '^[0-9a-f]{64}$' THEN RETURN NULL; END IF;
  DELETE FROM sanad_recovery.challenge WHERE issued < clock_timestamp() - interval '15 minutes';
  INSERT INTO sanad_recovery.challenge AS c(uid,digest,prior)
    SELECT u.id,fingerprint,encode(sha256(convert_to(u."passwordHash" || ':' || u.email,'UTF8')),'hex')
    FROM public."User" u WHERE u.email=address AND u.status='ACTIVE'
      AND (u."tenantId" IS NULL OR EXISTS (SELECT 1 FROM public."Tenant" t WHERE t.id=u."tenantId" AND t.status='ACTIVE'))
    ON CONFLICT (uid) DO UPDATE SET digest=EXCLUDED.digest,prior=EXCLUDED.prior,issued=clock_timestamp()
    WHERE c.issued < clock_timestamp() - interval '90 seconds'
    RETURNING address INTO recipient;
  RETURN recipient;
END $$;

CREATE FUNCTION sanad_recovery.consume(address text, fingerprint text, replacement text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE target text; original text;
BEGIN
  IF replacement IS NULL OR replacement !~ '^scrypt:[a-f0-9]{32}:[a-f0-9]{128}$' THEN RETURN false; END IF;
  DELETE FROM sanad_recovery.challenge c USING public."User" u
    WHERE c.uid=u.id AND u.email=address AND c.digest=fingerprint
      AND c.issued > clock_timestamp() - interval '15 minutes'
      AND c.prior=encode(sha256(convert_to(u."passwordHash" || ':' || u.email,'UTF8')),'hex')
    RETURNING c.uid,c.prior INTO target,original;
  IF target IS NULL THEN RETURN false; END IF;
  UPDATE public."User" u SET "passwordHash"=replacement WHERE u.id=target
    AND original=encode(sha256(convert_to(u."passwordHash" || ':' || u.email,'UTF8')),'hex')
    AND u.email=address AND u.status='ACTIVE'
    AND (u."tenantId" IS NULL OR EXISTS (SELECT 1 FROM public."Tenant" t WHERE t.id=u."tenantId" AND t.status='ACTIVE'));
  IF NOT FOUND THEN RETURN false; END IF;
  DELETE FROM public."Session" WHERE "userId"=target;
  RETURN true;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA sanad_recovery FROM PUBLIC, sanad_app;
GRANT USAGE ON SCHEMA sanad_recovery TO sanad_authenticator;
GRANT EXECUTE ON FUNCTION sanad_recovery.issue(text,text), sanad_recovery.consume(text,text,text) TO sanad_authenticator;
COMMIT;
