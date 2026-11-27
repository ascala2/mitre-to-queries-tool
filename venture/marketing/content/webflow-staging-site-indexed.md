---
title: "Webflow staging site (webflow.io) showing in Google? How to fix it"
description: "Why your webflow.io staging subdomain appears in Google, how to stop it, how to remove URLs already indexed, and how to keep your custom domain safe."
slug: webflow-staging-site-indexed
date: 2026-11-27
keywords:
  - webflow staging site indexed
  - webflow.io showing in google
  - disable webflow subdomain indexing
  - webflow staging noindex
  - remove webflow.io from google
status: DRAFT (not published; see APPROVALS.md)
---

# Webflow staging site (webflow.io) showing in Google? How to fix it

You search for the client's brand, and the first result is `client-site.webflow.io` instead of `client.com`. Or Search Console reports duplicates you didn't expect. It's one of the most common questions on the Webflow forum, and the fix depends on whether Google has *already* indexed the staging URLs.

This guide covers why it happens, the setting that prevents it, how to remove URLs that are already in Google, and the one mistake that makes it worse.

## Why Google finds your webflow.io site

Every Webflow site has a staging subdomain on `webflow.io`, and it serves the same content as your custom domain. Google can discover it the moment anyone links to it: a client email that gets forwarded, a portfolio page, a Slack preview, a showcase site. Once a crawler finds it, nothing stops it being indexed unless you've told search engines to stay away.

Duplicate hosts don't earn a "penalty" as such, but they split signals. Google has to choose one URL as the canonical, and it doesn't always pick the one you want.

## Step 1: Check what's actually indexed

Search Google for:

```
site:your-site.webflow.io
```

If nothing comes back, you're preventing, not cleaning up. Skip to Step 2.

If results come back, note a few of the URLs. You'll need them in Step 3.

Then check what the staging site is telling crawlers right now:

```
curl -s https://your-site.webflow.io/robots.txt
curl -s https://your-site.webflow.io/ | grep -io '<meta[^>]*robots[^>]*>'
curl -s https://your-site.webflow.io/ | grep -io '<link[^>]*canonical[^>]*>'
```

## Step 2: Turn off indexing for the webflow.io subdomain

Webflow has a setting for exactly this. In **Site settings → SEO → Indexing**, switch off indexing for the Webflow subdomain, then **publish** (the setting doesn't take effect until you do). According to Webflow's help centre, this needs a Site plan or a paid Workspace; on a free site the option isn't available.

This setting applies only to the `webflow.io` subdomain. Your custom domain stays indexable. That's the point, and it's worth re-checking after you publish:

```
curl -s https://client.com/robots.txt
curl -s https://client.com/ | grep -io '<meta[^>]*robots[^>]*>'
```

The custom domain should show no `Disallow: /` and no `noindex`.

### Also set the global canonical

In **Site settings → SEO**, set the **Global canonical tag URL** to your production domain (for example `https://client.com`, with no trailing slash, and with `www` if your default domain uses it), then publish. Webflow then adds a self-referencing canonical to each page built from that base URL. So even if someone reaches a staging page, it declares the custom-domain version as the original.

Two things to watch:

- **Match the default domain exactly.** If the site's default domain is `www.client.com`, the canonical must be too. A mismatch sends Google a mixed signal on every page.
- **Don't double up.** If you also inject canonicals through custom code or Tag Manager, leave the global field empty. Two different canonical tags on one page are worse than one.

## Step 3: Remove URLs that are already indexed

This is where people get stuck. Several Webflow forum threads report that the subdomain setting blocks crawlers with a robots.txt rule. That matters because of how Google handles robots.txt:

> If a page is blocked by robots.txt, Googlebot never fetches it, so it never sees a `noindex` tag on it.

Google's documentation is explicit: for `noindex` to work, the page must *not* be blocked by robots.txt. A URL that's already indexed and then blocked can stay in results (usually with no description) because Google can't recrawl it to learn it should go.

So turning the setting on stops *new* staging URLs being crawled, but it may not clean up old ones on its own. To do that:

1. **Add the webflow.io subdomain as its own Search Console property.** The removal tool only works for properties you've verified. Webflow lets you add a Google Site Verification ID in site settings. Forum users report verifying the staging subdomain this way, but confirm the verification tag is present on the webflow.io page before you rely on it.
2. **Use the Removals tool** in that property to request removal of the staging URLs, or the whole subdomain by prefix.
3. **Know that it's temporary.** Google says a removal request lasts about six months. To make it permanent, the URL must also return 404/410, sit behind a password, or carry `noindex`.

In practice, the robots.txt block plus the canonical on the custom domain usually keep staging out once the temporary removal expires. Re-run `site:your-site.webflow.io` a few weeks later to confirm.

### Should you unblock robots.txt so Google can see the noindex?

It's a reasonable alternative if you have a lot of indexed staging URLs and no Search Console access to the subdomain. Some practitioners serve `noindex` without the robots.txt block until Google recrawls and drops the pages, then block again. On Webflow you can't edit the staging robots.txt separately from the setting, so the Removals tool is usually the simpler route.

## The mistake that makes it worse: noindex on the wrong domain

When staging appears in Google, the tempting fix is to paste this into site-wide custom code:

```html
<meta name="robots" content="noindex">
```

Webflow's custom code is published to **both** the staging subdomain and the custom domain. That snippet de-indexes the live site too. It's one of the nine deploy mistakes in [our checklist](/deploy-mistakes), and it's easy to miss because the live site looks exactly the same in the browser.

Some forum answers suggest a script that adds `noindex` only when the hostname contains `webflow.io`. Be careful with this. It runs in JavaScript, and Google notes that when it sees `noindex` it may skip rendering, and that changing robots meta tags with JavaScript "may not work as expected". Inserting a tag on staging is lower-risk than *removing* one on production, but you're still relying on rendering. The built-in setting is the safer default.

## Page-level noindex: the other Webflow trap

Individual pages have their own indexing toggle in **Page settings**, which adds `<meta name="robots" content="noindex">` to that page. It's useful for thank-you pages, style guides and drafts. It's also easy to leave switched on for a page that was "not ready yet" at launch, or to apply to a CMS template page and so de-index every item in the collection.

After launch, check one page from each template:

```
for u in / /blog /blog/any-post /services/any-service; do
  printf '%s  ' "$u"
  curl -s "https://client.com$u" | grep -io '<meta[^>]*robots[^>]*>' || echo "no robots meta (indexable)"
done
```

(Illustrative paths; swap in your own templates.)

## A launch checklist for Webflow sites

- [ ] Webflow subdomain indexing disabled, site published
- [ ] Global canonical tag URL set to the production domain (www matches the default domain)
- [ ] No `noindex` in site-wide custom code
- [ ] No page-level "noindex" left on pages or CMS templates that should rank
- [ ] `client.com/robots.txt` has no `Disallow: /`
- [ ] `client.com/sitemap.xml` lists custom-domain URLs only
- [ ] Search Console property for the custom domain verified and sitemap submitted
- [ ] `site:your-site.webflow.io` checked again two to four weeks after launch

## Catching it next time

The hard part isn't the fix. It's noticing. A page-level toggle flipped by a client, a custom code snippet pasted during a redesign, or a canonical field cleared during a domain change: none of it shows up in the Designer, and none of it goes through a pipeline you control.

That's why we built [IndexSiren](https://indexsiren.com/?utm_source=blog&utm_campaign=webflow-staging). It crawls the whole site on a schedule (or when you call its deploy webhook), compares every page against the last known-good baseline, and emails you when something like `noindex` or a canonical host change appears. If you want a quick look first, the [free instant check](https://indexsiren.com/check?utm_source=blog&utm_campaign=webflow-staging) tests up to 25 pages of any URL, staging or live, without signing up. It shows what the pages say to crawlers right now. It can't tell you what Google has already indexed; that's what `site:` and Search Console are for.

<!--
Sources checked 2026-11-27:
- Webflow: disable subdomain indexing (Site settings > SEO > Indexing; plan requirement): https://help.webflow.com/hc/en-us/articles/33961368603539  (page returned 403 to our fetcher; details taken from search-result excerpts of this page. RE-VERIFY setting labels and plan requirement in the live UI before publishing.)
- Webflow: global canonical tag: https://help.webflow.com/hc/en-us/articles/33961263684115 and https://webflow.com/feature/set-a-global-canonical-tag-to-improve-site-seo
- Webflow forum reports that the subdomain setting uses robots.txt (community, not official): https://discourse.webflow.com/t/how-to-remove-the-staging-site-in-seo-or-google-search/300486 ; https://discourse.webflow.com/t/webflow-staging-site-appears-in-google-search-results-not-my-connected-custom-domain/247071
- Google: noindex must not be blocked by robots.txt: https://developers.google.com/search/docs/crawling-indexing/block-indexing
- Google: robots meta tag rules ignored if crawling disallowed: https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag
- Google: Removals tool lasts ~6 months, requires owned property, permanent removal methods: https://support.google.com/webmasters/answer/9689846
- Google: noindex + JavaScript ("may skip rendering"; changing via JS "may not work as expected"): https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics
- Google: canonicalisation signals: https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls
- UNVERIFIED: whether Webflow's subdomain toggle also adds a meta noindex in addition to robots.txt (forum posts disagree); whether the Google Site Verification ID is emitted on the webflow.io host. Wording in the article is hedged accordingly.
-->
