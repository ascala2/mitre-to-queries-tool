---
title: "How to set up SEO regression tests in CI (with a GitHub Actions example)"
description: "Fail the build when a deploy ships noindex, a robots.txt block, a bad canonical or an empty sitemap. A copy-paste script and GitHub Actions workflow."
slug: seo-regression-tests-ci
date: 2026-11-27
keywords:
  - seo regression testing
  - seo tests in ci
  - seo checks github actions
  - automated seo testing ci/cd
  - post-deploy seo check
status: DRAFT (not published; see APPROVALS.md)
---

# How to set up SEO regression tests in CI (with a GitHub Actions example)

Unit tests catch broken functions, and visual tests catch broken layouts. Neither catches the release that adds `noindex` to every page, because the site looks and works exactly the same.

An SEO regression test is a short set of assertions about what the deployed site tells crawlers: response codes, robots directives, canonicals, robots.txt and the sitemap. It runs after each deploy and fails loudly if any of them change in a way that would hurt indexing.

This guide gives you a dependency-free shell script that does it, a GitHub Actions workflow that runs it after Vercel deploys, and notes on adapting it for Netlify or any other host.

## What to test, and why each check is there

Test the **deployed URL**, not the build output. Many of these problems (headers, redirects, robots.txt served by the platform) only exist once the site is running on real infrastructure.

| Check | Production should… | Why it matters |
|---|---|---|
| Status code of key URLs | return `200` | Google drops URLs that keep returning 404/410, and persistent 5xx errors are eventually dropped too |
| Meta robots | not contain `noindex` or `none` | `noindex` removes the page from results |
| `X-Robots-Tag` header | not contain `noindex` or `none` | Same effect, and invisible in view-source |
| Canonical | be absolute, on the production host | A canonical on a preview host splits or redirects signals |
| robots.txt | return 200/404, with no `Disallow: /` for `*` | A full disallow stops crawling; a 5xx makes Google pause crawling |
| Sitemap | exist, have entries, contain no preview hosts | It's how new pages get discovered |
| Redirects | take at most one hop and never loop | Chains waste crawl and break if a hop changes |

And for **previews**, invert the robots checks: a preview *should* carry `noindex` (or be behind auth). Testing that catches the opposite mistake, a staging domain that's quietly indexable.

## The script

Save as `scripts/seo-check.sh` and make it executable. It needs only `bash`, `curl` and `grep`. It's an illustrative starting point, so adjust the URL list and rules to your site.

```bash
#!/usr/bin/env bash
# Usage: seo-check.sh <base-url> <expected-canonical-host> <mode: production|preview>
set -uo pipefail

BASE="${1%/}"; HOST="$2"; MODE="${3:-production}"
[[ "$BASE" =~ ^https?:// ]] || BASE="https://$BASE"
# One representative URL per template. Edit me.
PATHS=("/" "/pricing" "/blog" "/blog/example-post")
# Optional: Vercel Deployment Protection bypass for previews
AUTH=(); [[ -n "${BYPASS_SECRET:-}" ]] && AUTH=(-H "x-vercel-protection-bypass: $BYPASS_SECRET")

fail=0
err() { echo "FAIL: $*"; fail=1; }

for p in "${PATHS[@]}"; do
  url="$BASE$p"
  headers=$(curl -s -D - -o /tmp/seo_body "${AUTH[@]}" "$url")
  code=$(printf '%s' "$headers" | head -1 | awk '{print $2}')
  body=$(cat /tmp/seo_body)

  robots_meta=$(grep -io '<meta[^>]*name="\(robots\|googlebot\)"[^>]*>' <<<"$body")
  robots_hdr=$(grep -i '^x-robots-tag:' <<<"$headers")
  noindex=$(grep -iE 'noindex|[^a-z]none' <<<"$robots_meta$robots_hdr")

  if [[ "$MODE" == "production" ]]; then
    [[ "$code" == "200" ]] || err "$url returned $code"
    [[ -z "$noindex" ]]   || err "$url is noindex: $robots_meta $robots_hdr"
    canon=$(grep -io '<link[^>]*rel="canonical"[^>]*>' <<<"$body" | grep -io 'href="[^"]*"' | head -1 | cut -d'"' -f2)
    [[ -n "$canon" ]] || err "$url has no canonical"
    [[ -z "$canon" || "$canon" =~ ^https://$HOST(/|$) ]] || err "$url canonical is $canon (expected host $HOST)"
  else
    [[ -n "$noindex" || "$code" == "401" || "$code" == "403" ]] || err "$url (preview) is indexable and public"
  fi
done

if [[ "$MODE" == "production" ]]; then
  rcode=$(curl -s -o /tmp/seo_robots -w '%{http_code}' "$BASE/robots.txt")
  [[ "$rcode" == "200" || "$rcode" == "404" ]] || err "robots.txt returned $rcode"
  tr -d '\r' </tmp/seo_robots | awk '{l=tolower($0)} l ~ /^user-agent:[ \t]*\*/{s=1;next} l ~ /^user-agent:/{s=0} s && l ~ /^disallow:[ \t]*\/[ \t]*$/{f=1} END{exit !f}' \
    && err "robots.txt has 'Disallow: /' for all user agents"

  sm=$(curl -s "$BASE/sitemap.xml")
  n=$(grep -o '<loc>' <<<"$sm" | wc -l)
  (( n > 0 )) || err "sitemap.xml has no <loc> entries"
  grep -qiE 'vercel\.app|netlify\.app|webflow\.io|framer\.app|localhost|staging\.' <<<"$sm" \
    && err "sitemap.xml contains a preview/staging host"

  hops=$(curl -sIL -o /dev/null -w '%{num_redirects}' "${BASE/https:\/\//http://}/")
  (( hops <= 2 )) || err "http:// homepage takes $hops redirects"
fi

(( fail == 0 )) && echo "OK: SEO checks passed for $BASE ($MODE)"
exit $fail
```

A few deliberate choices:

- **One URL per template**, not one URL. Many regressions live in a single layout or CMS template.
- **The canonical must match the production host exactly.** Pass `example.com` or `www.example.com`, whichever is canonical for you.
- **Previews pass if they're `noindex` or return 401/403.** Authentication is the stronger protection, so the script accepts either.
- **Redirect allowance of two from `http://`** covers `http → https` plus a www normalisation. Tighten it if your setup does it in one hop.

The grep-based HTML parsing is intentionally simple. It assumes attributes in double quotes and `name` before `content`. If your markup differs, swap in a small Node or Python script with a real HTML parser. The logic stays the same.

## Running it after a Vercel deploy (GitHub Actions)

Vercel can send a `repository_dispatch` event to GitHub when a deployment succeeds. Its knowledge base uses the event type `vercel.deployment.success`, with the deployment URL in `client_payload.url` and the environment in `client_payload.environment`. Check Vercel's payload schema for the exact values in your project.

Illustrative `.github/workflows/seo-check.yml`:

```yaml
name: SEO regression check
on:
  repository_dispatch:
    types: [vercel.deployment.success]

jobs:
  seo:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          ref: ${{ github.event.client_payload.git.sha }}

      - name: Production checks
        if: github.event.client_payload.environment == 'production'
        run: ./scripts/seo-check.sh "https://example.com" "example.com" production

      - name: Preview checks
        if: github.event.client_payload.environment != 'production'
        env:
          BYPASS_SECRET: ${{ secrets.VERCEL_AUTOMATION_BYPASS_SECRET }}
        run: ./scripts/seo-check.sh "${{ github.event.client_payload.url }}" "example.com" preview
```

Notes:

- **Production runs against the real domain**, not the deployment URL. Vercel adds `X-Robots-Tag: noindex` to unique deployment URLs by design, so testing those for "no noindex" would always fail.
- **If previews use Deployment Protection**, generate a "Protection Bypass for Automation" secret in Vercel, store it as a GitHub secret, and the script sends it as the `x-vercel-protection-bypass` header.
- **A failed check can't undo a production deploy on its own.** For production, connect the failure to something that pages a human (a Slack notification, a required status, or an automatic rollback if your setup supports one). For previews, make the check a required status on the pull request so the problem never merges.

## Other hosts

- **Netlify:** run the same script from a GitHub Action after Netlify reports a deploy, or from a Netlify deploy-succeeded outgoing webhook that triggers your CI. Remember that Netlify adds `X-Robots-Tag: noindex` to Deploy Previews by default, so run previews in `preview` mode.
- **Any host:** add a final pipeline step after the deploy step: `./scripts/seo-check.sh "$PROD_URL" "example.com" production`. If you deploy with a CLI, it usually prints the URL you need.
- **Before deploy:** for statically exported sites, you can run a similar check against a local server (`npx serve out`). It's a useful early warning, but not a substitute for checking the deployed site, which is where hosting headers and redirects live.

## What CI tests can't catch

Be honest with yourself about the limits:

1. **They only run when CI runs.** A Webflow or Framer publish, a WordPress plugin update, a CMS editor toggling a page setting, or a header rule changed in a hosting dashboard never triggers your pipeline.
2. **They only test the URLs you listed.** The template you forgot, or the 400 programmatic pages under `/integrations/`, aren't covered unless you crawl.
3. **They test rules, not changes.** "Canonical is on the right host" passes even if every canonical now points at the homepage. Catching *changes* needs a stored baseline to compare against.
4. **They don't know what Google did.** For that, use Search Console's Page indexing report and URL Inspection. Those are confirmation tools, though, and reports lag behind recrawls.

## From tests to monitoring

A sensible setup for most teams is the script above as a fast gate in CI, plus a crawl-and-diff monitor that covers the whole site and anything that changes outside the pipeline.

The second half is what [IndexSiren](https://indexsiren.com/?utm_source=blog&utm_campaign=seo-ci) does. Point a Vercel, Netlify or GitHub Actions webhook (or a plain `curl`) at it after each deploy. It crawls the site, compares every page against the last good baseline, and sends one digest ranked by severity: "/pricing is now noindex" is critical, "meta description edited" is informational. To see what a crawl would flag on your site today, run the [free instant check](https://indexsiren.com/check?utm_source=blog&utm_campaign=seo-ci). It checks up to 25 pages without a signup, reading server-rendered HTML (no JavaScript execution).

<!--
Sources checked 2026-11-27:
- Google robots meta / X-Robots-Tag; `none` = noindex,nofollow: https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag
- Google robots.txt status handling (4xx = no restrictions; 5xx = 12h pause then cache up to 30 days): https://developers.google.com/search/docs/crawling-indexing/robots/robots_txt
- Google HTTP status codes (404/410 removed; persistent 5xx eventually dropped; 301 vs 302; up to 10 hops): https://developers.google.com/search/docs/crawling-indexing/http-network-errors
- Google canonical guidance (absolute URLs): https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls
- Google sitemaps (absolute URLs): https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap
- Vercel KB: E2E tests after deployment (repository_dispatch, vercel.deployment.success, client_payload.url / .environment / .git.sha): https://vercel.com/kb/guide/how-can-i-run-end-to-end-tests-after-my-vercel-preview-deployment
- Vercel Protection Bypass for Automation (x-vercel-protection-bypass header; VERCEL_AUTOMATION_BYPASS_SECRET): https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation
- Vercel preview/unique-URL noindex: https://vercel.com/kb/guide/are-vercel-preview-deployment-indexed-by-search-engines
- Netlify Deploy Preview noindex header (staff forum answer): https://answers.netlify.com/t/override-x-robots-tag-noindex-header-in-deploy-preview/38980
- UNVERIFIED: exact string values of client_payload.environment (assumed 'production'); whether client_payload.url includes the scheme (script normalises either way). Script was smoke-tested by the content agent only against a local static server (see report); engineering should run it against a real deployment before publishing.
-->
