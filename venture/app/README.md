# IndexSiren app (v1)

SEO regression monitoring for freelancers and small agencies. IndexSiren crawls client sites after each deploy and on a schedule, compares every crawl with a baseline, and sends one plain-English digest when something important breaks (noindex, robots.txt blocks, canonical mistakes, 5xx/404, missing titles, broken JSON-LD and so on).

The brand name, placeholder domain (`indexsiren.com`) and crawler User-Agent all live in `src/lib/brand.ts`. Product spec and pricing: `../BRIEF.md`. Decisions: `../DECISIONS.md`.

## Quick start

```bash
cp .env.example .env            # then set APP_ENV=development for local work (the template defaults to production)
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
| `npm run dev` / `npm run build` | Next.js app (marketing site and dashboard) |
| `npm start` | Production web server (`server.ts`): Next.js plus a wrapper that appends the TCP peer to X-Forwarded-For |
| `npm run worker` | Background worker (pg-boss): crawls, instant checks, and a 15-minute scheduler tick |
| `npm run db:migrate` | Applies the SQL migrations in `drizzle/` and installs the pg-boss schema |
| `npm run db:generate` | Generates a new migration after you edit `src/lib/db/schema.ts` |
| `npm test` | Vitest unit tests plus integration tests: stripe-mock (skipped when it isn't running) and DB regressions against `indexsiren_it` (skipped when that DB is missing; create it with `createdb -O indexsiren indexsiren_it`) |
| `npm run e2e` | Playwright end-to-end run. It resets `indexsiren_test` and starts the fixture site, worker and a production build. Screenshots go to `test-results/` |
| `npm run screenshots` | The same run, but it also rewrites the committed screenshots in `../screenshots/` |
| `npm run fixture` | Runs the mutable fixture website on :4010 |
| `npm run metrics -- 14` | Daily event counts and MRR |
| `npm run status` | Regenerates `venture/STATUS.md` (scoreboard vs BRIEF targets, conversion, churn, daily table, spend from `venture/spend.json`) |
| `npm run content:sync` | Copies guides from `venture/marketing` into `content/guides` (also runs before `npm run build`) |
| `npm run stripe:setup` | Creates products and prices in Stripe **test** mode and prints the `STRIPE_PRICE_*` lines. Refuses live keys |

stripe-mock for the integration tests: `docker run --rm -p 12111:12111 stripe/stripe-mock:latest`.

## Environment variables

See `.env.example`. Key points:

- `APP_ENV`: `production` (the default, and the value in `.env.example`) | `development` | `test`. The DevMailer inbox, `/api/dev/emails` and the mock checkout return 404 in production. In production the web server and the worker refuse to start without `RESEND_API_KEY` and a real `APP_SECRET`.
- `TRUSTED_PROXY_HOPS` (default 1): how many X-Forwarded-For entries from the right are trusted. `npm start` always appends the real TCP peer, so use 1 when clients connect directly and 2 behind one reverse proxy that appends the client IP.
- `SSRF_TEST_ALLOW_HOSTS`: hosts that bypass the SSRF guard (for example `127.0.0.1,localhost` for the fixture site). It is ignored unless `APP_ENV=test`.
- `RESEND_API_KEY` and `MAIL_FROM`: real email. Without a key, dev and test use the DevMailer, and production logs the email and drops it.
- `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and `STRIPE_PRICE_{FREELANCER,AGENCY,STUDIO}_{MONTHLY,ANNUAL}`: billing. Without a key, dev and test use `MockBilling`. `STRIPE_API_BASE` points the SDK at stripe-mock.
- `NEXT_PUBLIC_UMAMI_URL` and `NEXT_PUBLIC_UMAMI_SITE_ID`: optional Umami script tag.
- `CRAWL_RPS`: requests per second per host. It is capped at 2 outside tests.

## Deploying (checklist)

The step-by-step owner guide for Railway, plus a single-VPS Docker Compose fallback, is **[docs/DEPLOY.md](docs/DEPLOY.md)**. In short:

1. Run `cp .env.example .env` and keep `APP_ENV=production`. Set `APP_URL` (https), a random `APP_SECRET`, `RESEND_API_KEY` and `MAIL_FROM`, and the Stripe keys and prices. Startup fails loudly if the email key or secret is missing.
2. Never deploy with `APP_ENV=development` or `test`. Those modes expose `/dev/emails` and `/api/dev/emails`, which contain every user's sign-in link, plus the mock checkout.
3. Run `npm ci && npm run build && npm run db:migrate`, then run `npm start` (web) and `npm run worker` as two supervised processes (systemd, Fly or Render).
4. Put TLS in front (Caddy or nginx) and set `TRUSTED_PROXY_HOPS=2`. Don't use bare `next start` in production, because it lets clients choose their X-Forwarded-For and bypass the IP rate limits.
5. In the Stripe Billing Portal settings, allow customers to switch between the six IndexSiren prices. Paying workspaces change plan through the portal; the app never opens a second Checkout for them.

## Architecture

```
Next.js (App Router)            Postgres                 Worker (tsx src/worker)
- marketing, /check, /r/:token  - app tables (Drizzle)   - queue "crawl"        -> runCrawl()
- /app dashboard (server actions)- pgboss schema (jobs)   - queue "instant-check"-> runInstantCheck()
- /api/hooks/deploy/:id/:token  <------- jobs ------->   - queue "schedule-tick" (cron */15):
- /api/stripe/webhook                                       expire trials, enqueue due crawls
- /api/instant-check
```

- **Crawl safety limits:** each fetch has a 20s total deadline that covers redirects and the body. Bodies are capped at 5 MB for HTML, 512 KB for robots.txt and 5 MB for sitemaps. The caps apply after decompression, which is streamed, so a gzip or brotli bomb is cut off at the cap. Each crawl has a time budget that scales with the plan's page cap, and its pg-boss job expiry is always longer than that budget. The worker updates a heartbeat while it crawls. Crawls with a stale heartbeat (10 minutes) or that sit queued for more than 6 hours are reaped. A partial unique index allows only one queued or running crawl per site, and a crawl is claimed atomically, so a retried job can't run twice.
- **Crawler** (`src/lib/crawler/`) uses undici and cheerio and reads HTML only. It fetches robots.txt first (RFC 9309 parser in `robots.ts`, and the file is also a monitored field), then the sitemap (from the user, robots.txt or `/sitemap.xml`, with sitemap indexes supported), then BFS over same-site internal links. If the start URL redirects to another host, the crawl adopts that host and records it (`crawls.effective_url`). Apex and www count as the same site, and links to the other variant are rewritten to the crawl host, seeded with the baseline's URLs so removed pages get rechecked. Concurrency is 2, with at most 2 requests per second per host. Crawl-delay is honoured up to 10s. The User-Agent is `IndexSirenBot/1.0 (+https://indexsiren.com/bot)`. The page cap comes from the plan, and there is a 5 MB body limit.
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

## Lifecycle emails, guides and email capture

- **Lifecycle emails** (`src/lib/mail/templates.ts`, `lifecycle.ts`):
  - welcome + deploy-hook nudge (day 0, on signup)
  - first check results (after the workspace's first baseline)
  - trial ending (day 11, scheduler tick) and trial ended (day 14, on downgrade)
  - payment failed
  - Each email has a unique key in `email_log`, so it is sent at most once.
  - Every email links to `/email/preferences` (signed, no login) and sends RFC 8058 one-click `List-Unsubscribe` headers. The footer shows `MAIL_POSTAL_ADDRESS`. Payment-failed emails are transactional and ignore the opt-out.
- **Guides:** markdown in `content/guides` is rendered at `/guides/<slug>`. Anything not marked `status: published` in its front matter is a draft: noindex, left out of the sitemap, and 404 in production unless `SHOW_DRAFT_GUIDES=1`.
- **`/deploy-mistakes`:** renders the checklist guide with a double opt-in email capture (`subscribers` table, confirm and unsubscribe by POST) and an instant-check CTA.
- **Own SEO:** sitemap (indexable pages only), robots.txt, canonicals, an OG/Twitter card image generated at `/og`, and JSON-LD: SoftwareApplication and FAQPage on `/`, Article on guides.

## Known limitations (v1)

- No JavaScript rendering. Sites that only render on the client are flagged by the instant check, but not yet in monitoring.
- Team invites aren't built (one owner per workspace; the `memberships` table already exists).
- `next dev` and bare `next start` leave X-Forwarded-For under the client's control, so IP rate limits can only be trusted under `npm start` (`server.ts`).
- Privacy and Terms pages are placeholders and need owner and legal review.
