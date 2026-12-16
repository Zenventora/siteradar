CREATE SCHEMA IF NOT EXISTS siteradar;
SET search_path TO siteradar;

CREATE TYPE "Plan" AS ENUM ('FREE','STANDARD');
CREATE TYPE "MemberRole" AS ENUM ('OWNER','ADMIN','EDITOR','VIEWER');
CREATE TYPE "AuditStatus" AS ENUM ('QUEUED','RUNNING','COMPLETED','FAILED');
CREATE TYPE "IssueSeverity" AS ENUM ('CRITICAL','WARNING','INFO');
CREATE TYPE "IssueStatus" AS ENUM ('OPEN','RESOLVED','IGNORED');
CREATE TABLE "Workspace" ("id" UUID NOT NULL DEFAULT gen_random_uuid(),"name" TEXT NOT NULL,"industry" TEXT NOT NULL DEFAULT 'Other',"plan" "Plan" NOT NULL DEFAULT 'FREE',"trialEndsAt" TIMESTAMP(3),"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL,CONSTRAINT "Workspace_pkey" PRIMARY KEY ("id"));
CREATE TABLE "WorkspaceMember" ("id" UUID NOT NULL DEFAULT gen_random_uuid(),"workspaceId" UUID NOT NULL,"userId" UUID NOT NULL,"role" "MemberRole" NOT NULL DEFAULT 'OWNER',"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,CONSTRAINT "WorkspaceMember_pkey" PRIMARY KEY ("id"));
CREATE TABLE "Site" ("id" UUID NOT NULL DEFAULT gen_random_uuid(),"workspaceId" UUID NOT NULL,"name" TEXT NOT NULL,"url" TEXT NOT NULL,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL,"scheduleEnabled" BOOLEAN NOT NULL DEFAULT true,"nextScheduledAt" TIMESTAMP(3),CONSTRAINT "Site_pkey" PRIMARY KEY ("id"));
CREATE TABLE "AuditRun" ("id" UUID NOT NULL DEFAULT gen_random_uuid(),"workspaceId" UUID NOT NULL,"siteId" UUID NOT NULL,"status" "AuditStatus" NOT NULL DEFAULT 'QUEUED',"score" INTEGER,"pagesScanned" INTEGER NOT NULL DEFAULT 0,"issuesCount" INTEGER NOT NULL DEFAULT 0,"errorMessage" TEXT,"startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"completedAt" TIMESTAMP(3),CONSTRAINT "AuditRun_pkey" PRIMARY KEY ("id"));
CREATE TABLE "CrawledPage" ("id" UUID NOT NULL DEFAULT gen_random_uuid(),"workspaceId" UUID NOT NULL,"auditRunId" UUID NOT NULL,"siteId" UUID NOT NULL,"url" TEXT NOT NULL,"statusCode" INTEGER NOT NULL,"title" TEXT NOT NULL DEFAULT '',"description" TEXT NOT NULL DEFAULT '',"h1Count" INTEGER NOT NULL DEFAULT 0,"canonical" TEXT NOT NULL DEFAULT '',"wordCount" INTEGER NOT NULL DEFAULT 0,"internalLinks" INTEGER NOT NULL DEFAULT 0,"imagesMissingAlt" INTEGER NOT NULL DEFAULT 0,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,CONSTRAINT "CrawledPage_pkey" PRIMARY KEY ("id"));
CREATE TABLE "AuditIssue" ("id" UUID NOT NULL DEFAULT gen_random_uuid(),"workspaceId" UUID NOT NULL,"auditRunId" UUID NOT NULL,"siteId" UUID NOT NULL,"code" TEXT NOT NULL,"title" TEXT NOT NULL,"severity" "IssueSeverity" NOT NULL,"status" "IssueStatus" NOT NULL DEFAULT 'OPEN',"url" TEXT NOT NULL,"recommendation" TEXT NOT NULL,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL,CONSTRAINT "AuditIssue_pkey" PRIMARY KEY ("id"));
CREATE UNIQUE INDEX "WorkspaceMember_workspaceId_userId_key" ON "WorkspaceMember"("workspaceId","userId");
CREATE INDEX "WorkspaceMember_userId_idx" ON "WorkspaceMember"("userId");
CREATE INDEX "WorkspaceMember_workspaceId_userId_idx" ON "WorkspaceMember"("workspaceId","userId");
CREATE UNIQUE INDEX "Site_workspaceId_url_key" ON "Site"("workspaceId","url");
CREATE INDEX "Site_workspaceId_createdAt_idx" ON "Site"("workspaceId","createdAt");
CREATE INDEX "AuditRun_workspaceId_startedAt_idx" ON "AuditRun"("workspaceId","startedAt");
CREATE INDEX "AuditRun_siteId_startedAt_idx" ON "AuditRun"("siteId","startedAt");
CREATE INDEX "AuditRun_workspaceId_status_idx" ON "AuditRun"("workspaceId","status");
CREATE INDEX "CrawledPage_workspaceId_auditRunId_idx" ON "CrawledPage"("workspaceId","auditRunId");
CREATE INDEX "CrawledPage_siteId_url_idx" ON "CrawledPage"("siteId","url");
CREATE INDEX "AuditIssue_workspaceId_status_severity_idx" ON "AuditIssue"("workspaceId","status","severity");
CREATE INDEX "AuditIssue_workspaceId_auditRunId_idx" ON "AuditIssue"("workspaceId","auditRunId");
CREATE INDEX "AuditIssue_siteId_url_idx" ON "AuditIssue"("siteId","url");
ALTER TABLE "WorkspaceMember" ADD CONSTRAINT "WorkspaceMember_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Site" ADD CONSTRAINT "Site_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AuditRun" ADD CONSTRAINT "AuditRun_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AuditRun" ADD CONSTRAINT "AuditRun_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CrawledPage" ADD CONSTRAINT "CrawledPage_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CrawledPage" ADD CONSTRAINT "CrawledPage_auditRunId_fkey" FOREIGN KEY ("auditRunId") REFERENCES "AuditRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CrawledPage" ADD CONSTRAINT "CrawledPage_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AuditIssue" ADD CONSTRAINT "AuditIssue_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AuditIssue" ADD CONSTRAINT "AuditIssue_auditRunId_fkey" FOREIGN KEY ("auditRunId") REFERENCES "AuditRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AuditIssue" ADD CONSTRAINT "AuditIssue_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Composite tenant constraints prevent a record from linking a site or audit owned by another workspace.
ALTER TABLE "Site" ADD CONSTRAINT "Site_id_workspaceId_key" UNIQUE ("id", "workspaceId");
ALTER TABLE "AuditRun" ADD CONSTRAINT "AuditRun_id_workspaceId_key" UNIQUE ("id", "workspaceId");
ALTER TABLE "AuditRun" ADD CONSTRAINT "AuditRun_site_workspace_fkey" FOREIGN KEY ("siteId", "workspaceId") REFERENCES "Site"("id", "workspaceId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CrawledPage" ADD CONSTRAINT "CrawledPage_audit_workspace_fkey" FOREIGN KEY ("auditRunId", "workspaceId") REFERENCES "AuditRun"("id", "workspaceId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CrawledPage" ADD CONSTRAINT "CrawledPage_site_workspace_fkey" FOREIGN KEY ("siteId", "workspaceId") REFERENCES "Site"("id", "workspaceId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AuditIssue" ADD CONSTRAINT "AuditIssue_audit_workspace_fkey" FOREIGN KEY ("auditRunId", "workspaceId") REFERENCES "AuditRun"("id", "workspaceId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AuditIssue" ADD CONSTRAINT "AuditIssue_site_workspace_fkey" FOREIGN KEY ("siteId", "workspaceId") REFERENCES "Site"("id", "workspaceId") ON DELETE CASCADE ON UPDATE CASCADE;

-- Keep SiteRadar records isolated from the existing EMenu and other product data.
-- The app accesses these tables only through its private server-side PostgreSQL connection.
ALTER TABLE "Workspace" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "WorkspaceMember" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Site" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AuditRun" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CrawledPage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AuditIssue" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "Workspace", "WorkspaceMember", "Site", "AuditRun", "CrawledPage", "AuditIssue" FROM anon, authenticated;
