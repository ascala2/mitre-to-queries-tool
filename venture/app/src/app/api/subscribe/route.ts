import { NextResponse } from 'next/server';
import { requestSubscription } from '@/lib/services/subscribers';
import { UserError } from '@/lib/services/sites';
import { clientIp } from '@/lib/http';
import { appUrl } from '@/lib/env';

/** Form POST (works without JS) -> redirect back to the page with a status. */
export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  const email = String(form?.get('email') ?? '');
  const back = String(form?.get('back') ?? '/deploy-mistakes');
  const path = back.startsWith('/') && !back.startsWith('//') ? back : '/deploy-mistakes';
  let q: string;
  try {
    const r = await requestSubscription(email, await clientIp());
    q = r === 'already' ? 'subscribed=already' : 'subscribed=check-email';
  } catch (e) {
    if (!(e instanceof UserError)) console.error('[subscribe]', e);
    q = `subscribeError=${encodeURIComponent(e instanceof UserError ? e.message : 'Something went wrong')}`;
  }
  return NextResponse.redirect(`${appUrl()}${path}?${q}#subscribe`, { status: 303 });
}
