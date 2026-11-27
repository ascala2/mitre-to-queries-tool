import { db, schema } from './db';

export type EventName =
  | 'signup'
  | 'login'
  | 'site_added'
  | 'crawl_completed'
  | 'checkout_started'
  | 'subscription_active'
  | 'subscription_canceled'
  | 'payment_failed'
  | 'instant_check_run'
  | 'trial_expired'
  | 'subscribe_requested'
  | 'subscribe_confirmed';

/** Internal product analytics. Never throws. */
export async function track(name: EventName, o: { workspaceId?: string | null; userId?: string | null; props?: Record<string, unknown> } = {}) {
  try {
    await db().insert(schema.events).values({ name, workspaceId: o.workspaceId ?? null, userId: o.userId ?? null, props: o.props ?? {} });
  } catch (e) {
    console.error('[events] failed to record', name, e);
  }
}
