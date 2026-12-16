-- Move the three real loc services into Locs & Loc Care.
--
-- Dreadlock, Relock and Sisterlocks were added to Afro & Textured because
-- that was the only hair category at the time. Locs & Loc Care now exists
-- (20261214010000), and locs are a different trade from braiding.
--
-- Service.category is a plain string, and the vendor-to-service join
-- (ProviderService) is keyed on serviceId, so no vendor loses a menu item:
-- anyone already offering these keeps them, and they simply group under
-- Locs on the storefront from now on.
--
-- What does change is which specialty offers them. The onboarding wizard
-- filters the catalogue by the categories a vendor has ticked
-- (src/app/provider/onboarding/page.tsx), so from here a vendor must tick
-- Locs & Loc Care to add these three, and ticking Afro & Textured alone no
-- longer offers them.
--
-- "Soft Faux Locs" is deliberately left in Afro & Textured: it is a
-- protective style installed and maintained like braids, not loc care.
--
-- Guarded on the old category, so a re-run changes nothing and a database
-- without these rows matches nothing.

UPDATE "Service"
   SET "category" = 'Locs & Loc Care'
 WHERE "category" = 'Afro & Textured'
   AND "name" IN ('Dreadlock', 'Relock', 'Sisterlocks');
