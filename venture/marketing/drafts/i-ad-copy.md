# (i) Ad copy for the optional paid test — drafts

**Status:** DRAFTS. Nothing is created or spent. These run only if the Day-7 organic-signal gate passes **and** the owner approves (see GTM-2WEEK.md). Budget: $10/day max, $150 lifetime.
- Claims stay factual. "Free" must actually be free, and there are no "#1" or "best" claims and no fake urgency.
- Character counts are approximate; let the ad editor confirm them.

## Google Search — Responsive Search Ad

**Final URL:** `https://indexsiren.com/check?utm_source=gads&utm_campaign=paid-test&utm_term={keyword}`
**Display path:** `indexsiren.com/free-check`

**Headlines (≤30 chars each, provide 10–15):**
1. Catch Noindex After Deploys
2. SEO Regression Alerts
3. Free SEO Check, No Signup
4. Crawl After Every Deploy
5. robots.txt & Canonical Alerts
6. Built for Webflow & Framer
7. Alerts Sorted by Severity
8. Monitor 25 Client Sites, $49
9. A Little Warden Alternative *(check Google's trademark policy first. Using a competitor's name in ad text can be restricted if they've filed a complaint; bidding on it as a keyword is generally allowed)*
10. Whole-Site Crawl, Not Lists
11. Know Before Traffic Drops
12. One Digest Per Crawl
13. Deploy Webhook Included
14. Client SEO Report Pages
15. Free Plan Available

**Descriptions (≤90 chars, provide 4):**
1. Crawls your whole site after each deploy and alerts on noindex, robots.txt and 404s.
2. Free check of 25 pages, no signup. See what a deploy changed before Google does.
3. For agencies: one dashboard, all client sites, shareable report pages. From $19/mo.
4. Webhook for Vercel, Netlify and GitHub Actions. Email and Slack digests by severity.

**Pinning:** pin H1 or H2 to position 1. Let the rest rotate.

**Ad groups:**
- *Incident intent:* "noindex after deploy", "site deindexed after update", "staging noindex", "robots.txt disallow all mistake"
- *Tool intent:* "seo monitoring tool", "seo change monitoring", "seo regression testing", "website seo alerts"
- *Competitor:* "little warden alternative", "contentking alternative"
- *Platform:* "webflow seo checker", "framer seo check"

**Sitelinks (if available):** Free Check (`/check`) · Pricing (`/pricing`) · Deploy Mistakes Checklist (`/deploy-mistakes`) · Webhook Setup (`/docs/webhooks`)

## Reddit Ads — promoted posts

The ad must be visibly an ad, posted from a brand account clearly named IndexSiren. Leave comments on, and the founder replies as themselves.

**Variant R1 — problem-led (r/webflow, r/framer)**
- Headline: *Published a client site and broke its SEO without noticing? IndexSiren crawls after every publish and tells you what changed.*
- Body: *Leftover noindex, robots.txt block, canonical pointing at .webflow.io, renamed slug with no 301. Free 25-page check, no signup.*
- CTA: Learn More, linking to `/check?utm_source=rads&utm_content=r1`

**Variant R2 — technical (r/TechSEO, r/SEO, r/bigseo)**
- Headline: *Site-wide SEO diffs after each deploy, sorted by severity. Not a URL-list monitor.*
- Body: *Status, canonical, meta robots, X-Robots-Tag, robots.txt, sitemap, JSON-LD. Deploy webhook for Vercel, Netlify and GitHub Actions. Free check available.*
- CTA: Try It, linking to `/check?utm_source=rads&utm_content=r2`

**Variant R3 — agency economics (r/SEO, r/webflow)**
- Headline: *Monitoring 25 client sites shouldn't cost €200/mo. IndexSiren Agency: $49/mo, whole-site crawls, client report pages.*
- Body: *Catch noindex, robots.txt and 404 regressions after each deploy. 14-day Agency trial, no card.*
- CTA: Sign Up, linking to `/pricing?utm_source=rads&utm_content=r3`
- Check before running: "€200/mo" refers to Seobility's €209.90 plan for 20 projects (from phase-1 research). Recheck that price before the ad runs. If it can't be verified, drop the number and use "shouldn't cost a fortune".

## Rotation & stop-loss (summary; GTM-2WEEK.md is the canonical version)
- Two variants live per channel at a time. After 1,000 impressions, pause the lower-CTR one.
- Pause a channel after $40 spent with 0 signups and fewer than 10 checks.
- Pause any keyword with CPC above $3 for 2 days in a row.
- Stop everything if cost per signup is above $25 after $75 total spend.
- Hard stop at $150 lifetime.
