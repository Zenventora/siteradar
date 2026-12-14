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

- Free: one website, 15 pages per audit.
- Standard: up to 10 websites, 50 pages per audit, 30-day trial. No payment collection is enabled yet.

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
- Production requires the shared Supabase PostgreSQL connection, private server environment variables, and a durable background worker/queue before high-volume scheduled crawling is enabled. The Render Free web service may sleep when idle, so scheduled crawls are best-effort while it is asleep.

## Current scope

The initial product foundation includes workspace onboarding, Free/Standard plan limits, account handoff, dashboard, site management, on-demand crawl audits, audit history, page-level SEO checks and issue triage. Advanced JavaScript rendering, Lighthouse/CrUX, recurring schedules, team invitations, PDF exports and billing are later phases.
