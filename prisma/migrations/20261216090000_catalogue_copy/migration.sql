-- Catalogue copy faults a client can see.
--
-- Everything here was typed into the admin console and shows on a vendor's
-- menu, in search results and, for the categories, in /llms.txt. None of it
-- is a code fault.
--
-- The descriptions written below are drafts in GLAMNET's voice, not the
-- vendor's own words, because there were none to keep: those two rows had an
-- empty description. They are worth a read before they stand for long.

-- 1. The two priciest MUA services described themselves with nothing at all.
UPDATE "Service"
   SET "description" = 'Long-wear bridal makeup for a Nikkah, registry or reception: skin prep, a full base built to photograph well, and lashes.'
 WHERE "name" = 'South Asian Bridal / Nikkah / Registry Artistry'
   AND "description" = '';

UPDATE "Service"
   SET "description" = 'Character and special-effects makeup for stage, cosplay and photo shoots, built to the brief and to last under lights.'
 WHERE "name" = 'Theatrical, Cosplay & SFX Artistry'
   AND "description" = '';

-- 2. This one stopped mid-sentence, on the word "wavy".
UPDATE "Service"
   SET "description" = 'Standard knotless braids featuring premium loose curly or wavy hair through the lengths, for a soft bohemian finish.'
 WHERE "name" = 'Boho knotless braid'
   AND "description" LIKE '%loose curly or wavy';

-- 3. "An non-invasive".
UPDATE "Service"
   SET "description" = replace("description", 'An non-invasive', 'A non-invasive')
 WHERE "description" LIKE 'An non-invasive%';

-- 4. Three descriptions ran off without a full stop. Added only where the text
--    ends on a word, so a row already punctuated is untouched.
UPDATE "Service"
   SET "description" = "description" || '.'
 WHERE "name" IN ('Dreadlock', 'Sisterlocks', 'Gele Tie')
   AND "description" <> ''
   AND right("description", 1) ~ '[a-zA-Z]';

-- 5. Names: a stray space after the slash, where the catalogue's own style is
--    a spaced slash ("Low / Mid / High Skin-Fade"), and a service named in the
--    singular and in lower case where every sibling is Title Case.
UPDATE "Service" SET "name" = 'Full / Heavy Glam Makeup'
 WHERE "name" = 'Full/ Heavy Glam Makeup';

UPDATE "Service" SET "name" = 'Boho Knotless Braids'
 WHERE "name" = 'Boho knotless braid';

UPDATE "Service" SET "name" = 'Dreadlocks'
 WHERE "name" = 'Dreadlock';
