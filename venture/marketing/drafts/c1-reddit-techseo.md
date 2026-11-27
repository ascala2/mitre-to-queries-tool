# (c1) r/TechSEO post — draft

**Status:** DRAFT, not posted. The founder posts it from their own Reddit account.

**Rules — verify before posting.** I couldn't reach Reddit from the sandbox, so the rules below are not verified. Read the sidebar and the pinned posts on the day.
- General Reddit norms: disclose your affiliation, keep self-promotion to a small share of your activity, and don't vote-manipulate.
- r/TechSEO is a technical discussion sub. Posts that are pure promotion tend to get removed.
- Comparable subs are strict: r/bigseo calls itself "zero tolerance" on self-promo.

**How this draft handles that:**
- The post is useful on its own: a taxonomy plus how to test each case with curl.
- It mentions the tool once, at the end, with clear disclosure, and the post still works if that line is deleted.
- If the sidebar says "no self-promotion" or "no links to own products", **delete the final paragraph** and post the rest. Mention the tool only if someone asks in the comments.
- Use flair if the sub requires it (probably something like "Tools" or "Discussion").

**Pre-req:** the account should have prior, genuine comment history. A brand-new account posting a link will likely be auto-filtered.

---

**Title:** A taxonomy of "the deploy de-indexed us" bugs, and a curl one-liner to test each

**Body:**

Most of the catastrophic tech SEO incidents I've seen weren't algorithm updates. They were a deploy or a CMS publish. Here's the list I check after every release, with a way to test each one from the terminal. Additions welcome. I'm especially interested in cases this misses.

**1. Staging `noindex` shipped to prod (meta tag)**
`curl -s https://example.com/ | grep -io '<meta[^>]*robots[^>]*>'`
Look for `noindex`. Check a template page too (blog post, product, CMS item), not just the homepage. Shared header partials are where this hides.

**2. `X-Robots-Tag: noindex` header**
`curl -sI https://example.com/pricing | grep -i x-robots-tag`
Usually comes from hosting config (`_headers`, `vercel.json`, nginx) that was meant for preview deploys. It's invisible in view-source.

**3. robots.txt `Disallow: /`**
`curl -s https://example.com/robots.txt`
Look for a bare `Disallow: /` under `User-agent: *` or `Googlebot`. Also check that the file returns 200: a 5xx on robots.txt can make Google pause crawling.

**4. Canonical pointing at the wrong host**
`curl -s https://example.com/ | grep -io '<link[^>]*canonical[^>]*>'`
Watch for `*.webflow.io`, `*.framer.app`, `*.vercel.app`, `staging.`, `http://`, or the www/non-www host you don't use.

**5. Money pages now 404 (slug change, no 301)**
Diff last week's sitemap against today's, then `curl -so /dev/null -w '%{http_code}' <url>` for anything that disappeared.

**6. Redirect chains/loops after a host or trailing-slash change**
`curl -sIL https://example.com/page | grep -iE '^(HTTP|location)'`
More than one hop, or a loop between `/page` and `/page/`, is the usual cause.

**7. Sitemap missing, empty, or listing staging URLs**
`curl -s https://example.com/sitemap.xml | grep -c '<loc>'`
Compare the count with the previous deploy. Grep for the staging host.

**8. Titles or meta descriptions wiped by a template change**
Usually a CMS collection field gets renamed and the binding breaks, so every item gets the same title or an empty one. Only a crawl catches this; spot checks miss it.

**9. JSON-LD broken by an edit**
Pull the `<script type="application/ld+json">` blocks and run them through `jq .`. One stray comma kills the whole block.

**How I'd triage:** 1–4 on a page that *was* indexable are emergencies (fix within hours). 5–6 on pages with traffic are urgent. 7–9 can wait for the next working day.

What's missing from this list? Hreflang return-tag breakage is the one I'm least sure how to rate for severity.

---

*Disclosure: I'm building a tool (IndexSiren) that runs these checks across a whole site after a deploy webhook and alerts on the diff. There's a free no-signup check at indexsiren.com/check if you'd rather not curl 200 URLs. Happy to take criticism of the severity levels above, since that's the part I'm least confident about.*
