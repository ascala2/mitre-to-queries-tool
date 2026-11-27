import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { db, schema } from '../db';
import { randomToken, sha256 } from '../crypto';
import { appUrl } from '../env';
import { getMailer, esc } from '../mail/mailer';
import { track } from '../events';
import { TRIAL_DAYS } from '../plans';
import { BRAND } from '../brand';

export const SESSION_COOKIE = 'is_session';
const SESSION_DAYS = 30;
const LINK_MINUTES = 20;

export function normalizeEmail(e: string): string | null {
  const v = e.trim().toLowerCase();
  if (v.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return null;
  return v;
}

export async function sendMagicLink(email: string, next?: string) {
  const token = randomToken();
  await db()
    .insert(schema.magicLinks)
    .values({ email, tokenHash: sha256(token), expiresAt: new Date(Date.now() + LINK_MINUTES * 60_000) });
  const q = new URLSearchParams({ token });
  if (next && next.startsWith('/') && !next.startsWith('//')) q.set('next', next);
  const link = `${appUrl()}/auth/verify?${q}`;
  await getMailer().send({
    to: email,
    subject: `Your ${BRAND.name} sign-in link`,
    text: `Sign in to ${BRAND.name}:\n\n${link}\n\nThis link expires in ${LINK_MINUTES} minutes and can be used once. If you didn't request it, ignore this email.`,
    html: `<p>Sign in to ${BRAND.name}:</p><p><a href="${esc(link)}">Sign in</a></p><p style="color:#666">This link expires in ${LINK_MINUTES} minutes and can be used once. If you didn't request it, ignore this email.</p>`,
  });
}

/** Consume a magic-link token; create user+workspace on first sign-in. Returns session token. */
export async function consumeMagicLink(token: string): Promise<{ sessionToken: string; userId: string; isNew: boolean } | null> {
  const d = db();
  const now = new Date();
  const [link] = await d
    .update(schema.magicLinks)
    .set({ usedAt: now })
    .where(and(eq(schema.magicLinks.tokenHash, sha256(token)), isNull(schema.magicLinks.usedAt), gt(schema.magicLinks.expiresAt, now)))
    .returning();
  if (!link) return null;

  let isNew = false;
  let [user] = await d.select().from(schema.users).where(eq(schema.users.email, link.email));
  if (!user) {
    isNew = true;
    [user] = await d.insert(schema.users).values({ email: link.email }).onConflictDoNothing().returning();
    if (!user) [user] = await d.select().from(schema.users).where(eq(schema.users.email, link.email));
    else {
      const [ws] = await d
        .insert(schema.workspaces)
        .values({
          name: link.email.split('@')[1] ?? 'My workspace',
          ownerId: user.id,
          plan: 'agency_trial',
          trialEndsAt: new Date(Date.now() + TRIAL_DAYS * 86_400_000),
        })
        .returning();
      await d.insert(schema.memberships).values({ userId: user.id, workspaceId: ws.id, role: 'owner' });
      await track('signup', { userId: user.id, workspaceId: ws.id });
      // Day-0 welcome + deploy-hook nudge, sent by the worker (idempotent by key).
      try {
        const { enqueue, QUEUES } = await import('../queue');
        await enqueue(QUEUES.lifecycle, { kind: 'welcome', workspaceId: ws.id, key: `welcome:${ws.id}` });
      } catch (e) {
        console.error('[lifecycle] could not enqueue welcome email', e);
      }
    }
  } else {
    await track('login', { userId: user.id });
  }

  const sessionToken = randomToken();
  await d.insert(schema.sessions).values({ id: sha256(sessionToken), userId: user.id, expiresAt: new Date(Date.now() + SESSION_DAYS * 86_400_000) });
  return { sessionToken, userId: user.id, isNew };
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    secure: appUrl().startsWith('https://'),
    sameSite: 'lax' as const,
    path: '/',
    maxAge: SESSION_DAYS * 86_400,
  };
}

export interface CurrentUser {
  id: string;
  email: string;
  workspace: typeof schema.workspaces.$inferSelect;
}

export async function getCurrentUser(): Promise<CurrentUser | null> {
  const jar = await cookies();
  const tok = jar.get(SESSION_COOKIE)?.value;
  if (!tok) return null;
  const d = db();
  const rows = await d
    .select({ user: schema.users, ws: schema.workspaces })
    .from(schema.sessions)
    .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
    .innerJoin(schema.memberships, eq(schema.memberships.userId, schema.users.id))
    .innerJoin(schema.workspaces, eq(schema.workspaces.id, schema.memberships.workspaceId))
    .where(and(eq(schema.sessions.id, sha256(tok)), gt(schema.sessions.expiresAt, new Date())))
    .limit(1);
  if (!rows[0]) return null;
  return { id: rows[0].user.id, email: rows[0].user.email, workspace: rows[0].ws };
}

export async function requireUser(): Promise<CurrentUser> {
  const u = await getCurrentUser();
  if (!u) redirect('/login');
  return u;
}

export async function destroySession() {
  const jar = await cookies();
  const tok = jar.get(SESSION_COOKIE)?.value;
  if (tok) await db().delete(schema.sessions).where(eq(schema.sessions.id, sha256(tok)));
  jar.delete(SESSION_COOKIE);
}
