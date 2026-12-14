-- Five categories the marketplace did not cover, and the services under them.
--
-- The six live categories leave real gaps for a Black and Asian beauty
-- marketplace. Lashes existed only as a cluster-lash ADD-ON under MUA, so a
-- lash tech had nothing to build a menu from; threading, a staple of Asian
-- beauty, had no home at all; locs are a different trade from braiding and
-- were folded into Afro & Textured; mehndi sits beside the Asian bridal and
-- gele work the homepage already leads on, but could not be booked.
--
-- As with Event Photography & Decor, these come by migration rather than by
-- hand in the admin console, because the services have to exist in the same
-- breath: the onboarding wizard only offers catalogue services, so a category
-- with no services is a specialty a vendor can tick and then not sell.
--
-- sortOrder starts at 200 to sit clear of every existing category, whose
-- values are admin-curated; reorder the tiles in the console rather than here.
--
-- Prices are the catalogue's suggestions, not fixed rates: every vendor sets
-- their own in the menu step, and these are only what the field starts on.
-- They are first-pass UK figures and worth an eye before any vendor sees them.

INSERT INTO "Category" ("id", "slug", "name", "emoji", "blurb", "sortOrder", "updatedAt") VALUES
  ('cat_lashes_brows', 'lashes-brows', 'Lashes & Brows', '👁️',
   'Lash extensions, lifts, brow lamination and threading', 200, CURRENT_TIMESTAMP),
  ('cat_locs', 'locs-loc-care', 'Locs & Loc Care', '🌀',
   'Starter locs, retwists, interlocking and loc styling', 210, CURRENT_TIMESTAMP),
  ('cat_waxing_threading', 'waxing-threading', 'Waxing & Threading', '🧵',
   'Face and body waxing, threading and hair removal', 220, CURRENT_TIMESTAMP),
  ('cat_facials_skincare', 'facials-skincare', 'Facials & Skincare', '🧖',
   'Deep cleanse facials, pigmentation care and skin treatments', 230, CURRENT_TIMESTAMP),
  ('cat_henna_mehndi', 'henna-mehndi', 'Henna & Mehndi', '🤲',
   'Bridal mehndi, party henna and guest designs', 240, CURRENT_TIMESTAMP)
ON CONFLICT DO NOTHING;

INSERT INTO "Service" ("id", "name", "description", "priceMinor", "durationMinutes", "kind", "category") VALUES
  -- Lashes & Brows
  ('svc_lash_classic', 'Classic Lash Set',
   'One extension per natural lash, for a defined everyday look.',
   4500, 90, 'SERVICE', 'Lashes & Brows'),
  ('svc_lash_hybrid', 'Hybrid Lash Set',
   'Classic and volume lashes mixed, for texture with some fullness.',
   5500, 105, 'SERVICE', 'Lashes & Brows'),
  ('svc_lash_volume', 'Russian Volume Lash Set',
   'Handmade fans for a full, dense set.',
   6500, 120, 'SERVICE', 'Lashes & Brows'),
  ('svc_lash_infill', 'Lash Infill',
   'Two to three week top-up on an existing set.',
   3000, 60, 'SERVICE', 'Lashes & Brows'),
  ('svc_lash_lift', 'Lash Lift & Tint',
   'Lifts and tints the natural lash, no extensions.',
   4000, 60, 'SERVICE', 'Lashes & Brows'),
  ('svc_brow_lamination', 'Brow Lamination & Shape',
   'Brows set upward and shaped, with a tidy finish.',
   4000, 60, 'SERVICE', 'Lashes & Brows'),
  ('svc_brow_threading', 'Brow Threading',
   'Thread shaping, cleaner on sensitive skin than wax.',
   1200, 20, 'SERVICE', 'Lashes & Brows'),
  ('svc_brow_henna', 'Henna Brows',
   'Henna tint that stains the skin as well as the hair, for a fuller shape.',
   2500, 45, 'SERVICE', 'Lashes & Brows'),
  ('svc_brow_tint', 'Brow Tint',
   'Added to a shape or thread.',
   800, 15, 'ADDON', 'Lashes & Brows'),

  -- Locs & Loc Care
  ('svc_loc_retwist', 'Loc Retwist',
   'Roots retwisted and the locs styled, on established locs.',
   4500, 120, 'SERVICE', 'Locs & Loc Care'),
  ('svc_loc_starter', 'Starter Locs',
   'Comb coils or two-strand starters to begin a loc journey.',
   7000, 180, 'SERVICE', 'Locs & Loc Care'),
  ('svc_loc_interlock', 'Interlocking',
   'Roots interlocked rather than twisted, for a longer-lasting hold.',
   6000, 180, 'SERVICE', 'Locs & Loc Care'),
  ('svc_loc_repair', 'Loc Repair & Reattachment',
   'Thinning roots, breaks and loose locs repaired.',
   4000, 90, 'SERVICE', 'Locs & Loc Care'),
  ('svc_loc_styling', 'Loc Styling',
   'Updo, barrel rolls or pipe cleaner curls on existing locs.',
   3000, 60, 'SERVICE', 'Locs & Loc Care'),
  ('svc_loc_wash', 'Wash & Steam Treatment',
   'Clarifying wash and steam, added to a retwist or interlock.',
   2000, 45, 'ADDON', 'Locs & Loc Care'),

  -- Waxing & Threading
  ('svc_wax_full_leg', 'Full Leg Wax',
   'Ankle to upper thigh.',
   3000, 45, 'SERVICE', 'Waxing & Threading'),
  ('svc_wax_half_leg', 'Half Leg Wax',
   'Ankle to knee.',
   1800, 30, 'SERVICE', 'Waxing & Threading'),
  ('svc_wax_hollywood', 'Hollywood Wax',
   'Full intimate wax, everything removed.',
   3500, 45, 'SERVICE', 'Waxing & Threading'),
  ('svc_wax_brazilian', 'Brazilian Wax',
   'Intimate wax with a strip left.',
   3000, 40, 'SERVICE', 'Waxing & Threading'),
  ('svc_wax_underarm', 'Underarm Wax',
   'Quick underarm wax.',
   1000, 15, 'SERVICE', 'Waxing & Threading'),
  ('svc_thread_full_face', 'Full Face Threading',
   'Brows, lip, chin, cheeks and sides.',
   1800, 30, 'SERVICE', 'Waxing & Threading'),
  ('svc_thread_lip_chin', 'Upper Lip & Chin Threading',
   'Added to another wax or thread.',
   800, 15, 'ADDON', 'Waxing & Threading'),

  -- Facials & Skincare
  ('svc_facial_deep_cleanse', 'Deep Cleanse Facial',
   'Double cleanse, exfoliation, extractions and a mask.',
   4500, 60, 'SERVICE', 'Facials & Skincare'),
  ('svc_facial_glow', 'Hydrating Glow Facial',
   'Hydration-led facial with massage, for dull or tight skin.',
   5500, 75, 'SERVICE', 'Facials & Skincare'),
  ('svc_facial_pigmentation', 'Pigmentation & Dark Spot Facial',
   'Targets hyperpigmentation and post-spot marks on deeper skin tones.',
   6500, 75, 'SERVICE', 'Facials & Skincare'),
  ('svc_facial_dermaplane', 'Dermaplaning',
   'Vellus hair and dead skin removed for a smooth finish.',
   4000, 45, 'SERVICE', 'Facials & Skincare'),
  ('svc_facial_back', 'Back Facial',
   'Cleanse, exfoliation and extractions for the back and shoulders.',
   5000, 60, 'SERVICE', 'Facials & Skincare'),
  ('svc_facial_led', 'LED Light Therapy',
   'Added to a facial, for breakouts or redness.',
   2500, 30, 'ADDON', 'Facials & Skincare'),

  -- Henna & Mehndi
  ('svc_mehndi_bridal_full', 'Bridal Mehndi — Hands & Feet',
   'Full bridal design, hands and feet, to a brief.',
   15000, 240, 'SERVICE', 'Henna & Mehndi'),
  ('svc_mehndi_bridal_hands', 'Bridal Mehndi — Hands Only',
   'Full bridal design on the hands and forearms.',
   9000, 150, 'SERVICE', 'Henna & Mehndi'),
  ('svc_mehndi_party', 'Party Henna',
   'Designs for an engagement, mehndi night, Eid or a birthday.',
   4000, 60, 'SERVICE', 'Henna & Mehndi'),
  ('svc_mehndi_guest', 'Guest Henna',
   'Per guest, for one simple design on the day.',
   1500, 20, 'SERVICE', 'Henna & Mehndi'),
  ('svc_mehndi_extra_design', 'Extra Guest Design',
   'One more guest design, added on the day.',
   1000, 15, 'ADDON', 'Henna & Mehndi')
ON CONFLICT DO NOTHING;
