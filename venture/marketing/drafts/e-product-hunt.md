# (e) Product Hunt listing — draft

**Status:** DRAFT. The founder creates the listing under their own maker account and launches on **Day 8, a Tuesday, at 12:01am PT**.

**PH norms to follow:**
- Don't ask anyone to upvote, and don't use upvote groups or vote-exchange schemes.
- It's fine to tell your own network "we're live, feedback welcome".
- The maker should post the first comment and answer questions all day.
- No fake reviews.

**Link:** `https://indexsiren.com/?utm_source=ph&utm_campaign=launch`

---

**Name:** IndexSiren

**Tagline (≤60 chars). Pick one:**
1. `Know when a deploy breaks your client's SEO` (43)
2. `A smoke detector for your clients' SEO` (38)
3. `Crawl after every deploy, get alerted on SEO regressions` (56)

**Topics:** SEO · Developer Tools · Webflow · Monitoring (or Analytics if Monitoring isn't available)

**Description (≤260 chars):**
> Crawls your whole site after each deploy or on a schedule, diffs the SEO-critical bits (noindex, robots.txt, canonicals, status codes, titles, sitemap, JSON-LD) and alerts by severity. For Webflow, Framer & headless agencies. Free check, no signup.

(248 chars, so recount if you edit it.)

**Pricing field:** Free option available (free plan, paid from $19/mo).

---

**First comment (maker):**

> Hi Product Hunt, I'm [FOUNDER NAME], and I made IndexSiren.
>
> **Why:** the SEO bugs that hurt most aren't subtle. A staging `noindex` ships to production, robots.txt ends up saying `Disallow: /`, a canonical points at the preview domain, or a renamed slug 404s the pricing page. You find out days later from a traffic graph.
>
> **What it does**
> 🔍 Crawls the whole site, not a hand-picked list of URLs, and stores a baseline per page
> 🪝 Gives you a deploy webhook for Vercel, Netlify, GitHub Actions or curl, so it checks right after you ship
> 🚦 Sorts changes by severity (Critical: indexable page now noindexed or blocked, 5xx, canonical host change), with one digest per crawl
> 📄 Gives each site a shareable report page you can send to clients
>
> **What it isn't:** an auditor or a rank tracker. It doesn't render JavaScript in v1 (JS-only sites get flagged). Keep using your audit tool; this is the alarm.
>
> **Try it without an account:** paste any URL into the free check (up to 25 pages).
>
> **Pricing:** Free for 1 site · $19/mo for 5 · $49/mo for 25 with unbranded client reports · $99/mo for 75.
>
> I'd love to hear which regressions have burned you that it doesn't catch yet.

*(Emoji are conventional on PH. The rest of the brand avoids them, so drop them if you prefer.)*

---

**Gallery (1270×760 PNGs). Captions:**
1. **Hero:** "Catch the deploy that breaks your client's SEO, before Google does." (Dashboard with red/amber/green site list.)
2. **Alert digest:** "One digest per crawl. 'Since the 14:02 deploy, 37 pages are noindex, including /pricing.'" (Email/Slack screenshot. Use a demo site we own, never a real client.)
3. **Diff view:** "Before vs. after, page by page: status, canonical, robots, title, JSON-LD."
4. **Deploy webhook:** "One URL. Call it from Vercel, Netlify, GitHub Actions or curl."
5. **Client report page:** "Send clients a link that shows what you caught this month."
6. **Free check:** "Try it on any site, with no signup, up to 25 pages."

**Screenshots must come from our own demo site** (e.g. `demo.indexsiren.com` with deliberately broken pages), never from crawling a third party and showing their problems publicly.
