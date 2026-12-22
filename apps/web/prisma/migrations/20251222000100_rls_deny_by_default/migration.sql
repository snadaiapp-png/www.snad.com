-- SNAD — Row Level Security: deny-by-default on all public tables.
--
-- Access-path assessment (RLS decision record):
-- * The application NEVER talks to Postgres from the browser.
-- * ALL reads/writes go: Browser -> Next.js Server APIs -> Prisma -> PostgreSQL.
-- * Prisma connects as the table owner (sanad_app), which bypasses RLS,
--   so the application is unaffected by these statements.
-- * Supabase Data API (PostgREST anon/authenticated roles) has NO policies
--   => zero rows visible, zero rows writable. Anonymous access is denied.
-- * No `USING (true)` permissive policies are created. Nothing is public-writable.
-- * RLS is deliberately NOT forced for the owner (FORCE not used).

ALTER TABLE "public"."AuditLog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Cart" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."CartItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Category" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."CmsPage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."CmsSection" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Collection" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."CollectionItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Coupon" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Currency" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Customer" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."DeliveryOption" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."EmailDelivery" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."EmailTemplate" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."EntityVersion" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Integration" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."IntegrationEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Invoice" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Lead" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."MediaAsset" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Message" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Notification" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Offer" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Opportunity" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Order" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."OrderItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."PricingPlan" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Product" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."ProductImage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."ProductRelation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."ProductVideo" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Quotation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."QuotationItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."QuoteRequest" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Review" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Session" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."ShippingMethod" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."ShippingZone" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."SiteSetting" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."SocialConnector" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."SocialLink" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."SocialPost" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."StoreEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."TaxRate" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Tenant" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Ticket" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."TicketReply" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."TrainingOption" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."User" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."WishlistItem" ENABLE ROW LEVEL SECURITY;
