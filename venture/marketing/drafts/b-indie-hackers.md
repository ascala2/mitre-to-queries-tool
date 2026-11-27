# (b) Indie Hackers launch post — draft

**Status:** DRAFT, not posted. The founder posts it on Day 2. Indie Hackers welcomes launch and build-in-public posts. Keep it honest and specific, and **use only real numbers**: every `[N]` placeholder is filled from Umami/Stripe on the day, or the line is deleted.
**Link:** `https://indexsiren.com/check?utm_source=ih&utm_campaign=launch`

---

**Title:** I launched a $19/mo "smoke detector" for client SEO. Here's the positioning bet and the numbers so far

**Body:**

I'm [FOUNDER NAME]. Yesterday I launched **IndexSiren**, an SEO regression monitor for freelance SEOs and small agencies, especially people building on Webflow, Framer, or headless setups.

**The problem.** A deploy or CMS publish quietly breaks something that matters to Google: a staging `noindex` ships to production, robots.txt says `Disallow: /`, or a canonical points at `*.webflow.io`. Nobody notices until traffic drops days later.

**Why another tool?** I spent a day mapping the market before writing any code. What I found:
- The cheap monitors (Little Warden, PageCrawl and similar) watch a **list of URLs you choose**. The regression usually lands on a template you didn't list.
- The full-site auditors (Ahrefs, Semrush, Seobility, Sitebulb) crawl everything but give you a **health score**, not "here is what changed since the deploy at 14:02".
- The enterprise option (Conductor/ContentKing) is sales-led.
- WordPress already has free plugin alerts, so I'm **not** leading with WordPress.

So the bet is: whole-site crawl + a deploy webhook + a diff sorted by severity + client report pages, priced per agency instead of per URL. $19 for 5 sites, $49 for 25.

**What I'm doing for distribution.** The free no-signup check (25 pages), a checklist called "The 9 deploy mistakes that de-index sites", posts in the Webflow and Framer communities, and a small amount of hand-written email to agencies listed in the public Webflow and Framer partner directories. No paid ads until there's organic signal.

**Numbers so far (real, as of [DATE]):**
- Instant checks run: [N]
- Signups: [N]
- Agency trials: [N]
- Paying: [N] ($[N] MRR)
- Spend: $[N] (domain + VPS)

**What I'm unsure about**, and would love your take on:
1. Is "agencies managing 5–50 client sites" too narrow for a first audience, or exactly narrow enough?
2. Would you put the deploy webhook on the free plan (I did, one crawl a day) or keep it paid?
3. Is $49 for 25 sites underpriced? Competitors charge about €10 per site.

I'll post an update with real numbers at day 14 and day 30, including the result if it doesn't work.
