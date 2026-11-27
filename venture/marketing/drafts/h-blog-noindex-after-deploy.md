# (h) Long-form blog article — draft

**Status:** DRAFT. Publish to `indexsiren.com/blog/noindex-after-deploy` and turn it into the `/deploy-mistakes` checklist page. Cross-post to dev.to with `canonical_url` set to our URL.

## Keyword rationale
- **Primary: "noindex after deploy"**, with close variants "staging noindex pushed to production", "site deindexed after update", "noindex left on live site". These are low-volume, high-intent queries: the searcher has the exact problem we solve, often in the middle of an incident. Current results are mostly forum threads (Roots Discourse, Rank Math support, WordPress.org, Netlify Answers) and a few blog posts, which suggests a well-structured guide can rank. PageCrawl published on the neighbouring term "indexability regression alerts" in July 2026, so the topic is contested but not owned.
- **Secondary: "SEO regression testing"** (and "SEO checks in CI/CD"). The searchers are developers on headless stacks. Current results are dev.to posts and small vendor blogs, with no dominant authority.
- **Not targeted:** "SEO audit tool" and "SEO monitoring tool". The head terms are owned by Semrush, Ahrefs and others, and we can't win them in year one.
- **Volume is unverified.** I had no keyword tool. Before publishing, check the free Google Keyword Planner or Ahrefs' free keyword generator, and add an H2 for whichever variant shows volume.
- **On-page:** title ≤60 chars, one H1, the steps as an ordered list (snippet bait), a short FAQ at the end, and internal links to `/check` and the webhook docs.

**SEO title:** Noindex After Deploy: 9 Ways Releases De-Index Sites (and Fixes)
**Meta description:** A staging noindex, a robots.txt block, a canonical to the preview host: the 9 deploy mistakes that de-index sites, how to test each in seconds, and how to catch them automatically.
**Slug:** `/blog/noindex-after-deploy`

---

# Noindex after deploy: the 9 release mistakes that de-index sites, and how to catch them

Most SEO disasters don't come from an algorithm update. They come from a Tuesday afternoon deploy.

Someone ships a release, the site looks perfect in the browser, and the client signs off. Five days later organic traffic is down 40%, and Search Console reports pages as "Excluded by 'noindex' tag". Nobody changed anything SEO-related, as far as anyone knew.

The cause is nearly always that something meant for staging reached production. A tag, a header, a robots.txt rule or an environment variable did its job perfectly, in the wrong environment.

This guide covers the nine deploy mistakes that most often de-index or damage a site, how to test for each in seconds, and how to stop relying on luck to catch them.

## Why deploy regressions are so expensive

They're **silent**. A broken layout gets reported by the first visitor; a `noindex` tag is invisible to every human who visits.

They're **slow to surface**. Google has to recrawl the affected pages before anything shows up in Search Console, and the reports aggregate data over several days. By the time a chart dips, Google may already have dropped the pages.

They're **slow to undo**. Removing the tag fixes the page, but Google still has to recrawl and re-evaluate it. Practitioners commonly report days to weeks for full recovery, and pages that drop out don't always return to their old positions.

So the goal is to cut the **time to detection** from days to minutes.

## The 9 deploy mistakes

### 1. A staging `noindex` meta tag shipped to production
This is the classic. A `<meta name="robots" content="noindex">` was added to keep staging out of Google and lives in a shared layout, header partial or site-wide custom code block, so it ships with everything else.

**Test:**
```
curl -s https://example.com/ | grep -io '<meta[^>]*robots[^>]*>'
```
Check a template page as well (a blog post, a CMS item, a product). Partials are often template-specific.

### 2. `X-Robots-Tag: noindex` in an HTTP header
This is the same instruction delivered as a response header, usually from hosting config: Netlify's `_headers`, `vercel.json`, an nginx block or a CDN rule written for preview deploys. It's the sneakiest one on the list, because it doesn't appear in view-source.

**Test:**
```
curl -sI https://example.com/pricing | grep -i x-robots-tag
```

### 3. robots.txt says `Disallow: /`
Staging robots.txt files often block everything, and a static file in the repo or a CMS setting can carry that rule into production. Also watch for robots.txt returning a **5xx**: Google may treat an unreachable robots.txt as a reason to pause crawling.

**Test:**
```
curl -s -w '\n%{http_code}\n' https://example.com/robots.txt
```

### 4. Canonicals pointing at the wrong host
Canonicals are often built from an environment variable such as `SITE_URL`. If it's unset or wrong in production, every page declares a preview or staging host as its canonical: `*.vercel.app`, `*.netlify.app`, `*.webflow.io`, `*.framer.app` or `staging.example.com`. Google may then index the wrong host, or ignore your pages as duplicates.

**Test:**
```
curl -s https://example.com/ | grep -io '<link[^>]*canonical[^>]*>'
```
The host should match the live domain exactly, including https and www or non-www.

### 5. Money pages now return 404
A slug was renamed, a route moved, or a CMS collection was restructured, and no 301 redirect was added. The page you rank for is gone.

**Test:** compare the URLs in last week's sitemap with today's, then check the status of anything that disappeared:
```
curl -so /dev/null -w '%{http_code}\n' https://example.com/old-slug
```

### 6. Redirect chains and loops
A change to the host (www to non-www), the protocol, or trailing-slash handling can turn one clean redirect into three hops, or a loop between `/page` and `/page/`.

**Test:**
```
curl -sIL https://example.com/page | grep -iE '^(HTTP|location)'
```
One hop at most. Never a loop.

### 7. The sitemap is gone, empty or lists staging URLs
Build pipelines regenerate sitemaps, and a failed step can produce an empty file or one built with the wrong base URL.

**Test:**
```
curl -s https://example.com/sitemap.xml | grep -c '<loc>'
```
Compare the count with the previous deploy, and grep the output for your staging host.

### 8. Titles and meta descriptions wiped by a template change
A CMS field is renamed and the binding silently breaks, so hundreds of pages get an empty title, the site name alone, or the same description everywhere. Spot-checking two pages won't catch it; only a crawl of every template will.

### 9. Structured data broken by an edit
JSON-LD fails all at once: one unescaped quote from a CMS field or one trailing comma, and the whole block is invalid, taking rich results with it.

**Test:** extract each `<script type="application/ld+json">` block and run it through `jq .`, or paste it into Google's Rich Results Test.

## How to triage when you find one

| Severity | Mistakes | Response time |
|---|---|---|
| Critical | 1–4 on pages that were indexable | Fix within hours, then request indexing in Search Console for key URLs |
| Urgent | 5–6 on pages with traffic or backlinks | Same day |
| Fix next | 7–9 | Next working day |

After fixing a Critical issue, use URL Inspection in Search Console on your most important pages and request indexing. Resubmit the sitemap if it changed.

## SEO regression testing: three levels of protection

**Level 1 — a manual checklist.** Run the nine tests above after every significant release. It's free and it works, as long as someone remembers to do it every time.

**Level 2 — CI tests.** If you own the pipeline (Next.js, Astro, Nuxt and so on), add assertions against the preview deploy: fail the build if the homepage has `noindex`, robots.txt contains `Disallow: /`, or the canonical host doesn't match the production domain. This catches most of #1–4.

Its limit: CI only covers changes that go through CI. On Webflow, Framer or WordPress, most breaking changes come from a CMS publish, a plugin update or a client edit that never touches your pipeline. And tests only check the URLs someone thought to write a test for.

**Level 3 — crawl-and-diff monitoring.** Crawl the whole site, store a baseline, re-crawl after every deploy (via a webhook) or on a schedule, and alert on *changes* by severity. "Pricing page is now noindex" should wake someone up; "meta description edited" shouldn't. This catches regressions on templates nobody listed and changes that never went through CI.

## Catching it automatically

That third level is what we built [IndexSiren](https://indexsiren.com/?utm_source=blog) to do. It crawls the site and keeps a baseline of the SEO-critical fields for every page. It re-checks when you call a deploy webhook (from Vercel, Netlify, GitHub Actions or plain curl) or on a schedule, and sends one digest per crawl, sorted by severity. Agencies can share a report page with each client.

You can [run a free check on any site](https://indexsiren.com/check?utm_source=blog) without signing up. It covers up to 25 pages and tests for most of the issues in this article.

Whatever you use, put the nine checks into your release routine. The deploy that de-indexes a site always looks harmless in the browser.

## FAQ

**How do I know if a deploy added noindex to my site?**
Fetch the page with `curl` and look for a `robots` meta tag containing `noindex`, then check the response headers for `X-Robots-Tag`. Search Console's URL Inspection tool shows Google's view, but only after a recrawl.

**How long does it take Google to re-index after removing noindex?**
It varies. Google has to recrawl each page. Requesting indexing for key URLs and resubmitting the sitemap can speed this up; full recovery commonly takes days to weeks.

**Does robots.txt `Disallow` remove pages from Google?**
Not directly. It stops crawling, so Google can't see content changes or `noindex` tags. Blocked URLs can still appear in results, but with no description. Either way, it's a serious regression on a live site.

**Is Search Console enough to catch deploy regressions?**
It's essential, but it's slow. Its reports reflect Google's recrawls and are updated over days, so it's better as a confirmation than as an alarm.
