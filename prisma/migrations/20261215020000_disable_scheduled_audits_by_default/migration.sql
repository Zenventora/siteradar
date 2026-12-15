SET search_path TO siteradar;

-- Scheduled audits are not a supported customer feature in the current release.
-- Disable existing schedule flags and make manual-only the database default.
ALTER TABLE "Site" ALTER COLUMN "scheduleEnabled" SET DEFAULT false;
UPDATE "Site" SET "scheduleEnabled" = false, "nextScheduledAt" = NULL;
