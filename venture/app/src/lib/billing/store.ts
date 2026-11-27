import { desc, eq } from 'drizzle-orm';
import { db, schema } from '../db';
import { track } from '../events';
import { getMailer } from '../mail/mailer';
import { appUrl } from '../env';
import { BRAND } from '../brand';
import type { BillingStore } from './index';

export const dbBillingStore: BillingStore & { releaseEvent(id: string): Promise<void> } = {
  async claimEvent(id, type) {
    const rows = await db().insert(schema.stripeEvents).values({ id, type }).onConflictDoNothing().returning();
    return rows.length > 0;
  },
  async releaseEvent(id) {
    await db().delete(schema.stripeEvents).where(eq(schema.stripeEvents.id, id));
  },
  async findWorkspace(q) {
    const d = db();
    const W = schema.workspaces;
    if (q.id && /^[0-9a-f-]{36}$/i.test(q.id)) {
      const [w] = await d.select().from(W).where(eq(W.id, q.id));
      if (w) return w;
    }
    if (q.subscriptionId) {
      const [w] = await d.select().from(W).where(eq(W.stripeSubscriptionId, q.subscriptionId));
      if (w) return w;
    }
    if (q.customerId) {
      // Stripe customer ids are 1:1 with workspaces; if stale duplicates exist, prefer the newest.
      const [w] = await d.select().from(W).where(eq(W.stripeCustomerId, q.customerId)).orderBy(desc(W.createdAt)).limit(1);
      if (w) return w;
    }
    return null;
  },
  async updateWorkspace(id, patch) {
    await db().update(schema.workspaces).set(patch).where(eq(schema.workspaces.id, id));
  },
  async track(name, workspaceId, props) {
    await track(name, { workspaceId, props });
  },
  async notifyPaymentFailed(workspaceId) {
    const d = db();
    const [row] = await d
      .select({ email: schema.users.email })
      .from(schema.workspaces)
      .innerJoin(schema.users, eq(schema.users.id, schema.workspaces.ownerId))
      .where(eq(schema.workspaces.id, workspaceId));
    if (!row) return;
    await getMailer().send({
      to: row.email,
      subject: `${BRAND.name}: payment failed`,
      text: `Your latest ${BRAND.name} payment didn't go through. Monitoring continues for now; please update your card: ${appUrl()}/app/billing`,
    });
  },
};
