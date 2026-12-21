-- Cluster lashes are glued near the eyes like lash extensions, so they are
-- flagged too (Service.requiresInsurance). The flag is advisory: it prompts the
-- vendor to upload insurance and never blocks listing. Admins can still change
-- this per service in the catalogue.
UPDATE "Service"
SET "requiresInsurance" = true
WHERE "name" ~* 'cluster lash';
