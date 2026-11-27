/** Checklist / newsletter sign-ups with double opt-in. */
import { eq } from 'drizzle-orm';
import { db, schema } from '../db';
import { appUrl } from '../env';
import { hmac, randomToken, safeEqual, sha256 } from '../crypto';
import { getMailer, esc } from '../mail/mailer';
import { postalAddress } from '../mail/lifecycle';
import { normalizeEmail } from '../auth';
import { rateLimit } from '../ratelimit';
import { track } from '../events';
import { BRAND } from '../brand';
import { UserError } from './sites';

export const unsubscribeToken = (id: string) => hmac('sub-unsub:' + id).slice(0, 32);
export const unsubscribeUrl = (id: string) => `${appUrl()}/subscribe/unsubscribe?s=${id}&t=${unsubscribeToken(id)}`;

/** Error codes shown on the page as fixed messages (never free text from the URL). */
export type SubscribeErrorCode = 'invalid_email' | 'rate_limited' | 'error';
export const SUBSCRIBE_ERRORS: Record<SubscribeErrorCode, string> = {
  invalid_email: 'Enter a valid email address.',
  rate_limited: 'Too many requests. Please try again later.',
  error: 'Something went wrong. Please try again.',
};
export class SubscribeError extends UserError {
  constructor(public code: SubscribeErrorCode) {
    super(SUBSCRIBE_ERRORS[code]);
  }
}

/**
 * Request a subscription. Always resolves to 'sent' for valid input, whether or not the address
 * is already confirmed (no enumeration); already-confirmed addresses get no new email.
 */
export async function requestSubscription(rawEmail: string, ip: string, source = 'deploy-mistakes'): Promise<'sent'> {
  const email = normalizeEmail(rawEmail);
  if (!email) throw new SubscribeError('invalid_email');
  const ipHash = hmac('ip:' + ip).slice(0, 32);
  const [a, b] = await Promise.all([rateLimit(`sub:ip:${ipHash}`, 5, 3600), rateLimit(`sub:e:${email}`, 3, 86400)]);
  if (!a.allowed || !b.allowed) throw new SubscribeError('rate_limited');
  const d = db();
  const [existing] = await d.select().from(schema.subscribers).where(eq(schema.subscribers.email, email));
  if (existing?.status === 'confirmed') return 'sent';
  const token = randomToken();
  let id: string;
  if (existing) {
    await d.update(schema.subscribers).set({ status: 'pending', confirmTokenHash: sha256(token), source }).where(eq(schema.subscribers.id, existing.id));
    id = existing.id;
  } else {
    const [row] = await d.insert(schema.subscribers).values({ email, source, confirmTokenHash: sha256(token), ipHash }).returning();
    id = row.id;
  }
  const link = `${appUrl()}/subscribe/confirm?token=${token}`;
  const unsub = unsubscribeUrl(id);
  await getMailer().send({
    to: email,
    subject: 'Confirm: send me the deploy-mistakes checklist',
    text: `Someone (hopefully you) asked for the ${BRAND.name} deploy-mistakes checklist and occasional updates.\n\nConfirm here: ${link}\n\nIf it wasn't you, ignore this email and nothing happens.\n\n--\n${BRAND.name} · ${postalAddress()}\nUnsubscribe: ${unsub}\n`,
    html: `<div style="font-family:system-ui,sans-serif;max-width:560px;color:#0f172a"><p>Someone (hopefully you) asked for the ${BRAND.name} deploy-mistakes checklist and occasional updates.</p><p><a href="${esc(link)}" style="display:inline-block;background:#0f172a;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">Confirm my email</a></p><p style="color:#64748b">If it wasn't you, ignore this email and nothing happens.</p><hr style="border:none;border-top:1px solid #e2e8f0"><p style="color:#64748b;font-size:12px">${BRAND.name} · ${esc(postalAddress())}<br><a href="${esc(unsub)}" style="color:#64748b">Unsubscribe</a></p></div>`,
    headers: { 'List-Unsubscribe': `<${appUrl()}/api/subscribe/unsubscribe?s=${id}&t=${unsubscribeToken(id)}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  });
  await track('subscribe_requested', { props: { source } });
  return 'sent';
}

export async function confirmSubscription(token: string): Promise<boolean> {
  if (!token) return false;
  const rows = await db()
    .update(schema.subscribers)
    .set({ status: 'confirmed', confirmedAt: new Date(), confirmTokenHash: null })
    .where(eq(schema.subscribers.confirmTokenHash, sha256(token)))
    .returning();
  if (!rows.length) return false;
  await track('subscribe_confirmed', { props: { source: rows[0].source } });
  return true;
}

export async function unsubscribe(id: string, token: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(id) || !safeEqual(unsubscribeToken(id), token)) return false;
  await db().update(schema.subscribers).set({ status: 'unsubscribed', confirmTokenHash: null }).where(eq(schema.subscribers.id, id));
  return true;
}
