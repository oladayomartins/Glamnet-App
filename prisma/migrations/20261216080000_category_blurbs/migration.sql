-- Make each category's blurb name what is actually bookable in it.
--
-- These blurbs are no longer internal labels. They are shown to a vendor in
-- the onboarding wizard while they choose their specialties, they sit under
-- each tile in the /salons directory, and since the specialisms line is
-- generated from these rows they are published verbatim in /llms.txt.
--
-- None of them was broken the way the barbering one was. The problem is that
-- several undersold the catalogue, which costs a vendor deciding whether a
-- category is theirs and an answer engine deciding what GLAMNET covers:
--
--   * Manicures & Pedicures said "Gel, BIAB and nail overlays" and did not
--     mention pedicures at all, which is half the category's own name, nor
--     acrylic extensions.
--   * Massage & Wellness said "Deep tissue, sports and therapeutic massage",
--     leaving out aromatherapy, Indian head therapy and reiki — the wellness
--     half of the name.
--   * MUA Glam & Asian Bridal opened on "Cosmetics", which no client says,
--     and omitted soft and full glam and SFX work entirely.
--   * Event Photography & Decor only restated its own name.
--
-- Every clause below names a service that exists in the catalogue today, so
-- the blurbs cannot promise work no vendor can be booked for. House style is
-- unchanged: a comma-separated list, sentence case, no closing full stop.
--
-- "Henna & Mehndi" and "Afro Fades & Barbing" are deliberately absent.
-- Henna already names its three services accurately, and barbering was
-- corrected in 20261216070000; rewriting either would be churn.
--
-- Guarded by inequality rather than matching the old text, because a stored
-- blurb can carry trailing whitespace that an exact match would miss — as
-- the barbering row did. A re-run changes nothing.

UPDATE "Category" SET "blurb" = v."blurb", "updatedAt" = CURRENT_TIMESTAMP
  FROM (VALUES
    ('afro-textured',            'Knotless braids, cornrows, twists and protective styling'),
    ('mua-bridal',               'Soft and full glam, South Asian bridal, gele tying and SFX'),
    ('nails',                    'Gel, BIAB, acrylic extensions and dry pedicures'),
    ('massage-wellness',         'Deep tissue, sports and aromatherapy massage, Indian head therapy and reiki'),
    ('events-photography-decor', 'Half and full-day photography, styling, florals and balloon arches'),
    ('lashes-brows',             'Lash extensions, lifts, brow lamination, threading and henna brows'),
    ('locs-loc-care',            'Starter locs, retwists, interlocking, sisterlocks and loc styling'),
    ('waxing-threading',         'Leg, underarm and intimate waxing, plus face and brow threading'),
    ('facials-skincare',         'Deep cleanse and hydrating facials, pigmentation care and dermaplaning')
  ) AS v("slug", "blurb")
 WHERE "Category"."slug" = v."slug"
   AND "Category"."blurb" <> v."blurb";
