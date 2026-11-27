# NAME.md — name & domain check (2026-11-27)

**Recommendation: rename SiteDrift → IndexSiren, at `indexsiren.com`.**
Backups: **CrawlBell** (`crawlbell.com`) and **DeployAlarm** (`deployalarm.com`).
I bought and registered nothing. "Appears unregistered" means the public lookups below found no registration on 2026-11-27. That is **not a guarantee**. Confirm at the registrar checkout before you buy.

## Method
- **RDAP** (`https://rdap.org/domain/<name>`). For .com, HTTP 200 means registered and 404 means no record. rdap.org has no .io or .co service (it returned 404 even for google.io and google.co), so I didn't use RDAP for those TLDs. For .app and .dev I used Google Registry's RDAP (`pubapi.registry.google`), which I validated against web.dev and cal.app (both returned 200).
- **DNS over HTTPS** (`dns.google/resolve?type=NS`). `Status 3` (NXDOMAIN) means the name doesn't exist in DNS, which is a strong hint it's unregistered. `Status 0` means it resolves, so it's registered.
- Port-43 WHOIS is blocked from this sandbox and `whois`/`dig` aren't installed.
- **Web search** for each finalist name, looking for existing products or companies in SEO, web, or dev tools. I did not run a formal trademark search (USPTO TESS/EUIPO). That is an owner step (free, about 10 minutes; see APPROVALS.md).
- **Price.** Mainstream registrars charge about $10–12 for the first year of a .com (for example Cloudflare Registrar, which sells at cost, or Porkbun). A .io is typically $35–60 a year, so it **fails the ≤$15 rule**. .app and .dev are typically $12–20. These are typical prices, not quotes; check before buying.

## Why not "SiteDrift"
| Check | Result |
|---|---|
| sitedrift.com | **Registered** (RDAP 200, created 2024-01-26, expires 2028). It's a live site titled **"Sitedrift \| Web Design, Development Agency"**, which is our exact customer segment, so the confusion risk is high and we'd be sending our own prospects to a competitor's domain. |
| sitedrift.io | Registered (it resolves). |
| "Drift SEO" | A live **Framer Marketplace SEO plugin** (driftseo.app, AI metadata, from $14.99/mo), in the Framer niche we're leading with. "SiteDrift" vs "Drift SEO" invites confusion. |
| "Drift" | A well-known martech brand (Drift chat, now part of Salesloft). That's a crowded mark in the marketing-software class. |
| getsitedrift.com, sitedrifthq.com, usesitedrift.com, sitedrift.co/.app/.dev | All appear unregistered, but buying one of them keeps the confusion with the agency's .com. |

**Verdict:** drop the name. It's cheap to change now and expensive after launch.

## Candidates checked (2026-11-27)
.com status comes from RDAP and DNS. "Live product" comes from web search.

| Name | .com | .io | Live product with the same or similar name? | Notes |
|---|---|---|---|---|
| SiteDrift | taken (web agency) | taken | Drift SEO (Framer plugin) | Rejected, see above |
| **IndexSiren** | **appears unregistered** | appears unregistered | None found | "Index" says SEO and indexability at a glance; "siren" says alert. 10 letters, easy to spell. .app and .dev also appear free |
| **CrawlBell** | **appears unregistered** | appears unregistered | None found (nearest: "The Crawl Tool", "Crawl Hunt" WP plugin) | Calmer tone, which suits "calm, precise". .app also appears free |
| **DeployAlarm** | **appears unregistered** | appears unregistered | None found | Names the deploy-webhook wedge directly. Webflow and Framer users say "publish", not "deploy", which is a slight mismatch with our lead audience |
| CanaryCrawl | appears unregistered | appears unregistered | None found | Good metaphor (coal-mine canary, canary deploys), but "Canary" is strongly tied to security tooling (Thinkst Canary), and security is the owner's excluded day-job space |
| PageSmoke | appears unregistered | appears unregistered | None found | "Smoke test for pages." Developers get it, but agency SEOs may find it odd |
| IndexDrift | taken | appears unregistered | — | .io only, and over $15 |
| SEODrift | taken | taken | — | |
| CrawlDiff | taken | appears unregistered | — | |
| IndexSentry | taken | appears unregistered | — | Sentry (the error-monitoring company) is a strong mark in dev tools, so avoid |
| IndexAlarm | taken | appears unregistered | — | |
| DeployCrawl | taken | appears unregistered | — | |
| CrawlCanary / SEOCanary | taken | appears unregistered | — | |
| DeployWatch / CrawlWatch / IndexGuard / IndexWard | taken | mixed | — | IndexWard is also too close to Little Warden |
| NoindexAlarm | appears unregistered | — | None found | Keyword-exact but narrow and clunky. Could be a landing-page/tool URL later |
| DeploySiren / CrawlSiren / IndexSiren variants | appear unregistered | — | None found | Fallbacks |
| SiteRegress / SEORegress | appear unregistered | — | — | Awkward to say |

## Recommendation
1. **IndexSiren — indexsiren.com (~$10–12 first year).** It is the most self-explanatory name for our buyer, the freelance or agency SEO, for whom "index" is the word they worry about. It fits both scheduled and deploy-triggered checks, it has no live conflicts found, and the .com, .io, .app and .dev all appear free, so there's no squatter risk on the obvious variants. Tagline pairing: "IndexSiren — a smoke detector for your clients' SEO." The one risk is tone: "siren" is louder than "calm". The copy carries the calm. Consider adding indexsiren.app (~$14) only if the budget allows; it isn't needed.
2. **Backup 1: CrawlBell — crawlbell.com.** The best fit for the calm tone. It's less obviously SEO-specific, but "crawl" still reads as SEO.
3. **Backup 2: DeployAlarm — deployalarm.com.** The strongest for the headless/dev audience (Show HN, Vercel/Netlify users), and weaker for Webflow designers.

**Before buying:** (a) run a free USPTO trademark search (tmsearch.uspto.gov) and EUIPO eSearch for the chosen word in classes 9 and 42; (b) search the name on Product Hunt, GitHub and the Framer/Webflow marketplaces once more; (c) buy only the .com, with WHOIS privacy on (free at Cloudflare and Porkbun).

All drafts in `drafts/` use **IndexSiren / indexsiren.com**. If the owner picks a backup, a find-and-replace on "IndexSiren" and "indexsiren.com" updates all of them.
