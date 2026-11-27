'use server';
import { notFound, redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/auth';
import {
  acceptBaseline,
  createSite,
  deleteSite,
  getSiteForWorkspace,
  snoozeIssue,
  unsnoozeIssue,
  updateSiteSettings,
  UserError,
  replaceWithRedirectTarget,
} from '@/lib/services/sites';
import { requestCrawl } from '@/lib/services/crawls';
import { limitsFor } from '@/lib/services/workspace';
import { rateLimit } from '@/lib/ratelimit';
import { db, schema } from '@/lib/db';
import { eq } from 'drizzle-orm';
import { randomToken } from '@/lib/crypto';
import { getBilling, hasLiveSubscription } from '@/lib/billing';
import { isPaidPlan, type Interval } from '@/lib/plans';
import { track } from '@/lib/events';

export type FormState = { error?: string; ok?: string } | undefined;

async function siteOrThrow(siteId: string) {
  const user = await requireUser();
  const site = await getSiteForWorkspace(siteId, user.workspace.id);
  if (!site) notFound();
  return { user, site };
}

/** Plain form action (works without JS): redirects with ?error=… instead of returning state. */
export async function addSiteAction(form: FormData): Promise<void> {
  const user = await requireUser();
  let siteId: string;
  try {
    const site = await createSite(
      user.workspace,
      { url: String(form.get('url') ?? ''), sitemapUrl: String(form.get('sitemapUrl') ?? ''), name: String(form.get('name') ?? '') },
      user.id,
    );
    siteId = site.id;
  } catch (e) {
    if (e instanceof UserError) redirect(`/app/sites/new?error=${encodeURIComponent(e.message.slice(0, 300))}`);
    throw e;
  }
  redirect(`/app/sites/${siteId}?added=1`);
}

export async function crawlNowAction(siteId: string): Promise<FormState> {
  const { user, site } = await siteOrThrow(siteId);
  const limits = limitsFor(user.workspace);
  const rl = await rateLimit(`manual:${site.id}`, Math.max(2, limits.deployCrawlsPerDay), 86400);
  if (!rl.allowed) return { error: 'Daily limit for manual checks reached on this plan.' };
  await requestCrawl(site.id, 'manual');
  revalidatePath(`/app/sites/${site.id}`);
  return { ok: 'Check queued.' };
}

export async function acceptBaselineAction(siteId: string) {
  const { site } = await siteOrThrow(siteId);
  await acceptBaseline(site);
  revalidatePath(`/app/sites/${site.id}`);
}

export async function snoozeAction(siteId: string, issueId: string, days: number) {
  const { site } = await siteOrThrow(siteId);
  const d = Math.floor(Number(days));
  if (!Number.isFinite(d) || typeof issueId !== 'string' || !/^[0-9a-f-]{36}$/i.test(issueId)) return;
  await snoozeIssue(site, issueId, Math.min(Math.max(d, 1), 90));
  revalidatePath(`/app/sites/${site.id}`);
}

export async function unsnoozeAction(siteId: string, issueId: string) {
  const { site } = await siteOrThrow(siteId);
  if (typeof issueId !== 'string' || !/^[0-9a-f-]{36}$/i.test(issueId)) return;
  await unsnoozeIssue(site, issueId);
  revalidatePath(`/app/sites/${site.id}`);
}

export async function ignoreUrlAction(siteId: string, pattern: string) {
  const { user, site } = await siteOrThrow(siteId);
  const p = typeof pattern === 'string' ? pattern.trim().slice(0, 300) : '';
  if (!p) return;
  const next = [...new Set([...site.ignorePatterns, p])].join('\n');
  await updateSiteSettings(user.workspace, site, { ignorePatterns: next });
  // resolve matching open issues right away
  const { matchesIgnore } = await import('@/lib/crawler/url');
  const open = await db().select().from(schema.issues).where(eq(schema.issues.siteId, site.id));
  for (const i of open) {
    if (i.status !== 'resolved' && i.url && matchesIgnore(i.url, [p])) {
      await db().update(schema.issues).set({ status: 'resolved', resolvedAt: new Date() }).where(eq(schema.issues.id, i.id));
    }
  }
  const { refreshSiteStatus } = await import('@/lib/services/sites');
  await refreshSiteStatus(site.id);
  revalidatePath(`/app/sites/${site.id}`);
}

/** Plain form action (works without JS): always redirects back with a status in the query. */
export async function updateSettingsAction(siteId: string, form: FormData): Promise<void> {
  const { user, site } = await siteOrThrow(siteId);
  try {
    await updateSiteSettings(user.workspace, site, {
      name: String(form.get('name') ?? site.name),
      sitemapUrl: String(form.get('sitemapUrl') ?? ''),
      slackWebhookUrl: form.has('slackWebhookUrl') ? String(form.get('slackWebhookUrl') ?? '') : undefined,
      alertMinSeverity: String(form.get('alertMinSeverity') ?? 'warning'),
      alertEmail: form.get('alertEmail') === 'on',
      ignorePatterns: String(form.get('ignorePatterns') ?? ''),
    });
  } catch (e) {
    if (e instanceof UserError) redirect(`/app/sites/${site.id}?settingsError=${encodeURIComponent(e.message.slice(0, 300))}#settings`);
    throw e;
  }
  revalidatePath(`/app/sites/${site.id}`);
  redirect(`/app/sites/${site.id}?saved=1#settings`);
}

export async function rotateDeployTokenAction(siteId: string) {
  const { site } = await siteOrThrow(siteId);
  await db().update(schema.sites).set({ deployToken: randomToken(24) }).where(eq(schema.sites.id, site.id));
  revalidatePath(`/app/sites/${site.id}`);
}

export async function rotateReportTokenAction(siteId: string) {
  const { site } = await siteOrThrow(siteId);
  await db().update(schema.sites).set({ reportToken: randomToken(24) }).where(eq(schema.sites.id, site.id));
  revalidatePath(`/app/sites/${site.id}`);
}

export async function deleteSiteAction(siteId: string) {
  const { site } = await siteOrThrow(siteId);
  await deleteSite(site);
  redirect('/app');
}

export async function checkoutAction(plan: string, interval: string) {
  const user = await requireUser();
  if (!isPaidPlan(plan) || (interval !== 'monthly' && interval !== 'annual')) redirect('/app/billing?error=plan');
  // Paying workspaces change plan in the Billing Portal (updates the existing subscription).
  if (hasLiveSubscription(user.workspace)) return portalAction();
  const session = await getBilling().createCheckout({
    workspaceId: user.workspace.id,
    email: user.email,
    plan,
    interval: interval as Interval,
    customerId: user.workspace.stripeCustomerId,
  });
  await track('checkout_started', { workspaceId: user.workspace.id, userId: user.id, props: { plan, interval } });
  redirect(session.url);
}

export async function portalAction() {
  const user = await requireUser();
  if (!user.workspace.stripeCustomerId) redirect('/app/billing');
  const { url } = await getBilling().createPortal(user.workspace.stripeCustomerId);
  redirect(url);
}

/** "Add X instead": replace a site that redirects to another domain with the destination. */
export async function addRedirectTargetAction(siteId: string): Promise<void> {
  const { user, site } = await siteOrThrow(siteId);
  let created: { id: string };
  try {
    created = await replaceWithRedirectTarget(user.workspace, site, user.id);
  } catch (e) {
    if (e instanceof UserError) redirect(`/app/sites/${site.id}?settingsError=${encodeURIComponent(e.message.slice(0, 300))}`);
    throw e;
  }
  redirect(`/app/sites/${created.id}?added=1&replaced=1`);
}
