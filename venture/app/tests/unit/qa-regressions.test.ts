import { describe, it, expect, afterEach } from 'vitest';
import { pickClientIp } from '@/lib/http';
import { assertProductionConfig } from '@/lib/env';
import { getMailer, resetMailerForTests, DevMailer } from '@/lib/mail/mailer';
import { isBlockedIp, assertPublicUrl } from '@/lib/crawler/ssrf';
import { PLANS, crawlBudgetSeconds, crawlJobExpirySeconds } from '@/lib/plans';
import { sameSiteHost, stripTrackingParams } from '@/lib/crawler/url';
import { readBodyLimited } from '@/lib/crawler/fetcher';
import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';

const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
  resetMailerForTests();
});

describe('H4: client IP from X-Forwarded-For', () => {
  it('uses the right-most trusted hop, ignoring client-supplied entries', () => {
    expect(pickClientIp('1.2.3.4', 1)).toBe('1.2.3.4');
    expect(pickClientIp('6.6.6.6, 1.2.3.4', 1)).toBe('1.2.3.4');
    expect(pickClientIp('9.9.9.9, 6.6.6.6, 1.2.3.4', 1)).toBe('1.2.3.4');
    expect(pickClientIp('6.6.6.6, 5.5.5.5, 10.0.0.2', 2)).toBe('5.5.5.5');
    expect(pickClientIp('5.5.5.5', 3)).toBe('5.5.5.5');
    expect(pickClientIp(null, 1)).toBe('unknown');
    expect(pickClientIp(' , ', 1)).toBe('unknown');
    expect(pickClientIp('1.2.3.4', NaN)).toBe('1.2.3.4');
  });
});

describe('H1: no dev mail in production', () => {
  it('.env.example defaults to production', () => {
    const ex = fs.readFileSync(path.resolve(import.meta.dirname, '../../.env.example'), 'utf8');
    expect(ex).toMatch(/^APP_ENV=production$/m);
  });
  it('refuses to boot in production without a Resend key or real secret', () => {
    process.env.APP_ENV = 'production';
    delete process.env.RESEND_API_KEY;
    process.env.APP_SECRET = 'x'.repeat(32);
    expect(() => assertProductionConfig()).toThrow(/RESEND_API_KEY/);
    process.env.RESEND_API_KEY = 're_x';
    process.env.APP_SECRET = 'change-me-to-a-long-random-string';
    expect(() => assertProductionConfig()).toThrow(/APP_SECRET/);
    process.env.APP_SECRET = 'x'.repeat(32);
    delete process.env.MAIL_POSTAL_ADDRESS;
    expect(() => assertProductionConfig()).toThrow(/MAIL_POSTAL_ADDRESS/);
    process.env.MAIL_POSTAL_ADDRESS = '[Postal address: set MAIL_POSTAL_ADDRESS before sending real email]';
    expect(() => assertProductionConfig()).toThrow(/MAIL_POSTAL_ADDRESS/);
    process.env.MAIL_POSTAL_ADDRESS = 'Acme Ltd, 1 Main Street, Springfield 12345';
    expect(() => assertProductionConfig()).not.toThrow();
  });
  it('unset APP_ENV is production', () => {
    delete process.env.APP_ENV;
    delete process.env.RESEND_API_KEY;
    expect(() => getMailer()).toThrow(/refusing to use DevMailer/);
    expect(() => new DevMailer()).toThrow();
  });
  it('dev and test still get the DevMailer', () => {
    process.env.APP_ENV = 'development';
    delete process.env.RESEND_API_KEY;
    expect(getMailer()).toBeInstanceOf(DevMailer);
  });
});

describe('R4-M1: postal address validation', async () => {
  const { isRealPostalAddress } = await import('@/lib/env');
  it.each([
    ['', false],
    ['TBD', false],
    ['[Postal address: set MAIL_POSTAL_ADDRESS before sending real email]', false],
    ['Your postal address here, 123', false],
    ['123 Example Street, Town', false],
    ['IndexSiren, 1 Main Street, Springfield 12345, USA', true],
    ['Hauptstraße 5, 10115 Berlin, Germany', true],
  ])('%s -> %s', (v, ok) => expect(isRealPostalAddress(v)).toBe(ok));
});

describe('L1: IPv6 forms embedding IPv4', () => {
  it.each(['::7f00:1', '::ffff:0:7f00:1', '::127.0.0.1', '64:ff9b:1::1', '2002:7f00:1::1', '2001:0:4136:e378:8000:63bf:3fff:fdd2'])('blocks %s', (ip) =>
    expect(isBlockedIp(ip)).toBe(true),
  );
  it('blocks the bracketed URL forms', async () => {
    await expect(assertPublicUrl('http://[::127.0.0.1]/', async () => [])).rejects.toThrow();
    await expect(assertPublicUrl('http://[::ffff:0:7f00:1]/', async () => [])).rejects.toThrow();
  });
  it('still allows public mapped / NAT64 addresses', () => {
    expect(isBlockedIp('::ffff:8.8.8.8')).toBe(false);
    expect(isBlockedIp('64:ff9b::808:808')).toBe(false);
  });
});

describe('C1: streamed decompression cap', () => {
  async function* chunks(buf: Buffer) {
    for (let i = 0; i < buf.length; i += 16384) yield buf.subarray(i, i + 16384);
  }
  it.each(['gzip', 'br', 'deflate'])('%s bomb is truncated at the cap', async (enc) => {
    const plain = Buffer.alloc(32 * 1024 * 1024, 0x61);
    const z = enc === 'gzip' ? zlib.gzipSync(plain) : enc === 'br' ? zlib.brotliCompressSync(plain) : zlib.deflateSync(plain);
    const r = await readBodyLimited(chunks(z), enc, 512 * 1024);
    expect(r.buf.length).toBe(512 * 1024);
    expect(r.truncated).toBe(true);
  });
  it('raw bodies are capped too, small bodies pass through', async () => {
    const r = await readBodyLimited(chunks(Buffer.alloc(3 * 1024 * 1024)), undefined, 1024 * 1024);
    expect(r.buf.length).toBe(1024 * 1024);
    const ok = await readBodyLimited(chunks(zlib.gzipSync(Buffer.from('hello'))), 'gzip', 1024);
    expect(ok.buf.toString()).toBe('hello');
    expect(ok.truncated).toBe(false);
  });
});

describe('H5: crawl time budget vs job expiry', () => {
  it('job expiry always exceeds the crawl budget, scaled by page cap', () => {
    for (const p of Object.values(PLANS)) expect(crawlJobExpirySeconds(p)).toBeGreaterThan(crawlBudgetSeconds(p));
    expect(crawlBudgetSeconds(PLANS.studio)).toBeGreaterThan(5000 / 2); // 5,000 pages at 2 req/s
    expect(crawlJobExpirySeconds(PLANS.studio)).toBeGreaterThan(1800); // the old fixed 30 min was too short
  });
});

describe('H2: same-site hosts and URL hygiene', () => {
  it('treats apex and www as the same site', () => {
    expect(sameSiteHost('example.com', 'www.example.com')).toBe(true);
    expect(sameSiteHost('WWW.example.com', 'example.com')).toBe(true);
    expect(sameSiteHost('blog.example.com', 'example.com')).toBe(false);
    expect(sameSiteHost('example.com:8080', 'www.example.com')).toBe(false);
  });
  it('strips tracking params', () => {
    expect(stripTrackingParams('https://a.com/x?utm_source=y&id=3&fbclid=z')).toBe('https://a.com/x?id=3');
    expect(stripTrackingParams('https://a.com/x?utm_source=y')).toBe('https://a.com/x');
    expect(stripTrackingParams('https://a.com/x?id=3')).toBe('https://a.com/x?id=3');
  });
});
