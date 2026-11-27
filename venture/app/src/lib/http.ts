import { headers } from 'next/headers';

/** Best-effort client IP. Assumes a single trusted reverse proxy that sets X-Forwarded-For. */
export async function clientIp(): Promise<string> {
  const h = await headers();
  const xff = h.get('x-forwarded-for');
  if (xff) return xff.split(',')[0].trim();
  return h.get('x-real-ip') ?? 'unknown';
}
