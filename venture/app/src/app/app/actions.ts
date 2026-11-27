'use server';
import { redirect } from 'next/navigation';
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
} from '@/lib/services/sites';
import { requestCrawl } from '@/lib/services/crawls';
import { limitsFor } from '@/lib/services/workspace';
import { rateLimit } from '@/lib/ratelimit';
import { db, schema } from '@/lib/db';
import { eq } from 'drizzle-orm';
import { randomToken } from '@/lib/crypto';
import { getBilling } from '@/lib/billing';
import { isPaidPlan, type Interval } from '@/lib/plans';
import { track } from '@/lib/events';

export type FormState = { error?: string; ok?: string } | undefined;

async function siteOrThrow(siteId: string) {
  const user = await requireUser();
  const site = await getSiteForWorkspace(siteId, user.workspace.id);
  if (!site) throw new Error('Not found');
  return { user, site };
}

export async function addSiteAction(_prev: FormState, form: FormData): Promise<FormState> {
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
    if (e instanceof UserError) return { error: e.message };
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
  await snoozeIssue(site, issueId, Math.min(Math.max(days, 1), 90));
  revalidatePath(`/app/sites/${site.id}`);
}

export async function unsnoozeAction(siteId: string, issueId: string) {
  const { site } = await siteOrThrow(siteId);
  await unsnoozeIssue(site, issueId);
  revalidatePath(`/app/sites/${site.id}`);
}

export async function ignoreUrlAction(siteId: string, pattern: string) {
  const { user, site } = await siteOrThrow(siteId);
  const p = pattern.trim().slice(0, 300);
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

export async function updateSettingsAction(siteId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const { user, site } = await siteOrThrow(siteId);
  try {
    await updateSiteSettings(user.workspace, site, {
      name: String(form.get('name') ?? site.name),
      sitemapUrl: String(form.get('sitemapUrl') ?? ''),
      slackWebhookUrl: String(form.get('slackWebhookUrl') ?? ''),
      alertMinSeverity: String(form.get('alertMinSeverity') ?? 'warning'),
      alertEmail: form.get('alertEmail') === 'on',
      ignorePatterns: String(form.get('ignorePatterns') ?? ''),
    });
  } catch (e) {
    if (e instanceof UserError) return { error: e.message };
    throw e;
  }
  revalidatePath(`/app/sites/${site.id}`);
  return { ok: 'Settings saved.' };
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
  if (!isPaidPlan(plan) || (interval !== 'monthly' && interval !== 'annual')) throw new Error('Invalid plan');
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
