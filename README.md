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
- Production requires the shared Supabase PostgreSQL connection and private server environment variables. A durable background worker/queue will be required before recurring scheduled crawling can be enabled. The Render Free web service may sleep when idle, so the first request after inactivity may take longer. No scheduled crawler worker is active in the current release.

## Current scope

The initial product foundation includes workspace onboarding, Free/Standard plan flow, account handoff, dashboard, site management, on-demand static-HTML crawl audits, audit history, page-level technical SEO checks and issue triage. It does not currently provide JavaScript rendering, Lighthouse/CrUX performance analysis, full accessibility or security scanning, recurring scheduled audits, email notifications, team invitations, PDF/CSV report exports or paid billing. These remain later phases.


Active Render application origin: `https://siteradar-app.onrender.com/`. The previous `siteradar.zenventora.in` destination is not currently confirmed on the active Render web service; use the verified service origin until a branded custom domain is configured.
