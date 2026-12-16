-- The barbering grooming package was a base service filed as an add-on.
--
-- "The Full Signature Grooming Package (Haircut + Beard)" was added in the
-- admin console with kind = ADDON. That is not cosmetic: an add-on cannot
-- stand on its own anywhere in the app.
--
--   * src/app/provider/onboarding/wizard.tsx — the menu step requires at
--     least one non-ADDON item, so a barber whose main offering is the
--     package cannot finish onboarding at all.
--   * src/app/pro/[slug]/storefront-booking.tsx — an add-on is dropped from
--     the basket unless a base service in the same category is also chosen,
--     so a client cannot book the package by itself.
--   * src/app/api/availability/route.ts — add-ons are excluded from the
--     duration used to find slots, so its 60 minutes reserved no time.
--   * the "from £" headline on a storefront ignores add-ons.
--
-- Matched on name and category rather than id, so this applies to the live
-- row without depending on a cuid generated in production. The guard on
-- kind makes it a no-op once corrected, and on any database that never had
-- the row the statement simply matches nothing.

UPDATE "Service"
   SET "kind" = 'SERVICE'
 WHERE "category" = 'Afro Fades & Barbing'
   AND "name" = 'The Full Signature Grooming Package (Haircut + Beard)'
   AND "kind" = 'ADDON';
