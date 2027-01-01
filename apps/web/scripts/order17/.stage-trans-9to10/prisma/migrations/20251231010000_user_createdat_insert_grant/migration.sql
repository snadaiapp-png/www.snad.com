-- ORDER 17-R2 §4 — corrective grant migration (never applied to any permanent
-- environment; lands together with the ORDER 17 settlement migration).
--
-- Root cause (proven by captured SQL on a disposable local cluster): the
-- Prisma 7 client materializes @default(now()) client-side and sends
-- "createdAt" explicitly on INSERT INTO "User". The ORDER 16D-R column grant
-- (migration 7) omitted INSERT("createdAt"), so EVERY tenant-staff creation
-- through /v1/users failed with 42501 permission denied — while the guarded
-- SECURITY DEFINER platform-user factory kept working. This grants exactly
-- the missing column, nothing else (least privilege preserved; passwordHash
-- stays unreachable for SELECT/UPDATE).
GRANT INSERT ("createdAt") ON public."User" TO sanad_app;

-- Post-grant verification (fail-closed): the tenant-staff creation path must
-- be able to INSERT the columns it writes, and MUST NOT gain anything else.
DO $verify$
BEGIN
  IF NOT has_column_privilege('sanad_app', 'public."User"', 'createdAt', 'INSERT') THEN
    RAISE EXCEPTION 'ORDER17R2_VERIFY_FAILED: sanad_app must hold INSERT on User.createdAt';
  END IF;
  IF has_column_privilege('sanad_app', 'public."User"', 'passwordHash', 'SELECT')
     OR has_column_privilege('sanad_app', 'public."User"', 'passwordHash', 'UPDATE') THEN
    RAISE EXCEPTION 'ORDER17R2_VERIFY_FAILED: passwordHash must stay SELECT/UPDATE-denied for sanad_app';
  END IF;
  IF has_column_privilege('sanad_app', 'public."User"', 'role', 'UPDATE') THEN
    RAISE EXCEPTION 'ORDER17R2_VERIFY_FAILED: role must stay UPDATE-denied for sanad_app (role changes flow through privileged factories)';
  END IF;
END
$verify$;
