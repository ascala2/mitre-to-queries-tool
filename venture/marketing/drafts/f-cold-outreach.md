# (f) Cold outreach to Webflow/Framer agencies — drafts + list method

**Status:** DRAFTS. Nothing has been sent. The founder sends them **manually from their own mailbox**, 10 per batch, after owner approval. There are no automated sequences and no purchased lists.

## Compliance checklist (applies to every send)
- **CAN-SPAM (US).** Use a truthful From name and address and a non-deceptive subject line. Identify the email as a commercial message where required; the plain "I built a tool" framing does this. Include a **valid physical postal address** (a PO box or registered virtual mailbox is fine) and a **clear opt-out**. Honour opt-outs within 10 business days; we do it immediately.
- **GDPR / UK GDPR / ePrivacy (EU/UK agencies).** B2B emails to **generic company addresses** (hello@, info@, studio@) listed publicly for business enquiries carry the lowest risk.
  - The lawful basis is legitimate interest. Record a one-line legitimate-interest assessment (LIA): "relevant B2B tool for web agencies, low intrusion, easy opt-out."
  - Some EU countries (for example Germany) restrict unsolicited commercial email even B2B. **For Germany and Austria, use the agency's contact form instead of email, or skip them.**
  - Don't email named individuals' personal addresses that you guessed or enriched.
  - Say where you found the address, keep only company name, website, contact address, source URL and date sent, and delete the record on request.
- **Suppression list.** Keep `marketing/outreach/suppression.txt` (local, not committed if it contains addresses). Check it before every send.
- **Volume.** At most 10 a day, a single follow-up, then stop.

**Sender identity placeholder (all templates):**
```
[FOUNDER FULL NAME], founder, IndexSiren
[BUSINESS POSTAL ADDRESS]
indexsiren.com
```

---

## Template 1 — Webflow agency (first touch)

**Subject:** Catching bad publishes on [AGENCY]'s client sites

> Hi [FIRST NAME or "team at AGENCY"],
>
> I saw [AGENCY] in the Webflow partner directory. [ONE REAL, SPECIFIC LINE, e.g. "The [CLIENT/PROJECT] case study was great."]
>
> I built IndexSiren for agencies like yours. It crawls each client site after a publish and alerts you if something SEO-critical changed: a leftover noindex, a robots.txt block, a canonical pointing at .webflow.io, or a slug that now 404s. It sends one digest per crawl and gives you a report page you can share with clients.
>
> Free check, no signup: indexsiren.com/check
>
> Worth a look for your care plans?
>
> [SENDER IDENTITY BLOCK]
> Not relevant? Reply "no" and I won't email again.

(~105 words)

## Template 2 — Framer studio (first touch)

**Subject:** A quick SEO safety net for [STUDIO]'s Framer sites

> Hi [FIRST NAME or "STUDIO team"],
>
> I came across [STUDIO] on Framer Experts. [SPECIFIC LINE, e.g. "The [PROJECT] site is beautifully done."]
>
> Quick question: when a client edits their Framer site after handover, how do you find out if something breaks SEO, like a page set to hidden from search, a changed slug with no redirect, or a wiped title?
>
> IndexSiren crawls the site on a schedule or after a publish, and emails you only when something important changed. It's $19/mo for 5 sites, and the free check needs no signup: indexsiren.com/check
>
> [SENDER IDENTITY BLOCK]
> Reply "unsubscribe" and you won't hear from me again.

(~100 words)

## Template 3 — single follow-up (≥5 business days later, only to non-responders, never to opt-outs)

**Subject:** Re: [ORIGINAL SUBJECT]

> Hi [FIRST NAME],
>
> One last note, and I won't follow up after this. If it's useful, I wrote up the 9 deploy and publish mistakes that most often de-index client sites, with a way to check each one: indexsiren.com/deploy-mistakes. It's free, with no email gate.
>
> If a monitor for this would be helpful at [AGENCY], I'm happy to set up your first site with you.
>
> [SENDER IDENTITY BLOCK]
> Reply "no" to opt out.

(~75 words)

---

## Building a ≤50-agency list without breaking directory ToS

**Sources (public, browse manually in a normal browser):**
1. Webflow Certified Partners directory: `webflow.com/certified-partners/browse`
2. Framer Experts directory: `framer.com/experts`
3. Optional: agencies that publish Webflow/Framer case studies on their own sites, found by ordinary web search.

**Rules:**
- **No automated scraping** of the directories: no scripts, no headless browsers, no bulk export tools. Directory and marketplace ToS often prohibit automated collection, and the volume is small enough to do by hand.
- Take only what's public. Use the directory listing to find the agency and its own website, then get the contact from **the agency's own site** (a contact page or a generic hello@ address), not from the directory's messaging system.
- Don't use the directory's "contact this partner" or hire forms for sales pitches. Those are meant for clients looking to hire, and pitching through them is likely against the forms' purpose.
- Don't use email-guessing or enrichment tools, and don't buy lists.

**Selection (score 0–2 each, keep those scoring ≥4):**
- Team size about 2–20 (from the directory or their About page)
- Mentions care plans, retainers, maintenance or SEO services
- Lists 5 or more client sites or case studies
- Located in the US, UK, CA, AU, IE, NZ or the Nordics (lower legal friction; DE/AT only via contact form)
- Has a public generic business email

**Record (local CSV, do not commit):** `agency, website, directory_source_url, contact_address_or_form_url, country, score, personalization_note, date_sent, status, opted_out`

**Time:** about 3 minutes per agency, so 50 agencies is roughly 2.5 hours of manual work, split across D2–D9.

**Personalization rule:** every email needs one true, specific line based on the agency's actual work. If you can't write one, don't send.
