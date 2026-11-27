# IndexSiren app (v1)

SEO regression monitoring for freelancers and small agencies. IndexSiren crawls client sites after each deploy and on a schedule, compares every crawl with a baseline, and sends one plain-English digest when something important breaks (noindex, robots.txt blocks, canonical mistakes, 5xx/404, missing titles, broken JSON-LD and so on).

The brand name, placeholder domain (`indexsiren.com`) and crawler User-Agent all live in `src/lib/brand.ts`. Product spec and pricing: `../BRIEF.md`. Decisions: `../DECISIONS.md`.

## Quick start

```bash
cp .env.example .env            # then edit APP_SECRET; the defaults suit local dev
npm install
# Postgres 16 must be running locally. For example:
#   sudo service postgresql start
#   sudo -u postgres psql -c "create user indexsiren with password 'indexsiren' createdb;"
#   sudo -u postgres createdb -O indexsiren indexsiren
#   sudo -u postgres createdb -O indexsiren indexsiren_test
npm run db:migrate              # app tables + pg-boss schema
npm run dev                     # web app on http://localhost:3000
npm run worker                  # in a second terminal: crawler, instant checks, scheduler
```

When `RESEND_API_KEY` is empty, emails are printed to the worker or web console and stored for the dev inbox at http://localhost:3000/dev/emails. Sign-in links appear there.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` / `npm run build` / `npm start` | Next.js app (marketing site and dashboard) |
| `npm run worker` | Background worker (pg-boss): crawls, instant checks, and a 15-minute scheduler tick |
| `npm run db:migrate` | Applies the SQL migrations in `drizzle/` and installs the pg-boss schema |
| `npm run db:generate` | Generates a new migration after you edit `src/lib/db/schema.ts` |
| `npm test` | Vitest unit tests, plus stripe-mock integration tests (skipped when stripe-mock isn't running) |
| `npm run e2e` | Playwright end-to-end run. It resets `indexsiren_test`, starts the fixture site, worker and a production build, and saves screenshots to `../screenshots/` |
| `npm run fixture` | Runs the mutable fixture website on :4010 |
| `npm run metrics -- 14` | Daily event counts and MRR, for STATUS.md |
| `npm run stripe:setup` | Creates products and prices in Stripe **test** mode and prints the `STRIPE_PRICE_*` lines. Refuses live keys |

stripe-mock for the integration tests: `docker run --rm -p 12111:12111 stripe/stripe-mock:latest`.

## Environment variables

See `.env.example`. Key points:

- `APP_ENV`: `development` | `test` | `production` (the default when unset). The DevMailer inbox, `/api/dev/emails` and the mock checkout only work outside production.
- `SSRF_TEST_ALLOW_HOSTS`: hosts that bypass the SSRF guard (for example `127.0.0.1,localhost` for the fixture site). It is ignored unless `APP_ENV=test`.
- `RESEND_API_KEY` and `MAIL_FROM`: real email. Without a key, dev and test use the DevMailer, and production logs the email and drops it.
- `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and `STRIPE_PRICE_{FREELANCER,AGENCY,STUDIO}_{MONTHLY,ANNUAL}`: billing. Without a key, dev and test use `MockBilling`. `STRIPE_API_BASE` points the SDK at stripe-mock.
- `NEXT_PUBLIC_UMAMI_URL` and `NEXT_PUBLIC_UMAMI_SITE_ID`: optional Umami script tag.
- `CRAWL_RPS`: requests per second per host. It is capped at 2 outside tests.

## Architecture

```
Next.js (App Router)            Postgres                 Worker (tsx src/worker)
- marketing, /check, /r/:token  - app tables (Drizzle)   - queue "crawl"        -> runCrawl()
- /app dashboard (server actions)- pgboss schema (jobs)   - queue "instant-check"-> runInstantCheck()
- /api/hooks/deploy/:id/:token  <------- jobs ------->   - queue "schedule-tick" (cron */15):
- /api/stripe/webhook                                       expire trials, enqueue due crawls
- /api/instant-check
```

- **Crawler** (`src/lib/crawler/`) uses undici and cheerio and reads HTML only. It fetches robots.txt first (RFC 9309 parser in `robots.ts`, and the file is also a monitored field), then the sitemap (from the user, robots.txt or `/sitemap.xml`, with sitemap indexes supported), then BFS over same-host internal links, seeded with the baseline's URLs so removed pages get rechecked. Concurrency is 2, with at most 2 requests per second per host. Crawl-delay is honoured up to 10s. The User-Agent is `IndexSirenBot/1.0 (+https://indexsiren.com/bot)`. The page cap comes from the plan, and there is a 5 MB body limit.
- **SSRF guard** (`ssrf.ts`): only http(s), no credentials in URLs, and no internal hostnames. A blocklist covers loopback, private, CGNAT, link-local and metadata, multicast and reserved ranges, IPv6 ULA and link-local, and IPv4-mapped forms. It checks each URL before the request and again at connect time through a custom undici `lookup`. That catches DNS rebinding, and since redirects are followed manually, every hop is checked again.
- **Diff engine** (`src/lib/diff/engine.ts`) is pure. It compares a crawl with the baseline and emits changes with severity and a fingerprint (`rule|url`). `persistIssues` dedupes against open issues, so alerts fire only for new problems, and it auto-resolves issues that disappear. Noise controls are ignore globs, snooze, and accept-as-baseline.
- **Instant check** (`diff/audit.ts`) is a single-snapshot audit of at most 25 pages, with no baseline. It is rate-limited per hashed IP (5 per hour, 20 per day).
- **Alerts** (`alerts/digest.ts`): one digest per crawl, built from templates, sent by email and to a Slack incoming webhook (only `https://hooks.slack.com/services/…` URLs are accepted). Slack is not called in test.
- **Billing** (`src/lib/billing/`): a `BillingProvider` interface with Stripe and Mock implementations. `applyStripeEvent` is pure logic over a `BillingStore`. Webhook events are idempotent through the `stripe_events` table.
- **Plans** (`src/lib/plans.ts`) follow BRIEF.md pricing. New workspaces start on `agency_trial` for 14 days. On expiry, `effectivePlan()` treats the workspace as free immediately and the scheduler tick persists the downgrade. Sites over the limit are paused (oldest N stay active).
- **Analytics**: the internal `events` table (signup, site_added, crawl_completed, checkout_started, subscription_active, instant_check_run, …) plus the optional Umami tag.

## Tests

- Unit (`tests/unit`): robots parsing, SSRF guard, URL and glob helpers, HTML extraction, diff engine rules, plan limits, digest rendering, Slack URL validation, Stripe webhook signature and event handling, and a crawler run against the fixture site.
- Integration (`tests/integration`): `StripeBilling` against stripe-mock.
- E2E (`tests/e2e/flow.spec.ts`) covers this flow: landing and pricing → instant check → SSRF rejection → magic-link sign-up through the dev inbox → add the fixture site → baseline → mutate the fixture (noindex, canonical to staging, 404, title removed) → deploy webhook → CRITICAL and WARNING issues in the dashboard → digest email → client report → snooze → mock checkout → signed `checkout.session.completed` fixture upgrades the plan → branded report on Freelancer.

## Known limitations (v1)

- No JavaScript rendering. Sites that only render on the client are flagged by the instant check, but not yet in monitoring.
- Team invites aren't built (one owner per workspace; the `memberships` table already exists).
- Rate limits trust the first `X-Forwarded-For` hop, which assumes exactly one trusted proxy in front.
- Privacy and Terms pages are placeholders and need owner and legal review.
