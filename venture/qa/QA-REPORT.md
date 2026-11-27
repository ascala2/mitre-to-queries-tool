# IndexSiren v1: independent QA report

- **Date:** 2026-11-27
- **Build under test:** branch `claude/exciting-pascal-kcvbj3` @ `b62652d`
- **Tester:** QA sub-agent. I did not write the app code.
- **Method:** I ran the existing suites, then tested on my own: a separate QA database (`indexsiren_qa_test`), my own mutable fixture site (`qa/scripts/qa-fixture.mjs`, not the app's fixture), three app instances (`APP_ENV=test` on :3200, `development` on :3300, and `test` + Stripe via stripe-mock on :3400), a temporary `APP_ENV=production` instance, the real worker, Playwright (Chromium), and direct calls to server actions with tampered arguments.
- **Scripts:** all in `venture/qa/scripts/`. `run-all.sh` lists the order and the prerequisites.
- **External traffic:** only `https://example.com` was contacted, for the instant-check sanity test. No real emails, Slack posts or Stripe accounts were used.

## Summary

| # | Area | Result | Evidence |
|---|---|---|---|
| 1 | Fresh setup from README | **PASS** (doc notes) | Fresh `git clone` → `cp .env.example .env` → `npm install` (11s) → dropped and recreated the DB user and DBs exactly as in the README → `npm run db:migrate` → `npm run dev` and `npm run worker` → `/api/health` OK → magic link visible in `/dev/emails`. See the doc notes below. |
| 2 | Test suites | **PASS** | `npm test`: 10 files, **135/135 passed** (with stripe-mock up, so the 3 integration tests ran). Without stripe-mock: 132 passed, 3 skipped. `npm run e2e`: **4/4 passed** (47s). `npm run build`: OK, 28 routes. `npx tsc --noEmit`: **0 errors**. |
| 3 | Auth and access control | **PASS** | `t-auth-idor.mjs`: 38/38. `t-idor-control.mjs`: 6/7 (the one failure is L2). GET on the verify page doesn't use up the token. Links are single-use and expire. Logout invalidates the session on the server. Cookie flags are HttpOnly, SameSite=Lax and Path=/, plus Secure when `APP_URL` is https (checked on the production instance). `next` cannot redirect off-site. User B cannot read or change user A's sites, pages, settings, tokens, issues, deploy hook or report, whether through GET or through tampered server-action arguments in either no-JS or RSC form. A cross-site `Origin` is rejected. |
| 4 | Sites and plan limits | **PARTIAL** | `t-sites-limits.mjs`: 28/29. Free allows 1 site, Freelancer 5, Free crawls stop at 100 pages, invalid URLs and sitemaps on other hosts are rejected, delete cascades, and downgrades pause the extra sites. All of this is enforced on the server (the UI form was bypassed). **Race:** 6 parallel add-site calls on Free created 2 sites, reproduced in 2 of 2 runs (M4). |
| 5 | SSRF | **PASS** (Low gap) | `t-ssrf.mts`: 43/45. `t-ssrf-redirect.mts`: 8/8. `t-instant-ssrf-http.mjs`: 16/16 over HTTP. Blocked: localhost, 127/8, 0/8, decimal, hex and octal IPv4 forms, 10/8, 172.16/12, 192.168/16, 169.254.169.254, CGNAT, ::1, ::, IPv4-mapped forms, ULA (fc00::/7), link-local, DNS names that resolve to private IPs (via /etc/hosts), and redirect hops to private targets. The allow-list is ignored for `APP_ENV` = production, development, unset or `TEST`. Two IPv6 embedded-IPv4 forms are not blocked (L1). |
| 6 | Crawler correctness | **FAIL** | `t-crawler.mts`. These work: robots.txt is respected, 5xx robots means disallow-all and 404 means allow-all, Crawl-delay is honoured, the crawl stays on the same host, external, mailto and static links are skipped, non-HTML is recorded without parsing, the 5 MB cap holds on a 13 MB page, headers time out at 15s, and traps are bounded by the page cap. These fail: **apex→www (cross-host) start redirects monitor 1 page (H2)**, **a gzip bomb balloons the worker by 2.2 GB (C1)**, and **a slow-drip body holds one fetch for 310s (M1)**. |
| 7 | Diff and alerts | **PARTIAL** | `t-diff-alerts.mjs`: 44/45 through the real worker and deploy hook. Every CRITICAL and WARNING rule fired. The first crawl raised no issues. Pages that were already noindex or 404 at baseline raised nothing. There was exactly one digest per crawl, repeats were deduplicated, and ignore patterns, snooze (including expiry reopening the issue), accept-baseline and the "critical only" threshold all worked. Slack URL validation: 8/8. **Issues on pages that weren't re-checked auto-resolve and then alert again (M2).** |
| 8 | Deploy webhook | **PARTIAL** | Wrong, short or other-site tokens get 404, GET gets 405, and regenerating the token kills the old URL. The token comparison is constant-time (`crypto.ts` `timingSafeEqual`). Free allows 1 call per day and the second gets 429 with Retry-After. **A crawl stuck in running blocks the hook and the scheduler forever (H5).** Quota is spent even when the call reuses a running crawl (L8). |
| 9 | Client report | **PARTIAL** | `t-report.mjs`: 15/16 (the range check was fixed in the harness). The 24-byte token can't be guessed, the page is read-only (no forms or actions), noindex is sent as both header and meta, and the page leaks no email, IDs, tokens or other sites. Freelancer is branded, Free gets 404, an expired trial gets 404 straight away, and a rotated token kills the old link. **The "unbranded" Agency report still says IndexSiren in `<title>` and the meta description (M3). The UI has no control to rotate the report link (M5).** |
| 10 | Billing (stripe-mock + signed webhooks) | **FAIL** | `t-billing.mjs`: 25/27. All 6 plan/interval checkouts send the right `STRIPE_PRICE_*` plus workspace metadata (checked through a logging proxy). Unsigned, forged, stale (1h) and garbage signatures get 400. Replayed event ids are no-ops. updated (price → plan), payment_failed (past_due, email, banner), deleted and unpaid move the plan to Free. The portal link uses the right customer. Trial expiry (`t-trial.mts`, 6/6): the plan becomes Free at once, the tick persists it, reports 404, and only the oldest site keeps being crawled while the rest are paused, not deleted. **Paying customers are offered Checkout again, and deleting an old subscription downgrades a workspace that still has an active one (H3).** Real Stripe test-mode Checkout is **untested** until the owner provides a test key. |
| 11 | Instant check | **PARTIAL** | `t-instant-cap.mjs`: 8/8. The 25-page cap holds, a robots 503 gets a sensible finding, and unknown or garbage IDs get 404. example.com finished with 4 accurate info findings. The limit is 5 per hour per IP (the 6th gets 429). **The limit is bypassed by prepending any `X-Forwarded-For` hop: 7 of 7 got 202 (H4).** |
| 12 | Landing and UX | **PARTIAL** | `pw-landing-ux.mjs`. No broken internal links, and every sitemap URL returns 200. Pricing matches BRIEF exactly: $0/19/49/99; 1/5/25/75 sites; 100/500/2,000/5,000 pages; weekly vs daily crawls; 1 deploy crawl per day on Free; annual $190/490/990; 14-day trial with no card; Slack and branded reports from Freelancer; unbranded from Agency. There are no testimonials or fake claims, and the example is marked "Illustrative example, not a real customer". At 375px, 11 of 12 pages don't scroll sideways. The login form works by keyboard. Minor problems: 2px overflow on the site page, unlabelled inputs, and low contrast on secondary text (L4, L5). |
| 13 | Analytics and `scripts/metrics.ts` | **PASS** | `t-metrics.mjs`: 20/20. All 10 event types are recorded. The script's totals match independent SQL, and paying count and MRR match ($59.83 = 19 + 490/12). Instant-check props store only the host. |
| 14 | Secrets | **PASS** | I scanned all 11 commits for Stripe, Resend, AWS, GitHub and Slack key patterns and private keys, and found only `sk_test_placeholder` and `whsec_placeholder`. `.env`, `.next`, `test-results` and `tsbuildinfo` are gitignored and untracked. `.env.example` holds placeholders only. |

## Bugs, ranked by severity

### Critical

**C1. A gzip decompression bomb exhausts the worker's memory, and an anonymous instant check can trigger it.**
- **Cause:** `src/lib/crawler/fetcher.ts:132` (`readLimited`) caps the *compressed* bytes at 5 MB. Then `decode()` at `fetcher.ts:67-77` calls `gunzip`, `brotliDecompress` or `inflate` with no `maxOutputLength`.
- **Repro:** run `node qa/scripts/qa-fixture.mjs 4500`. Its `/bomb` route serves about 1 MB of gzip that inflates to 1 GiB. Then run `APP_ENV=test SSRF_TEST_ALLOW_HOSTS=127.0.0.1 npx tsx ../qa/scripts/t-crawler.mts bomb`.
- **Result:** RSS grew by **+2,179 MB** and the call failed with `Cannot create a string longer than 0x1fffffe8 characters`.
- **Impact:** a public site that serves a 5 MB bomb would inflate to about 5 GB. That OOM-kills the worker on the planned $5–10 VPS. Anyone can submit such a URL through `/api/instant-check` without an account, and H4 removes the rate limit.
- **Fix direction:** pass `maxOutputLength: maxBytes` to the zlib calls, or decompress as a stream and stop at the cap.

### High

**H1. Copying `.env.example` (as the README says) turns on the dev-only endpoints, which expose every user's sign-in link.**
- **Cause:** `.env.example:5` sets `APP_ENV=development`. `next start` loads `.env` automatically, and so does the worker (`src/lib/loadenv.ts:3`).
- **Repro:** run `next start` with the README's `.env` and without exporting `APP_ENV`. Then:
  - `GET /api/dev/emails` returns 200 with every captured email, including magic links. `src/app/api/dev/emails/route.ts:10` has no authentication.
  - `/billing/mock-checkout` is live.
  - Emails go to the DB instead of being sent.

  I observed this on :3500 before fixing my environment. With `APP_ENV=production` set explicitly, all three return 404 and email is dropped with a log line, so the code's own default is safe.
- **Impact:** anyone who deploys by copying the file, or any internet-reachable dev or staging box, allows account takeover with no credentials. DECISIONS #17 says "unset means production", but the shipped template overrides that.
- **Fix direction:** set `APP_ENV=production` (or leave it blank) in `.env.example`. Also require a secret or localhost for `/api/dev/emails`.

**H2. A site whose start URL redirects to another host is monitored as a single page.**
- **Cause:** `src/lib/crawler/crawl.ts:62` fixes `host` to the start URL's host. Links are then only followed from same-host final URLs (`crawl.ts:178`), and sitemap entries are filtered against that host (`crawl.ts:92,103,120`).
- **Repro:** `t-crawler.mts apexwww`. The fixture 301s every `localhost:4500` request to `127.0.0.1:4500`, and the crawl of `http://localhost:4500/` returned `pages=1`.
- **Impact:** `validateSiteUrl` turns `example.com` into `https://example.com/`, so anyone who types the bare domain of a `www.` site (very common) gets 1-page monitoring with no warning. The same happens in the instant check.
- **Fix direction:** re-base `host` on the final URL of the start page, or warn and store the canonical host.

**H3. Billing can double-charge, and it can wrongly downgrade a paying workspace.**
- **Cause 1:** `src/app/app/billing/page.tsx:55-68` shows Monthly and Annual Checkout buttons for the other plans to workspaces that already have an active subscription. Each click creates a *new* subscription; nothing updates the existing one.
- **Cause 2:** `src/lib/billing/index.ts:192-199` (`customer.subscription.deleted`) and `:184-188` (updated → canceled or unpaid) downgrade the workspace without checking that `sub.id === ws.stripeSubscriptionId`.
- **Repro:** `t-billing.mjs`. While on Studio, 4 checkout forms are shown. After a second `checkout.session.completed` (sub_qa2) followed by `customer.subscription.deleted` for the old sub_qa1, the plan became **free** and `stripe_subscription_id` became null, even though sub_qa2 is still paying.
- **Fix direction:** send subscribed users to the Billing Portal (or `subscriptions.update`) to change plan, and ignore events for subscriptions that aren't the current one.

**H4. All IP rate limits can be bypassed through `X-Forwarded-For`.**
- **Cause:** `src/lib/http.ts:7` trusts the *first* XFF hop. Standard proxies (nginx `$proxy_add_x_forwarded_for`, Fly, Render) *append* the client IP, so the first hop is whatever the client sent. With no proxy at all, the whole header is client-controlled.
- **Repro:** `t-instant-ssrf-http.mjs`. The same client sent 7 instant checks with `X-Forwarded-For: 1.2.3.10x, <real>`, and all 7 got 202. Without the spoofed hop, the 6th gets 429.
- **Impact:** unlimited anonymous crawling through the instant check (amplifying C1 and M1), and the per-IP magic-link limit is void. The per-email limit still holds. The README's "Known limitations" describes this assumption, but the assumption is wrong for appending proxies.
- **Fix direction:** use the right-most untrusted hop, or the platform's client-IP header, and make the trusted hop count configurable.

**H5. A crawl stuck in `queued` or `running` stops a site from being monitored, permanently.**
- **Cause:** `src/lib/services/crawls.ts:17-24` (`requestCrawl`) reuses *any* queued or running crawl, whatever its age, and there is no stale-crawl recovery. The pg-boss queue uses `expireInSeconds: 1800` with `retryLimit: 1` (`src/lib/queue.ts:31`), and the handler ignores `job.signal`.
- **How it happens:**
  - A worker crash or deploy mid-crawl, once the retries are used up, leaves the row as `running` forever.
  - Any crawl longer than 30 minutes is expired and retried *while the first handler keeps running*. pg-boss 12 marks it failed and aborts the signal, but doesn't stop the handler. The result is two concurrent crawls of the same crawl id. The Studio cap of 5,000 pages at 2 req/s takes about 42 minutes, so this hits Studio, and smaller sites with Crawl-delay.
- **Repro:** `t-stuck-crawl.mjs`. With a 2-day-old `running` crawl in place, the deploy hook returns `{"alreadyRunning":true}` and no pg-boss job exists to ever finish it. The scheduler skips the site in the same way.
- **Fix direction:** time out stale crawls, honour `job.signal`, set expiry from the plan's page cap, and make `runCrawl` idempotent (claim with `status='queued'`).

### Medium

**M1. No overall deadline per fetch or per crawl.**
- **Cause:** `fetcher.ts:16-17` sets only per-chunk `bodyTimeout` and `headersTimeout`.
- **Repro:** `t-crawler.mts drip`. A page that sends 1 byte every 5s held a single fetch for **310,254 ms**.
- **Impact:** with 3 worker slots, a few hostile instant checks (combined with H4) stall every crawl and instant check, and a monitored site can push its crawl past the 30-minute expiry (H5).

**M2. Issues auto-resolve when a page simply wasn't checked, then alert again.**
- **Cause:** `crawls.ts:133` resolves every open or snoozed issue whose fingerprint isn't produced this crawl. That includes pages skipped because robots blocked them, because the page cap was reached, or because they weren't discovered. The diff itself treats those pages as "no signal" (`engine.ts:269`).
- **Repro:** `t-diff-alerts.mjs`, round 3:
  1. Robots `Disallow: /` resolved the open canonical, noindex, JSON-LD and title issues.
  2. After unblocking, the same 4 issues were inserted as new.
  3. A 4th digest went out: "[Critical] diff-site: 2 critical, 2 warnings", the same content as digest #2.

  Snoozes are lost in the same way.

**M3. "Unbranded" client reports are still branded.**
- **Cause:** `src/app/layout.tsx:7-9`. The title template gives the report page `<title>SEO monitoring report · IndexSiren</title>`, and the root meta description is the IndexSiren marketing blurb. Both appear on Agency and Studio reports (`t-report.mjs`).

**M4. Site-limit race (time of check vs time of use).**
- **Cause:** `src/lib/services/sites.ts:44-56` counts the sites, then inserts. There is no lock or constraint between the two.
- **Repro:** 6 parallel no-JS add-site POSTs on a Free workspace created **2** sites, in 2 of 2 runs (`t-sites-limits.mjs`).

**M5. A leaked client report link cannot be revoked from the UI.**
- **Cause:** `rotateReportTokenAction` (`src/app/app/actions.ts:123`) exists but no page uses it. The deploy URL has a "Regenerate" button; the report link has none.

### Low

- **L1. Two IPv6 forms with an embedded IPv4 address get through the SSRF guard.** `http://[::127.0.0.1]/` (normalised to `::7f00:1`, the IPv4-compatible form) and `http://[::ffff:0:7f00:1]/` (the SIIT form) are accepted (`src/lib/crawler/ssrf.ts:53-56`; `::/96` is not in the blocklist). Neither is routable on this host (`EAFNOSUPPORT`), and Linux doesn't route them to IPv4 by default, so this is defence-in-depth only.
- **L2. Server actions return 500 instead of a clean error.** Calling snooze with non-numeric `days` (`actions.ts:69`, `Math.max(NaN, 1)` is NaN, which makes an invalid date) gives a 500 from the DB. Unauthorized action calls also return 500 ("Not found" thrown), not 404. No data is affected.
- **L3. Saving site settings with JavaScript disabled never completes.** The data is saved, but the navigation never finishes; Playwright timed out at 30s (`pw-nojs-settings.mjs`). With JS on it works.
- **L4. The site detail page scrolls sideways by 2px at 375px** (scrollWidth 377). The other 11 pages are fine.
- **L5. Accessibility gaps.**
  - Inputs without labels: the deploy-URL input (`DeploySnippets.tsx`), and the page-explorer filter input and select.
  - Low contrast: `text-slate-400` on white is 2.63:1 (the "Illustrative example…" note and the footer ©), "· 2 months free" in `text-orange-600` is about 3.5:1, and the emerald ✓ marks are 3.65:1.
  - There is no visible focus-style audit; I only checked one button.
- **L6. Grammar in user-facing copy.** The instant check says "1 page have no meta description / H1 / title" (`src/lib/diff/audit.ts` titles built from `n()` + "have"). Digests say "robots.txt now blocks 1 page that were crawlable" (`src/lib/diff/summarize.ts:29`).
- **L7. A site that is completely unreachable (connection refused) is reported as "robots.txt cannot be fetched"** (critical) instead of "site unreachable".
- **L8. Deploy-hook quota is spent even when the call only reuses an already-running crawl** (`route.ts:24` runs before `:31`). CI retries while a crawl is running eat the Free plan's single daily call.
- **L9. Severity differs from BRIEF.** `canonical_points_elsewhere` (same host) and `sitemap_disappeared` are CRITICAL, but BRIEF lists only noindex, robots block, 5xx and canonical *host* change as critical. This may be intended; it should be a product decision.
- **L10. Security headers are partial.** There is no `Strict-Transport-Security` and no `Content-Security-Policy`. Present: nosniff, Referrer-Policy, X-Frame-Options DENY.
- **L11. No crawl-trap heuristics or query-parameter normalisation.** Calendar and filter traps used 93 of a 100-page budget. The crawl is bounded and real pages were still crawled first, because sitemap and baseline seeds come first.
- **L12. `npm run e2e` rewrites the tracked `venture/screenshots/*.png`**, which leaves the working tree dirty after every run.

### Informational
- The instant-check rate limit counts invalid or rejected URLs, so 5 typos lock a user out for an hour.
- `metrics.ts` leaves `past_due` subscriptions out of MRR and the paying count, which is a defensible choice. "Active trials" counts only unexpired trials.

## README and doc errors found
1. The Quick start says `cp .env.example .env`, and the env section says production is "the default when unset". The template sets `APP_ENV=development`, and Next and the worker auto-load `.env`. So in practice the default is development (H1).
2. "Known limitations: rate limits trust the first `X-Forwarded-For` hop, which assumes exactly one trusted proxy." That is only correct for a proxy that *overwrites* XFF; common proxies append to it (H4).
3. The README doesn't mention that `npm run e2e` overwrites committed screenshots.
4. Everything else in the README worked exactly as written: DB commands, migrate, dev, worker, dev inbox, the test and e2e commands, and skipping the integration tests when stripe-mock is down.

## Untested, or tested only partially
- **Real Stripe test-mode Checkout and Customer Portal.** These need the owner's test key (DECISIONS #14). Only stripe-mock and locally signed fixture webhooks were exercised, and stripe-mock doesn't validate price IDs or simulate real checkout completion.
- **Real email delivery through Resend, and real Slack posting.** Slack is skipped in `APP_ENV=test`; in development it would really POST to hooks.slack.com, so I didn't trigger it. Digest rendering was checked in the dev inbox only.
- **DNS rebinding with a real rebinding DNS server.** I reviewed `guardedLookup` and tested name→private resolution through /etc/hosts, but didn't test a TTL-0 flip.
- **IPv6-enabled routing.** This host has no IPv6, so L1's real-world exploitability is unconfirmed.
- **A real 30-minute pg-boss expiry and retry on a long crawl** (H5). This is inferred from the config, the pg-boss 12 source (`manager.js` overrun handling) and code review; I didn't wait 30 minutes.
- **A production deployment behind TLS and a real reverse proxy, Umami analytics, load and performance, and email-client rendering.**
- Browsers other than Chromium, and screen-reader testing.
- Multi-member workspaces and team invites, which aren't built.

## Environment notes for re-running
- I added local-only `/etc/hosts` entries `*.qa-ssrf.test` (listed in `run-all.sh`) to simulate DNS names that resolve to private addresses.
- QA used the database `indexsiren_qa_test`. Following the README literally, I dropped and recreated the `indexsiren` user and the `indexsiren` and `indexsiren_test` databases.
- I fixed no app code.

---

## Re-verification (round 2)

- **Date:** 2026-11-27
- **Build under test:** commit `89f5908` ("Fix QA findings…")
- **Setup:** I dropped and recreated `indexsiren_qa_test` (a fresh DB), rebuilt the app, and re-ran the full `run-all.sh` suite (18 scripts) plus the new round-2 scripts below. I fixed no app code.

### Results

| Item | Result | Evidence |
|---|---|---|
| Suites | **PASS** | `npm test`: 12 files, **171/171** (stripe-mock and `indexsiren_it` present, nothing skipped). `npm run e2e`: **5/5** (47s; includes a new H4 test). `npm run build`: OK. `npx tsc --noEmit`: 0 errors. |
| Full QA suite on a fresh DB | **PASS** | Every script reports all checks passed: auth/IDOR 38/38, controls 7/7, sites/limits 29/29, SSRF 45/45, redirects 8/8, HTTP SSRF + instant 23/23, crawler 22+1+1, diff/alerts 45/45, billing 27/27, trial 6/6, report 16/16, instant cap 8/8, stuck crawl 1/1, metrics 20/20, landing/UX 56/56. No-JS settings save: 124 ms. |
| Engineering's harness edits | **PASS, with tightening** | **TRUSTED_PROXY_HOPS=2 in `run-all.sh`:** this is acceptable. Combined with server.ts appending the peer, it models one appending reverse proxy, and the XFF-spoof check still bites (7/7 got 429). The shipped default is tested separately below. **`?error=` redirects:** the edited add-site checks counted *any* redirect without `?error=` as success, which is weaker than intended. I tightened both (`t-sites-limits.mjs`, `t-instant-ssrf-http.mjs`) so that only a redirect to `/app/sites/<uuid>` counts as a created site. All checks still pass. No other check was weakened: I reviewed the full diff of `venture/qa` in 89f5908. |
| H4, default config | **PASS** | `t-r2-h4-h1.sh`: `npm start` (server.ts) with TRUSTED_PROXY_HOPS **unset** and **=1**. 7 instant checks, each with a fresh spoofed XFF, returned `400×5, 429, 429`. 22 magic-link requests with spoofed XFF hit 429 on the 21st (the per-IP limit holds). **Bare `next start`:** spoofing still bypasses the limit (7×400, no 429), and it boots even with `APP_ENV=production`. It does not refuse to start, but README (deploy checklist step 4, and Known limitations) and DECISIONS #23 state it is unsupported. That meets the agreed bar; it remains a deployment-discipline risk (R2-L1). |
| H1 | **PASS** | With `.env.example` copied as-is to `.env`, `npm start` refuses to start ("Refusing to start with APP_ENV=production: RESEND_API_KEY… APP_SECRET…") and the process exits, and `npm run worker` also refuses (exit 1). With only `RESEND_API_KEY` and a real `APP_SECRET` added, `/api/dev/emails`, `/dev/emails` and `/billing/mock-checkout` all return **404**. With the template `change-me…` secret, it also refuses. |
| C1 gzip bomb | **PASS** | The decoded body was capped at 5,242,880 bytes, RSS grew by only **20 MB**, in 53 ms (was +2,179 MB). |
| M1 drip | **PASS** | Aborted at **20,005 ms** ("Timed out after 20s"); was 310,254 ms. |
| H5 stuck crawl | **PASS** | With a 2-day-old `running` row in place, the deploy hook reaped it and started a new crawl (`alreadyRunning:false`). Code review: atomic queued→running claim, a partial unique index allowing one active crawl per site, a heartbeat every 60s, job expiry scaled to the budget, and `job.signal` honoured. A real 30-minute expiry was not waited out. |
| H3 duplicate subscription | **PASS** | UI: 0 Checkout forms for a paying customer. **Server side** (`t-r2-dupsub.mjs`, 4/4): calling the checkout action directly for an active or past_due workspace created **0** Checkout sessions and 1 portal session, and redirected to the portal. Deleting the old subscription is ignored ("not the workspace's current subscription"). |
| M4 concurrent add-site | **PASS** | 6 parallel adds on Free created exactly 1 site. |
| H2 apex→www | **PASS**, but see R2-H1 | The crawl of `localhost`→`127.0.0.1` covered 8 pages at 200 (was 1). |
| M2, M3, M5 | **PASS** | Issues on robots-blocked pages stay open, and there is no duplicate digest. The Agency report has no brand anywhere. Report-link rotation is now in the UI (covered by the report test). |
| Lows | **PASS** (spot-checked) | Both IPv6 forms rejected. Snooze with NaN returns 200 and is a no-op. Unauthorized actions return 404. No-JS forms work. No sideways scroll at 375px. Labels present and contrast at AA on the audited pages. HSTS and CSP present. "site_unreachable" finding added. Deploy quota no longer spent on reuse. Copy fixed. |
| E2E main flow, regression skim | **PASS** | The app's flow spec passes 5/5: landing, instant check, SSRF, signup, add site, baseline, bad deploy, alerts, digest, report, snooze, mock checkout, upgrade. My landing/UX Playwright run passes 56/56. |

### New bugs found in round 2

**R2-H1 (High): a site added as its bare domain that moves *entirely* to another domain raises no alert.**
- **Cause:** a side effect of the H2 fix. `src/lib/crawler/crawl.ts` (step 2, about lines 140–152) adopts **any** final host the start URL redirects to, not just the www/apex variant. Baseline URLs on the old host are then dropped from the frontier, because they aren't "same site", so the diff has no signal for them. The new domain's pages appear only as INFO `new_page`. The root's redirect doesn't alert either, because the baseline root was already a redirect (`wasOk=false` in `engine.ts`).
- **Repro:** `t-r2-offsite.mts --apex`, using fixture :4501 and the hosts entry `redirector.qa-ssrf.test`:
  1. Baseline: start URL `http://localhost:4501/`, which redirects to `127.0.0.1`.
  2. Then every request on `127.0.0.1` 301s to `redirector.qa-ssrf.test`.
  3. Result: **0 WARNING/CRITICAL changes**, only 7 × `info:new_page`.
- **Impact:** a botched migration, or an expired or hijacked domain, goes unreported for exactly the users H2 was meant to help.
- **Variant:** when the site was added as its final host, the same move produces only one WARNING (`page_redirects@/`) and no page-level signal.
- **Suggested fix:** only adopt hosts that are `sameSiteHost` (www variants). For any other cross-host final URL, raise a CRITICAL "site now redirects to another domain" (compare against the baseline crawl's `effective_url`), and keep checking the baseline URLs.

**R2-L1 (Low, deployment risk): bare `next start` neither refuses to start nor warns.**
- It is documented as unsupported. Under it, XFF spoofing still bypasses every IP rate limit, and it boots with `APP_ENV=production`. A startup warning would make the mistake visible, for example server.ts setting a flag that the instrumentation hook checks.

### Round 2 scripts
`t-r2-h4-h1.sh` (temporarily swaps `app/.env` and restores it), `t-r2-dupsub.mjs`, `t-r2-offsite.mts` (and `--apex`). The fixture gained a `hostRedirectAllTo` state. All are appended to `run-all.sh`.

---

## Round 3: R2-H1 / R2-L1 fixes (commit `d7e5762`)

- **Harness integrity:** `git diff 31f1b7c d7e5762 -- venture/qa` is empty, so engineering did not touch the QA checks.
- **My harness changes this round:**
  - `env-qa.sh` adds `redirector.qa-ssrf.test` to the *test-only* SSRF allow-list. This lets the off-domain target be fetched so I can prove it is still not adopted. The SSRF scripts set their own allow-lists, so this change doesn't affect them.
  - New scripts `t-r3-redirects.mts`, `t-r3-e2e.mjs` and `t-r3-bare.sh`, appended to `run-all.sh`.
- **`t-r3-redirects.mts`:** drives `crawlSite` + `diffCrawls` through an injected fetcher that simulates the web. This lets me test https and real public suffixes without network access.

| Check | Result | Evidence |
|---|---|---|
| Apex→www at baseline is adopted | **PASS** | `effective_url=https://www.example.com/`. 4 pages were crawled on www, and an unchanged re-crawl raised nothing. |
| Later www→apex flip | **PASS** | Exactly one CRITICAL `site_redirects_offsite`, plus a WARNING `page_redirects` per baseline page. The crawl stays on the baseline host and doesn't silently re-home. |
| http→https on the same host | **PASS** | 4 clean 200 pages over https, nothing adopted (not needed), and an unchanged re-crawl raised nothing. |
| Subdomain → another subdomain of the same eTLD+1 | **PASS** | `blog.example.net`→`www.example.net` and `shop.example.co.uk`→`www.example.co.uk` are adopted. `example.co.uk`→`other.co.uk` and `alice.github.io`→`bob.github.io` (private suffix) are **not**. |
| Cross-domain redirect at baseline | **PASS** | Not adopted (no pages crawled on the other domain). It is recorded in `start_final_url`, with the note "(a different domain); not following it". A re-crawl with the same redirect raises no alert. |
| Cross-domain move later, unit level | **PASS** | For both add styles (final host / bare domain): exactly one CRITICAL `site_redirects_offsite`, and no pages crawled on the new domain. My round-2 repro `t-r2-offsite.mts --apex` now raises an alert (was 0). |
| Cross-domain move later, end to end through the worker | **PASS** | `t-r3-e2e.mjs`, 5/5: one CRITICAL issue (`after=redirector.qa-ssrf.test:4501`), 0 pages stored for the other domain, and **one** digest ("[Critical] r3-site: 1 critical, 7 warnings", headline "The site now redirects to redirector.qa-ssrf.test:4501"). A second crawl sent no new digest, and the issue auto-resolved once the redirect was removed. |
| Redirect to a private IP still blocked | **PASS** | `t-ssrf-redirect.mts`: 8/8 (127.0.0.1, localhost, ::1, 169.254.169.254, a DNS name resolving to 10.x, decimal IP, file:, loopback DNS). `t-ssrf.mts`: 45/45. The new "loopback aliases are the same site" rule in `sameRegistrableDomain` only affects test fixtures, because the SSRF guard still rejects those hosts outside `APP_ENV=test`. |
| R2-L1: bare `next start` in production | **PASS** | `t-r3-bare.sh`, 2/2. It refuses ("Refusing to serve … not started with `npm start`"), and the process exits with code 1 without ever serving. `npm start` with the same env serves (200). Bare `next start` in development still works for local use. |
| Full `run-all.sh` on a fresh DB | **PASS** | 26 scripts, **0 FAIL lines**: 38/38, 7/7, 29/29, 45/45, 8/8, 23/23, 22/22, 1/1, 1/1, 45/45, 27/27, 6/6, 16/16, 8/8, 1/1, 20/20, 56/56, 4/4, the 2 offsite variants, 10/10, 16/16, 5/5, 2/2. |
| `npm test` / e2e / build / tsc | **PASS** | 13 files, **178/178**. E2E **5/5** (48s). Build OK. tsc 0 errors. |

**New bugs in round 3:** none found.

**Notes**
- A site whose start URL already redirects to another domain at baseline is (correctly) not adopted. That leaves a baseline of one redirected page, so such a site is effectively unmonitored until the user fixes the URL. The instant check warns about this, but I did not verify that the dashboard shows a clear warning when the site is added. This is a UX follow-up, not a blocker.

### Checkpoint recommendation: **GO** for the prototype checkpoint
Every Critical, High and Medium finding from rounds 1–3 is fixed and independently re-verified, with no open bugs above Low.

These remain untested, by design:
- Real Stripe test-mode Checkout and Portal (needs the owner's key; also enable plan switching in the Portal per DEPLOY step 5).
- Real Resend and Slack delivery.
- Live DNS rebinding.
- An IPv6 host.
- A real 30-minute job expiry on a long Studio crawl.

---

## Round 4: pre-launch batch (commits `8e0ad99` … `0e50634`)

**Scope.** I read DECISIONS #27–31, `app/docs/DEPLOY.md`, and the diff of every new surface. `venture/qa` was untouched by engineering. I then ran:
- `npm test`, `npm run e2e`, build and `tsc`.
- The full `run-all.sh` on a **fresh** `indexsiren_qa_test`.
- Six new round-4 scripts.
- The Docker image, run as DEPLOY.md describes.

**Harness change requested by the lead.** `t-diff-alerts.mjs` and `t-r3-e2e.mjs` used to count every non-sign-in email as a digest.
- They now use `digestsFor(email, site)` in `lib.mjs`. It only matches the exact digest subject format from `buildDigest`: `^([Critical] )?<site>: (N critical|N warning(s)|changes detected)`.
- Lifecycle subjects ("Welcome to…", "First check of <site>: …", "Your … trial …", "…payment failed") cannot match.
- The digest assertions are unchanged and still pass: exactly 1, still 1 after a repeat, 2nd digest sent, and 1 for the off-domain move.

**Run notes.**
- My `t-r4-offsite.mjs` had a jsonb literal bug that stopped `run-all.sh` (it uses `set -e`). I fixed it and ran the remaining round-4 steps against the same instances and DB.
- My job-redelivery check first used the wrong queue name. After fixing it to `lifecycle-email`, 3 injected jobs were processed and still produced exactly 1 welcome email.

| Area | Result | Evidence |
|---|---|---|
| Suites | **PASS** | `npm test`: 15 files, **196/196**. E2E **7/7** (adds guides/opt-in and own-SEO tests). Build OK. tsc 0 errors. |
| Full regression (`run-all.sh`, rounds 1–3) on a fresh DB | **PASS** | Every earlier script passes: 38/38, 7/7, 29/29, 45/45, 8/8, 23/23, 22/22, bomb, drip, 45/45 diff (with the stricter digest filter), 27/27, 6/6, 16/16, 8/8, 1/1, 20/20, landing 54/54, 4/4, offsite ×2, H4/H1 10/10, r3 16/16, r3 e2e 5/5, bare 2/2. |
| Off-domain banner + "Add X instead" | **PASS** | `t-r4-offsite.mjs`, 13/13:<br>- The banner and dashboard badge name the destination host.<br>- IDOR: user B gets 404 and A's site is untouched.<br>- On Free (1/1) the slot is reused; name, alert threshold and ignore patterns are kept, and a baseline is queued.<br>- Replaying the action on the deleted site gets 404 and creates nothing.<br>- On Freelancer at 5/5 the replace succeeds and the total stays 5.<br>- A concurrent double-submit creates only 1 destination site.<br>- **SSRF on X:** redirect targets 169.254.169.254, a name resolving to 10.x, `[::1]` and `localhost.` produce no banner and no site; the hop is blocked by the guard and the old site is kept. |
| Lifecycle emails | **PASS** | `t-r4-lifecycle.mts` 15/15 and `t-r4-http.mjs`:<br>- **Welcome:** arrives via the worker exactly once. A second sign-in, 6 concurrent sends and 3 redelivered pg-boss jobs all still give 1.<br>- **First check:** once per workspace; a second site's baseline doesn't send another.<br>- **Day 11:** exactly 1 email across repeated and concurrent ticks; none on day 5; **none for a workspace that upgraded before day 11** (even with `trial_ends_at` left set); none when opted out.<br>- **Day 14:** exactly 1; none for paying workspaces. A trial that runs out gets 1 reminder plus 1 ended email.<br>- **Payment failed:** once per day; still sent when opted out (it's transactional).<br>- **Send failure:** the idempotency key is released and the retry sends once. |
| Signed preferences + one-click unsubscribe | **PASS** | Tampered token, another user's token with my id, my token with another id, or a missing token → 404 (page) or 400 (POST), and the other user is never affected.<br>- The page is noindex and shows only this user.<br>- RFC 8058 one-click POST returns 200 and replaying it is harmless; GET returns 405 (scanner-safe).<br>- After unsubscribing, the first-check email is not sent, but sign-in links still are.<br>- Headers captured on the real Resend transport: `List-Unsubscribe: <…/api/email/unsubscribe?u=<id>&t=<hmac>>` and `List-Unsubscribe-Post: List-Unsubscribe=One-Click`.<br>- Replaying the signed preferences link is allowed by design (it's a standing, non-expiring credential). |
| `/deploy-mistakes` double opt-in | **PARTIAL** | 23 of 24 checks pass:<br>- Stored as pending, with exactly one confirmation email.<br>- The GET confirm page does not confirm (scanner-safe); the POST confirms; the token is single-use; garbage is rejected.<br>- An unconfirmed address gets nothing more.<br>- The per-email cap (3/day) and per-IP cap (6th blocked) hold, even with spoofed XFF under the harness proxy model.<br>- HTML in the email is rejected, `back=` cannot redirect off-site, and `subscribeError` is escaped.<br>- The subscriber unsubscribe is signed and can't be used on another subscriber.<br>- **Fails: enumeration (R4-L1).** |
| Guides draft gating (production image) | **PASS** | All 6 draft `/guides/<slug>` return **404**. `/guides` and `/deploy-mistakes` (draft) are `noindex, follow` and list no drafts. Drafts are not in the sitemap. `/blog/:slug` returns 308 to `/guides/:slug`. In dev, drafts render with noindex. The 8-page link sweep in production found no links to drafts. |
| Own SEO (production image, built with `--build-arg APP_URL`) | **PASS** | `t-r4-seo.mjs`, 28/28:<br>- The sitemap is valid, and each URL returns 200, is indexable and has a self-referencing canonical on the sitemap host.<br>- robots.txt has the sitemap line and the `/app`, `/api` disallows.<br>- og:title, og:description and og:image are present, and `/og` returns a real PNG at an absolute URL.<br>- JSON-LD (SoftwareApplication, FAQPage) parses, has `@context`, and contains no ratings or reviews.<br>- `/check` keeps only `utm_*` parameters. |
| `npm run status` | **PASS** | `t-r4-status.mjs`, 10/10. Paying 7=7, MRR $199.67 = SQL (past_due excluded, annual ÷12), past due 3, trials 15=15, free 8=8, signups and instant checks match events, confirmed subscribers 1=1, spend total matches `spend.json`, and `--stdout` writes nothing. Sample in `qa/screenshots/status-sample.md`. |
| Docker image per DEPLOY.md | **PASS** | Runs as **uid 1000 (node)**. Web and worker both **refuse to start without `RESEND_API_KEY`** (exit 1). The release `migrate` command prints `[migrate] done`. The web container serves `{"ok":true,"db":true}` and the Docker HEALTHCHECK reports `healthy`; with the DB down, `/api/health` returns **503**. `/api/dev/*`, `/dev/emails` and the mock checkout return 404. `docker history` shows no secrets, because the `npm_ca` build secret is a mount. `docker compose -f docker-compose.prod.yml config` renders correctly (APP_URL build arg, `TRUSTED_PROXY_HOPS=2`, migrate → web/worker ordering). |
| Mobile 375px + broken links on the new pages | **PASS** | `pw-r4-ux.mjs`, 21/21. No sideways scroll on `/guides`, every guide, `/deploy-mistakes` (and its success and error states), the confirm, done, invalid and unsubscribe pages, `/email/preferences`, or the site page and dashboard with the off-domain banner. The checklist form is labelled. The link sweep found 0 broken links (28 pages in test, 8 in production). |

### Bugs found in round 4

**R4-M1 (Medium, compliance): production starts and sends real email with a placeholder postal address.**
- `src/lib/mail/lifecycle.ts:14` falls back to `[Postal address: set MAIL_POSTAL_ADDRESS before sending real email]`, and `assertProductionConfig` doesn't require the variable. I confirmed this inside the production container.
- DEPLOY.md calls the variable "Required by anti-spam law".
- Every lifecycle email and every subscribe confirmation would ship that text, which falls short of CAN-SPAM.
- **Fix:** add it to `assertProductionConfig`, or have the owner set it before any real send.

**R4-L1 (Low): subscriber enumeration.**
- `POST /api/subscribe` redirects with `subscribed=already` for a confirmed address and `subscribed=check-email` for any other (`services/subscribers.ts`, `requestSubscription` returns `'already'`).
- Anyone can test whether an address is on the list.
- **Fix:** return the same response for both. Optionally send an "already subscribed" note instead.

**R4-L2 (Low): content injection on `/deploy-mistakes`.**
- `?subscribeError=<any text>` is rendered (escaped) as a red error box on the brand's own page.
- It isn't XSS, but it lets someone craft a phishing-style message on the site.
- **Fix:** map error codes to fixed messages.

**R4-L3 (Low, UX): "Add X instead" silently changes the deploy-hook URL and the client report link, and drops the old check history.**
- The banner only says "keeps its name and alert settings". CI calling the old hook starts getting 404.
- **Fix:** say so in the banner, or carry the tokens over.

**R4-L4 (Low): the transactional "payment failed" email carries `List-Unsubscribe` one-click headers that don't stop it.**
- Mailbox providers show an unsubscribe button that does nothing for this email.
- **Fix:** omit the headers for transactional kinds.

**R4-L5 (Low, doc/ops): build-time vs runtime `APP_URL`.**
- Static pages bake their canonical URLs at build time, while the sitemap and robots use the runtime value.
- DEPLOY.md's "Local image check" builds without `--build-arg APP_URL`, so that container advertises `https://indexsiren.com` canonicals beside a `localhost` sitemap.
- Compose and Railway pass the build arg, so production is fine when the docs are followed.

**Informational**
- The status scoreboard counts `past_due` workspaces as paying customers toward the "≥5 paying" target.
- A site whose redirect is blocked by the SSRF guard shows no banner, so it quietly monitors only its start URL.
- `/deploy-mistakes` collects emails in production while its content is still a draft (noindex). That's a product call.

### Untested in round 4
- Real Resend delivery (DKIM, SPF, DMARC, Gmail one-click behaviour).
- Railway itself: whether its edge appends `X-Forwarded-For` the way `TRUSTED_PROXY_HOPS=2` assumes, `preDeployCommand`, and the healthcheck.
- A full `docker compose up` with Caddy and ACME.
- Real Stripe test mode.

### Recommendation: **GO** for launch readiness, with one condition
Set `MAIL_POSTAL_ADDRESS`, ideally enforced at boot (R4-M1), before any real email is sent. No Critical or High issues are open.

### Round 4 scripts
`t-r4-lifecycle.mts`, `t-r4-http.mjs`, `t-r4-offsite.mjs`, `t-r4-status.mjs`, `t-r4-seo.mjs` and `pw-r4-ux.mjs`, all appended to `run-all.sh`, plus the `digestsFor` helper in `lib.mjs`.

## Round 5 harness maintenance (lead)
- `env-qa.sh` now exports `MAIL_POSTAL_ADDRESS`. The app intentionally refuses to boot in production mode without it, per the R4-M1 fix. That explains 4 failures in engineering's run.
- `t-diff-alerts.mjs` wrong-token check no longer flakes. It used to set the last char to `x`, which left the token unchanged ~1/64 of the time; it now always mutates. That explains the other 2 failures.
- `t-r2-h4-h1.sh` H1 boot check now passes `MAIL_POSTAL_ADDRESS`, which explains 3 more env-only failures.
- No check assertions were weakened. Full `run-all.sh` on a fresh DB: 522 PASS. The only 3 FAILs were env-only (the H1 boot check above); rerun after the fix: all PASS.
