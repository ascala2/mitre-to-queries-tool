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

export async function requestSubscription(rawEmail: string, ip: string, source = 'deploy-mistakes'): Promise<'sent' | 'already'> {
  const email = normalizeEmail(rawEmail);
  if (!email) throw new UserError('Enter a valid email address.');
  const ipHash = hmac('ip:' + ip).slice(0, 32);
  const [a, b] = await Promise.all([rateLimit(`sub:ip:${ipHash}`, 5, 3600), rateLimit(`sub:e:${email}`, 3, 86400)]);
  if (!a.allowed || !b.allowed) throw new UserError('Too many requests. Please try again later.');
  const d = db();
  const [existing] = await d.select().from(schema.subscribers).where(eq(schema.subscribers.email, email));
  if (existing?.status === 'confirmed') return 'already';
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
