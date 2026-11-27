---
title: "9 deploy mistakes that quietly de-index your site"
description: "A scannable checklist of the 9 release mistakes that de-index sites: the symptom, a 30-second check, and how to prevent each one."
slug: deploy-mistakes
date: 2026-11-27
keywords:
  - noindex after deploy
  - site deindexed after update
  - staging noindex pushed to production
  - seo deploy checklist
  - robots.txt disallow all production
status: DRAFT (not published; see APPROVALS.md)
---

# 9 deploy mistakes that quietly de-index your site

A broken button gets reported by the first visitor. A `noindex` tag doesn't, because no human ever sees it. These nine mistakes all look fine in the browser, and all of them can take pages out of Google.

Each item has three parts: **what you'll notice**, **how to check in 30 seconds** (with `curl`, which is on every Mac and Linux machine), and **how to stop it happening again**.

Replace `example.com` with your live domain. Check the homepage *and* one page from each template (a blog post, a CMS item, a product page), because many of these bugs live in one template only.

---

## 1. A staging `noindex` meta tag shipped to production

**Symptom:** Search Console's Page indexing report starts listing pages under "Excluded by 'noindex' tag". Traffic drops a few days later, once Google has recrawled.

**Check in 30s:**
```
curl -s https://example.com/ | grep -io '<meta[^>]*robots[^>]*>'
```
Any `noindex` (or `none`, which means `noindex, nofollow`) on a page you want in Google is a problem.

**Prevent:** Never hard-code `noindex` in a shared layout, header partial or site-wide custom code block. Set it from the environment, and make the *safe default* "indexable" for production. Better still, keep staging out of Google with a password, which can't leak in the same way.

## 2. `X-Robots-Tag: noindex` in an HTTP header

**Symptom:** The same as #1, but view-source looks clean. That's what makes this one slow to find.

**Check in 30s:**
```
curl -sI https://example.com/pricing | grep -i x-robots-tag
```

**Prevent:** Scope any header rule to the preview or staging *hostname*, not to every path. Review `_headers`, `netlify.toml`, `vercel.json`, `next.config.js`, nginx and CDN rules whenever you change hosting config.

## 3. robots.txt says `Disallow: /`

**Symptom:** Search Console reports "Blocked by robots.txt", and results show your pages with no description. Google stops seeing new content, and also stops seeing any `noindex` you add later.

**Check in 30s:**
```
curl -s -w '\nHTTP %{http_code}\n' https://example.com/robots.txt
```
Look for `Disallow: /` under `User-agent: *` and check the status code. A **5xx** on robots.txt is its own emergency: Google pauses crawling of the site while it retries.

**Prevent:** Generate robots.txt per environment, or keep a single production file in the repo and block staging by password instead. Add a test that fails the build if production robots.txt contains `Disallow: /` on its own.

## 4. Canonicals pointing at the wrong host

**Symptom:** Search Console shows "Duplicate, Google chose different canonical than user", or the preview host (`*.vercel.app`, `*.netlify.app`, `*.webflow.io`, `*.framer.app`, `staging.…`) starts appearing in results.

**Check in 30s:**
```
curl -s https://example.com/ | grep -io '<link[^>]*canonical[^>]*>'
```
The host must match your live domain exactly, including `https` and www or non-www.

**Prevent:** Build canonicals from one explicit production URL (Webflow's global canonical setting, Next.js `metadataBase`, a `SITE_URL` variable), never from "whatever host served this request". Fail the build if it's unset.

## 5. Money pages now return 404

**Symptom:** Traffic to one section falls to zero. Backlinks now point at an error page.

**Check in 30s:**
```
curl -so /dev/null -w '%{http_code}\n' https://example.com/old-slug
```
Do this for your top 10 landing pages from analytics.

**Prevent:** Whenever a slug, folder or CMS collection is renamed, add a 301 redirect in the same change. Keep a list of top URLs and check them after each release.

## 6. Redirect chains and loops

**Symptom:** Pages load slowly or not at all, the browser shows "too many redirects", or Search Console reports "Redirect error".

**Check in 30s:**
```
curl -sIL https://example.com/page | grep -iE '^(HTTP|location)'
```
You want one hop at most. Never a loop between `/page` and `/page/`.

**Prevent:** Decide trailing-slash, www and https rules once, in one layer (host *or* app *or* CDN, not all three). Retest after any domain or hosting change.

## 7. The sitemap is gone, empty or full of staging URLs

**Symptom:** New pages take longer to be discovered. Search Console says "Couldn't fetch" for the sitemap, or reports far fewer discovered URLs than before.

**Check in 30s:**
```
curl -s https://example.com/sitemap.xml | grep -c '<loc>'
curl -s https://example.com/sitemap.xml | grep -i 'staging\|vercel.app\|netlify.app\|webflow.io\|framer.app'
```
The first number should be roughly what it was last week. The second command should print nothing.

**Prevent:** Generate sitemap URLs from the same production base URL as your canonicals. Fail the build if the sitemap has zero entries.

## 8. Titles and meta descriptions wiped by a template change

**Symptom:** Search results show the site name alone, or the same snippet for every page. Click-through rate falls.

**Check in 30s:**
```
curl -s https://example.com/blog/some-post | grep -io '<title>[^<]*</title>'
```

**Prevent:** After renaming any CMS field, recheck the SEO bindings on every template that used it. A two-page spot check won't catch this; you need one page per template, or a crawl.

## 9. Structured data broken by an edit

**Symptom:** Rich results (stars, FAQs, breadcrumbs, prices) disappear, and Search Console's enhancement reports show new errors.

**Check in 30s:** Paste the URL into Google's Rich Results Test, or pull each `<script type="application/ld+json">` block out of the page and run it through `jq .`. One unescaped quote from a CMS field invalidates the whole block.

**Prevent:** Build JSON-LD with a JSON serialiser (`JSON.stringify` or your platform's equivalent), never by gluing strings together.

---

## If you find one

1. **Fix it on production first.** Roll back if that's faster.
2. In Search Console, use **URL Inspection** on your most important pages to confirm Google can now see the fixed version, then **Request indexing**.
3. If the sitemap changed, resubmit it.
4. Expect recovery to take time. Google has to recrawl each page, and less important pages are revisited less often.

## Make it a habit, not a hero moment

Running these nine checks after every release works, as long as someone remembers every time. What breaks most often is the page or template nobody thought to check.

That's the gap [IndexSiren](https://indexsiren.com/?utm_source=checklist&utm_campaign=deploy-mistakes) is built for. It crawls the whole site, keeps a baseline, and re-checks after each deploy or on a schedule, then sends one alert digest sorted by severity. If you'd like to see what it finds first, the [free instant check](https://indexsiren.com/check?utm_source=checklist&utm_campaign=deploy-mistakes) runs most of these tests on up to 25 pages of any site, with no signup. It reads the HTML your server sends (it doesn't run JavaScript), so it shows you what's on the page, not what Google has already indexed.

<!--
Sources checked 2026-11-27 (Google Search Central and platform docs):
- Robots meta tag / X-Robots-Tag, `none` = noindex,nofollow: https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag
- noindex must not be blocked by robots.txt; recrawl can take months; URL Inspection: https://developers.google.com/search/docs/crawling-indexing/block-indexing
- robots.txt 5xx handling (12h crawl pause, then cached copy up to 30 days), 4xx = no restrictions, 24h cache: https://developers.google.com/search/docs/crawling-indexing/robots/robots_txt
- Canonicals, absolute URLs, don't use robots.txt for canonicalisation: https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls
- 404/410 removed from index; 5xx slows crawling then drops persistent errors; 301 strong vs 302 weak; up to 10 hops: https://developers.google.com/search/docs/crawling-indexing/http-network-errors
- Sitemaps require absolute URLs: https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap
- Rich Results Test: https://search.google.com/test/rich-results
- No traffic figures or case studies are used in this piece.
-->
