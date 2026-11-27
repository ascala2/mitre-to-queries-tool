import { NextResponse } from 'next/server';
import { confirmSubscription } from '@/lib/services/subscribers';
import { appUrl } from '@/lib/env';

export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  const ok = await confirmSubscription(String(form?.get('token') ?? ''));
  return NextResponse.redirect(`${appUrl()}/subscribe/confirm?${ok ? 'done=1' : 'invalid=1'}`, { status: 303 });
}
