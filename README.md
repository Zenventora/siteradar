# SiteRadar

SiteRadar is ZenVentora's website intelligence workspace. It is built as a dedicated product and uses ZenVentora Accounts for identity and session handoff. It does not contain local login, signup, password reset or credential forms.

## Product flow

1. Sign in or create an account at `accounts.zenventora.in`.
2. Accounts sends a one-time product handoff to SiteRadar.
3. SiteRadar validates the Accounts access token with the Accounts Supabase Auth API and exchanges it for HttpOnly, Secure product cookies.
4. SiteRadar refreshes expired sessions server-side.
5. First-time users complete workspace and website onboarding; returning users with a workspace go to their dashboard.
6. Every data query is scoped to the authenticated user's workspace membership.

## Plans

- Free and Standard are available in the onboarding flow; Standard includes a 30-day trial. No payment collection is enabled yet.
- Numeric site/page caps currently present in development code are temporary implementation defaults, not user-approved public plan limits. Confirm them before publishing pricing or opening broad signup.

## Local development

Copy `.env.example` to `.env`. Use the existing EMenu Supabase project's PostgreSQL connection for `DATABASE_URL`, adding `schema=siteradar` to the query string. SiteRadar uses its own isolated PostgreSQL schema and migration history; do not point it at the `public` schema. Use the ZenVentora Accounts Supabase URL/publishable key for account verification, then:

```sh
npm install
npx prisma generate
npx prisma migrate deploy
npm run dev
```

## Security and operations

- Credentials are never collected by SiteRadar.
- Product sessions are HttpOnly cookies; token verification and refresh happen server-side.
- Website crawls reject localhost/private IP targets and external-domain redirects, cap page count and response size, and time out slow requests.
- API routes resolve workspace membership from the verified Accounts user ID; site, audit, issue and page reads/writes are always scoped by workspace ID.
- Composite database constraints also prevent audit, page and issue rows from linking to a site or audit owned by another workspace.
- Keep `DATABASE_URL` private to the server. Never expose database credentials or service-role secrets to the browser.
- Production requires the shared Supabase PostgreSQL connection and private server environment variables. The code includes an in-process, database-backed audit queue and a scheduler scaffold. Scheduled audits are disabled for customer use: new sites default to manual-only, the schedule API rejects activation, and the scheduler runs only when `ENABLE_SCHEDULED_AUDITS=true` is explicitly configured. The Render Free web service may sleep when idle, so the first request after inactivity may take longer.

## Implemented in the SiteIQ parity branch

- Website-scoped dashboard, audit history and issue lists. The dashboard validates that the selected site belongs to the signed-in workspace before filtering.
- Separate single-URL Page Audit and sitemap/site Link Audit run modes.
- Persisted structured audit report JSON, report detail view, page-level results and findings.
- Bounded same-origin crawling, sitemap discovery, robots.txt handling, internal/external link and media URL checks with dead / blocked / unreachable / server-error classifications.
- Static metadata and SEO checks: title and description presence/length, canonical count, H1 count, HTML language, viewport, Open Graph and Twitter card tags, JSON-LD syntax, duplicate titles, image alt coverage.
- Static security-header presence checks, staging-vs-production robots expectations, required asset patterns and configurable CTA selector detection.
- Optional content-reference lexical coverage comparison and configured pricing-page price extraction.
- Per-website settings for must-in assets, staging hosts, translation patterns, product glossary, restricted files, CTA selectors and pricing pages/currency.
- Explicit not_run / partial statuses for browser-only checks; unavailable checks are not represented as passing.

## Remaining feature parity before a full public release

The current branch is a meaningful static-audit expansion, not a complete SiteIQ replacement. The following still need implementation and real tests:

- Real browser execution: JavaScript-rendered pages, console capture, Playwright multi-device screenshots, visual regression, synchronized Live Preview frames and OCR.
- Lighthouse / PageSpeed Insights / CrUX performance data and accurate network-throttled mobile runs.
- WCAG 2.1/2.2 axe-core accessibility scanning, keyboard walkthrough and interactive-state testing.
- True regional/IP privacy and consent-banner checks, cookie flags, CSP quality and deeper security testing.
- Full external-link retry strategy, redirects with hop history, configurable crawl limits, sitemap/run history and delta comparison.
- Spell-check dictionary with language detection, per-site glossary effects and OCR glossary.
- Full pricing audit with region simulation and authoritative comparison source; current configured price extraction is static only.
- Complete Prepare for Live asset manifest, pre/live HEAD verification, grouping and CSV export.
- Landing-page form submission smoke tests, UTM/tracking integrity and EU opt-in state verification.
- Settings management for all five lists is present, but some lists do not yet affect a browser-based check because browser checks are not implemented.
- AI summaries, scheduled audits, notifications, analytics/events, team roles/invitations, API docs/help UI, shareable expiring reports and PDF/CSV exports.
- Cross-run issue fingerprints, trends, root-cause grouping, release gate and CI integration.

Do not call SiteRadar production-ready until the database is connected, migrations are applied, CI is green, Accounts handoff is tested end-to-end, two-account isolation tests pass, and the remaining browser-based release-critical checks have been either implemented or explicitly excluded from the launch scope.

## ZenVentora Common Accounts handoff

SiteRadar does not create or store a separate password. Authentication is owned by
`accounts.zenventora.in` and the product accepts only a verified Common Accounts
session.

- **New account / product signup:** Common Accounts returns a one-time session
  handoff in the redirect fragment. SiteRadar removes the fragment from browser
  history and exchanges the access and refresh tokens at
  `POST /api/auth/common/session`.
- **Existing account / sign-in:** Common Accounts submits a top-level form POST to
  the same endpoint. SiteRadar validates the session and sets product-owned,
  HttpOnly cookies before redirecting to the dashboard.
- **Session refresh:** SiteRadar refreshes the Common Accounts refresh token on
  the server and rotates its product cookies. The browser never reads these
  tokens.
- **Sign out:** SiteRadar clears its product cookies and asks Common Accounts to
  revoke the global session. The user is then returned to the ZenVentora site.
- **Identity boundary:** the Common Accounts user ID is the stable identity key.
  Workspace, website, audit, and issue records remain in the isolated
  `siteradar` database schema and are scoped by workspace membership.

The session-exchange endpoint accepts requests from the Common Accounts origin
and the SiteRadar product origin only (plus local development origins outside
production). Do not add wildcard origins or expose Common Accounts tokens to
client-side storage.

Required Render configuration:
- `COMMON_SUPABASE_URL`: the Common Accounts Supabase project URL.
- `COMMON_SUPABASE_PUBLISHABLE_KEY`: the matching publishable key.
- `DATABASE_URL`: the PostgreSQL connection string with the `siteradar` schema
  selected.

Before release, verify both entry paths (new signup and existing-user sign-in),
expired-session refresh, global logout, and workspace isolation using two
different Common Accounts identities. A successful build alone is not an
end-to-end authentication sign-off.
