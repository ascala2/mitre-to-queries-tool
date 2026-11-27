# DECISIONS.md — assumption & decision log

Format: date · decision · why · reversible?

| # | Date | Decision | Why | Reversible |
|---|------|----------|-----|-----------|
| 1 | 2026-11-27 | Keep all venture docs/code in `venture/` inside this repo, on branch `claude/exciting-pascal-kcvbj3`. | Repo currently holds an unrelated NCAA betting model; isolating avoids mixing. Can move to a dedicated repo later. | Yes |
| 2 | 2026-11-27 | Exclude security tooling (incl. the repo's namesake "MITRE ATT&CK → detection queries" idea), email-auth/DMARC, SSL/domain-security monitoring. | Owner's day job is cloud security; hard exclusion. | — |
| 3 | 2026-11-27 | Exclude sports-betting products (existing repo code). | Gambling = regulatory/legal risk; fails "low legal risk" criterion. | — |
| 4 | 2026-11-27 | Budget caps in the brief are unfilled placeholders (`$[X]`). Assume **$0 spend authorized** until owner sets numbers; plan around free tiers. | Rule: never exceed caps; unknown cap ⇒ zero. | Yes, owner sets caps |
