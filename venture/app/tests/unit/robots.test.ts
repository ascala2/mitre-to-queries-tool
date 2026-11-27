import { describe, it, expect } from 'vitest';
import { parseRobots, isAllowed, rulesFor, robotsFromResponse, ALLOW_ALL } from '@/lib/crawler/robots';

const U = (p: string) => `https://example.com${p}`;

describe('robots.txt parsing', () => {
  it('allows everything for empty robots', () => {
    const r = parseRobots('');
    expect(isAllowed(r, 'Googlebot', U('/anything'))).toBe(true);
  });

  it('applies wildcard group', () => {
    const r = parseRobots('User-agent: *\nDisallow: /admin\n');
    expect(isAllowed(r, 'Googlebot', U('/admin/x'))).toBe(false);
    expect(isAllowed(r, 'Googlebot', U('/about'))).toBe(true);
  });

  it('Disallow: / blocks everything except robots.txt itself', () => {
    const r = parseRobots('User-agent: *\nDisallow: /');
    expect(isAllowed(r, 'IndexSirenBot/1.0', U('/'))).toBe(false);
    expect(isAllowed(r, 'IndexSirenBot/1.0', U('/robots.txt'))).toBe(true);
  });

  it('empty Disallow allows all', () => {
    const r = parseRobots('User-agent: *\nDisallow:\n');
    expect(isAllowed(r, 'Googlebot', U('/x'))).toBe(true);
  });

  it('specific agent group overrides *', () => {
    const r = parseRobots('User-agent: *\nDisallow: /\n\nUser-agent: Googlebot\nAllow: /\n');
    expect(isAllowed(r, 'Googlebot', U('/x'))).toBe(true);
    expect(isAllowed(r, 'IndexSirenBot/1.0 (+https://x)', U('/x'))).toBe(false);
  });

  it('does not treat googlebot-image group as googlebot', () => {
    const r = parseRobots('User-agent: Googlebot-Image\nDisallow: /\n');
    expect(isAllowed(r, 'Googlebot', U('/x'))).toBe(true);
  });

  it('matches agent case-insensitively and by product token', () => {
    const r = parseRobots('User-agent: indexsirenbot\nDisallow: /private\n');
    expect(isAllowed(r, 'IndexSirenBot/1.0 (+https://indexsiren.com/bot)', U('/private/a'))).toBe(false);
  });

  it('longest match wins; allow wins ties', () => {
    const r = parseRobots('User-agent: *\nDisallow: /shop\nAllow: /shop/public\nAllow: /x\nDisallow: /x\n');
    expect(isAllowed(r, 'Googlebot', U('/shop/cart'))).toBe(false);
    expect(isAllowed(r, 'Googlebot', U('/shop/public/item'))).toBe(true);
    expect(isAllowed(r, 'Googlebot', U('/x'))).toBe(true);
  });

  it('supports * and $ patterns', () => {
    const r = parseRobots('User-agent: *\nDisallow: /*.pdf$\nDisallow: /*?sort=\n');
    expect(isAllowed(r, 'Googlebot', U('/files/a.pdf'))).toBe(false);
    expect(isAllowed(r, 'Googlebot', U('/files/a.pdf?x=1'))).toBe(true);
    expect(isAllowed(r, 'Googlebot', U('/list?sort=asc'))).toBe(false);
  });

  it('groups consecutive user-agent lines and ignores comments', () => {
    const r = parseRobots('# hi\nUser-agent: a\nUser-agent: b # c\nDisallow: /p\n');
    expect(isAllowed(r, 'a', U('/p'))).toBe(false);
    expect(isAllowed(r, 'b', U('/p'))).toBe(false);
    expect(isAllowed(r, 'c', U('/p'))).toBe(true);
  });

  it('collects sitemaps and crawl-delay', () => {
    const r = parseRobots('Sitemap: https://example.com/s.xml\nUser-agent: *\nCrawl-delay: 3\nDisallow:\n');
    expect(r.sitemaps).toEqual(['https://example.com/s.xml']);
    expect(rulesFor(r, 'x').crawlDelay).toBe(3);
  });

  it('handles CRLF line endings', () => {
    const r = parseRobots('User-agent: *\r\nDisallow: /a\r\n');
    expect(isAllowed(r, 'x', U('/a'))).toBe(false);
  });

  it('interprets status codes per RFC 9309', () => {
    expect(robotsFromResponse(404, null)).toBe(ALLOW_ALL);
    expect(isAllowed(robotsFromResponse(503, null), 'x', U('/'))).toBe(false);
    expect(isAllowed(robotsFromResponse(200, 'User-agent: *\nDisallow: /a'), 'x', U('/b'))).toBe(true);
  });
});
