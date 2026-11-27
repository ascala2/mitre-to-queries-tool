import { describe, it, expect } from 'vitest';
import { buildDigest } from '@/lib/alerts/digest';
import { isValidSlackWebhook } from '@/lib/services/sites';

const issues = [
  ...Array.from({ length: 12 }, (_, i) => ({ rule: 'noindex_added', severity: 'critical', url: `https://a.com/p${i}` })),
  { rule: 'page_404', severity: 'warning', url: 'https://a.com/x' },
  { rule: 'title_changed', severity: 'info', url: 'https://a.com/y' },
];

describe('digest', () => {
  it('summarises in plain English, grouped, with truncated URL lists', () => {
    const d = buildDigest({ siteName: 'Acme', siteUrl: 'https://a.com/', siteLink: 'https://app/s/1', trigger: 'deploy', issues, threshold: 'warning' });
    expect(d.subject).toBe('[Critical] Acme: 12 critical, 1 warning');
    expect(d.text).toContain('CRITICAL: 12 pages became noindex — Google will drop the affected pages from search results');
    expect(d.text).toContain('…and 7 more');
    expect(d.text).toContain('Plus 1 informational change');
    expect(d.slack.text).toContain('*12 pages became noindex*');
    expect(d.html).not.toContain('<script');
  });
  it('critical-only threshold drops warnings', () => {
    const d = buildDigest({ siteName: 'Acme', siteUrl: 'u', siteLink: 'l', trigger: 'scheduled', issues, threshold: 'critical' });
    expect(d.groups.map((g) => g.rule)).toEqual(['noindex_added']);
  });
  it('escapes HTML in URLs', () => {
    const d = buildDigest({ siteName: 'A', siteUrl: 'u', siteLink: 'l', trigger: 'x', issues: [{ rule: 'page_404', severity: 'warning', url: 'https://a.com/<img>' }], threshold: 'warning' });
    expect(d.html).toContain('&lt;img&gt;');
  });
});

describe('slack webhook validation', () => {
  it.each([
    ['https://hooks.slack.com/services/T000/B000/XXXX', true],
    ['http://hooks.slack.com/services/T/B/X', false],
    ['https://hooks.slack.com.evil.com/services/x', false],
    ['https://evil.com/hooks.slack.com/services/x', false],
    ['https://hooks.slack.com:8443/services/x', false],
    ['not a url', false],
  ])('%s -> %s', (u, ok) => expect(isValidSlackWebhook(u)).toBe(ok));
});
