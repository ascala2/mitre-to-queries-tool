# PLAN.md — SiteDrift

| Phase | Milestone | Owner (sub-agent) | Exit criteria | Status |
|---|---|---|---|---|
| 0 | Idea chosen, BRIEF | Lead + Research | Owner checkpoint (or 24h default) | ✅ approved 2026-11-27 |
| 1 | Deep research | Research | Competitor teardown (Little Warden, Seoxpert, PageCrawl, Seobility), objections list, 20+ named channels, pricing validation; plan updated | ✅ done (research/phase1-research.md) |
| 2a | Crawler + diff engine | Engineering | Unit tests on fixture sites; detects all Critical rules | ✅ built |
| 2b | App: auth, sites, alerts, reports | Engineering | E2E happy path green | ✅ 4/4 E2E |
| 2c | Stripe test-mode billing + limits | Engineering | Checkout/upgrade/cancel/webhook E2E green | 🟡 mock-verified; real test key pending |
| 2d | QA pass | QA | Independent E2E + bug list closed; screenshots → **prototype checkpoint** | ✅ GO after 3 rounds (qa/QA-REPORT.md) |
| 3 | Landing, instant-check tool, onboarding, deploy | Eng + Marketing | **Approval:** domain + hosting spend; **Approval:** live Stripe | 🟡 built; blocked on owner accounts |
| 4 | 2-week GTM plan + drafts | Marketing | Drafts reviewed; **approval** before anything is posted/sent/spent | ✅ drafts ready; posting needs approval |
| 5 | Measure | Lead | Daily STATUS.md; weekly summary; day-30 kill/pivot review | — |

Working rule: while blocked on owner approvals, continue engineering/QA/drafts.

## Backlog (post-checkpoint)
- Dashboard warning when a site already redirects off-domain at add time (QA round 3 follow-up).
- Severity tuning (QA L9) — revisit with real user feedback.
- Real Stripe test-mode checkout/portal E2E (needs owner test key); enable plan switching in Stripe Billing Portal.
- Real Resend + Slack delivery test (needs keys/domain).
- Privacy/Terms owner review.
