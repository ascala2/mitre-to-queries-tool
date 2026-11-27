import { NextResponse } from 'next/server';
import { setLifecycleEmails, verifyPrefsToken } from '@/lib/mail/lifecycle';

/** RFC 8058 one-click unsubscribe (List-Unsubscribe-Post). Turns off lifecycle emails. */
export async function POST(req: Request) {
  const u = new URL(req.url);
  const userId = u.searchParams.get('u') ?? '';
  const token = u.searchParams.get('t') ?? '';
  if (!verifyPrefsToken(userId, token)) return NextResponse.json({ error: 'Invalid link' }, { status: 400 });
  await setLifecycleEmails(userId, false);
  return NextResponse.json({ ok: true });
}
