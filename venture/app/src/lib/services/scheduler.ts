import { and, eq, lte } from 'drizzle-orm';
import { db, schema } from '../db';
import { activeSiteIds, isCrawlDue } from '../plans';
import { limitsFor } from './workspace';
import { requestCrawl } from './crawls';
import { track } from '../events';
import { sendTrialEnded } from '../mail/lifecycle';

/** Downgrade expired agency trials to free. Returns number downgraded. */
export async function expireTrials(now = new Date()): Promise<number> {
  const rows = await db()
    .update(schema.workspaces)
    .set({ plan: 'free' })
    .where(and(eq(schema.workspaces.plan, 'agency_trial'), lte(schema.workspaces.trialEndsAt, now)))
    .returning({ id: schema.workspaces.id });
  for (const r of rows) {
    await track('trial_expired', { workspaceId: r.id });
    await sendTrialEnded(r.id).catch((e) => console.error('[lifecycle] trial_ended email failed', e));
  }
  return rows.length;
}

/** Enqueue scheduled crawls for every active site that is due. */
export async function scheduleDueCrawls(now = new Date()): Promise<number> {
  const d = db();
  const workspaces = await d.select().from(schema.workspaces);
  let n = 0;
  for (const ws of workspaces) {
    const limits = limitsFor(ws);
    const list = await d.select().from(schema.sites).where(eq(schema.sites.workspaceId, ws.id));
    const active = activeSiteIds(list, limits);
    for (const s of list) {
      if (!active.has(s.id) || !isCrawlDue(limits, s.lastCrawlAt, now)) continue;
      const { reused } = await requestCrawl(s.id, 'scheduled');
      if (!reused) n++;
    }
  }
  return n;
}
