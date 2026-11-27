#!/usr/bin/env bash
# Re-run the QA suite. Assumes: Postgres running, stripe-mock on :12111 (docker run -d -p 12111:12111 stripe/stripe-mock),
# `npm run build` done in venture/app, and these /etc/hosts lines (local-only names used by the SSRF tests):
#   127.0.0.1 loopback.qa-ssrf.test | 10.0.0.7 ten.qa-ssrf.test | 169.254.169.254 metadata.qa-ssrf.test
#   192.168.1.5 lan.qa-ssrf.test | ::1 v6loop.qa-ssrf.test | 127.0.0.1 redirector.qa-ssrf.test | 93.184.215.14 public.qa-ssrf.test
# Web instances run via the app's server.ts (npm start), with TRUSTED_PROXY_HOPS=2 so the
# X-Forwarded-For values the scripts send act as if set by one trusted reverse proxy.
# Instances: :3200 APP_ENV=test, :3300 APP_ENV=development, :3400 APP_ENV=test + Stripe (via logging proxy :12112), worker (test).
set -euo pipefail
QA="$(cd "$(dirname "$0")/.." && pwd)"
APP="$QA/../app"
LOGS="${QA_LOGS:-/tmp/indexsiren-qa}"
mkdir -p "$LOGS"
ln -sfn ../app/node_modules "$QA/node_modules"
sudo -u postgres createdb -O indexsiren indexsiren_qa_test 2>/dev/null || true
cd "$APP"
source "$QA/scripts/env-qa.sh"
npx tsx scripts/migrate.ts
node "$QA/scripts/qa-fixture.mjs" 4500 >"$LOGS/fixture.log" 2>&1 &
node "$QA/scripts/stripe-log-proxy.mjs" 12112 http://localhost:12111 "$LOGS/stripe-req.jsonl" >"$LOGS/proxy.log" 2>&1 &
NODE_ENV=production PORT=3200 TRUSTED_PROXY_HOPS=2 npx tsx server.ts >"$LOGS/app.log" 2>&1 &
npx tsx src/worker/index.ts >"$LOGS/worker.log" 2>&1 &
APP_ENV=development APP_URL=http://localhost:3300 NODE_ENV=production PORT=3300 TRUSTED_PROXY_HOPS=2 npx tsx server.ts >"$LOGS/appdev.log" 2>&1 &
APP_URL=http://localhost:3400 STRIPE_SECRET_KEY=sk_test_qa STRIPE_API_BASE=http://localhost:12112 \
  STRIPE_PRICE_FREELANCER_MONTHLY=price_fm STRIPE_PRICE_FREELANCER_ANNUAL=price_fa STRIPE_PRICE_AGENCY_MONTHLY=price_am \
  STRIPE_PRICE_AGENCY_ANNUAL=price_aa STRIPE_PRICE_STUDIO_MONTHLY=price_sm STRIPE_PRICE_STUDIO_ANNUAL=price_sa \
  NODE_ENV=production PORT=3400 TRUSTED_PROXY_HOPS=2 npx tsx server.ts >"$LOGS/appstripe.log" 2>&1 &
sleep 20
export STRIPE_LOG="$LOGS/stripe-req.jsonl"
node "$QA/scripts/t-auth-idor.mjs"
node "$QA/scripts/t-idor-control.mjs"
node "$QA/scripts/t-sites-limits.mjs"
APP_ENV=development npx tsx "$QA/scripts/t-ssrf.mts"
for e in production development "" TEST; do APP_ENV=$e SSRF_TEST_ALLOW_HOSTS=127.0.0.1,localhost npx tsx "$QA/scripts/t-ssrf.mts" --allowlist-check; done
APP_ENV=test SSRF_TEST_ALLOW_HOSTS=redirector.qa-ssrf.test npx tsx "$QA/scripts/t-ssrf-redirect.mts"
node "$QA/scripts/t-instant-ssrf-http.mjs"   # makes ~1 instant check against https://example.com
npx tsx "$QA/scripts/t-crawler.mts" basic mutations robots5xx crawldelay traps apexwww huge slow
npx tsx "$QA/scripts/t-crawler.mts" bomb      # allocates ~2 GB
npx tsx "$QA/scripts/t-crawler.mts" drip      # ~5 minutes
node "$QA/scripts/t-diff-alerts.mjs"
node "$QA/scripts/t-billing.mjs"
npx tsx "$QA/scripts/t-trial.mts"
node "$QA/scripts/t-report.mjs"
node "$QA/scripts/t-instant-cap.mjs"
node "$QA/scripts/t-stuck-crawl.mjs"
node "$QA/scripts/t-metrics.mjs"
node "$QA/scripts/pw-landing-ux.mjs"
node "$QA/scripts/pw-nojs-settings.mjs" || true   # demonstrates the no-JS settings hang
# ---- Round 2 additions (QA re-verification)
node "$QA/scripts/t-r2-dupsub.mjs"                      # H3 server-side: no 2nd Checkout for paying workspaces
node "$QA/scripts/qa-fixture.mjs" 4501 >"$LOGS/fixture4501.log" 2>&1 &
sleep 2
APP_ENV=test SSRF_TEST_ALLOW_HOSTS=127.0.0.1,localhost,redirector.qa-ssrf.test CRAWL_RPS=50 npx tsx "$QA/scripts/t-r2-offsite.mts"
APP_ENV=test SSRF_TEST_ALLOW_HOSTS=127.0.0.1,localhost,redirector.qa-ssrf.test CRAWL_RPS=50 npx tsx "$QA/scripts/t-r2-offsite.mts" --apex
QA_LOGS="$LOGS" bash "$QA/scripts/t-r2-h4-h1.sh"   # H4 with default TRUSTED_PROXY_HOPS, bare next start, H1 boot refusal (temporarily swaps app/.env)
# ---- Round 3 additions (R2-H1 / R2-L1 fixes)
APP_ENV=test npx tsx "$QA/scripts/t-r3-redirects.mts"   # edge cases with a simulated web (apex/www, http->https, eTLDs, cross-domain)
node "$QA/scripts/t-r3-e2e.mjs"                          # cross-domain move end-to-end through the worker (one digest, dedup, resolve)
QA_LOGS="$LOGS" bash "$QA/scripts/t-r3-bare.sh"          # bare next start refuses in production
# ---- Round 4 additions (lifecycle email, subscribe, off-domain replace, status, SEO, UX)
npx tsx "$QA/scripts/t-r4-lifecycle.mts"
node "$QA/scripts/t-r4-http.mjs"
node "$QA/scripts/t-r4-offsite.mjs"
node "$QA/scripts/t-r4-status.mjs"
# Production checks run against the Docker image (docs/DEPLOY.md "Local image check") on :3900 when it is up:
if curl -s -o /dev/null localhost:3900/api/health; then node "$QA/scripts/t-r4-seo.mjs" http://localhost:3900 http://localhost:3300; fi
node "$QA/scripts/pw-r4-ux.mjs" http://localhost:3200 http://localhost:3900
