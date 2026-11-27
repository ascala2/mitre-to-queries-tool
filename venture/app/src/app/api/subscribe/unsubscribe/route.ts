import { NextResponse } from 'next/server';
import { unsubscribe } from '@/lib/services/subscribers';
import { appUrl } from '@/lib/env';

/** Handles both the form POST and RFC 8058 one-click POST (?s=&t= in the URL). */
export async function POST(req: Request) {
  const u = new URL(req.url);
  const form = await req.formData().catch(() => null);
  const id = String(form?.get('s') ?? u.searchParams.get('s') ?? '');
  const token = String(form?.get('t') ?? u.searchParams.get('t') ?? '');
  const ok = await unsubscribe(id, token);
  return NextResponse.redirect(`${appUrl()}/subscribe/unsubscribe?${ok ? 'done=1' : 'invalid=1'}`, { status: 303 });
}
