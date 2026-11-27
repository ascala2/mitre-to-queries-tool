import net from 'node:net';
import dns from 'node:dns';
import { isTest } from '../env';

/**
 * SSRF guard. Rejects URLs that are not http(s) or that resolve to loopback, private,
 * link-local, CGNAT, multicast, reserved or cloud-metadata ranges. Applied both before a
 * request (assertPublicUrl) and at connect time (guardedLookup, used by the undici Agent)
 * so DNS rebinding and redirects to internal hosts are also blocked.
 */

const blocked = new net.BlockList();
const v4: [string, number][] = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
];
for (const [a, p] of v4) blocked.addSubnet(a, p, 'ipv4');
const v6: [string, number][] = [
  ['::', 128],
  ['::1', 128],
  ['fc00::', 7],
  ['fe80::', 10],
  ['fec0::', 10],
  ['ff00::', 8],
  ['2001:db8::', 32],
  ['100::', 64],
  // IPv4-compatible (deprecated) ::a.b.c.d, and SIIT IPv4-translated ::ffff:0:a.b.c.d
  ['::', 96],
  ['::ffff:0:0:0', 96],
  // Local-use NAT64 prefix (RFC 8215)
  ['64:ff9b:1::', 48],
  // 6to4 relay anycast / Teredo / ORCHID are not needed by a crawler
  ['2001::', 32],
  ['2001:10::', 28],
  ['2002::', 16],
];
for (const [a, p] of v6) blocked.addSubnet(a, p, 'ipv6');

export class SsrfError extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = 'SsrfError';
  }
}

/** Extract an embedded IPv4 from IPv4-mapped / NAT64 / compatible IPv6 forms. */
function embeddedV4(ip: string): string | null {
  const lower = ip.toLowerCase();
  const m = lower.match(/^(?:::ffff:|::ffff:0:|64:ff9b::|::)(\d+\.\d+\.\d+\.\d+)$/);
  if (m) return m[1];
  // hex form e.g. ::ffff:7f00:1
  const h = lower.match(/^(?:::ffff:|64:ff9b::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (h) {
    const a = parseInt(h[1], 16);
    const b = parseInt(h[2], 16);
    return `${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`;
  }
  return null;
}

export function isBlockedIp(ip: string): boolean {
  const fam = net.isIP(ip);
  if (fam === 4) return blocked.check(ip, 'ipv4');
  if (fam === 6) {
    const e = embeddedV4(ip);
    if (e && blocked.check(e, 'ipv4')) return true;
    return blocked.check(ip, 'ipv6');
  }
  return true; // not an IP at all: refuse
}

/** Hosts exempt from the guard. Only honoured when APP_ENV=test. */
export function testAllowedHosts(): Set<string> {
  if (!isTest()) return new Set();
  return new Set(
    (process.env.SSRF_TEST_ALLOW_HOSTS ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
}

function stripBrackets(h: string) {
  return h.startsWith('[') && h.endsWith(']') ? h.slice(1, -1) : h;
}

export type Resolver = (host: string) => Promise<string[]>;

const defaultResolver: Resolver = async (host) => {
  const res = await dns.promises.lookup(host, { all: true, verbatim: true });
  return res.map((r) => r.address);
};

/** Parse + validate a URL is something we are willing to fetch. Throws SsrfError. */
export async function assertPublicUrl(raw: string | URL, resolver: Resolver = defaultResolver): Promise<URL> {
  let u: URL;
  try {
    u = typeof raw === 'string' ? new URL(raw) : raw;
  } catch {
    throw new SsrfError('Invalid URL');
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new SsrfError('Only http and https URLs are allowed');
  if (u.username || u.password) throw new SsrfError('URLs with credentials are not allowed');
  const host = stripBrackets(u.hostname.toLowerCase());
  if (!host) throw new SsrfError('Missing host');
  if (testAllowedHosts().has(host)) return u;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new SsrfError('Internal hostnames are not allowed');
  }
  if (net.isIP(host)) {
    if (isBlockedIp(host)) throw new SsrfError('That address is private or reserved');
    return u;
  }
  let addrs: string[];
  try {
    addrs = await resolver(host);
  } catch {
    throw new SsrfError(`Could not resolve ${host}`);
  }
  if (addrs.length === 0) throw new SsrfError(`Could not resolve ${host}`);
  for (const a of addrs) if (isBlockedIp(a)) throw new SsrfError('That host resolves to a private or reserved address');
  return u;
}

/**
 * dns.lookup-compatible function for undici's connect option. Validates the address that
 * will actually be connected to.
 */
export function guardedLookup(
  hostname: string,
  options: dns.LookupOptions,
  callback: (err: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void,
): void {
  const host = stripBrackets(hostname.toLowerCase());
  const allowed = testAllowedHosts().has(host);
  dns.lookup(host, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, '', 0);
    const list = addresses as dns.LookupAddress[];
    if (!allowed) {
      for (const a of list) {
        if (isBlockedIp(a.address)) {
          return callback(new SsrfError(`Blocked connection to private address for ${host}`) as NodeJS.ErrnoException, '', 0);
        }
      }
    }
    if (options.all) return callback(null, list);
    const first = list[0];
    callback(null, first.address, first.family);
  });
}
