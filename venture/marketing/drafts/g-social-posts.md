# (g) 5 X / LinkedIn posts — drafts

**Status:** DRAFTS. The founder posts them from their own accounts.
- No invented stats. Any `[N]` must come from real data on the day, or use the fallback.
- LinkedIn versions can run longer and put the link in the first comment (common practice, since LinkedIn may down-rank posts with outbound links; this is unverified).
- X versions are 280 characters or fewer per post.
- UTM tags: `utm_source=x` or `utm_source=li`.

---

## Post 1 — Launch (Day 1)

**X:**
> I shipped IndexSiren today.
>
> It crawls your site after a deploy and tells you if you just broke SEO: staging noindex, robots.txt Disallow: /, canonical pointing at the preview host, money pages 404ing.
>
> Free check, no signup: indexsiren.com/check

**LinkedIn:**
> I launched something today.
>
> The worst SEO incidents I've seen weren't algorithm updates. They were deploys: a leftover `noindex`, a staging robots.txt, a canonical pointing at the preview domain. Nobody notices until the client asks why leads dropped.
>
> IndexSiren crawls the whole site after each deploy or publish (Webflow, Framer, headless), compares it with the last known-good state, and alerts only on what matters.
>
> What it isn't: an auditor or a rank tracker. It's the smoke detector.
>
> There's a free check with no signup (link in the first comment). I'd value feedback from anyone who manages client sites.

---

## Post 2 — The checklist (Day 4)

**X (thread, 1/4 shown; the rest is items 1–9 from the checklist):**
> 9 deploy mistakes that de-index sites, ranked by how fast they hurt:
>
> 1. Staging noindex in a shared header
> 2. X-Robots-Tag: noindex from preview hosting config
> 3. robots.txt Disallow: /
> 4. Canonical → staging/preview host
> …🧵

Last post in the thread:
> The full checklist, with a one-line test for each, is here, ungated: indexsiren.com/deploy-mistakes

**LinkedIn (carousel or text):**
> "We didn't change anything SEO-related." Famous last words after a deploy.
>
> The 9 deploy mistakes that de-index sites, with a 10-second check for each: [list 1–9]
>
> Save it for your next release checklist. Full version, no email gate: link in comments.

---

## Post 3 — Product Hunt day (Day 8)

**X:**
> IndexSiren is on Product Hunt today. I'd really value comments from people who run client sites: what regressions should it catch that it doesn't?
>
> [PH link]

**LinkedIn:**
> IndexSiren is live on Product Hunt today. I'm not asking for upvotes; I'm asking for blunt feedback. If you manage Webflow, Framer or headless sites for clients, what's the deploy mistake that burned you? Link in comments.

---

## Post 4 — Data or lesson post (Day 11)

**Use the data version ONLY if there are ≥50 real instant checks to aggregate, and never name or identify a checked site.**

**Data version (X):**
> Of the [N] sites people ran through our free check this week, [N]% had at least one page whose canonical pointed at a different host than the page itself.
>
> Most were preview or staging domains. Check yours: indexsiren.com/check

**Fallback (no data):**
> The sneakiest de-index bug: X-Robots-Tag: noindex.
>
> It's an HTTP header, so it doesn't show in view-source and most "SEO checker" extensions miss it.
>
> Test: curl -sI https://yoursite.com | grep -i x-robots

**LinkedIn:** the same content, expanded with why preview-host canonicals happen (environment variables for the site URL, CMS global canonical settings).

---

## Post 5 — Two weeks in (Day 14)

**X:**
> Two weeks since launching IndexSiren:
> • [N] free checks run
> • [N] signups, [N] paying
> • Most common issue found: [REAL ISSUE]
> • Biggest mistake I made: [REAL LESSON]
>
> Next: a native Webflow publish trigger.

**LinkedIn:** same, plus one paragraph on what didn't work, written honestly.
