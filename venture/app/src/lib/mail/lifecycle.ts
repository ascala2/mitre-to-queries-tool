/**
 * Lifecycle email sending: idempotent (email_log unique key), respects the user's opt-out for
 * non-transactional kinds, adds List-Unsubscribe headers. Scheduling happens via pg-boss
 * (queue "lifecycle") and the scheduler tick.
 */
import { and, count, eq, gt, lte } from 'drizzle-orm';
import { db, schema } from '../db';
import { appUrl } from '../env';
import { hmac, safeEqual } from '../crypto';
import { getMailer } from './mailer';
import { renderLifecycle, TRANSACTIONAL, type LifecycleKind, type TemplateContext } from './templates';

export function postalAddress(): string {
  return process.env.MAIL_POSTAL_ADDRESS?.trim() || '[Postal address: set MAIL_POSTAL_ADDRESS before sending real email]';
}

/** Signed, non-expiring link to a user's email preferences (no login needed). */
export function prefsToken(userId: string): string {
  return hmac('prefs:' + userId).slice(0, 32);
}
export function prefsUrl(userId: string): string {
  return `${appUrl()}/email/preferences?u=${userId}&t=${prefsToken(userId)}`;
}
export function verifyPrefsToken(userId: string, token: string): boolean {
  return /^[0-9a-f-]{36}$/i.test(userId) && typeof token === 'string' && safeEqual(prefsToken(userId), token);
}

export interface SendResult {
  sent: boolean;
  reason?: 'duplicate' | 'opted_out' | 'no_user';
}

/**
 * Send one lifecycle email at most once per `key`. If sending throws, the key is released so a
 * retry can send it.
 */
export async function sendLifecycle(kind: LifecycleKind, workspaceId: string, key: string, extra: Partial<TemplateContext> = {}): Promise<SendResult> {
  const d = db();
  const [row] = await d
    .select({ user: schema.users })
    .from(schema.workspaces)
    .innerJoin(schema.users, eq(schema.users.id, schema.workspaces.ownerId))
    .where(eq(schema.workspaces.id, workspaceId));
  if (!row) return { sent: false, reason: 'no_user' };
  const user = row.user;
  if (!TRANSACTIONAL[kind] && !user.lifecycleEmails) return { sent: false, reason: 'opted_out' };
  const claimed = await d.insert(schema.emailLog).values({ key, kind, to: user.email }).onConflictDoNothing().returning();
  if (!claimed.length) return { sent: false, reason: 'duplicate' };
  const ctx: TemplateContext = { appUrl: appUrl(), prefsUrl: prefsUrl(user.id), postalAddress: postalAddress(), ...extra };
  const email = renderLifecycle(kind, ctx);
  try {
    await getMailer().send({
      to: user.email,
      ...email,
      // Transactional emails (payment failed) can't be unsubscribed from, so they carry no
      // List-Unsubscribe headers (mailbox providers would show a button that does nothing).
      headers: TRANSACTIONAL[kind]
        ? undefined
        : {
            'List-Unsubscribe': `<${appUrl()}/api/email/unsubscribe?u=${user.id}&t=${prefsToken(user.id)}>`,
            'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
          },
    });
  } catch (e) {
    await d.delete(schema.emailLog).where(eq(schema.emailLog.key, key));
    throw e;
  }
  return { sent: true };
}

async function siteCountFor(workspaceId: string) {
  const [r] = await db().select({ n: count() }).from(schema.sites).where(eq(schema.sites.workspaceId, workspaceId));
  return Number(r?.n ?? 0);
}

/** Day 11 of the trial: remind once. Returns number of emails sent. */
export async function sendTrialEndingReminders(now = new Date()): Promise<number> {
  const soon = new Date(now.getTime() + 3 * 86_400_000);
  const rows = await db()
    .select()
    .from(schema.workspaces)
    .where(and(eq(schema.workspaces.plan, 'agency_trial'), gt(schema.workspaces.trialEndsAt, now), lte(schema.workspaces.trialEndsAt, soon)));
  let n = 0;
  for (const ws of rows) {
    const r = await sendLifecycle('trial_ending', ws.id, `trial_ending:${ws.id}`, { trialEndsAt: ws.trialEndsAt!, siteCount: await siteCountFor(ws.id) });
    if (r.sent) n++;
  }
  return n;
}

export async function sendTrialEnded(workspaceId: string) {
  return sendLifecycle('trial_ended', workspaceId, `trial_ended:${workspaceId}`, { siteCount: await siteCountFor(workspaceId) });
}

export async function setLifecycleEmails(userId: string, enabled: boolean) {
  await db().update(schema.users).set({ lifecycleEmails: enabled }).where(eq(schema.users.id, userId));
}
