-- Event photography and decor: a category and the services under it.
--
-- The homepage now offers both, and until this there was nothing behind the
-- words: no category to browse, and — the part that actually blocks the
-- business — nothing a photographer or decorator could pick when building
-- their menu, since the onboarding wizard offers only catalogue services.
--
-- Categories are normally added by an admin in the console, which is how
-- "Afro Fades & Barbering" arrived. This one comes by migration because the
-- services have to exist in the same breath, and because the hero is already
-- live promising it.
--
-- Prices are the catalogue's suggestions, not fixed rates: every vendor sets
-- their own in the menu step, and these are only what the field starts on.
-- They are first-pass UK figures and worth an eye before any vendor sees them.

INSERT INTO "Category" ("id", "slug", "name", "emoji", "blurb", "sortOrder", "updatedAt") VALUES
  ('cat_events_decor', 'events-photography-decor', 'Event Photography & Decor', '🎉',
   'Event photography, decor and styling', 60, CURRENT_TIMESTAMP)
ON CONFLICT DO NOTHING;

INSERT INTO "Service" ("id", "name", "description", "priceMinor", "durationMinutes", "kind", "category") VALUES
  ('svc_event_photo_half', 'Event Photography — Half Day',
   'Up to four hours of coverage, with edited images delivered after.',
   35000, 240, 'SERVICE', 'Event Photography & Decor'),
  ('svc_event_photo_full', 'Event Photography — Full Day',
   'Up to eight hours of coverage, with edited images delivered after.',
   60000, 480, 'SERVICE', 'Event Photography & Decor'),
  ('svc_event_decor', 'Event Decor & Styling',
   'Styling and dressing the space: tables, drapes and florals to a brief.',
   25000, 180, 'SERVICE', 'Event Photography & Decor'),
  ('svc_balloon_arch', 'Balloon Arch & Backdrop',
   'Built on site to your colours, for a birthday, naming or engagement.',
   18000, 120, 'SERVICE', 'Event Photography & Decor'),
  ('svc_event_extra_hour', 'Extra Hour of Coverage',
   'One more hour on the day, added to a photography booking.',
   7500, 60, 'ADDON', 'Event Photography & Decor')
ON CONFLICT DO NOTHING;
