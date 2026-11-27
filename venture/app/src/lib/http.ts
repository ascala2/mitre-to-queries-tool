import { headers } from 'next/headers';

/**
 * Pick the client IP from an X-Forwarded-For chain, trusting only the right-most `hops`
 * entries (each appended by a proxy we control). Everything to the left is client-supplied
 * and ignored, so prepending fake hops cannot change the result.
 *
 * server.ts (npm start) always appends the TCP peer address, so:
 *   hops = 1: clients connect directly -> right-most entry (the real peer).
 *   hops = 2: one reverse proxy appends the client, then server.ts appends the proxy.
 * Note: under `next dev` / bare `next start` the header is client-controlled (dev only).
 */
export function pickClientIp(xff: string | null | undefined, hops: number): string {
  if (!xff) return 'unknown';
  const parts = xff
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!parts.length) return 'unknown';
  const n = Number.isFinite(hops) && hops >= 1 ? Math.floor(hops) : 1;
  return parts[Math.max(0, parts.length - n)];
}

export function trustedProxyHops(): number {
  const v = Number(process.env.TRUSTED_PROXY_HOPS ?? 1);
  return Number.isFinite(v) && v >= 1 ? Math.floor(v) : 1;
}

/** Client IP for rate limiting. See pickClientIp. */
export async function clientIp(): Promise<string> {
  const h = await headers();
  return pickClientIp(h.get('x-forwarded-for'), trustedProxyHops());
}
