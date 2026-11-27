# (c2) r/webflow post — draft

**Status:** DRAFT, not posted. The founder posts it from their own Reddit account.

**Rules (unverified; read the sidebar and pinned posts on the day).** Webflow's own community guidelines discourage self-promotion and ads, and r/webflow may be similar. Some design subs run a weekly "share your work" or self-promo thread. If r/webflow has one, **post the tool there instead**, and post the checklist below as a standalone post with no link.
Value-first: the checklist works without the tool. The disclosure goes at the end. If the sidebar forbids self-promo, delete the last paragraph.

**UI labels.** Webflow's interface changes. Before posting, check the setting names below against the current Webflow UI.

---

**Title:** Pre-publish SEO checklist for client Webflow sites, from the mistakes I see most often

**Body:**

Most Webflow SEO disasters I've seen are a publish, not an algorithm update. This is the checklist I'd run after any significant publish on a client site, especially after a migration or a big CMS change:

1. **Custom code `noindex` left in.** Check Project Settings → Custom Code (head) *and* page-level custom code for `<meta name="robots" content="noindex">`. It's often added "temporarily" during the build.
2. **Per-page search settings.** Make sure no important page has search-engine indexing switched off in its page settings.
3. **robots.txt.** Under Project Settings → SEO, make sure the robots.txt you wrote for the staging phase (often `Disallow: /`) isn't still there.
4. **Canonical.** If you set a global canonical URL, make sure it's the live custom domain with the right www/non-www and https, not the `.webflow.io` address.
5. **Subdomain indexing.** Keep the `.webflow.io` staging subdomain out of search (there's a setting for it), and make sure the live domain *is* indexable. People sometimes flip the wrong one.
6. **301s for every changed slug.** Renamed a CMS collection or changed page slugs? Add the redirects under Project Settings → Publishing → 301 redirects before you publish, not after.
7. **Sitemap.** Auto-sitemap is on (or your custom one is current) and doesn't include pages you've hidden.
8. **CMS SEO fields still bound.** After restructuring a collection, open two or three items and check that the SEO title and meta description still pull from the right fields, not blank or identical across items.
9. **Structured data.** If you paste JSON-LD into custom code with CMS fields embedded, one item with a quote or line break in a field can break the JSON for that page.

The first five are the "client's traffic falls off a cliff in a week" category. Check those every time.

---

*Disclosure: I built a tool (IndexSiren) that crawls a site after each publish and flags these changes by severity, mainly for people managing several client sites. There's a free no-signup check at indexsiren.com/check. I'd like to know if it gets anything wrong on Webflow sites specifically.*
