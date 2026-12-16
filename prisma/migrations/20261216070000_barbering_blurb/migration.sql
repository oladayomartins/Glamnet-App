-- Tidy the Afro Fades & Barbing blurb.
--
-- It was typed into the admin console as "men , children  and ladies haircut,
-- Shaving and general haircut": a space before the comma, a double space, a
-- mid-sentence capital, and "haircut" twice. It shows under the category tile
-- in the directory and, since the specialisms line is now generated from these
-- rows, verbatim in /llms.txt — so a typo here is quoted to answer engines.
--
-- The replacement keeps what the original was reaching for, which the other
-- blurbs do not say: that this category covers women and children as well as
-- men, and shaving as well as cutting. It follows the house style of the rest
-- (a comma-separated list, sentence case, no closing full stop).
--
-- Matched on slug and guarded by inequality rather than on the old text, so an
-- unseen trailing space cannot turn this into a silent no-op, and a re-run
-- changes nothing. updatedAt is set by hand because this is raw SQL, not
-- Prisma, and @updatedAt only fires through the client.

UPDATE "Category"
   SET "blurb" = 'Fades, line-ups, shaves and haircuts for men, women and children',
       "updatedAt" = CURRENT_TIMESTAMP
 WHERE "slug" = 'afro-fades-barbering'
   AND "blurb" <> 'Fades, line-ups, shaves and haircuts for men, women and children';
