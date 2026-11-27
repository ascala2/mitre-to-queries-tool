---
title: "Next.js shipped noindex to production? Find the source and fix it"
description: "Five ways a Next.js app ends up noindex in production (metadata, robots.ts, headers, middleware, env checks), how to trace each one, and a guard to stop it."
slug: nextjs-noindex-in-production
date: 2026-11-27
keywords:
  - next.js noindex production
  - nextjs robots meta noindex
  - next.js metadata robots index false
  - nextjs x-robots-tag
  - next.js site not indexed
status: DRAFT (not published; see APPROVALS.md)
---

# Next.js shipped noindex to production? Find the source and fix it

Search Console says "Excluded by 'noindex' tag" on pages that should rank, and nobody remembers adding one. On a Next.js app there are at least five places a `noindex` can come from, and two of them never appear in view-source.

This guide shows how to find out which one you have in about two minutes, how to fix it, and how to stop it reaching production again.

## Step 1: Meta tag or header?

Google honours `noindex` from either an HTML `<meta name="robots">` tag or an `X-Robots-Tag` HTTP response header. Check both against the **live production URL**:

```
# Header
curl -sI https://example.com/pricing | grep -i x-robots-tag

# Meta tag (search the whole document, not just <head>; see the note on streaming below)
curl -s https://example.com/pricing | grep -io '<meta[^>]*\(robots\|googlebot\)[^>]*>'
```

- **Header found:** go to causes 3 and 4.
- **Meta tag found:** go to causes 1 and 5.
- **robots.txt blocks the path:** that's cause 2. Strictly it isn't `noindex`, but it often turns up during the same incident.

Check a page from each route group (`/`, `/blog/[slug]`, `/docs/...`), because metadata is set per segment.

## Cause 1: `robots` in the Metadata API

In the App Router, `robots` in a `metadata` export or `generateMetadata` becomes a meta tag:

```ts
export const metadata: Metadata = {
  robots: { index: false, follow: false },
}
// <meta name="robots" content="noindex, nofollow" />
```

Two Next.js behaviours make this easy to ship by accident.

**Metadata merges shallowly.** The Next.js docs say metadata from parent and child segments is merged shallowly, and nested objects like `robots` are *replaced* by the last segment that defines them. So:

- `robots: { index: false }` in a **layout** applies to every page under it that doesn't set its own `robots`. One "temporary" noindex on `app/(marketing)/layout.tsx` covers the whole section.
- A page that sets `robots: { follow: true }` to "just tweak" one field replaces the whole object, so whatever the layout said about `index` no longer applies. Usually harmless, but surprising when you're debugging.

**Fix:** search the codebase:

```
grep -rn "index: false\|noindex" app/ src/ --include=*.ts --include=*.tsx
```

Remove the stray setting, or make it environment-aware (see "The guard" below).

On the Pages Router, look for a hand-written `<meta name="robots">` inside `next/head` in `_app`, `_document` or a shared `<Seo>` component, or for `noindex` props in an SEO library such as `next-seo`.

## Cause 2: `robots.ts` disallows everything

`app/robots.ts` (or a static `public/robots.txt`) generates robots.txt. A version written for staging looks like this:

```ts
export default function robots() {
  return { rules: { userAgent: '*', disallow: '/' } }
}
```

Shipped to production, this stops Google crawling the site. It also stops Google seeing any `noindex` you add later, because Google can't read the rules on a page it isn't allowed to fetch.

```
curl -s https://example.com/robots.txt
```

## Cause 3: `X-Robots-Tag` from `next.config.js`

A `headers()` entry added to protect previews often matches every path:

```js
async headers() {
  return [{ source: '/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex' }] }]
}
```

If there's no `has` condition scoping it to a preview hostname, it applies everywhere, including production.

```
grep -rn "X-Robots-Tag" next.config.* vercel.json netlify.toml public/_headers 2>/dev/null
```

## Cause 4: middleware (or the host) adds the header

Check `middleware.ts` (called `proxy.ts` in newer Next.js versions) for `response.headers.set('X-Robots-Tag', ...)`. Then rule out the platform:

- **Vercel** adds `X-Robots-Tag: noindex` to preview deployments, and to production deployments when they're opened through their unique deployment URL. It doesn't add it to your production domain. If you see the header on your *real* domain, it's coming from your code or config, not Vercel's default.
- **Netlify** adds the header to Deploy Previews by default. Your production domain shouldn't carry it.
- **A CDN or proxy** in front (Cloudflare rules, a WAF, a corporate proxy) can add headers too. Compare `curl -sI` against the origin URL and the public domain.

## Cause 5: an environment check that guesses wrong

This is the most common pattern, and it's subtle. Someone writes (illustrative example):

```ts
// ❌ looks safe, isn't
const isProd = process.env.NODE_ENV === 'production'
export const metadata = { robots: isProd ? { index: true } : { index: false } }
```

But `next build` runs with `NODE_ENV=production` for **every** deployment, previews included. This check doesn't keep previews out of Google. So someone "fixes" it with a platform variable:

```ts
// ❌ also risky
const isProd = process.env.VERCEL_ENV === 'production'
```

`VERCEL_ENV` is `production`, `preview` or `development` on Vercel. Off Vercel (a Docker image, Netlify, a VPS, a self-hosted CI build), it's **undefined**, so `isProd` is false and every page ships with `noindex`. The same thing happens if a custom variable like `NEXT_PUBLIC_SITE_ENV` is missing from the production environment, or is set for "Preview" but not "Production" in the dashboard.

The general rule: **when the variable is missing, the code must fail loudly, not quietly pick `noindex`.**

## The guard: environment-aware, fail-closed for previews, fail-loud for production

Decide indexability from one explicit variable, and refuse to build production without it. Illustrative example:

```ts
// lib/indexing.ts
const env = process.env.SITE_ENV // set explicitly: "production" | "preview" | "development"

if (!env) {
  throw new Error('SITE_ENV is not set. Refusing to guess indexability.')
}

export const allowIndexing = env === 'production'
```

```ts
// app/layout.tsx
import { allowIndexing } from '@/lib/indexing'

export const metadata: Metadata = {
  metadataBase: new URL(process.env.SITE_URL!), // canonical base, e.g. https://example.com
  robots: allowIndexing ? { index: true, follow: true } : { index: false, follow: false },
}
```

```ts
// app/robots.ts
import { allowIndexing } from '@/lib/indexing'

export default function robots() {
  return allowIndexing
    ? { rules: { userAgent: '*', allow: '/' }, sitemap: `${process.env.SITE_URL}/sitemap.xml` }
    : { rules: { userAgent: '*', disallow: '/' } }
}
```

Some notes on this pattern:

- On previews it sets both `noindex` and `Disallow: /`. Because of the robots.txt block, Google may never fetch the page to see the `noindex`. For previews that's acceptable, because the goal is "don't crawl". But if a preview URL is *already* indexed, temporarily drop the `Disallow` so Google can recrawl and see the `noindex`. Better still, put previews behind authentication (on Vercel, Deployment Protection), which works whatever crawlers decide.
- Set `metadataBase` from the same explicit production URL, so canonicals and Open Graph URLs never fall back to a preview host. Next.js raises a build error if a relative URL field has no `metadataBase`, which helps.
- Add a test that runs on the built output (below). The `throw` stops a missing variable; it doesn't stop someone setting the wrong value.

## A note on streaming metadata

Since Next.js 15.2, `generateMetadata` can stream. If metadata resolves after the initial HTML has been sent, Next.js appends the tags to `<body>` for bots that execute JavaScript (Next.js says Googlebot interprets these correctly), and waits so they land in `<head>` for HTML-limited bots that don't. So when you `curl` a page and see no robots tag in `<head>`, search the whole document before concluding there isn't one. That's why the grep in Step 1 doesn't stop at `</head>`.

## After the fix

1. Deploy, then re-run the Step 1 commands against production.
2. In Search Console, run **URL Inspection → Test live URL** on key pages to confirm Google sees no `noindex`, then **Request indexing**.
3. Resubmit your sitemap.
4. Expect recovery to take a while. Google has to recrawl each page, and its docs note that less important pages can take a long time to be revisited.

## Stop it reaching production again

Add a post-deploy check that fails if production serves `noindex`, a `Disallow: /`, or a canonical on the wrong host. There's a ready-made GitHub Actions version in our guide to [SEO regression tests in CI](/blog/seo-regression-tests-ci).

CI catches what goes through CI. It won't catch a CMS editor, a header rule changed in the hosting dashboard, or a template you didn't write a test for. [IndexSiren](https://indexsiren.com/?utm_source=blog&utm_campaign=nextjs-noindex) covers that by crawling the whole site after each deploy (via a webhook) or on a schedule, and alerting on what changed since the last good crawl. To see what your production site serves right now, run the [free instant check](https://indexsiren.com/check?utm_source=blog&utm_campaign=nextjs-noindex). It reads meta robots, `X-Robots-Tag`, canonicals, robots.txt and the sitemap on up to 25 pages, with no signup. Our crawler reads server HTML and doesn't execute JavaScript, so robots tags added purely on the client won't show up; for a server-rendered or static Next.js app that's rarely an issue.

<!--
Sources checked 2026-11-27:
- Next.js generateMetadata: robots field output, metadataBase (build error for relative URL without it), shallow merge / nested robots replaced, streaming metadata (v15.2, appended to <body> for JS bots, <head> for HTML-limited bots): https://nextjs.org/docs/app/api-reference/functions/generate-metadata
- Next.js robots.ts file convention: https://nextjs.org/docs/app/api-reference/file-conventions/metadata/robots
- Vercel system env vars (VERCEL_ENV values; VERCEL_URL without protocol): https://vercel.com/docs/environment-variables/system-environment-variables
- Vercel preview X-Robots-Tag behaviour (previews + unique deployment URLs; not custom domains on branches): https://vercel.com/kb/guide/are-vercel-preview-deployment-indexed-by-search-engines
- Netlify Deploy Preview noindex header (staff answers, forum): https://answers.netlify.com/t/override-x-robots-tag-noindex-header-in-deploy-preview/38980
- Google robots meta tag + X-Robots-Tag: https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag
- Google: noindex not seen if robots.txt blocks; recrawl can take months: https://developers.google.com/search/docs/crawling-indexing/block-indexing
- Google JS SEO basics (noindex + JS): https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics
- NODE_ENV=production during `next build`: standard Next.js behaviour (well known; not re-fetched from a specific doc page — re-verify wording).
- middleware.ts -> proxy.ts rename: referenced by current Next.js docs ("Proxy" file convention); confirm version naming before publishing.
-->
