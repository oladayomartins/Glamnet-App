-- Twelve base services filed as add-ons in the admin console.
--
-- Same defect as the barbering grooming package corrected in
-- 20261216000000, and with the same consequences: an add-on cannot stand
-- on its own anywhere in the app. The onboarding wizard requires at least
-- one non-ADDON item before a vendor can finish; the storefront basket
-- drops an add-on unless a base service in the same category is also
-- chosen; the availability route leaves add-ons out of the duration used
-- to find slots; and the "from £" headline on a storefront ignores them.
--
-- So a £220 South Asian bridal booking and a £200 Sisterlocks install
-- could not be booked by themselves at all.
--
-- There is no code fault behind this: both the admin form
-- (src/app/admin/(console)/catalogue/catalogue-manager.tsx) and the server
-- schema (src/lib/server/admin/catalogue.ts) default kind to SERVICE. The
-- rows were saved as add-ons by hand, which the "Type: Service / Add-on"
-- label invites — it reads as "am I adding this on to the catalogue?".
--
-- The genuine add-ons are deliberately left alone: Deep Conditioning
-- Treatment, Gel Removal, Cluster Lashes, and the six shipped with the
-- new categories (extra photography hour, LED therapy, extra guest design,
-- brow tint, loc wash, lip and chin threading).
--
-- Matched on category and name rather than the cuids generated in
-- production, and guarded on kind, so this is a no-op once corrected and
-- matches nothing on a database that never had these rows.

UPDATE "Service"
   SET "kind" = 'SERVICE'
 WHERE "kind" = 'ADDON'
   AND ("category", "name") IN (
     ('Afro & Textured',         'Boho knotless braid'),
     ('Afro & Textured',         'Classic Cornrows / All-Backs (Basic Men''s / Short)'),
     ('Afro & Textured',         'Crochet Braids Installation (Full Head)'),
     ('Afro & Textured',         'Dreadlock'),
     ('Afro & Textured',         'Relock'),
     ('Afro & Textured',         'Sisterlocks'),
     ('MUA Glam & Asian Bridal', 'Soft Glam Makeup Artistry'),
     ('MUA Glam & Asian Bridal', 'South Asian Bridal / Nikkah / Registry Artistry'),
     ('MUA Glam & Asian Bridal', 'Theatrical, Cosplay & SFX Artistry'),
     ('Massage & Wellness',      'Bespoke Sports Massage & Recovery Stretching'),
     ('Massage & Wellness',      'Deep Tissue Massage'),
     ('Massage & Wellness',      'Low-Sensory Quiet Decompression (Age & Neuro-Inclusive')
   );

-- The same row is missing its closing bracket, which clients see on the
-- menu and in their booking confirmation.
UPDATE "Service"
   SET "name" = 'Low-Sensory Quiet Decompression (Age & Neuro-Inclusive)'
 WHERE "category" = 'Massage & Wellness'
   AND "name" = 'Low-Sensory Quiet Decompression (Age & Neuro-Inclusive';
