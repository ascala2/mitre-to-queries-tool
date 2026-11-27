import { NextResponse } from 'next/server';
import { normalizeEmail, sendMagicLink } from '@/lib/auth';
import { rateLimit } from '@/lib/ratelimit';
import { clientIp } from '@/lib/http';
import { hmac } from '@/lib/crypto';

export async function POST(req: Request) {
  let email: string | null = null;
  let next: string | undefined;
  try {
    const body = await req.json();
    email = normalizeEmail(String(body?.email ?? ''));
    next = typeof body?.next === 'string' ? body.next : undefined;
  } catch {
    /* fallthrough */
  }
  if (!email) return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 });
  const ip = hmac('ip:' + (await clientIp())).slice(0, 32);
  const [a, b] = await Promise.all([rateLimit(`login:e:${email}`, 5, 3600), rateLimit(`login:ip:${ip}`, 20, 3600)]);
  if (!a.allowed || !b.allowed) return NextResponse.json({ error: 'Too many sign-in requests. Try again in an hour.' }, { status: 429 });
  await sendMagicLink(email, next);
  return NextResponse.json({ ok: true });
}
