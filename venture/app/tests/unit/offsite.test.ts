import { describe, it, expect, afterEach } from 'vitest';
import { crawlSite, type FetchKind } from '@/lib/crawler/crawl';
import type { FetchResult } from '@/lib/crawler/fetcher';
import { diffCrawls } from '@/lib/diff/engine';
import { auditCrawl } from '@/lib/diff/audit';
import { groupIssues, sentence } from '@/lib/diff/summarize';
import { sameRegistrableDomain, registrableDomain } from '@/lib/crawler/url';
import { assertSupportedServer } from '@/lib/env';

/** In-memory web: host -> behaviour. No network. */
function fakeWeb(routes: { redirectAll?: Record<string, string> }) {
  const page = (url: string, links: string[]) =>
    `<html><head><title>T ${new URL(url).pathname}</title><link rel="canonical" href="${url}"></head><body><h1>H</h1>${links.map((l) => `<a href="${l}">x</a>`).join('')}</body></html>`;
  return async (url: string, _kind: FetchKind): Promise<FetchResult> => {
    const u = new URL(url);
    const chain: { url: string; status: number }[] = [];
    let cur = u;
    for (let i = 0; i < 5; i++) {
      const target = routes.redirectAll?.[cur.host];
      if (!target) break;
      chain.push({ url: cur.toString(), status: 301 });
      cur = new URL(cur.pathname + cur.search, target);
    }
    const base = { requestedUrl: url, finalUrl: cur.toString(), redirectChain: chain, error: null };
    if (cur.pathname === '/robots.txt') return { ...base, status: 200, headers: { 'content-type': 'text/plain' }, body: 'User-agent: *\nDisallow:\n' };
    if (cur.pathname === '/sitemap.xml') return { ...base, status: 404, headers: {}, body: 'nf' };
    const o = cur.origin;
    return { ...base, status: 200, headers: { 'content-type': 'text/html' }, body: page(cur.toString(), [`${o}/a`, `${o}/b`]) };
  };
}

describe('registrable domain', () => {
  it('uses the public suffix list', () => {
    expect(registrableDomain('www.example.co.uk')).toBe('example.co.uk');
    expect(registrableDomain('alice.github.io')).toBe('alice.github.io');
    expect(sameRegistrableDomain('example.com', 'www.example.com')).toBe(true);
    expect(sameRegistrableDomain('shop.example.co.uk:8443', 'example.co.uk')).toBe(true);
    expect(sameRegistrableDomain('example.com', 'example.net')).toBe(false);
    expect(sameRegistrableDomain('alice.github.io', 'bob.github.io')).toBe(false);
    expect(sameRegistrableDomain('93.184.215.14', '93.184.215.15')).toBe(false);
    expect(sameRegistrableDomain('localhost', '127.0.0.1')).toBe(true);
  });
});

describe('R2-H1: start URL redirecting to another site', () => {
  it('adopts a same-domain redirect (apex -> www) at baseline', async () => {
    const r = await crawlSite({ startUrl: 'http://acme.example/', maxPages: 10, rps: 50, fetcher: fakeWeb({ redirectAll: { 'acme.example': 'http://www.acme.example' } }) });
    expect(r.site.effectiveUrl).toBe('http://www.acme.example/');
    expect(r.pages.filter((p) => p.status === 200).length).toBeGreaterThanOrEqual(3);
  });

  it('does NOT adopt a redirect to a different registrable domain; records it instead', async () => {
    const r = await crawlSite({ startUrl: 'http://acme.example/', maxPages: 10, rps: 50, fetcher: fakeWeb({ redirectAll: { 'acme.example': 'http://other-brand.example' } }) });
    expect(r.site.effectiveUrl).toBeNull();
    expect(r.site.startFinalUrl).toBe('http://other-brand.example/');
    expect(r.notes.join(' ')).toMatch(/different domain/);
    expect(r.pages.every((p) => new URL(p.url).host === 'acme.example')).toBe(true);
    const a = auditCrawl('http://acme.example/', r);
    expect(a.findings.some((f) => f.rule === 'redirects_offsite')).toBe(true);
  });

  it('raises CRITICAL when a monitored site (added as final host) starts redirecting to another domain', async () => {
    const base = await crawlSite({ startUrl: 'http://www.acme.example/', maxPages: 10, rps: 50, fetcher: fakeWeb({}) });
    const cur = await crawlSite({
      startUrl: 'http://www.acme.example/',
      maxPages: 10,
      rps: 50,
      seedUrls: base.pages.map((p) => p.url),
      fetcher: fakeWeb({ redirectAll: { 'www.acme.example': 'http://parked-domains.example' } }),
    });
    const changes = diffCrawls(base, cur);
    const off = changes.find((c) => c.rule === 'site_redirects_offsite')!;
    expect(off.severity).toBe('critical');
    expect(off.after).toBe('parked-domains.example');
    // the baseline pages are still checked and show up as redirects too
    expect(changes.filter((c) => c.rule === 'page_redirects').length).toBeGreaterThanOrEqual(2);
    expect(sentence(groupIssues(changes).find((g) => g.rule === 'site_redirects_offsite')!)).toMatch(/^The site now redirects to parked-domains\.example — /);
  });

  it('raises CRITICAL and keeps crawling the adopted host when a bare-domain site moves elsewhere', async () => {
    const baseWeb = fakeWeb({ redirectAll: { 'acme.example': 'http://www.acme.example' } });
    const base = await crawlSite({ startUrl: 'http://acme.example/', maxPages: 10, rps: 50, fetcher: baseWeb });
    expect(base.site.effectiveUrl).toBe('http://www.acme.example/');
    const moved = fakeWeb({ redirectAll: { 'acme.example': 'http://www.acme.example', 'www.acme.example': 'http://hijacked.example' } });
    const cur = await crawlSite({
      startUrl: 'http://acme.example/',
      maxPages: 10,
      rps: 50,
      seedUrls: base.pages.map((p) => p.url),
      baselineEffectiveUrl: base.site.effectiveUrl,
      fetcher: moved,
    });
    expect(cur.site.effectiveUrl).toBe('http://www.acme.example/'); // not re-homed to hijacked.example
    expect(cur.pages.some((p) => new URL(p.url).host === 'hijacked.example')).toBe(false);
    const changes = diffCrawls(base, cur);
    expect(changes.find((c) => c.rule === 'site_redirects_offsite')?.severity).toBe('critical');
  });

  it('CRITICAL when the adopted host changes within the same domain; no alert when nothing changed', async () => {
    const base = await crawlSite({ startUrl: 'http://acme.example/', maxPages: 10, rps: 50, fetcher: fakeWeb({ redirectAll: { 'acme.example': 'http://www.acme.example' } }) });
    const same = await crawlSite({ startUrl: 'http://acme.example/', maxPages: 10, rps: 50, baselineEffectiveUrl: base.site.effectiveUrl, fetcher: fakeWeb({ redirectAll: { 'acme.example': 'http://www.acme.example' } }) });
    expect(diffCrawls(base, same).filter((c) => c.rule === 'site_redirects_offsite')).toHaveLength(0);
    const shop = await crawlSite({ startUrl: 'http://acme.example/', maxPages: 10, rps: 50, baselineEffectiveUrl: base.site.effectiveUrl, fetcher: fakeWeb({ redirectAll: { 'acme.example': 'http://shop.acme.example' } }) });
    expect(shop.site.effectiveUrl).toBe('http://www.acme.example/');
    expect(diffCrawls(base, shop).find((c) => c.rule === 'site_redirects_offsite')?.after).toBe('shop.acme.example');
  });
});

describe('R2-L1: bare next start refused in production', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });
  it('requires the server.ts marker in production only', () => {
    process.env.APP_ENV = 'production';
    delete process.env.INDEXSIREN_SERVER;
    expect(() => assertSupportedServer()).toThrow(/npm start/);
    process.env.INDEXSIREN_SERVER = 'server.ts';
    expect(() => assertSupportedServer()).not.toThrow();
    process.env.APP_ENV = 'development';
    delete process.env.INDEXSIREN_SERVER;
    expect(() => assertSupportedServer()).not.toThrow();
  });
});

describe('off-domain at add', () => {
  it('offsiteRedirectTarget', async () => {
    const { offsiteRedirectTarget } = await import('@/lib/crawler/url');
    expect(offsiteRedirectTarget('acme.example', { startFinalUrl: 'https://new-brand.example/home', effectiveUrl: null })).toBe('https://new-brand.example/');
    expect(offsiteRedirectTarget('acme.example', { startFinalUrl: 'https://www.acme.example/', effectiveUrl: null })).toBeNull();
    expect(offsiteRedirectTarget('acme.example', { startFinalUrl: 'https://www.acme.example/', effectiveUrl: 'https://www.acme.example/' })).toBeNull();
    expect(offsiteRedirectTarget('acme.example', null)).toBeNull();
    expect(offsiteRedirectTarget('acme.example', { startFinalUrl: null, effectiveUrl: null })).toBeNull();
  });
});
