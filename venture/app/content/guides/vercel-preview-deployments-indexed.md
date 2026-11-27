---
title: "Vercel preview deployments showing up in Google? Why, and how to stop it"
description: "Vercel adds noindex to previews, with exceptions. Learn why vercel.app and branch domains still get indexed, and how to fix and prevent it."
slug: vercel-preview-deployments-indexed
date: 2026-11-27
keywords:
  - vercel preview deployment indexed
  - vercel.app indexed by google
  - vercel x-robots-tag noindex
  - vercel staging domain indexed
  - remove vercel.app from google
status: DRAFT (not published; see APPROVALS.md)
---

# Vercel preview deployments showing up in Google? Why, and how to stop it

Vercel keeps preview deployments out of search engines by default. So when a `*.vercel.app` URL or `staging.example.com` turns up in Google, the cause is almost always one of the exceptions to that default, or a URL that isn't a preview at all.

This guide explains what Vercel does automatically, the four situations where it doesn't protect you, and how to clean up and prevent each one.

## What Vercel does by default

According to Vercel's knowledge base, Vercel adds an `X-Robots-Tag: noindex` response header to:

- **preview deployments**, and
- **production deployments opened through their unique deployment URL** (the long hashed `project-abc123-team.vercel.app` address).

Google honours `X-Robots-Tag` the same way as a robots meta tag, so those URLs stay out of the index even if someone links to them. You can confirm it on any preview:

```
curl -sI https://your-preview-url.vercel.app | grep -i x-robots-tag
# x-robots-tag: noindex
```

The header is a request to crawlers, not access control. Anyone with the link can still open the page. Vercel recommends Deployment Protection if previews shouldn't be public.

## The four exceptions

### 1. A custom domain assigned to a preview branch

This is the big one. Vercel's docs say it **doesn't** add the header when a preview is served from a custom domain assigned to a Git branch: `staging.example.com` pointing at `develop`, `beta.example.com` pointing at `next`, and so on. To Vercel, that's your domain and your decision.

Check it:

```
curl -sI https://staging.example.com | grep -i x-robots-tag
```

No output means it's indexable.

**Fix:** add the header yourself, scoped to that hostname, using `vercel.json` or your framework's header config. Illustrative `vercel.json`:

```json
{
  "headers": [
    {
      "source": "/(.*)",
      "has": [{ "type": "host", "value": "staging.example.com" }],
      "headers": [{ "key": "X-Robots-Tag", "value": "noindex" }]
    }
  ]
}
```

The `has` condition matters. Without it, the rule applies to every host, production included, and you've just de-indexed the live site. That's mistake #2 in our [deploy-mistakes checklist](/deploy-mistakes).

Better still, protect the branch domain with authentication, so crawlers can't fetch it at all.

### 2. Your production `project.vercel.app` domain

Every project also has a production `vercel.app` alias that serves the same content as your custom domain. It isn't a "unique deployment URL", so it isn't covered by the default header. If it's linked from anywhere, Google can find it and treat it as a duplicate.

Vercel's guide on avoiding duplicate content between `vercel.app` and custom domains suggests, in order of preference:

1. A **permanent redirect** from the `vercel.app` hostname to your custom domain, scoped to that hostname and keeping the path and query string.
2. A self-referencing **absolute canonical** on every page pointing at the custom-domain version (not every page at the homepage).
3. A **host-scoped `X-Robots-Tag: noindex`** if you want to keep the host reachable but out of search. Vercel notes that Google doesn't recommend `noindex` as a way of choosing a canonical.

Illustrative redirect, scoped to one host:

```json
{
  "redirects": [
    {
      "source": "/:path*",
      "has": [{ "type": "host", "value": "your-project.vercel.app" }],
      "destination": "https://example.com/:path*",
      "permanent": true
    }
  ]
}
```

Keep preview hostnames out of production-only redirect rules, or your previews will start redirecting to production.

### 3. Canonicals that point at the preview host

Sometimes Google isn't indexing the preview by finding it. Your **production pages are telling it to**. If canonicals are built from `VERCEL_URL` (the deployment's generated `*.vercel.app` domain, without `https://`), or from a `SITE_URL` that's missing in the Production environment, production pages can declare a `vercel.app` URL as their canonical.

```
curl -s https://example.com/ | grep -io '<link[^>]*canonical[^>]*>'
```

**Fix:** build canonicals from a stable production URL. Vercel provides `VERCEL_PROJECT_PRODUCTION_URL`, which it describes as always set (even in previews) to the project's shortest production custom domain, or the `vercel.app` domain if there's no custom domain. Or set your own `SITE_URL` explicitly for Production and fail the build if it's missing. In Next.js, use it as `metadataBase`.

Also check your **sitemap**, which is often built from the same variable:

```
curl -s https://example.com/sitemap.xml | grep -c 'vercel.app'
```

This should print `0`.

### 4. Previews served through another layer

If a preview is reverse-proxied through another domain, embedded via a rewrite, or cached by a CDN that strips or rewrites headers, the `X-Robots-Tag` may not reach the crawler. Always test the URL people actually use, not the underlying deployment.

## Removing preview URLs that are already indexed

1. **Find them.** Search `site:vercel.app "Your Brand"`, or `site:staging.example.com`. Search Console for your main domain won't show them, because they're on another host.
2. **Make sure each URL now returns `noindex`, a redirect, a 401, or a 404/410.** Don't block them in robots.txt yet. Google has to recrawl a URL to see a `noindex` or a redirect, and a robots.txt block prevents that.
3. **For fast removal, use the Search Console Removals tool.** It only works on properties you own, so verify the host first. For a custom staging domain that's straightforward. For a `vercel.app` subdomain you'll need a verification method that works there, such as an HTML file or meta tag served on that host. A removal lasts about six months, so step 2 has to be in place before it expires.
4. **Or let recrawling do it.** With `noindex` or a redirect in place, the URLs drop out as Google revisits them. That can take weeks, or longer for pages Google considers unimportant.

## A note on "old production" deployments

Vercel's knowledge base also covers what happens to previous production deployments when you promote a new one. Their unique URLs keep the default `noindex`, and your production domains move to the new deployment. If Search Console reports `X-Robots-Tag: noindex` on your real domain and `curl` doesn't reproduce it, check two things before panicking. When did Google last crawl the page (shown in URL Inspection)? Is a CDN, proxy or old cached response in the path? Then use **Test live URL** to see what Google gets now.

## Prevention checklist

- [ ] Every custom domain assigned to a non-production branch has a host-scoped `noindex` header or Deployment Protection
- [ ] Production `vercel.app` alias redirects (301/308) to the custom domain
- [ ] Canonicals and sitemap built from an explicit production URL, never `VERCEL_URL`
- [ ] Any `X-Robots-Tag` rule in `vercel.json` / `next.config.js` has a `has: host` condition
- [ ] A post-deploy check confirms production has **no** `noindex` and previews **do** (see [SEO regression tests in CI](/blog/seo-regression-tests-ci))

## Checking it automatically

The risky moment is any change to domains, headers or env vars, because that's when a rule meant for staging lands on production, or the other way round. [IndexSiren](https://indexsiren.com/?utm_source=blog&utm_campaign=vercel-previews) can be triggered from a Vercel deploy webhook. It crawls the site, compares it with the last good baseline, and sends one alert if production suddenly serves `noindex` or a canonical on a `vercel.app` host. To check right now, the [free instant check](https://indexsiren.com/check?utm_source=blog&utm_campaign=vercel-previews) reads the headers, meta robots, canonicals and sitemap of up to 25 pages on any URL, with no signup. Run it once on production and once on your staging domain, and compare.

<!--
Sources checked 2026-11-27:
- Vercel KB: previews + unique deployment URLs get X-Robots-Tag: noindex; custom domains assigned to Git branches do not; Deployment Protection: https://vercel.com/kb/guide/are-vercel-preview-deployment-indexed-by-search-engines
- Vercel guide: duplicate content with vercel.app URLs (redirect preferred, absolute canonical, host-scoped noindex; Google doesn't recommend noindex for canonical selection): https://vercel.com/guides/avoiding-duplicate-content-with-vercel-app-urls
- Vercel system env vars (VERCEL_URL no protocol; VERCEL_PROJECT_PRODUCTION_URL always set incl. previews): https://vercel.com/docs/environment-variables/system-environment-variables
- Vercel headers / `has` conditions: https://vercel.com/docs/headers/response-headers
- Google: X-Robots-Tag equivalent to robots meta: https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag
- Google: noindex must be crawlable (not robots.txt-blocked): https://developers.google.com/search/docs/crawling-indexing/block-indexing
- Google: Removals ~6 months, owned property only: https://support.google.com/webmasters/answer/9689846
- Google: 301/308 strong, 302/307 weak signals: https://developers.google.com/search/docs/crawling-indexing/http-network-errors
- Community report of GSC showing X-Robots-Tag noindex not reproducible with curl (unresolved; not cited as fact): https://community.vercel.com/t/google-search-console-reports-x-robots-tag-noindex-but-the-live-deployment-serves-no-such-header/46710
- UNVERIFIED: that the production `project.vercel.app` alias lacks the default header — inferred from the KB (header applies to previews and *unique deployment URLs*). Wording says "isn't covered by the default header"; test with curl before publishing. The "old production deployments" behaviour was summarised by a search engine from the KB .md version but not confirmed on the fetched HTML page — section is hedged.
-->
