-- Admin rights from ADMIN_EMAILS now need proof that the login controls the
-- address (a session from an emailed link or code, or a Google identity that
-- verified it), recorded here the first time it is seen. Supabase's own
-- email_confirmed_at can't be relied on: with "Confirm email" off it is set
-- on every signup.
ALTER TABLE "AppUser" ADD COLUMN "emailVerifiedAt" TIMESTAMP(3);

-- Admins who already hold the role keep it: they were let in under the old
-- rule, and locking them out of the console on deploy would help no one.
UPDATE "AppUser" SET "emailVerifiedAt" = "createdAt" WHERE "role" = 'ADMIN';
