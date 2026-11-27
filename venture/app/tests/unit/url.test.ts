import { describe, it, expect } from 'vitest';
import { normalizeUrl, sameDocumentKey, matchesIgnore, globToRegex } from '@/lib/crawler/url';

describe('url helpers', () => {
  it('normalizes', () => {
    expect(normalizeUrl('HTTPS://Example.COM:443/a#frag')).toBe('https://example.com/a');
    expect(normalizeUrl('/b?x=1', 'http://example.com/a')).toBe('http://example.com/b?x=1');
    expect(normalizeUrl('mailto:x@y')).toBeNull();
    expect(normalizeUrl('::::')).toBeNull();
  });
  it('sameDocumentKey ignores scheme and trailing slash', () => {
    expect(sameDocumentKey('http://a.com/x/')).toBe(sameDocumentKey('https://a.com/x'));
    expect(sameDocumentKey('https://a.com/')).toBe(sameDocumentKey('https://a.com'));
    expect(sameDocumentKey('https://a.com/x')).not.toBe(sameDocumentKey('https://b.com/x'));
  });
  it('glob ignore patterns', () => {
    expect(matchesIgnore('https://a.com/tag/seo', ['/tag/*'])).toBe(true);
    expect(matchesIgnore('https://a.com/tag/seo/page/2', ['/tag/*'])).toBe(false);
    expect(matchesIgnore('https://a.com/tag/seo/page/2', ['/tag/**'])).toBe(true);
    expect(matchesIgnore('https://a.com/x?utm_source=y', ['**?utm_*'])).toBe(true);
    expect(matchesIgnore('https://a.com/blog', ['https://a.com/blog'])).toBe(true);
    expect(matchesIgnore('https://a.com/blog', [])).toBe(false);
    expect(matchesIgnore('https://a.com/blog', ['  '])).toBe(false);
    expect(globToRegex('/a.b').test('/aXb')).toBe(false);
  });
});
