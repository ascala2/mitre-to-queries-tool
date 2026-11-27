---
title: "Framer site not indexed by Google? A 10-point checklist"
description: "Framer site missing from Google? Work through 10 checks: page search toggles, staging domains, canonicals, passwords, sitemap and Search Console."
slug: framer-site-not-indexed
date: 2026-11-27
keywords:
  - framer site not indexed
  - framer site not showing on google
  - framer noindex
  - framer staging domain indexed
  - framer search console
status: DRAFT (not published; see APPROVALS.md)
---

# Framer site not indexed by Google? A 10-point checklist

You've launched a Framer site, connected the domain, and a week later Google still shows nothing. Or it shows the `framer.app` address instead of the real one. Or one important page is missing while the rest are fine.

Most of these cases come down to a small number of causes. Work through the list in order: the first checks are the quickest and catch the most common problems.

You'll need a terminal for the `curl` commands (any Mac or Linux machine has one; on Windows, use WSL or Git Bash) and access to Google Search Console.

## First, be sure it's really "not indexed"

A brand-new site usually isn't missing. It just hasn't been crawled yet. Google discovers new sites through links and sitemaps, and that can take days to weeks. So before changing anything, find out what Google actually thinks:

1. In Search Console, open **URL Inspection** and paste your homepage URL.
2. If it says "URL is not on Google", look at the reason it gives. That reason tells you which of the checks below to start with.
3. Open **Indexing → Pages** and read the "Why pages aren't indexed" table.

Framer's own troubleshooting article recommends the same starting point. If there's no Search Console property yet, set one up first. Framer supports verification with an HTML meta tag in site settings; republish after adding it.

## The checklist

### 1. The page's search engine toggle is off

Each Framer page has a setting in **Page Settings** that controls whether it appears in search engines ("Show this page in search engines" in Framer's help docs). When it's off, Framer adds a `noindex` meta tag to the page. Changes only take effect after you **republish**.

```
curl -s https://example.com/ | grep -io '<meta[^>]*robots[^>]*>'
```

If you see `noindex` on a page that should rank, switch the toggle on, republish, then **Request indexing** in URL Inspection.

Watch for pages duplicated from a hidden draft or a "coming soon" page: the toggle can come along with the copy.

### 2. A CMS template page is set to noindex

If every blog post or case study is missing while static pages are fine, check the **CMS collection page** (the template), not the individual items. A setting on the template applies to everything built from it.

### 3. The page is password-protected

If URL Inspection says "Blocked due to unauthorized request (401)", the page or site is behind a password. Google can't index what it can't fetch. Remove the protection for pages that should be public, republish, and request indexing. Framer notes Google may crawl previously protected pages less often, so resubmitting the URLs helps.

### 4. The canonical points somewhere else

```
curl -s https://example.com/some-page | grep -io '<link[^>]*canonical[^>]*>'
```

The canonical should be the page's own URL on your custom domain. If it points at a `framer.app` or `framer.website` address, an old domain, or the homepage, Google may index that other URL instead, or treat this page as a duplicate. Search Console reports this as "Duplicate, Google chose different canonical than user" or "Alternate page with proper canonical tag".

Framer lets you set a custom canonical URL (see its help article on canonicals). If you've set one, check it doesn't contain a typo, a missing `www`, or a leftover staging address.

### 5. Google indexed the framer.app address instead

Your site's base Framer domain (`*.framer.app`, or `*.framer.website` on older projects) serves the same content as your custom domain. If Google found the base domain first, often before the custom domain was connected, it may show that address in results.

Check:

```
site:your-project.framer.app
```

If staging URLs are indexed:

- Make sure the custom domain is connected and set as the primary domain, so canonicals point there.
- Look in your project's site settings for staging protection or indexing options for the Framer domain. Options have changed over time, so check the current Framer help centre rather than an old tutorial.
- To remove URLs that are already indexed, verify the Framer subdomain as its own Search Console property and use the **Removals** tool. Google says a removal lasts about six months, so the underlying signal (canonical, protection or `noindex`) has to be in place by then.

Note that Framer's staging feature is only available once a custom domain is connected. By default, both domains point at the latest published version.

### 6. robots.txt is blocking crawlers

```
curl -s -w '\nHTTP %{http_code}\n' https://example.com/robots.txt
```

Look for `Disallow: /` under `User-agent: *`. Also make sure the file returns 200 (or 404, which Google treats as "no restrictions"). A **5xx** response is a problem in itself: Google stops crawling for a while when it can't fetch robots.txt.

If you've customised robots.txt to hide a page, remember that a robots.txt block stops crawling, not indexing. Framer's own article on hiding pages makes the same point: use the page's search engine toggle (a `noindex`) instead. If you do both, Google can't fetch the page to see the `noindex`, and it may stay in results.

### 7. The sitemap is missing, stale or not submitted

Framer generates a sitemap for published sites automatically:

```
curl -s https://example.com/sitemap.xml | grep -c '<loc>'
curl -s https://example.com/sitemap.xml | grep -o '<loc>[^<]*' | head
```

Confirm that the count is roughly the number of pages you expect, and that the URLs use your custom domain. Then submit the sitemap in Search Console under **Indexing → Sitemaps**. A sitemap is a discovery aid, not a guarantee, but it removes one excuse.

### 8. The page isn't linked from anywhere

Pages that exist only in the sitemap, with no internal links, are often discovered slowly and judged less important. Framer's troubleshooting guide calls this out too. Link important pages from the navigation, footer or a relevant page.

### 9. The page returns the wrong status code

```
curl -sIL https://example.com/some-page | grep -iE '^(HTTP|location)'
```

You want a single `200` (or one redirect, then `200`). A `404` on a page that should exist usually means a slug changed. A chain of redirects, or a redirect to the homepage, can lead Google to drop the original URL. If you renamed a slug, add a redirect from the old path in Framer's redirect settings.

### 10. It's a quality or duplication decision, not a technical block

"Crawled – currently not indexed" and "Discovered – currently not indexed" mean Google can reach the page but has chosen not to index it yet. Framer's guide suggests checking for near-duplicate pages and making them more distinct, or setting the preferred page as canonical. Thin placeholder pages, template demo content and near-identical location pages often land here. No setting fixes this one; better, more distinct content does.

Also look in **Security & Manual Actions → Manual actions**. It's rare, but if there's a manual action, nothing else on this list will help until it's resolved.

## After you fix something

1. Republish the Framer site. Many of these settings don't take effect until you do.
2. Re-run the relevant `curl` check against the **live** URL, not the editor preview.
3. Use **URL Inspection → Test live URL** to confirm Google sees the fix, then **Request indexing** for your key pages.
4. Give it time. Google recrawls on its own schedule, and less important pages are revisited less often.

## Why it breaks again later

Framer sites change without a deploy pipeline. An editor duplicates a page, toggles a setting, connects a new domain or adds a redirect, hits publish, and nothing tests the result. The checklist above works for the launch, but nobody runs it every time someone presses Publish.

That's the job we built [IndexSiren](https://indexsiren.com/?utm_source=blog&utm_campaign=framer-not-indexed) for. It crawls the whole site on a schedule, compares each page with the last good version, and alerts you when something like a `noindex`, a robots.txt block or a canonical host change appears. You can try the [free instant check](https://indexsiren.com/check?utm_source=blog&utm_campaign=framer-not-indexed) on any Framer site without signing up. It covers up to 25 pages and runs most of the technical checks above (1, 2, 4, 6, 7 and 9). It reads the HTML your site serves, so it can't see Search Console data or Google's quality decisions (#10). For those, Search Console is still the source of truth.

<!--
Sources checked 2026-11-27:
- Framer: Troubleshooting Google indexing (Pages report, "Show this page in search engines", 401 password protection, canonical duplicates, manual actions, internal links, URL Inspection): https://www.framer.com/help/articles/troubleshooting-google-indexing/
- Framer: Prevent pages from being indexed (noindex via page toggle, robots.txt doesn't guarantee removal, republish): https://www.framer.com/help/articles/how-do-i-prevent-specific-pages-from-getting-indexed-by-search-engines/
- Framer: Staging and versions (staging requires custom domain; both domains point to latest by default): https://www.framer.com/help/articles/staging-and-versions/
- Framer: custom canonical URL: https://www.framer.com/ja/help/articles/setting-up-a-custom-canonical-url-in-framer/
- Framer: Search Console connection (meta tag verification): https://framer.com/help/articles/how-to-connect-google-search-console-to-your-framer-site
- Google: robots.txt status handling (4xx = no restrictions; 5xx pauses crawling): https://developers.google.com/search/docs/crawling-indexing/robots/robots_txt
- Google: noindex must not be blocked by robots.txt: https://developers.google.com/search/docs/crawling-indexing/block-indexing
- Google: Removals ~6 months, owned property: https://support.google.com/webmasters/answer/9689846
- Google: canonical signals: https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls
- Google: Page indexing report reasons: https://support.google.com/webmasters/answer/7440203
- UNVERIFIED: exact current label of Framer's staging-protection option (third-party blogs call it "Protected Staging"; not found in official docs) — deliberately not named in the article. Framer's automatic sitemap: stated in Framer help/search excerpts; re-check before publishing. Framer redirect settings location not verified in UI.
- Claim in CTA about which checks the instant check covers must be re-verified against the shipped /check feature list before publishing.
-->
