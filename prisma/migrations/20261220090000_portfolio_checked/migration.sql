-- Vetting by real work instead of paperwork.
--
-- Provider.portfolioCheckedAt is trust tier 1, "Portfolio checked": 4+ own-work
-- photos, a linked Instagram or TikTok, and a Stripe-verified bank. The
-- Verified badge (isVerified) becomes an optional tier 2.
--
-- Service.requiresInsurance marks the licensed treatments that need approved
-- insurance before a vendor can offer them.
--
-- Both columns are added with a constant default or as nullable, which
-- Postgres records without rewriting the table.

ALTER TABLE "Provider" ADD COLUMN "portfolioCheckedAt" TIMESTAMP(3);
ALTER TABLE "Service" ADD COLUMN "requiresInsurance" BOOLEAN NOT NULL DEFAULT false;

-- Vendors who already meet tier 1.
UPDATE "Provider" p
SET "portfolioCheckedAt" = CURRENT_TIMESTAMP
WHERE p."payoutsEnabled" = true
  AND (btrim(p."instagramHandle") <> '' OR btrim(p."tiktokHandle") <> '')
  AND (SELECT count(*) FROM "ProviderLookbookImage" l WHERE l."providerId" = p."id") >= 4;

-- The treatments the policy names: massage, chemical relaxers and bleaching,
-- lash extensions, acrylic and BIAB nails. Admins can change any of these in
-- the catalogue.
UPDATE "Service"
SET "requiresInsurance" = true
WHERE "category" ILIKE '%massage%'
   OR "name" ~* '(massage|relax|bleach|lash extension|acrylic|biab)';
