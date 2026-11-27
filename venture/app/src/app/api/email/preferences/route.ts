import { NextResponse } from 'next/server';
import { setLifecycleEmails, verifyPrefsToken } from '@/lib/mail/lifecycle';
import { appUrl } from '@/lib/env';

/** Form target of /email/preferences (works without JS). */
export async function POST(req: Request) {
  const form = await req.formData();
  const userId = String(form.get('u') ?? '');
  const token = String(form.get('t') ?? '');
  if (!verifyPrefsToken(userId, token)) return NextResponse.json({ error: 'Invalid link' }, { status: 400 });
  const enabled = form.get('lifecycle') === 'on';
  await setLifecycleEmails(userId, enabled);
  const q = new URLSearchParams({ u: userId, t: token, saved: '1' });
  return NextResponse.redirect(`${appUrl()}/email/preferences?${q}`, { status: 303 });
}
