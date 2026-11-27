# GTM-2WEEK.md — first 14 days after public launch

Name: **IndexSiren** (pending approval, see NAME.md). **Day 1 = public launch day.** Aim for a **Tuesday**, because HN, Product Hunt, Reddit and LinkedIn all get the most attention Tue–Thu.
Every public post goes out **from the founder's own account, under their real name, with "I built this" disclosure**. There is no sockpuppet account, no upvote request, no "my friend found this tool", and no invented numbers. The agent drafts and the owner posts.

## Goals (from BRIEF.md)
- Day 14 leading targets: **≥120 instant-check runs**, **≥40 signups**, **≥3 Agency trials**, **≥1 paid customer**.
- Day 30 primary target: **≥5 paying / ≥$150 MRR**. Kill or pivot if there are <2 paying and <25 signups.

## Pre-flight (must be true before Day 1, all $0)
| Item | Owner approval? |
|---|---|
| Domain bought (~$11) and DNS pointed | **Y** (spend) |
| Free instant check live at `/check`, no signup, ≤25 pages, shareable result URL | N (eng) |
| Checklist page "The 9 deploy mistakes that de-index sites" live at `/deploy-mistakes` (built from the blog draft in `drafts/h-blog-noindex-after-deploy.md`) | **Y** (publish) |
| Umami analytics with these events: `check_started`, `check_completed`, `signup`, `trial_started`, `checkout_completed` | N |
| UTM convention `?utm_source=<hn\|ih\|reddit\|webflowforum\|ph\|x\|li\|email\|gads\|rads>&utm_campaign=launch` | N |
| GitHub Action / Vercel / Netlify webhook recipes in the docs | N (eng) |
| Founder posting accounts exist (HN, IH, Reddit, PH, X, LinkedIn, Webflow Forum). The founder creates them; the agent creates none | **Y** (owner's own accounts) |
| Reddit karma check. Accounts with no history get filtered. If the founder's Reddit account is new, spend D-7..D-1 answering technical questions in r/TechSEO/r/webflow with no links | **Y** |

## Day-by-day

| Day | Channel | Exact action | Approval? | Expected outcome | Metric to watch |
|---|---|---|---|---|---|
| **1 (Tue)** | Site | Flip landing, `/check` and `/deploy-mistakes` public | Y | Tool reachable | `check_completed` works end to end |
| 1 | **Show HN** | Post `drafts/a-show-hn.md` at ~8–9am US Eastern. The founder replies to every comment within 1h for the first 6h. No vote asking, no repost if it flops | **Y** | 0–150 points (high variance). Even a low-ranked post usually brings 50–300 visits | Visits by utm_source=hn, checks run, top objections, written down in a notes file |
| 1 | X + LinkedIn | Post #1 from `drafts/g-social-posts.md` (launch, "what it is / isn't") | **Y** | Small reach from the founder's network | Clicks, replies |
| 2 (Wed) | **Webflow Forum** | Post `drafts/d-webflow-forum.md` in **Show & Tell** (not General or Help) | **Y** | 10–40 forum-driven checks; Webflow-specific bug reports | Checks from utm_source=webflowforum; Webflow-specific false positives |
| 2 | **r/webflow** | Post `drafts/c2-reddit-webflow.md` (value-first checklist; link to the tool only in the disclosure line). Read the sidebar first; if self-promo is banned, post the checklist with no link and answer only if asked | **Y** | 20–60 upvotes if useful; a handful of checks | Mod removal? Comment sentiment |
| 2 | Indie Hackers | Post `drafts/b-indie-hackers.md` (build story + numbers to date) | **Y** | 5–30 checks; founder feedback | Comments, checks |
| 3 (Thu) | **Cold email batch 1** | Send 10 emails (template 1 in `drafts/f-cold-outreach.md`) to agencies on the hand-built list. Manual send from the founder's mailbox, no automation | **Y** | 1–2 replies | Reply rate (target ≥10%), opt-outs, bounce |
| 3 | r/TechSEO | Post `drafts/c1-reddit-techseo.md` (the "how deploys de-index sites" taxonomy + how to test for each with curl; tool mentioned once with disclosure) | **Y** | Technical discussion and objections, a few checks | Comments that challenge the severity model, which are product input |
| 4 (Fri) | Framer | Post a short version of the Webflow Forum draft in the Framer Community (Showcase/Plugins/feedback category) and r/framer, after reading the rules | **Y** | 5–20 checks, Framer-specific false positives | Framer sites flagged "JS-heavy"? (a v1 limitation) |
| 4 | X + LinkedIn | Post #2 ("the 9 deploy mistakes" carousel/thread) | **Y** | Saves and shares | Clicks to `/deploy-mistakes` |
| 4 | Cold email batch 2 | 10 more (template 2, Framer studios) | **Y** | 1–2 replies | Reply rate |
| 5 (Sat) | Content | Publish the long-form article `drafts/h-blog-noindex-after-deploy.md` on our blog; cross-post on dev.to with `canonical_url` pointing to ours | **Y** | Slow SEO burn; dev.to gets 100–500 reads | dev.to reads, referral checks |
| 6 (Sun) | — | No posting. Answer open comments; fix the top 3 bugs or false positives reported | N | Better product | Error rate in check runs |
| **7 (Mon)** | Review | **Organic-signal gate review** (see paid test below). Write `marketing/WEEK1-RESULTS.md` with real numbers only | N | Decision input | Gate metrics |
| 8 (Tue) | **Product Hunt** | Launch with `drafts/e-product-hunt.md` at 12:01am PT. The founder posts the first comment and replies all day. You may *tell* your network "we're live on PH"; do **not** ask for upvotes (PH rule) | **Y** | 50–250 upvotes typical for small dev tools; 50–200 checks | Checks from utm_source=ph, signups |
| 8 | X + LinkedIn | Post #3 ("we're on Product Hunt today, feedback welcome"). No "please upvote" | **Y** | — | — |
| 9 (Wed) | Directories | Submit free listings: AlternativeTo (as an alternative to Little Warden and ContentKing), SaaSHub, and the Webflow/Framer tool lists that accept free submissions. All honest, with no fake reviews | **Y** | Long-tail referral and SEO | Referral visits over 30 days |
| 9 | Cold email follow-ups | One follow-up (template 3) to non-responders from batch 1, ≥5 days after the first send | **Y** | +1 reply | Reply/opt-out |
| 10 (Thu) | **Paid test (optional)** | Start ONLY if the gate passed AND the owner approved. See below | **Y** | Learn CAC per channel | CPC, check rate, signups per $ |
| 10 | Technical SEO Slack / communities | Join the free communities (Technical SEO Slack). Answer questions for 20 min/day. Share the tool only when it directly answers someone's problem, and say it's yours | **Y** (joining = owner account) | Trust and long-term referrals | — |
| 10 | Cold email batch 3 | 10 more (template 1 or 2) | **Y** | 1–2 replies | — |
| 11 (Fri) | Content | Short post: "How to check a Webflow/Framer site for leftover staging noindex in 60 seconds" (curl + view-source + our tool). Publish on blog + LinkedIn article | **Y** | Webflow long-tail | Search impressions (GSC) |
| 11 | X + LinkedIn | Post #4 (real anonymised finding from instant checks, e.g. "N% of sites checked this week had X". **Only real aggregated numbers, only if N ≥ 50 checks**; otherwise use post #4's fallback) | **Y** | Shares | Clicks |
| 12 (Sat) | Newsletter pitch | Submit to the free "tool submission" forms of SEO newsletters (e.g. SEOFOMO, Tech SEO Tips) if they exist. No paid slots (out of budget) | **Y** | Maybe 1 mention in 2–4 weeks | — |
| 13 (Sun) | — | Rest. Fix bugs. Draft week-2 numbers | N | — | — |
| **14 (Mon)** | Review | Retro: channel table (visits → checks → signups → trials → paid). Decide keep/kill per channel and paid test continue/stop. Update the day-30 forecast honestly | N (decision Y if paid continues) | Week 3–4 plan | All |
| 14 | X + LinkedIn | Post #5 ("two weeks in: what we learned", real numbers) | **Y** | Build-in-public credibility | — |

**Throughout:** reply to every comment and email within 24h, log every objection in `marketing/OBJECTIONS-LOG.md`, and never argue with mods; if a post is removed, accept it and don't repost.

## Agency list building (for cold email, ≤50 agencies, no ToS-violating scraping)
Full method in `drafts/f-cold-outreach.md`. In short: **manually** browse the public Webflow Certified Partners and Framer Experts directories in a browser, open each agency's own site, and record only a publicly listed business contact (a generic address like hello@ or a contact form). No bulk scraping, no automated crawling of the directories, no guessed personal emails, no purchased lists. Target size 30–50, sent in batches of 10.

## Optional paid test (≤$150 total, only with organic signal + owner approval)

**Organic-signal gate (evaluated Day 7; ALL must be true):**
1. ≥60 instant-check runs in week 1, AND
2. ≥10 signups OR ≥1 Agency trial, AND
3. landing → check-started conversion ≥15% (proves the page converts, so paid clicks won't be wasted).
If the gate fails, **don't spend**; fix positioning or the landing page instead.

**Budget:** $10/day max across all ad channels, $150 lifetime hard cap (set as the account-level / campaign total budget, not just daily).

| Channel | Budget | Targeting | Creative |
|---|---|---|---|
| **Google Search** (primary) | $6/day, max $90 | Exact/phrase match: "noindex after deploy", "website noindex alert", "seo monitoring tool", "seo change monitoring", "little warden alternative", "webflow seo checker", "robots.txt monitoring", "seo regression testing". **Negatives:** free course, jobs, salary, wordpress plugin, "what is", tutorial, chrome extension. Geo: US, UK, CA, AU, IE, NZ. Desktop-weighted (agency workers). Manual CPC, max $2.50 | `drafts/i-ad-copy.md` Google RSA set |
| **Reddit Ads** (secondary) | $4/day, max $60 | Communities: r/webflow, r/framer, r/TechSEO, r/SEO, r/bigseo, r/webdev. Geo same. Conversation placements only. Comments **on** (and the founder replies as the brand account, transparently) | `drafts/i-ad-copy.md` Reddit set |

**Landing:** `/check?utm_source=gads|rads&utm_campaign=paid-test`, which goes straight to the free check (no signup wall).

**Stop-loss rules (check daily, the agent reports them, the owner acts):**
- **Per channel: after $40 spent**, if there are 0 signups AND <10 checks → pause that channel.
- **CTR < 1% (Google) / < 0.3% (Reddit) after 1,000 impressions** → swap creative once; if it's still under, pause.
- **Avg CPC > $3.00** for 2 consecutive days → pause the keyword/community.
- **Cost per signup > $25 after $75 total spend** → stop the whole test (a $19 plan can't support it).
- **Any day overspend > $12** (platform overdelivery) → lower the daily budget to $8.
- **Hard stop at $150 lifetime**, no exceptions without a new written owner approval.
- Success = cost per Agency trial ≤ $30, or ≥1 paid from ads within the test. Then ask the owner about continuing.

## Channel ranking (expected, to verify)
1. **Free instant check + the "9 deploy mistakes" checklist** (the distribution asset every other channel points to).
2. **Webflow/Framer communities** (Webflow Forum Show & Tell, r/webflow, Framer Community): the target buyers are concentrated there, and the competition hasn't shown up there yet.
3. **Show HN + Product Hunt** for the headless/dev crowd and backlinks; and **cold email to ≤50 Webflow/Framer agencies** as the highest-intent direct channel.
