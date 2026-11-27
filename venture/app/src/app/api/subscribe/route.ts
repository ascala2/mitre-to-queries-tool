import { NextResponse } from 'next/server';
import { requestSubscription, SubscribeError } from '@/lib/services/subscribers';
import { clientIp } from '@/lib/http';
import { appUrl } from '@/lib/env';

/**
 * Form POST (works without JS) -> redirect back with a status. The response is identical for new
 * and already-subscribed addresses; errors are passed as fixed codes, never as free text.
 */
export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  const email = String(form?.get('email') ?? '');
  const back = String(form?.get('back') ?? '/deploy-mistakes');
  const path = back.startsWith('/') && !back.startsWith('//') ? back : '/deploy-mistakes';
  let q: string;
  try {
    await requestSubscription(email, await clientIp());
    q = 'subscribed=check-email';
  } catch (e) {
    if (!(e instanceof SubscribeError)) console.error('[subscribe]', e);
    q = `subscribeError=${e instanceof SubscribeError ? e.code : 'error'}`;
  }
  return NextResponse.redirect(`${appUrl()}${path}?${q}#subscribe`, { status: 303 });
}
