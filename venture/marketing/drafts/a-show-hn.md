# (a) Show HN — draft

**Status:** DRAFT, not posted. The founder posts it from their own HN account.
**Rules checked:** news.ycombinator.com/showhn.html and /newsguidelines.html.
- The post must be something people can try now. The free check with no signup meets that; a landing page or waitlist alone would not.
- The title starts with "Show HN:" and contains no superlatives.
- Don't ask anyone to upvote or comment, and don't share the link with a request for votes.
- If it gets no traction, don't delete and repost it.
- Be there to answer comments.

**Post at:** Day 1, ~8–9am US Eastern.
**URL field:** `https://indexsiren.com/check?utm_source=hn&utm_campaign=launch`

---

**Title (≤80 chars):**
> Show HN: IndexSiren – crawl a site after each deploy, alert on SEO regressions

Alternative titles:
> Show HN: A deploy webhook that tells you if you just noindexed your site
> Show HN: IndexSiren – diff a site's SEO-critical HTML before and after a deploy

**Text (the first comment, or the text field if you submit with a URL):**

> Hi HN. I built IndexSiren because the most expensive SEO bugs I've seen weren't subtle. They were deploys: a `noindex` meta tag left over from staging, a robots.txt with `Disallow: /`, canonicals pointing at the preview host, or a slug change that 404'd the pricing page. You usually find out days later, when traffic drops, because Search Console reports these slowly.
>
> What it does:
> - Crawls the site (plain HTML, respects robots.txt, polite rate) and stores a baseline per page: status, redirect chain, title, meta description, H1, canonical, meta robots / X-Robots-Tag, hreflang, JSON-LD parse validity, internal link count, plus robots.txt and sitemap.
> - Gives you a webhook URL to call from Vercel/Netlify/a GitHub Action/curl after a deploy, and it re-crawls and diffs.
> - Sorts the diff by severity, so a page that was indexable and now has noindex or is blocked by robots.txt, a 5xx, or a canonical host change is Critical, while text changes are Info. You get one digest per crawl, not one email per page.
> - Has a shareable report page per site, because most of the people I talked to are agencies who need to show clients what was caught.
>
> You can try it without signing up: the link above runs a one-off check of up to 25 pages and shows what it found.
>
> What it doesn't do (yet): no JS rendering (it flags JS-heavy sites rather than pretending), no rank tracking, no backlinks, no Search Console integration. It's an alarm, not an auditor. Keep using Screaming Frog, Sitebulb or Ahrefs for audits.
>
> Stack, for the curious: TypeScript, Next.js, Postgres with pg-boss as the job queue, and undici + cheerio for the crawler, all on one small VPS. Diffs and severity rules are deterministic.
>
> Pricing: there's a free tier (1 site, weekly plus one deploy-triggered crawl a day). Paid plans are $19/$49/$99 a month, aimed at freelancers and agencies.
>
> I'd especially like to hear: which regressions have burned you that this list misses, and where the severity rules would be too noisy for your setup.

---

**Prepared answers for likely comments.** Answer as yourself, briefly, and don't get defensive.
- *"Just add a CI test."* Yes, if you own the CI. A lot of the breakage comes from CMS publishes (Webflow, Framer) and plugin updates that never pass through CI. A test also checks the pages you thought of; a crawl finds the template you forgot.
- *"Ahrefs Webmaster Tools does this free."* AWT is a good free auditor with scheduled crawls. This one is triggered by deploys and reports a diff, not a health score. Use both.
- *"Why no JS rendering?"* It keeps the crawler cheap and fast. Most Webflow, Framer and WordPress sites serve full HTML. JS-only sites get flagged rather than reported as fine.
- *"Do you respect robots.txt / is this a scraper?"* Yes, it obeys robots.txt and crawls politely. The instant check is capped at 25 pages and only runs on demand.
