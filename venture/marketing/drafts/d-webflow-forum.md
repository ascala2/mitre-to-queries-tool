# (d) Webflow Forum post — draft

**Status:** DRAFT, not posted. The founder posts it from their own Webflow Forum account.

**Rules.** Webflow's community guidelines say excessive self-promotion can get content removed, warned, or suspended, and that posts should stay on topic. Use the **Show & Tell** category (or its current equivalent), never General or Design Help.
- Post once. Don't bump it.
- Don't drop the link into other people's help threads. If someone is asking about de-indexing, answer their question properly, and mention the tool only if it directly solves their problem, saying it's yours.

**Category:** Show & Tell
**Link:** `https://indexsiren.com/check?utm_source=webflowforum&utm_campaign=launch`

---

**Title:** I built a monitor that tells you when a publish breaks a site's SEO (free check, feedback wanted)

**Body:**

Hi all, I'm [FOUNDER NAME]. Sharing something I built, and asking for feedback from people who manage client sites.

**The problem:** a publish goes out with a leftover `noindex` in custom code, a staging robots.txt, a canonical pointing at `.webflow.io`, or a renamed CMS slug with no 301. Nobody notices until the client asks why leads dropped.

**What IndexSiren does:**
- Crawls the whole published site (not just a list of URLs you picked) and saves a baseline.
- Re-crawls on a schedule, or when you hit a webhook URL after publishing.
- Tells you what changed, sorted by severity: "17 CMS pages now noindex" is Critical, "meta description edited" is Info. You get one email or Slack digest per crawl.
- Gives each client site a shareable report page you can send to the client.

**Free check, no signup:** paste a URL and it checks up to 25 pages. [link]

**Honest limitations:**
- It reads HTML and doesn't render JavaScript. That's fine for normal Webflow sites, but heavy client-side embeds won't be evaluated.
- Automatic triggering on Webflow's site-publish event isn't in v1. For now it's a scheduled crawl or a manual webhook call. A native publish trigger is next on the list.

**What I'd love feedback on:**
1. Does the free check flag anything on your site that's actually fine (a false positive)?
2. Which Webflow-specific mistakes should it catch that I haven't listed?

Pricing, for transparency: free for 1 site; $19/mo for 5 sites; $49/mo for 25 sites with unbranded client reports.

Thanks for reading. I'll reply to everything here.
