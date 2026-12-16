-- American spellings in the service catalogue, set to British English.
--
-- GLAMNET is a UK marketplace and the rest of the site uses -ise ("vendors
-- who specialise in..."), but descriptions written in the admin console came
-- in with -ize, "color", "fibers" and "localized". Clients read these on the
-- vendor's menu and in search results, so the voice should be consistent.
--
-- Thirteen occurrences across eleven services:
--   specialized x4  (Relock, Sisterlocks, Indian Head & Scalp, Gele Tie)
--   utilizes/utilizing x4  (Sisterlocks, Stitch Feed-In Braids,
--                           Systemic Aromatherapy, Indian Head & Scalp)
--   color x2  (Sculpted Acrylic, Soft Glam Makeup Artistry)
--   localized, customized, fibers x1 each
--
-- Only the spelling changes; the vendor's own wording and punctuation stand.
-- Service names carry no American spellings, so names are left alone.
--
-- Every replacement is one-way: "colour" does not contain "color", and
-- "specialised" does not contain "specialized", so the WHERE no longer
-- matches once applied and a re-run changes nothing.

UPDATE "Service"
   SET "description" =
         replace(replace(replace(replace(replace(replace(replace(replace(
           "description",
           'Specialized', 'Specialised'),
           'specialized', 'specialised'),
           'utilizes',    'utilises'),
           'utilizing',   'utilising'),
           'localized',   'localised'),
           'customized',  'customised'),
           'fibers',      'fibres'),
           'color',       'colour')
 WHERE "description" ~ 'Specialized|specialized|utilizes|utilizing|localized|customized|fibers|color';
