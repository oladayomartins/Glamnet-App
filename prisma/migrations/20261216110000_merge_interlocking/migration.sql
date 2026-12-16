-- "Relock" and "Interlocking" were the same technique twice.
--
-- Relock: "Precision root maintenance using a specialised latch tool. The
-- technician pulls the new hair growth through the base of the loc in a
-- precise 4-point rotation pattern..." at £85 for 2.5 hours. Interlocking:
-- "Roots interlocked rather than twisted, for a longer-lasting hold." at £60
-- for 3. A latch tool pulling new growth through the base of the loc in a
-- four-point rotation is interlocking — it is the standard method — so a
-- client saw two prices for one appointment and no way to tell them apart.
--
-- Interlocking survives: it is the term the site already uses in the category
-- blurb and in the loc retwist guide, so a client meets one word everywhere.
-- It takes Relock's description, which is the vendor's own and the better of
-- the two, and Relock's £85 and 2.5 hours, which came from the business and
-- agree with each other.
--
-- Deactivated, not deleted, for the same reasons as 20261216100000:
-- ProviderService cascades on delete and BookingItem does not, so a DELETE
-- would either strip vendors' menus silently or fail against booking history.

-- 1. Carry vendors across, keeping their own price, duration and pin. A vendor
--    offering both keeps the row they already have.
INSERT INTO "ProviderService" ("providerId", "serviceId", "priceMinor", "durationMinutes", "isFeatured")
SELECT ps."providerId", 'svc_loc_interlock', ps."priceMinor", ps."durationMinutes", ps."isFeatured"
  FROM "ProviderService" ps
  JOIN "Service" s ON s."id" = ps."serviceId"
 WHERE s."name" = 'Relock' AND s."category" = 'Locs & Loc Care'
ON CONFLICT ("providerId", "serviceId") DO NOTHING;

-- 2. Drop the redundant links.
DELETE FROM "ProviderService" ps
 USING "Service" s
 WHERE s."id" = ps."serviceId"
   AND s."name" = 'Relock'
   AND s."category" = 'Locs & Loc Care';

-- 3. Fold the fuller description and the business's price and time into the
--    surviving row.
UPDATE "Service"
   SET "description" = 'Precision root maintenance using a specialised latch tool. New growth is pulled through the base of the loc in a four-point rotation, locking it cleanly down to the scalp line.',
       "priceMinor" = 8500,
       "durationMinutes" = 150
 WHERE "id" = 'svc_loc_interlock'
   AND "priceMinor" <> 8500;

-- 4. Retire the duplicate.
UPDATE "Service"
   SET "isActive" = false
 WHERE "name" = 'Relock'
   AND "category" = 'Locs & Loc Care'
   AND "isActive";
