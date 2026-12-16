-- Three descriptions lost their first character.
--
-- "Dreadlock" opens on "he founding stage", "Sisterlocks" on "pecialized
-- micro-loc", and "Express Dry Manicure" on "recision dry cuticle tidy".
-- Exactly one leading character in each, which is what a paste that clips
-- the first keystroke looks like. Clients read these on the vendor's menu
-- and in search results.
--
-- Each statement puts the missing letter back rather than rewriting the
-- text, so the vendor's own wording is untouched. The LIKE guard is
-- anchored, so once corrected the pattern no longer matches and a re-run
-- changes nothing; on a database without these rows it matches nothing.

UPDATE "Service"
   SET "description" = 'T' || "description"
 WHERE "category" = 'Afro & Textured'
   AND "name" = 'Dreadlock'
   AND "description" LIKE 'he founding stage%';

UPDATE "Service"
   SET "description" = 'S' || "description"
 WHERE "category" = 'Afro & Textured'
   AND "name" = 'Sisterlocks'
   AND "description" LIKE 'pecialized micro-loc%';

UPDATE "Service"
   SET "description" = 'P' || "description"
 WHERE "category" = 'Manicures & Pedicures'
   AND "name" = 'Express Dry Manicure (Basic Gel/Shellac)'
   AND "description" LIKE 'recision dry cuticle tidy%';
