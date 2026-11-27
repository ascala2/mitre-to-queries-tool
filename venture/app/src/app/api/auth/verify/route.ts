import { NextResponse } from 'next/server';
import { consumeMagicLink, SESSION_COOKIE, sessionCookieOptions } from '@/lib/auth';
import { appUrl } from '@/lib/env';

export async function POST(req: Request) {
  const form = await req.formData();
  const token = String(form.get('token') ?? '');
  const nextRaw = String(form.get('next') ?? '');
  const next = nextRaw.startsWith('/') && !nextRaw.startsWith('//') ? nextRaw : '/app';
  const res = token ? await consumeMagicLink(token) : null;
  if (!res) return NextResponse.redirect(`${appUrl()}/login?error=expired`, { status: 303 });
  const r = NextResponse.redirect(`${appUrl()}${res.isNew ? '/app/sites/new?welcome=1' : next}`, { status: 303 });
  r.cookies.set(SESSION_COOKIE, res.sessionToken, sessionCookieOptions());
  return r;
}
