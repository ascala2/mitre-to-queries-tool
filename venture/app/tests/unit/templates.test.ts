import { describe, it, expect } from 'vitest';
import { renderLifecycle, type LifecycleKind } from '@/lib/mail/templates';

const ctx = { appUrl: 'https://app.test', prefsUrl: 'https://app.test/email/preferences?u=1&t=2', postalAddress: '1 Main St, Town' };

describe('lifecycle templates', () => {
  it.each(['welcome', 'first_check', 'trial_ending', 'trial_ended', 'payment_failed'] as LifecycleKind[])('%s has text, html, prefs link and address', (k) => {
    const e = renderLifecycle(k, { ...ctx, siteName: 'Acme', siteUrl: 'https://acme.example/', pagesChecked: 12, trialEndsAt: new Date('2026-12-10T00:00:00Z'), siteCount: 3 });
    expect(e.subject.length).toBeGreaterThan(5);
    for (const body of [e.text, e.html]) {
      expect(body).toContain('1 Main St, Town');
      expect(body).toContain('/email/preferences');
    }
    expect(e.html).not.toMatch(/<script/i);
  });
  it('welcome nudges the deploy hook', () => {
    const e = renderLifecycle('welcome', ctx);
    expect(e.text).toContain('curl -fsS -X POST');
    expect(e.subject).toMatch(/Welcome/);
  });
  it('first check lists existing problems and escapes HTML', () => {
    const e = renderLifecycle('first_check', { ...ctx, siteName: 'Acme', siteUrl: 'u', pagesChecked: 3, findings: [{ severity: 'critical', title: 'Your homepage is set to noindex <b>' }, { severity: 'info', title: 'No sitemap' }] });
    expect(e.subject).toBe('First check of Acme: 1 thing worth a look');
    expect(e.text).toContain('[CRITICAL] Your homepage is set to noindex');
    expect(e.text).not.toContain('No sitemap');
    expect(e.html).toContain('&lt;b&gt;');
    expect(renderLifecycle('first_check', { ...ctx, siteName: 'Acme', findings: [] }).subject).toBe('First check of Acme: baseline saved');
  });
  it('trial emails mention paused sites honestly', () => {
    expect(renderLifecycle('trial_ending', { ...ctx, trialEndsAt: new Date('2026-12-10T00:00:00Z'), siteCount: 3 }).text).toMatch(/Thursday, December 10[\s\S]*paused \(not deleted\)/);
    expect(renderLifecycle('trial_ended', { ...ctx, siteCount: 3 }).text).toContain('2 of your 3 sites are paused');
  });
});

describe('guides content', async () => {
  const c = await import('@/lib/content');
  it('parses front matter and draft status', () => {
    const g = c.parseGuide('---\ntitle: "Hello: world"\ndescription: d\nslug: hello-world\nstatus: published\nkeywords:\n  - a\n---\n# Hello\n\nBody', 'x.md')!;
    expect(g).toMatchObject({ title: 'Hello: world', slug: 'hello-world', published: true });
    expect(c.parseGuide('---\ntitle: t\nstatus: DRAFT (pending)\n---\nx', 'y.md')!.published).toBe(false);
    expect(c.parseGuide('# Only H1\n\ntext', 'only-h1.md')!).toMatchObject({ title: 'Only H1', slug: 'only-h1', published: false });
  });
  it('rewrites own links and /blog URLs', () => {
    const html = c.renderMarkdown('# T\n\n[a](https://indexsiren.com/check?utm_source=blog) [b](/blog/seo-ci) [c](/guides/deploy-mistakes) [d](https://example.com/x)');
    expect(html).toContain('href="/check?utm_source=blog"');
    expect(html).toContain('href="/guides/seo-ci"');
    expect(html).toContain('href="/deploy-mistakes"');
    expect(html).toContain('href="https://example.com/x"');
    expect(html).not.toContain('<h1');
  });
  it('the committed content parses', () => {
    const all = c.listGuides();
    expect(all.length).toBeGreaterThan(0);
    for (const g of all) expect(g.title.length).toBeGreaterThan(5);
  });
});
