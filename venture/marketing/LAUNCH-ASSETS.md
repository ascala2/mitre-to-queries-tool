# LAUNCH-ASSETS.md — demo video, gallery captions, founder bio

**Status:** DRAFT. Nothing here has been recorded, uploaded or posted. Used by Product Hunt (`drafts/e-product-hunt.md`), the landing page, and Show HN replies.

**Honesty rules for every asset below**
- Record only against a **demo site we own** (for example `demo.indexsiren.com` or a throwaway `*.vercel.app` project), with the regressions planted on purpose. **Never show a real client's or a stranger's site.**
- Show a small on-screen label in the first and last frames: *"Demo site. Issues planted for this recording."*
- No invented counts of users, sites or "issues caught". Any number on screen is whatever the demo crawl actually produced.
- Use the real product UI from the build being launched, not a mock-up. If a screen isn't built yet, cut that shot rather than faking it.

---

## 1. 30-second demo video

**Goal:** in 30 seconds, show (a) the free instant check finding a real problem on a page, and (b) a deploy triggering a crawl and an alert. One idea per shot, with no voice-over required (captions burned in, since most autoplay is muted).

**Format:** 1920×1080 at 30fps, plus a 1080×1080 square crop for X and LinkedIn. Screen recording at 125% browser zoom, cursor highlight on, notifications off, bookmarks bar hidden. Light theme. Music optional, quiet, royalty-free (licence noted in the upload).

**Demo setup (before recording)**
1. Deploy the demo site (about 15 pages: home, pricing, blog index, 3 blog posts, and so on) with a clean baseline.
2. Add it as a site in IndexSiren on a test workspace and let the baseline crawl finish.
3. Prepare a branch that (i) adds `<meta name="robots" content="noindex">` to the blog post template, and (ii) changes the canonical base URL to the `*.vercel.app` host. These are mistakes #1 and #4 from `/deploy-mistakes`.
4. Configure the deploy webhook (Vercel deploy hook, or a `curl` in a GitHub Action) and a test Slack channel plus email inbox.

### Script and shot list

| # | Time | Shot (what's on screen) | On-screen caption | Notes |
|---|---|---|---|---|
| 1 | 0:00–0:03 | Demo site homepage in the browser. It looks perfect. Small corner label: "Demo site, issues planted." | **Your site looks fine.** | Static, slow push-in |
| 2 | 0:03–0:05 | Cut to `view-source:` of a blog post, scrolled to a `<meta name="robots" content="noindex">` line, highlighted | **Google sees this.** | Highlight box animates on the line |
| 3 | 0:05–0:10 | `indexsiren.com/check`. Paste the demo URL, click **Run check**. Progress shows pages being fetched (speed up 2× if the real run is slower; say so in the description) | **Free instant check. No signup.** | Real run; don't fake the progress bar |
| 4 | 0:10–0:14 | Results page: a **Critical** row "noindex on 3 blog pages" and a **Critical** row "Canonical points to another host", with the affected URLs listed | **Finds what the browser hides.** | Zoom into the two Critical rows |
| 5 | 0:14–0:17 | Terminal or GitHub PR: the branch is merged, then Vercel shows "Deployment ready" | **Then someone deploys.** | Real deploy, cut for time |
| 6 | 0:17–0:21 | IndexSiren site dashboard: "Crawl triggered by deploy webhook" then status "Crawling…" then "2 critical changes" | **Every deploy triggers a crawl.** | |
| 7 | 0:21–0:26 | Slack message (or email) with the digest: "Since the 14:02 deploy: noindex added to 3 pages (template: /blog/*). Canonical host changed on 15 pages → your-project.vercel.app" | **One alert. Ranked by severity.** | The alert text must be whatever the product actually sends; update this caption to match |
| 8 | 0:26–0:30 | Logo plus URL card: **IndexSiren — a smoke detector for your SEO.** `indexsiren.com/check`. Small text: "Free check: up to 25 pages. Demo site, issues planted." | **Catch the deploy that de-indexes your site.** | Hold 2s |

**Description text for upload (YouTube / PH):**
> 30-second demo of IndexSiren on a demo site we set up with two planted problems: a `noindex` on the blog template and a canonical pointing at the preview host. Shows the free instant check (no signup, up to 25 pages), then a deploy triggering a crawl and a Slack alert. Crawl progress is sped up 2×. Built by [Founder name]. I built this, and feedback is welcome.

**Cut-down versions:** a 6-second loop of shots 6–7 for the landing hero (muted), and a 15-second version of shots 1, 3, 4 and 8 for X.

---

## 2. Gallery image captions (Product Hunt / landing / social)

Five images, 1270×760 (PH gallery size). Each is a real screenshot of the demo workspace with a one-line headline above it. Captions are the alt text and the PH image description.

1. **Free instant check.** "Paste any URL. Up to 25 pages checked for noindex, robots.txt blocks, canonical problems, 404/5xx and missing titles. No signup." *(Shot: /check results page for the demo site.)*
2. **Alerts ranked by severity.** "Critical means a page that was indexable isn't any more. Warnings and info are batched into one digest per crawl, not one email per page." *(Shot: crawl diff grouped into Critical / Warning / Info.)*
3. **Crawl on every deploy.** "Point a Vercel, Netlify or GitHub Actions webhook (or a plain curl) at IndexSiren. Each deploy triggers a full-site crawl and a diff against the last good baseline." *(Shot: webhook settings with the copy-paste snippet.)*
4. **All your client sites on one screen.** "Red, amber or green per site, with the last crawl time and what changed. Built for freelancers and agencies running 5–75 sites." *(Shot: multi-site dashboard with demo sites only, named "Demo — Bakery", "Demo — SaaS", and so on.)*
5. **A report your client can open.** "A shareable page per site showing what was checked and caught this month. Unbranded on the Agency plan." *(Shot: client report page for a demo site.)*

Caption rules: no customer logos, no "trusted by", no counts we don't have. If a feature in a caption isn't live on launch day, drop that image.

---

## 3. Founder bio (placeholder)

Pending APPROVALS item 21 (name or pen name). Keep it first person, short and checkable, with no inflated titles.

**Short (≈40 words, for PH, IH and the about page):**
> I'm **[Founder name]**, a **[developer / SEO / agency person, as true]** based in **[city or country, optional]**. I built IndexSiren after **[one real, specific reason, e.g. "shipping a staging noindex to a client site myself" — ONLY if it actually happened; otherwise "watching how often deploys break indexing on sites I worked on"]**. I read every reply: **[contact email]**.

**One-liner (for X / LinkedIn headers):**
> Building IndexSiren, a smoke detector for your SEO. **[Your real role]**.

**Do not add:** client names without written permission, years of experience you can't back up, "ex-[big company]" unless true, or any traffic or revenue figures.

<!--
Feature claims in captions mirror venture/BRIEF.md v1 features (instant check ≤25 pages, severity rules, one digest per crawl, deploy webhook, Slack/email, client report pages, unbranded on Agency). Re-check against the shipped build before recording. No Google-behaviour claims are made in this file beyond those in the content articles.
-->
