CREATE TYPE "siteradar"."AuditMode" AS ENUM ('PAGE', 'LINK');
ALTER TABLE "siteradar"."AuditRun" ADD COLUMN "mode" "siteradar"."AuditMode" NOT NULL DEFAULT 'LINK';
ALTER TABLE "siteradar"."AuditRun" ADD COLUMN "targetUrl" TEXT;