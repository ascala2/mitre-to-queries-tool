# Deploying IndexSiren

This guide is for the owner. It covers **Railway** (recommended), with a **single-VPS Docker Compose** fallback. Both run the same Docker image (`venture/app/Dockerfile`) as two processes:

| Process | Command | Notes |
|---|---|---|
| web (default) | `node -r ./peer-xff.cjs server.js` | Next.js standalone server. The preload appends the real peer IP to `X-Forwarded-For`. Healthcheck: `GET /api/health` (checks the DB). |
| worker | `node dist/worker.mjs` | Crawls, instant checks, scheduler, lifecycle emails (pg-boss on the same Postgres). No HTTP port. |
| release | `node dist/migrate.mjs` | SQL migrations and the pg-boss schema. Run it before every deploy. It is idempotent. |

The image is about 300 MB: Alpine, Next.js standalone output and esbuild bundles, with no dev dependencies.

With `APP_ENV=production`, both processes **refuse to start** until `RESEND_API_KEY`, a real `APP_SECRET` and a real `MAIL_POSTAL_ADDRESS` are set. Bare `next start` / `node server.js` without the preload is also refused. This is intentional.

---

## 1. Before you start (accounts the owner creates)

- **GitHub:** the repo containing `venture/app`.
- **Railway:** railway.com, Hobby plan (about $5/month, usage-based).
- **Domain:** for example `indexsiren.com` (≈ $10–12/year). Check trademarks first (DECISIONS #9).
- **Resend:** resend.com, free tier of 3,000 emails/month. Verify the sending domain (step 6).
- **Stripe:** test mode first. Run `npm run stripe:setup` with the test key to create the products and prices.

Total recurring cost at launch: roughly $5–10/month (Railway) plus the domain. That is within the $150 tools/hosting cap (DECISIONS #13).

## 2. Create the Railway project

1. Railway → **New Project** → **Deploy from GitHub repo** → pick the repo.
2. Open the service it created and rename it **web**. Then in **Settings**:
   - **Root Directory:** `venture/app`
   - **Config-as-code path:** `venture/app/railway.json`. This sets the Dockerfile build, start command, pre-deploy migration (`preDeployCommand`) and `/api/health` healthcheck.
   - **Networking → Generate Domain** for now. You'll add the custom domain in step 5.
3. **New → Database → PostgreSQL.** Railway creates a `Postgres` service with a `DATABASE_URL` variable.
4. **New → GitHub Repo** (the same repo again), then rename this second service **worker**. In its Settings:
   - **Root Directory:** `venture/app`
   - **Config-as-code path:** `venture/app/deploy/railway.worker.json` (start command = worker, no healthcheck, restart always)
   - No public domain.

## 3. Environment variables

Set these on **both** web and worker. Railway's **Shared Variables** let you define them once. Variables marked *build* must also be available when the image is built; Railway exposes service variables to Docker builds as build args automatically.

| Variable | Value | Notes |
|---|---|---|
| `APP_ENV` | `production` | Never `development`/`test` in production: those modes expose sign-in links. |
| `APP_URL` *(build)* | `https://indexsiren.com` | Your public URL, no trailing slash. Used for links in emails and for canonical URLs. |
| `APP_SECRET` | 48+ random chars (`openssl rand -base64 48`) | Signs/hashes tokens. Don't change it after launch, or unsubscribe links break. |
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` | Railway reference variable. |
| `TRUSTED_PROXY_HOPS` | `2` | Railway's edge proxy sits in front of the app. |
| `RESEND_API_KEY` | `re_…` | Required; the app won't start without it. |
| `MAIL_FROM` | `IndexSiren <alerts@indexsiren.com>` | The domain must be verified in Resend. |
| `MAIL_POSTAL_ADDRESS` | your business postal address | Required by anti-spam law; shown in every email footer. The app refuses to start without a real one (placeholders are rejected). |
| `STRIPE_SECRET_KEY` | `sk_test_…`, then `sk_live_…` after approval | Restricted key recommended. |
| `STRIPE_WEBHOOK_SECRET` | `whsec_…` | From step 7. |
| `STRIPE_PRICE_FREELANCER_MONTHLY` … `STRIPE_PRICE_STUDIO_ANNUAL` | `price_…` (6 values) | Printed by `npm run stripe:setup`. |
| `NEXT_PUBLIC_UMAMI_URL`, `NEXT_PUBLIC_UMAMI_SITE_ID` *(build, optional)* | your Umami instance | Leave empty to disable analytics. |
| `SHOW_DRAFT_GUIDES` | unset | Draft guides return 404 in production until their front matter says `status: published`. |

Do **not** set `SSRF_TEST_ALLOW_HOSTS` in production. The app ignores it there anyway.

Deploy both services. Check the web service's **Deploy logs**: you should see `[migrate] done` and then Next.js `Ready`. The worker's logs should show `IndexSiren worker running`. Open `https://<railway-domain>/api/health` and expect `{"ok":true,"db":true}`.

## 4. Smoke test

1. Open the Railway domain, run a free instant check on a site you own, and wait for the result.
2. Sign up with your own email. The magic link arrives through Resend.
3. Add a site and wait for the baseline. The "first check" email should arrive.
4. Copy the deploy-hook `curl` command from the site page and run it. A new check appears in the history.

## 5. Custom domain and DNS

1. Railway → web → **Settings → Networking → Custom Domain** → `indexsiren.com` and `www.indexsiren.com`.
2. At your registrar, create the records Railway shows. Typically:
   - `www` → **CNAME** → `<something>.up.railway.app`
   - apex `@` → **ALIAS/ANAME/CNAME-flattening** to the same target, if your DNS supports it. Otherwise point the apex at a registrar redirect to `https://www.…`, or move DNS to Cloudflare (free) for CNAME flattening.
3. Wait for Railway to show the certificate as issued, then set `APP_URL` to the final canonical host and redeploy. Canonical URLs are baked in at build time.

## 6. Resend (email) DNS

1. Resend → **Domains → Add domain** → `indexsiren.com`. A sending subdomain such as `mail.indexsiren.com` keeps the root clean.
2. Add the **SPF (TXT)**, **DKIM (TXT/CNAME)** and optional **MX** records it shows at your registrar.
3. Add a **DMARC** record: `_dmarc` TXT `v=DMARC1; p=none; rua=mailto:you@yourdomain`.
4. Wait for Resend to show the domain as **Verified**, then create an API key with **sending access only** and set `RESEND_API_KEY`.

## 7. Stripe

1. Test mode first: run `STRIPE_SECRET_KEY=sk_test_… npm run stripe:setup` locally and copy the six `STRIPE_PRICE_*` values into Railway.
2. Stripe → **Developers → Webhooks → Add endpoint**:
   - URL: `https://indexsiren.com/api/stripe/webhook`
   - Events: `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.payment_failed`
   - Copy the signing secret into `STRIPE_WEBHOOK_SECRET`.
3. Stripe → **Settings → Billing → Customer portal**:
   - Enable "Customers can switch plans" and add the six IndexSiren prices. Paying customers change plan *only* through the portal; the app never opens a second Checkout for them.
   - Enable cancellation and invoice history.
4. Run a test-mode checkout with card `4242 4242 4242 4242` and confirm the workspace plan changes on the Billing page.
5. To go live (needs owner approval), repeat steps 1–3 with live keys.

## 8. After launch

- Run `npm run status` locally with `DATABASE_URL` pointing at production (Railway → Postgres → Connect → public URL) to regenerate `venture/STATUS.md`. Log every charge in `venture/spend.json`.
- Backups: Railway Postgres has point-in-time backups on paid plans. Otherwise run a nightly `pg_dump` (see below).
- Logs: Railway keeps service logs. Crawl failures also appear in each site's check history.

---

## Fallback: one VPS with Docker Compose

This needs any $5–6/month VPS with 1 GB RAM (Hetzner, DigitalOcean, Vultr), Ubuntu 24.04, and Docker installed.

```bash
git clone <repo> && cd <repo>/venture/app
cp .env.example .env.prod      # then edit: APP_ENV=production, APP_URL=https://yourdomain, APP_SECRET,
                               # RESEND_API_KEY, MAIL_FROM, MAIL_POSTAL_ADDRESS, STRIPE_* ...
echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)" >> .env.prod
# DNS: A record for yourdomain (and www) -> the VPS IP. Then:
DOMAIN=yourdomain.com docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
docker compose -f docker-compose.prod.yml logs -f web worker
```

What it runs:

- Postgres 16 with a named volume.
- A one-shot `migrate` service.
- `web` and `worker`.
- **Caddy**, which gets Let's Encrypt certificates automatically and redirects `www` to the apex.

`TRUSTED_PROXY_HOPS=2` is preset because Caddy is the one proxy in front of the app.

To update: `git pull && DOMAIN=… docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build`. The migration runs again automatically.

Nightly backup (crontab):

```
0 3 * * * docker exec indexsiren-db-1 pg_dump -U indexsiren indexsiren | gzip > /root/backups/indexsiren-$(date +\%F).sql.gz
```

## Local image check

`APP_URL` is used at **build** time (canonical URLs baked into static pages) and at **run** time (sitemap, robots, email links). Pass the same value to both.

```bash
docker build --build-arg APP_URL=http://localhost:3000 -t indexsiren .
# Refuses to start (no Resend key / postal address), by design:
docker run --rm -e APP_URL=http://localhost:3000 -e DATABASE_URL=... -e APP_SECRET=$(openssl rand -hex 24) indexsiren
# Serves when the required values are present (run migrations first):
docker run --rm --network host -e DATABASE_URL=postgres://... indexsiren node dist/migrate.mjs
docker run --rm --network host -e PORT=3000 -e APP_URL=http://localhost:3000 -e DATABASE_URL=postgres://... \
  -e APP_SECRET=... -e RESEND_API_KEY=re_dummy -e MAIL_POSTAL_ADDRESS="Your Co, 1 Main St, City 12345" indexsiren
docker run --rm --network host -e DATABASE_URL=postgres://... -e APP_URL=http://localhost:3000 -e APP_SECRET=... \
  -e RESEND_API_KEY=re_dummy -e MAIL_POSTAL_ADDRESS="Your Co, 1 Main St, City 12345" indexsiren node dist/worker.mjs
```
