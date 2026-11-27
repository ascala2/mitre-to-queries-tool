# BRIEF.md — IndexSiren (formerly working name SiteDrift; see DECISIONS #15)

**One-liner:** Catch the deploy that breaks your client's SEO — before Google does.
**Positioning:** Little Warden checks the URLs you remember; SiteDrift checks the ones you forgot. Lead with Webflow/Framer/headless sites (WordPress has free plugin alerts; Ahrefs Webmaster Tools gives free scheduled crawls but no deploy triggers, no diff-by-severity, no client reports).

## Customer
Primary: freelance SEOs and small agencies (2–20 people) managing 5–50 client sites, incl. Webflow/Framer/WordPress studios selling "care plans."
Secondary: indie/small SaaS teams that ship marketing-site changes weekly.

## Problem
Site changes silently break SEO: `noindex` shipped from staging, robots.txt `Disallow: /`, canonicals to the wrong host, money pages 404/redirect-looping, titles/meta wiped, sitemap gone, structured data broken. Typically noticed days later from a traffic drop. Enterprise monitors are sales-led and pricey; cheap tools check single URLs only.

## v1 features
1. Email magic-link auth; workspace = agency; sites belong to workspace.
2. Add site (URL + optional sitemap) → crawler (respects robots.txt, polite rate, page cap per plan).
3. Baseline snapshot per page: status, redirect chain, title, meta description, H1, canonical, meta robots/X-Robots-Tag, hreflang, JSON-LD validity, internal link count; site-level: robots.txt, sitemap presence/size.
4. Scheduled re-crawl (weekly free / daily paid) + **deploy webhook** URL (Vercel/Netlify/GitHub Action/curl) to trigger a crawl.
5. Diff engine → severity rules (Critical: noindex/robots block/5xx/canonical host change on indexable page; Warning: title/meta removed, 404 on previously-200 page; Info: text changes) with noise controls (ignore patterns, snooze, "accept as new baseline").
6. Alerts: email + Slack incoming webhook; one digest per crawl, not per page.
7. Per-site shareable report page (agency can send to client).
8. Free no-signup "instant check" landing tool (single crawl of ≤25 pages, shows issues) → lead capture.
9. Stripe Checkout + Customer Portal (test mode until approved), plan limits enforced.
10. Privacy-friendly analytics (self-hosted Umami or Plausible — decision in DECISIONS.md).

## Explicit cuts (not in v1)
Keyword rank tracking · backlinks · JS-rendered crawling (v1 is HTML-only; flag JS-heavy sites) · Search Console integration · white-label custom domains · team roles/permissions beyond owner+members · uptime/form monitoring (v1.1) · AI content suggestions · mobile app · CMS-publish webhooks for Webflow/Framer (v1.1).

## Pricing
| Plan | Price | Sites | Pages/site | Frequency | Extras |
|---|---|---|---|---|---|
| Free | $0 | 1 | 100 | weekly + 1 deploy-webhook crawl/day | email alerts |
| Freelancer | $19/mo | 5 | 500 | daily + deploy webhooks | Slack, client report pages (SiteDrift-branded) |
| Agency | $49/mo | 25 | 2,000 | daily + deploy webhooks | unbranded client reports, multi-client dashboard |
| Studio | $99/mo | 75 | 5,000 | daily + deploy webhooks | priority crawl (may move to $129 after validation) |
Annual billing at launch: 2 months free.
14-day trial of Agency, no card. Anchor: Little Warden £24.99–149.99/mo (URL-only); ContentKing-class $139+/sales-led.

## Success metric
Primary: **≥5 paying customers (≥$150 MRR) within 30 days of public launch.**
Leading: ≥60 instant-check runs/week, ≥40 signups, ≥8% trial→paid.
Kill/pivot trigger at day 30: <2 paying AND <25 signups → pivot to #3 (OpenAPI diff app) or Webflow care-monitor angle.

## Brand tone
Calm, precise, slightly dry — "a smoke detector for your SEO." Plain English, concrete examples, no hype, no fake urgency, no fake testimonials.

## Stack (cheap, agent-maintainable)
- TypeScript monorepo: **Next.js** (app + landing) · **Postgres** · **pg-boss** job queue on same DB · crawler worker (undici + cheerio) — no headless browser in v1.
- Auth: magic links via **Resend** (free tier).
- Payments: **Stripe** Checkout + Billing Portal + webhooks; restricted key.
- Hosting: one small VPS or Fly.io/Render (~$5–10/mo) + managed Postgres free tier (Neon). Vercel Hobby avoided (non-commercial ToS).
- Analytics: Umami (self-hosted, free).
- Tests: Vitest + Playwright E2E (incl. Stripe test-mode checkout).
- Secrets via env only; `.env.example` committed, never real keys.
