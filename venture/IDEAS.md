# IDEAS.md — Phase 0 candidate scoring (2026-11-27)

Scored 1–5 (5 = best) on: **AI** = can be built/run mostly by agents · **Fast** = path to first revenue <30 days · **Paid** = evidence people already pay · **Reach** = nameable customer watering holes · **Risk** = low support + low legal/platform risk · **Rec** = recurring revenue · **Sat** = NOT saturated by clones.
Evidence comes from two research sub-agents (sources in `research/phase0-notes.md`). Reddit itself was unreachable from research tooling, so community-pain evidence leans on Shopify/Etsy forums, Product Hunt, G2, dev.to.

| # | Idea | AI | Fast | Paid | Reach | Risk | Rec | Sat | **Total /35** | Note |
|---|------|----|------|------|-------|------|-----|-----|------|------|
| 1 | **SEO regression monitor for agencies/freelancers** (full-site crawl, deploy webhooks, client reports) | 5 | 4 | 4 | 5 | 5 | 5 | 3 | **31** | Little Warden £25–150/mo; ContentKing went sales-led; SEORadar ~$129/mo |
| 2 | OpenAPI breaking-change GitHub app (Optic orphans) | 5 | 3 | 2 | 4 | 5 | 4 | 3 | **26** | Optic archived Jan 2026; free oasdiff sets floor; small buyer pool |
| 3 | Webflow/Framer client-site care monitoring (links, forms, uptime) | 5 | 3 | 3 | 4 | 5 | 5 | 4 | **29** | No Webflow/Framer-native tool found; demand unverified → **merged into #1** |
| 4 | GMC disapproval/misrepresentation diagnosis for Shopify | 4 | 3 | 4 | 4 | 3 | 4 | 3 | **25** | Real pain (dozens of Shopify Community threads); Shopify app review + Google API churn |
| 5 | Cron/heartbeat monitoring | 5 | 3 | 5 | 3 | 5 | 5 | 1 | **27** | Healthchecks.io ~$14k MRR solo — but free tiers everywhere |
| 6 | App Store review → Slack/Discord + AI triage | 5 | 4 | 3 | 4 | 5 | 4 | 1 | **26** | 6+ PH clones 2025–26 |
| 7 | Public-sector bid/RFP alerts for small contractors | 3 | 2 | 4 | 3 | 3 | 5 | 3 | **23** | Gap $0 ↔ $12k/yr; scraping/ToS per portal; heavy data upkeep |
| 8 | Dunning recovery for indie Stripe SaaS | 4 | 3 | 4 | 4 | 3 | 5 | 1 | **24** | $19/mo clone wave; Stripe-key trust barrier |
| 9 | Reddit/HN lead-keyword monitoring | 4 | 4 | 4 | 5 | 1 | 5 | 1 | **24** | GummySearch shut down over Reddit commercial licence — fatal |
| 10 | i18n AI translation PR bot | 5 | 3 | 2 | 3 | 5 | 4 | 1 | **23** | Lingo.dev (YC) + free OSS Actions |
| 11 | Airtable scheduled report emails | 5 | 3 | 2 | 3 | 4 | 4 | 3 | **24** | Gap plausible, payment evidence thin |
| 12 | Etsy bulk editor / analytics | 4 | 3 | 4 | 4 | 2 | 4 | 2 | **23** | Etsy API approval revocable |
| 13 | Status page for small SaaS | 5 | 2 | 2 | 3 | 5 | 4 | 1 | **22** | OSS leader can't monetize |
| 14 | GBP review reply for local biz | 4 | 3 | 4 | 3 | 2 | 4 | 1 | **21** | 9+ AI clones; Google API approval |
| 15 | Podcast show notes / sponsor ledger | 5 | 3 | 2 | 3 | 4 | 4 | 1 | **22** | Saturated; sponsor side is enterprise |
| 16 | Shopify upsell / back-in-stock | 4 | 2 | 4 | 3 | 3 | 4 | 1 | **21** | Thousands of reviews on incumbents |
| 17 | Generic website change monitor | 5 | 3 | 4 | 2 | 4 | 4 | 1 | **23** | Visualping/Distill free tiers |
| 18 | Changelog / feedback widget for SaaS | 5 | 3 | 3 | 3 | 5 | 4 | 1 | **24** | Beamer, Canny, Featurebase, dozens more |
| — | MITRE ATT&CK → detection queries (repo namesake) | — | — | — | — | — | — | — | **excluded** | Competes with owner's cloud-security day job |
| — | NCAA betting model (existing repo code) | — | — | — | — | — | — | — | **excluded** | Gambling: legal/regulatory risk |

## Top 3

### #1 — SEO regression monitor ("SiteDrift", working name) ✅ PICK
- **Customer:** freelance SEOs, small web/SEO agencies (2–20 people) and Webflow/Framer/WordPress studios maintaining 5–50 client sites; secondarily indie SaaS teams that deploy often.
- **Problem:** deploys, CMS edits and plugin updates silently break SEO (accidental `noindex`, robots.txt `Disallow: /`, canonicals pointing to staging, 404'd money pages, deleted titles/meta, missing sitemap). Found days later via traffic drop or Search Console. Enterprise monitors (ContentKing/Conductor, Lumar) are sales-led; Little Warden checks single URLs, not the whole site.
- **v1 scope:** add site → crawl up to N pages → baseline snapshot → scheduled re-crawl + on-demand "deploy webhook" crawl → diff → severity-ranked alerts (email + Slack) → per-client weekly report page.
- **Pricing:** Free (1 site/100 pages, weekly) · Freelancer $19/mo (5 sites, 500 pp, daily) · Agency $49/mo (25 sites, 2,000 pp, deploy webhooks, white-label reports) · Studio $99/mo (75 sites).
- **Acquisition:** free "Did my last deploy break SEO?" instant check (lead magnet, no signup) → r/TechSEO, r/SEO, r/webflow, r/framer, Webflow Forum, Indie Hackers, SEO X/Twitter, Webflow Experts directory outreach (with approval).
- **Why it makes money:** agencies already pay Little Warden £25–150/mo and ContentKing-class tools far more; one avoided incident pays for a year; it's sold to businesses that bill clients for "care plans," so it's a resellable line item. Deterministic product (crawler + diff), not an AI wrapper; AI only used to write plain-English alert summaries.

### #2 — Webflow/Framer client-site care monitor
- **Customer:** freelance Webflow/Framer designers with retainer clients. **Problem:** no care-plan tooling outside WordPress (ManageWP/MainWP/WP Umbrella). **v1:** uptime, broken links, form-submission test, SSL-expiry *reminder*, monthly client report. **Pricing:** $15/mo for 10 sites, $39 for 40. **Channel:** Webflow Forum, Framer community, r/webflow. **Why:** clear gap, but demand unverified and price-sensitive buyers. → Folded into #1 as a v1.1 add-on (same crawler, same customer).

### #3 — OpenAPI breaking-change GitHub app
- **Customer:** backend teams at 5–100-person API companies. **Problem:** Optic is dead; oasdiff's PR comments need a paid token. **v1:** GitHub App, diff spec on PR, comment with breaking changes, block-merge check, changelog page. **Pricing:** free public repos; $29/mo per org. **Channel:** GitHub Marketplace, dev.to "Optic alternative" search traffic, API-design communities. **Why:** clear incumbent exit — but free OSS core and 3+ entrants cap price; fallback if #1 stalls.

## Why #1 over #2/#3
Highest combined score; budget-friendly to run (one small server); customers are businesses with existing tool budgets; low support (alerts are self-explanatory); no platform-approval dependency (crawls public pages, respects robots.txt for third-party sites, sites are owned/managed by the customer).
