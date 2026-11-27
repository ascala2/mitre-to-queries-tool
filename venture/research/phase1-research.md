# Phase 1 research — SiteDrift (2026-11-27)

**Method:** web search and page fetches. I made no sign-ups and contacted no one. Seoxpert.io returned HTTP 503 and pageradar.io/pricing returned 404, so some of their figures come from Product Hunt and third-party listings. Capterra and G2 blocked fetches, so the review-based weaknesses are thin. **[U]** marks an unverified or third-party claim.

## 1. Competitor teardown

| Tool | Pricing (source) | What's monitored | Crawl model | Deploy trigger | Alerts | Client reports | Weaknesses |
|---|---|---|---|---|---|---|---|
| **Little Warden** | £24.99 (20 URLs) · £34.99 (100) · £59.99 (650) · £149.99 (5,000); 2 months free on annual; 30-day money-back ([pricing](https://littlewarden.com/pricing)) | 30+ checks: robots.txt, redirects, title/meta, tracking tags, CWV, domain/SSL expiry, DNS | **URL list** ("URLs patrolled"), no site crawl | None found | Email (Slack not stated on the pricing page) | Not stated | Only 20 URLs on the entry tier. "Does not render or crawl a whole site" ([europeanpurpose](https://europeanpurpose.com/tool/little-warden)) **[U]** |
| **Seoxpert.io** (launched ~spring 2026) | Free: 4 full scans/mo, 1 domain, weekly. Pro and Agency prices not visible ([Product Hunt](https://www.producthunt.com/p/seoxpert-io/seoxpert-io)) | noindex, canonicals, 404s, broken links, meta, plus CWV, security headers, "AI-content" checks | **Full crawl**, with a Playwright fallback for JS | **Yes: Vercel/Netlify/CI webhook, curl** | Not detailed | White-label PDF (paid), diff view, copy-paste dev fixes | Maker says JS-heavy sites are slow to scan. Site was down when fetched. Unfocused (security, GDPR, AI content) |
| **Maptrics** (Belgium, 2026) | "Free tier to start"; paid plans unknown ([PH](https://www.producthunt.com/products/maptrics)) | Health score; diff by release; GSC integration; ask in plain language what broke | Full crawl from sitemap | **Yes: after every deploy (Vercel)** | Not stated | Not stated | Tiny traction: 3 followers, 1 upvote |
| **PageCrawl.io** | Free (6 pages) · $13.33 (200) · $25 (500) · $83.25/mo (1,000), billed annually ([pricing](https://pagecrawl.io/pricing)) | Generic change monitor. Its July 2026 blog post targets "indexability regression alerts" for noindex, canonical, robots, sitemap ([blog](https://pagecrawl.io/blog/noindex-canonical-robots-regression-monitoring)) | **URL or element list.** Advises "one URL per template" | No inbound trigger, only outbound webhooks | Email, Slack, Discord, Teams, Telegram, webhooks, Zapier | Summary reports | DIY setup with no SEO severity model. It is going after our exact keyword |
| **Seobility** | Free (1 project, 100 pp) · €59.90 (3 projects, 25k pp) · €99.90 (7) · €209.90 (20); 20% off annual ([pricing](https://www.seobility.net/en/pricing/)) | Full audit, rankings, uptime | Full crawl at a custom interval in days | None | Email (2–5 recipients) | **White-label PDF** on paid tiers | Audit-oriented, not diff-oriented. Expensive per project (€10–20/site) |
| **PageRadar** | €39 Starter · €99 Agency · €199 Enterprise, unlimited sites ([pageradar.io](https://pageradar.io/)) | CWV, status, HTML/SEO elements, robots, sitemaps, visual, rankings, Reddit mentions | **URL quotas**: only 50/150/400 HTML-monitored URLs | Manual only | Email, Slack | Not stated | Sprawling feature set. Tight HTML-URL caps |
| **SEORadar** | $199 Lite (1,000 URL tests/wk, 1 domain) · $499 · $999 ([pricing](https://seoradar.com/pricing/)) | Title, meta, headings, schema, rendered vs fetched, staging vs prod (Max) | URL tests | Staging comparison only on the $999 tier | Email | Not stated | Enterprise price |
| **Conductor Monitoring** (ex-ContentKing) | Sales-led tiers (Essentials, Growth, Enterprise) ([docs](https://www.conductor.com/docs/monitoring/page-bundle-and-page-capacity/)). Third parties say $139–$500+/mo, median ~$2,375/yr **[U]** ([costbench](https://www.costbench.com/software/ai-writing-tools/contentking/)) | Gold standard: 24/7 change tracking of everything | Continuous full crawl | Not documented | Email, Slack | Yes | No self-serve tier. Priced for in-house teams |
| **Sitebulb Cloud / Pro** | Cloud from £95/mo. Pro desktop has scheduling and audit comparison; Lite has neither ([pricing](https://sitebulb.com/pricing/)) | Full audit, JS rendering | Full crawl | None | No change alerts mentioned | Custom PDF | It is an auditor: you have to open it to see changes |
| **Ahrefs Webmaster Tools / Site Audit** | **Free** for verified sites: 5,000 crawl credits per project per month, scheduled crawls, email when a crawl finishes ([Ahrefs](https://ahrefs.com/blog/awt-website-crawler/)). "Always-on Audit" with email on critical changes, but not on Free or Starter unless the project is boosted ([help](https://help.ahrefs.com/en/articles/10957674-how-always-on-audit-works)) | 170+ audit issues | Full crawl | No | Email | Ahrefs-branded | Requires ownership verification. The email is "crawl done, health score", not a severity-ranked diff. Always-on is gated to paid plans |
| **Semrush Site Audit** | Pro (~$140/mo **[U]**): 100k pages/mo, 20k per audit, daily or weekly schedule ([KB](https://semrush.com/kb/856-subscription-plans-comparison)) | Full audit | Full crawl | No (Zapier re-crawl only) | Email when an audit completes | Semrush PDF | Heavy cost if bought only for monitoring. Diffs have to be read inside the tool |
| **Sitechecker SEO Alerts** | Price not on the alerts page | Indexability, redirects, robots, sitemap, canonical, hreflang, plus GSC/GA4 drops | Scheduled every 12h, daily or weekly | No | Email, **Slack channels per alert type** | **White-label alert emails, custom sender** ([page](https://sitechecker.pro/en/seo-alerts/)) | Closest agency feature match. Bundled into a broad suite |
| **WP plugins** (AIOSEO SEO Alerts, SEO GEO Watch, SEO Sentry) | Bundled or free | Homepage noindex, robots.txt, sitemap | In-site | n/a | Email, Slack | No | WordPress only, one site at a time ([AIOSEO](https://aioseo.com/introducing-seo-alerts/ref/226/), [SEO GEO Watch](https://wordpress.org/plugins/seo-geo-watch/)) |

**Takeaway:** the self-serve market splits into two groups. URL-list watchers (Little Warden, PageCrawl, PageRadar, SEORadar) are cheap per URL but miss the page you didn't list. Full-site auditors (Seobility, Sitebulb, Ahrefs, Semrush) crawl everything but report a health score rather than "what changed since the last deploy." Only Seoxpert and Maptrics combine a full crawl, a diff and a deploy trigger. Both appeared in 2026, both have little traction, and neither has a visible agency price.

## 2. Objections and answers

1. **"I already have Ahrefs or Semrush site audit."** Keep it, because that tool is your auditor. SiteDrift is the alarm. Ahrefs' free tier sends a "crawl finished" email and gates real-time alerts to paid or boosted projects. Neither tool crawls on deploy, and neither ranks only the changes that matter ("noindex added to 37 pages, 3 of them in the top-10 money pages").
2. **"Search Console tells me."** It does, eventually. Google says the coverage report refreshes more slowly than URL Inspection and needs "a few days" ([SEJ](https://www.searchenginejournal.com/google-index-coverage-report-limitations/422946/)). By then Google has already recrawled the noindex. We tell you minutes after the deploy.
3. **"Little Warden or PageCrawl already watches my key URLs."** Those tools watch the URLs you list, at about 20 URLs for £25. Regressions often hit templates or sections you didn't list. We crawl the whole site, up to 2,000 pages on 25 sites for $49.
4. **"Alert fatigue: these tools cry wolf."** Severity rules only escalate indexability and status changes on pages that were indexable. You get one digest per crawl. "Accept as new baseline" takes one click.
5. **"My clients' sites rarely change."** Plugin auto-updates, CMS editors and theme pushes still change them. The free weekly tier costs nothing to leave running.
6. **"Another $19/mo subscription."** Add it to your care-plan line item. One caught robots.txt `Disallow: /` pays for years of the tool, and the client report page shows the client the work.
7. **"Your crawler doesn't render JS."** Webflow, Framer and most WordPress sites serve full HTML, which is our core market. We flag JS-only sites honestly.
8. **"Is this another indie tool that dies in a year?"** Data export, a transparent changelog and no lock-in. (This objection is real: Seoxpert was returning 503 on the day I checked.)

## 3. Pricing validation

| Comparable | Cost for about 25 client sites, whole site, daily, with alerts |
|---|---|
| Little Warden | £59.99, but that covers only 650 URLs total (about 26 per site) |
| Seobility | €209.90 for 20 projects |
| PageRadar Agency | €99, but only 150 HTML-monitored URLs |
| SEORadar | $999 (10 domains) |
| Conductor | Sales-led, $139–$500+ **[U]** |
| **SiteDrift Agency** | **$49 for 25 sites × 2,000 pp** |

**Verdict:** $19 and $49 sit well under every like-for-like option and are credible for freelancers. $99 is also fine. There is no reason to go cheaper: WordPress care tools charge about €2 per site ([WP Umbrella](https://wp-umbrella.com/pricing)), so $49 for 25 sites (about $2 per site) is already the market's mental price per site. Recommended changes:
- **Fix the inconsistency.** BRIEF.md puts deploy webhooks on the $19 plan, but IDEAS.md puts them on $49. Keep them on $19 or higher, and **give Free one webhook-triggered crawl per week**, because Seoxpert's and Maptrics' free tiers include deploy triggers. The webhook is the hook that brings users in.
- **Move client report pages down to $19, with SiteDrift branding.** Keep unbranded pages on the Agency plan. Report pages are the viral loop: every client who opens one sees the product.
- **Studio: $99 → $129 is defensible** (75 sites at about $1.70 per site, still far below Seobility). Optional; test it later.
- **Bring annual billing forward to launch** (2 months free). Every competitor offers it, and it is cheap to build in Stripe.
- Free = 1 site/100 pp weekly is right. Ahrefs AWT is more generous, so the free tier is a lead magnet, not something to compete on.

## 4. Channels (member counts from The Hive Index 2026 unless noted; Reddit itself was unreachable, so rules are unverified **[U]**)

| # | Place | Size | Self-promotion rules |
|---|---|---|---|
| 1 | r/SEO | ~523K ([Hive](https://thehiveindex.com/topics/seo/)) | Hostile to it: no soliciting, no self-serving links **[U]**. Answer questions only |
| 2 | r/TechSEO | ~53–63K | Technical discussion. A case study plus a tool mention may survive **[U]** |
| 3 | r/bigseo | ~144K | Bans spam, service offers, "DM me" posts and unhelpful links ([wiki mirror](https://lr.in.psf.lt/r/bigseo/wiki/rules)) |
| 4 | r/webflow | count not found | Check the sidebar |
| 5 | r/framer | count not found | Check the sidebar |
| 6 | r/Wordpress, r/ProWordPress | not found | Usually weekly promo threads **[U]** |
| 7 | r/juststart | ~182K | Read the rules first |
| 8 | r/seogrowth | ~87K | Not stated |
| 9 | r/SaaS, r/SideProject, r/indiehackers | large | Launch posts allowed in SideProject **[U]** |
| 10 | Webflow Forum ([community guidelines](https://community.webflow.com/community-guidelines)) | large | "Excessive self-promotion" can get you removed. Use the Show & Tell category |
| 11 | Webflow Certified Partner directory ([browse](https://webflow.com/certified-partners/browse)) | three tiers of agencies | A prospect list. Do not cold-contact without approval |
| 12 | Framer Experts directory ([framer.com/experts](https://www.framer.com/experts/)) | hundreds of studios | Same as above |
| 13 | Framer Community (framer.com/community) | — | Has a Marketplace section. Plugin listing possible |
| 14 | Technical SEO Slack (from the r/TechSEO founders) ([Ahrefs list](https://ahrefs.com/blog/seo-slack-communities)) | — | Free. Members-first culture |
| 15 | Traffic Think Tank Slack | ~1K | Paid. Has a #technical-seo channel |
| 16 | The SEO Community Slack | ~5K | Paid, apply to join |
| 17 | Big SEO Slack | ~330 | Advanced members, apply to join |
| 18 | SEO Signals Lab (Facebook) | ~73K | Not stated |
| 19 | Women in Tech SEO (Slack) | — | Find out sponsorship terms **[U]** |
| 20 | Newsletter: SEOFOMO (Aleyda Solis) | large | Paid sponsorship slots; "tool of the week" section **[U]** |
| 21 | Newsletter: Tech SEO Tips (Nikki Halliwell) ([roundup](https://backlinko.com/seo-newsletters)) | — | Sponsorship **[U]** |
| 22 | Newsletter: Rich Snippets, Indexing Insight | — | Sponsorship **[U]** |
| 23 | Podcasts: Crawling Mondays, Search Off the Record (Google, no ads) ([Siege list](https://www.siegemedia.com/seo/best-seo-podcasts)) | — | Guest pitch rather than sponsorship |
| 24 | Indie Hackers, Product Hunt, AlternativeTo / SaaSHub ("Little Warden alternative"), dev.to ("SEO checks in CI") | — | Launch-friendly |
| 25 | Forums: WebmasterWorld (~192K), Digital Point (~892K) | — | Signature links allowed **[U]** |

## 5. Differentiation (the angles most likely to win)

1. **"Deploy, then verdict in 5 minutes," across the whole site.** It is the only cheap self-serve option that crawls the full site on deploy webhooks and on CMS-publish. Ship GitHub Action, Vercel and Netlify recipes, and later a Webflow site-publish webhook, since Webflow has native publish webhooks **[U, verify]**. Maptrics and Seoxpert have this angle but no traction or visible agency pricing. Move fast.
2. **Agency multi-client UX, priced per site.** One dashboard shows 25 clients with a red/amber/green status each. Client report pages read "what we caught this month." Price per site at about $2 against Seobility's €10+. Sitechecker is the only rival with agency-grade alert UX, inside a costlier suite.
3. **Impact-ranked, plain-English alerts.** For example: "Since the 14:02 deploy, 37 product pages are `noindex` (including /pricing). Likely cause: staging env var." This turns a diff into a decision, and that output is what generic monitors such as PageCrawl lack. Keep it deterministic, with the LLM used only to word the alert.

Positioning: "Little Warden checks the URLs you remember. SiteDrift checks the ones you forgot."

## 6. Red flags and plan changes

- **The free incumbent is good enough for many.** Ahrefs AWT gives free scheduled full crawls of verified sites with email. The pitch has to be speed plus diff plus deploy trigger plus agency UX, not "we crawl your site."
- **Direct 2026 entrants.** Seoxpert (deploy webhook, white-label PDFs) and Maptrics (diff by release) exist. PageCrawl is publishing SEO content on our exact keyword ("indexability regression alerts", July 2026). The market isn't empty, but nobody leads it yet. Launch within weeks, not months.
- **WordPress is getting free built-in alerts** (AIOSEO SEO Alerts, plugins). Lead with Webflow, Framer and headless sites, and keep WordPress secondary.
- **Reddit is the strongest channel, and it is hostile to self-promotion and unreachable from our tooling.** Plan for value-first posts written by hand, plus newsletter sponsorship (budget roughly $100–500 per slot **[U]**).
- **Success metric:** 5 paying customers in 30 days is achievable only if the instant-check tool gets distribution in week one. Consider adding "≥3 agency (25-site) trials" as a leading indicator.
- **No reason to change the core plan.** Make the three tweaks: a deploy webhook on Free, report pages from $19, and annual billing at launch.
