import { NextResponse } from 'next/server';
import { applyStripeEvent, verifyWebhook } from '@/lib/billing';
import { dbBillingStore } from '@/lib/billing/store';

export async function POST(req: Request) {
  const raw = await req.text();
  let event;
  try {
    event = verifyWebhook(raw, req.headers.get('stripe-signature'));
  } catch (e) {
    return NextResponse.json({ error: `Webhook signature verification failed: ${(e as Error).message}` }, { status: 400 });
  }
  try {
    const r = await applyStripeEvent(event, dbBillingStore);
    return NextResponse.json({ received: true, ...r });
  } catch (e) {
    console.error('[stripe webhook]', e);
    await dbBillingStore.releaseEvent(event.id).catch(() => {});
    return NextResponse.json({ error: 'Processing failed' }, { status: 500 });
  }
}
