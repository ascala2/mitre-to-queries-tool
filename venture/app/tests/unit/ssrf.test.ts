import { describe, it, expect, afterEach } from 'vitest';
import { assertPublicUrl, isBlockedIp, SsrfError } from '@/lib/crawler/ssrf';

const resolveTo = (...ips: string[]) => async () => ips;

describe('isBlockedIp', () => {
  it.each([
    '127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254',
    '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '::1', '::', 'fe80::1', 'fd00:ec2::254',
    '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:169.254.169.254', '64:ff9b::10.0.0.1', 'not-an-ip',
  ])('blocks %s', (ip) => expect(isBlockedIp(ip)).toBe(true));

  it.each(['8.8.8.8', '1.1.1.1', '172.32.0.1', '93.184.216.34', '2606:4700:4700::1111'])('allows %s', (ip) =>
    expect(isBlockedIp(ip)).toBe(false),
  );
});

describe('assertPublicUrl', () => {
  afterEach(() => {
    delete process.env.SITEDRIFT_ENV;
    delete process.env.SSRF_TEST_ALLOW_HOSTS;
  });

  it('accepts public hosts', async () => {
    const u = await assertPublicUrl('https://example.com/a', resolveTo('93.184.216.34'));
    expect(u.hostname).toBe('example.com');
  });

  it('rejects non-http schemes', async () => {
    await expect(assertPublicUrl('file:///etc/passwd', resolveTo('1.1.1.1'))).rejects.toThrow(SsrfError);
    await expect(assertPublicUrl('gopher://x', resolveTo('1.1.1.1'))).rejects.toThrow(SsrfError);
  });

  it('rejects credentials in URL', async () => {
    await expect(assertPublicUrl('http://user:pw@example.com', resolveTo('1.1.1.1'))).rejects.toThrow(/credentials/);
  });

  it('rejects private IP literals, including decimal/hex forms', async () => {
    for (const u of ['http://127.0.0.1/', 'http://2130706433/', 'http://0x7f000001/', 'http://[::1]/', 'http://169.254.169.254/latest/meta-data']) {
      await expect(assertPublicUrl(u, resolveTo('8.8.8.8'))).rejects.toThrow(SsrfError);
    }
  });

  it('rejects hosts resolving to private ranges (any record)', async () => {
    await expect(assertPublicUrl('http://evil.example', resolveTo('93.184.216.34', '10.0.0.5'))).rejects.toThrow(/private/);
  });

  it('rejects localhost names', async () => {
    await expect(assertPublicUrl('http://localhost:3000', resolveTo('8.8.8.8'))).rejects.toThrow(SsrfError);
    await expect(assertPublicUrl('http://foo.internal', resolveTo('8.8.8.8'))).rejects.toThrow(SsrfError);
  });

  it('rejects unresolvable hosts', async () => {
    await expect(assertPublicUrl('http://nope.example', async () => { throw new Error('ENOTFOUND'); })).rejects.toThrow(/resolve/);
  });

  it('test allow-list only applies when SITEDRIFT_ENV=test', async () => {
    process.env.SSRF_TEST_ALLOW_HOSTS = '127.0.0.1,localhost';
    process.env.SITEDRIFT_ENV = 'production';
    await expect(assertPublicUrl('http://127.0.0.1:4010/', resolveTo())).rejects.toThrow(SsrfError);
    process.env.SITEDRIFT_ENV = 'development';
    await expect(assertPublicUrl('http://127.0.0.1:4010/', resolveTo())).rejects.toThrow(SsrfError);
    process.env.SITEDRIFT_ENV = 'test';
    await expect(assertPublicUrl('http://127.0.0.1:4010/', resolveTo())).resolves.toBeInstanceOf(URL);
    await expect(assertPublicUrl('http://10.0.0.1/', resolveTo())).rejects.toThrow(SsrfError);
  });
});
