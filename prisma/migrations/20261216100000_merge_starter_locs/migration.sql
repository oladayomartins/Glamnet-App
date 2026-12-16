-- "Dreadlocks" and "Starter Locs" were the same appointment twice.
--
-- Both sit in Locs & Loc Care and both describe starting a loc journey:
-- Dreadlocks as "the founding stage of the dreadlock journey... sectioned
-- into clean geometric grid lines and twisted from root to end" at £150 for
-- five hours, Starter Locs as "comb coils or two-strand starters to begin a
-- loc journey" at £70 for three. A vendor building a menu could not tell
-- which to pick and a client could not tell what the £80 bought.
--
-- "Starter Locs" survives: it is the term the trade uses and it matches the
-- category's other names (Loc Retwist, Loc Repair, Loc Styling). It takes
-- the fuller description, and the £150 and five hours, because those two
-- came from the business and agree with each other — a full head sectioned
-- into a grid is not three hours' work, and £70 for five hours is £14 an
-- hour, which no skilled loc stylist should be shown as a starting point.
--
-- The duplicate is DEACTIVATED, not deleted. ProviderService cascades on
-- delete, so a DELETE would strip the service from vendors' menus without
-- a word, and BookingItem has no cascade, so it would instead fail against
-- any booking that referenced it. Deactivating takes it out of the
-- catalogue, keeps booking history intact and can be undone.

-- 1. Carry any vendor offering the duplicate across, keeping their own price,
--    duration and pin. A vendor who somehow offers both keeps the row they
--    already have rather than having it overwritten.
INSERT INTO "ProviderService" ("providerId", "serviceId", "priceMinor", "durationMinutes", "isFeatured")
SELECT ps."providerId", 'svc_loc_starter', ps."priceMinor", ps."durationMinutes", ps."isFeatured"
  FROM "ProviderService" ps
  JOIN "Service" s ON s."id" = ps."serviceId"
 WHERE s."name" = 'Dreadlocks' AND s."category" = 'Locs & Loc Care'
ON CONFLICT ("providerId", "serviceId") DO NOTHING;

-- 2. Drop the now-redundant links to the duplicate.
DELETE FROM "ProviderService" ps
 USING "Service" s
 WHERE s."id" = ps."serviceId"
   AND s."name" = 'Dreadlocks'
   AND s."category" = 'Locs & Loc Care';

-- 3. Fold the better description and the honest time and price into the
--    surviving row.
UPDATE "Service"
   SET "description" = 'The founding stage of a loc journey: hair sectioned into a clean grid and started as comb coils or two-strand twists, root to end.',
       "priceMinor" = 15000,
       "durationMinutes" = 300
 WHERE "id" = 'svc_loc_starter'
   AND "durationMinutes" <> 300;

-- 4. Retire the duplicate.
UPDATE "Service"
   SET "isActive" = false
 WHERE "name" = 'Dreadlocks'
   AND "category" = 'Locs & Loc Care'
   AND "isActive";
