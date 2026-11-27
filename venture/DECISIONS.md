# DECISIONS.md — assumption & decision log

Format: date · decision · why · reversible?

| # | Date | Decision | Why | Reversible |
|---|------|----------|-----|-----------|
| 1 | 2026-11-27 | Keep all venture docs/code in `venture/` inside this repo, on branch `claude/exciting-pascal-kcvbj3`. | Repo currently holds an unrelated NCAA betting model; isolating avoids mixing. Can move to a dedicated repo later. | Yes |
| 2 | 2026-11-27 | Exclude security tooling (incl. the repo's namesake "MITRE ATT&CK → detection queries" idea), email-auth/DMARC, SSL/domain-security monitoring. | Owner's day job is cloud security; hard exclusion. | — |
| 3 | 2026-11-27 | Exclude sports-betting products (existing repo code). | Gambling = regulatory/legal risk; fails "low legal risk" criterion. | — |
| 4 | 2026-11-27 | Budget caps in the brief are unfilled placeholders (`$[X]`). Assume **$0 spend authorized** until owner sets numbers; plan around free tiers. | Rule: never exceed caps; unknown cap ⇒ zero. | Yes, owner sets caps |
| 5 | 2026-11-27 | Pick **SEO regression monitor (SiteDrift)**; fold Webflow/Framer care-monitoring in as v1.1. | Top score 31/35; proven willingness to pay (Little Warden, ContentKing upmarket move); deterministic product, low support, no platform-approval dependency. | Yes until build |
| 6 | 2026-11-27 | Rejected Reddit monitoring despite demand. | Reddit commercial API licence required; GummySearch shut down over it. | — |
| 7 | 2026-11-27 | v1 crawler HTML-only (no headless browser). | Keeps server cost ~$5–10/mo and crawl fast; JS sites flagged. | Yes |
| 8 | 2026-11-27 | Avoid Vercel Hobby for hosting. | Hobby plan is non-commercial. | Yes |
| 9 | 2026-11-27 | "SiteDrift" is a placeholder name; domain/trademark not yet checked. | Naming is reversible; check before any domain purchase. | Yes |
| 10 | 2026-11-27 | Checkpoint default: proceed with pick if no owner reply by 2026-11-28 ~05:00 UTC. Phase 1 research + engineering scaffolding start meanwhile (reversible, $0). | Rule 7: keep working while blocked. | Yes |
| 11 | 2026-11-27 | Pricing tweaks from Phase 1: deploy webhook on every tier (Free: 1/day); branded client reports on $19 (viral loop), unbranded on $49; annual billing (2 mo free) at launch. BRIEF.md is the canonical pricing source. | Seoxpert & Maptrics give deploy crawls free; reports double as distribution; research shows $19/$49 well below rivals (Little Warden £59.99/650 URLs, Seobility €209.90/20 sites). | Yes |
| 12 | 2026-11-27 | Lead positioning/channels with Webflow/Framer/headless rather than WordPress. | WordPress plugins adding free noindex alerts; Ahrefs AWT covers basic scheduled crawls; non-WP stacks underserved. | Yes |
| 13 | 2026-11-27 | **Owner approved** SiteDrift pick and budgets: tools/domain/hosting **$150 total**; ads **$10/day, $150 total** (ads only after organic signal + approval). Supersedes #4. | Owner reply: "budgets you sent are fine… go for it". Goal: revenue with minimal upfront spend. | — |
| 14 | 2026-11-27 | Stripe test-mode E2E needs the owner's Stripe test key; until then billing is built behind an interface and tested against Stripe's official `stripe-mock`/fixtures. | Can't create accounts on owner's behalf. | Yes |
| 15 | 2026-11-27 | Rename SiteDrift → **IndexSiren** (indexsiren.com appears unregistered per Verisign RDAP; backups CrawlBell, DeployAlarm). Domain purchase still needs owner approval; quick USPTO/EUIPO check before buying. | sitedrift.com is a live web-design agency (our target customer); "Drift SEO" plugin on Framer Marketplace. | Yes |
