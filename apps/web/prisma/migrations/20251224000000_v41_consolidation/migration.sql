-- SNAD — V4.1 §3/§4 consolidation migration:
--   1. Atomic DocumentCounter (concurrent-safe number allocation)
--   2. Session idle-timeout tracking (lastSeenAt)
--   3. Ticket SLA deadlines + escalation marker
-- Backfills keep full continuity with pre-existing rows.

-- 1) DocCounter -------------------------------------------------------------
CREATE TABLE "DocCounter" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "counter" TEXT NOT NULL,
    "current" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "DocCounter_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DocCounter_tenantId_counter_key" ON "DocCounter"("tenantId", "counter");
CREATE INDEX "DocCounter_tenantId_idx" ON "DocCounter"("tenantId");
ALTER TABLE "DocCounter" ADD CONSTRAINT "DocCounter_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- backfill: current = live row count per tenant per counter (sequence continuity)
INSERT INTO "DocCounter" ("id", "tenantId", "counter", "current")
SELECT 'dc_' || md5(t.id || ':order'), t.id, 'order',
       (SELECT count(*)::int FROM "Order" o WHERE o."tenantId" = t.id) FROM "Tenant" t;
INSERT INTO "DocCounter" ("id", "tenantId", "counter", "current")
SELECT 'dc_' || md5(t.id || ':quote'), t.id, 'quote',
       (SELECT count(*)::int FROM "Quotation" q WHERE q."tenantId" = t.id) FROM "Tenant" t;
INSERT INTO "DocCounter" ("id", "tenantId", "counter", "current")
SELECT 'dc_' || md5(t.id || ':invoice'), t.id, 'invoice',
       (SELECT count(*)::int FROM "Invoice" i WHERE i."tenantId" = t.id) FROM "Tenant" t;
INSERT INTO "DocCounter" ("id", "tenantId", "counter", "current")
SELECT 'dc_' || md5(t.id || ':ticket'), t.id, 'ticket',
       (SELECT count(*)::int FROM "Ticket" k WHERE k."tenantId" = t.id) FROM "Tenant" t;

-- 2) Session idle tracking --------------------------------------------------
ALTER TABLE "Session" ADD COLUMN "lastSeenAt" TIMESTAMP(3);
UPDATE "Session" SET "lastSeenAt" = "createdAt";

-- 3) Ticket SLA --------------------------------------------------------------
ALTER TABLE "Ticket" ADD COLUMN "firstResponseDueAt" TIMESTAMP(3),
                     ADD COLUMN "resolveDueAt" TIMESTAMP(3),
                     ADD COLUMN "escalatedAt" TIMESTAMP(3);
UPDATE "Ticket" SET "firstResponseDueAt" = "createdAt" + (
  CASE "priority"
    WHEN 'URGENT' THEN interval '2 hours'
    WHEN 'HIGH'   THEN interval '8 hours'
    WHEN 'MEDIUM' THEN interval '24 hours'
    ELSE               interval '72 hours'
  END);
UPDATE "Ticket" SET "resolveDueAt" = "createdAt" + (
  CASE "priority"
    WHEN 'URGENT' THEN interval '8 hours'
    WHEN 'HIGH'   THEN interval '24 hours'
    WHEN 'MEDIUM' THEN interval '72 hours'
    ELSE               interval '168 hours'
  END);

-- 4) RLS parity with the deny-by-default policy (no permissive policies)
ALTER TABLE "public"."DocCounter" ENABLE ROW LEVEL SECURITY;
