/** Plan catalogue and limit checks. Canonical pricing source: venture/BRIEF.md. Pure. */

export type PlanId = 'free' | 'freelancer' | 'agency' | 'studio' | 'agency_trial';
export type PaidPlanId = 'freelancer' | 'agency' | 'studio';
export type Interval = 'monthly' | 'annual';

export interface PlanLimits {
  id: PlanId;
  name: string;
  priceMonthly: number;
  /** annual price = 10 x monthly (2 months free) */
  priceAnnual: number;
  sites: number;
  pagesPerSite: number;
  frequency: 'weekly' | 'daily';
  deployCrawlsPerDay: number;
  slack: boolean;
  clientReports: boolean;
  unbrandedReports: boolean;
  multiClientDashboard: boolean;
  priorityCrawl: boolean;
}

const base = {
  slack: true,
  clientReports: true,
  frequency: 'daily' as const,
};

export const PLANS: Record<PlanId, PlanLimits> = {
  free: {
    id: 'free',
    name: 'Free',
    priceMonthly: 0,
    priceAnnual: 0,
    sites: 1,
    pagesPerSite: 100,
    frequency: 'weekly',
    deployCrawlsPerDay: 1,
    slack: false,
    clientReports: false,
    unbrandedReports: false,
    multiClientDashboard: false,
    priorityCrawl: false,
  },
  freelancer: {
    ...base,
    id: 'freelancer',
    name: 'Freelancer',
    priceMonthly: 19,
    priceAnnual: 190,
    sites: 5,
    pagesPerSite: 500,
    deployCrawlsPerDay: 24,
    unbrandedReports: false,
    multiClientDashboard: false,
    priorityCrawl: false,
  },
  agency: {
    ...base,
    id: 'agency',
    name: 'Agency',
    priceMonthly: 49,
    priceAnnual: 490,
    sites: 25,
    pagesPerSite: 2000,
    deployCrawlsPerDay: 48,
    unbrandedReports: true,
    multiClientDashboard: true,
    priorityCrawl: false,
  },
  studio: {
    ...base,
    id: 'studio',
    name: 'Studio',
    priceMonthly: 99,
    priceAnnual: 990,
    sites: 75,
    pagesPerSite: 5000,
    deployCrawlsPerDay: 96,
    unbrandedReports: true,
    multiClientDashboard: true,
    priorityCrawl: true,
  },
  agency_trial: {
    ...base,
    id: 'agency_trial',
    name: 'Agency (trial)',
    priceMonthly: 0,
    priceAnnual: 0,
    sites: 25,
    pagesPerSite: 2000,
    deployCrawlsPerDay: 48,
    unbrandedReports: true,
    multiClientDashboard: true,
    priorityCrawl: false,
  },
};

export const PAID_PLANS: PaidPlanId[] = ['freelancer', 'agency', 'studio'];
export const TRIAL_DAYS = 14;

export function isPlanId(v: unknown): v is PlanId {
  return typeof v === 'string' && v in PLANS;
}
export function isPaidPlan(v: unknown): v is PaidPlanId {
  return typeof v === 'string' && (PAID_PLANS as string[]).includes(v);
}

export interface WorkspacePlanState {
  plan: string;
  trialEndsAt: Date | null;
}

/** The plan actually in force (an expired trial counts as free). */
export function effectivePlan(ws: WorkspacePlanState, now = new Date()): PlanLimits {
  if (ws.plan === 'agency_trial') {
    if (!ws.trialEndsAt || ws.trialEndsAt.getTime() <= now.getTime()) return PLANS.free;
    return PLANS.agency_trial;
  }
  return isPlanId(ws.plan) ? PLANS[ws.plan] : PLANS.free;
}

export function trialDaysLeft(ws: WorkspacePlanState, now = new Date()): number | null {
  if (ws.plan !== 'agency_trial' || !ws.trialEndsAt) return null;
  return Math.max(0, Math.ceil((ws.trialEndsAt.getTime() - now.getTime()) / 86_400_000));
}

export type LimitCheck = { ok: true } | { ok: false; reason: string };

export function canAddSite(limits: PlanLimits, currentSiteCount: number): LimitCheck {
  if (currentSiteCount >= limits.sites)
    return {
      ok: false,
      reason: `Your ${limits.name} plan includes ${limits.sites} site${limits.sites === 1 ? '' : 's'}. Upgrade to add more.`,
    };
  return { ok: true };
}

export function canUseSlack(limits: PlanLimits): LimitCheck {
  return limits.slack ? { ok: true } : { ok: false, reason: 'Slack alerts are available on Freelancer and above.' };
}

export function canUseReports(limits: PlanLimits): LimitCheck {
  return limits.clientReports ? { ok: true } : { ok: false, reason: 'Client report pages are available on Freelancer and above.' };
}

/** Milliseconds between scheduled crawls for a plan. */
export function crawlIntervalMs(limits: PlanLimits): number {
  return limits.frequency === 'daily' ? 24 * 3600_000 : 7 * 24 * 3600_000;
}

/** Is a scheduled crawl due? A small slack (30 min) avoids drift pushing a crawl a whole period. */
export function isCrawlDue(limits: PlanLimits, lastCrawlAt: Date | null, now = new Date()): boolean {
  if (!lastCrawlAt) return true;
  return now.getTime() - lastCrawlAt.getTime() >= crawlIntervalMs(limits) - 30 * 60_000;
}

/**
 * Which sites stay active when a workspace is over its site limit (e.g. after a downgrade):
 * the oldest N by creation time. Others are paused (not crawled) but not deleted.
 */
export function activeSiteIds<T extends { id: string; createdAt: Date }>(sitesList: T[], limits: PlanLimits): Set<string> {
  return new Set(
    [...sitesList]
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .slice(0, limits.sites)
      .map((s) => s.id),
  );
}

/** Annual price in dollars and savings vs monthly. */
export function annualSavings(limits: PlanLimits): number {
  return limits.priceMonthly * 12 - limits.priceAnnual;
}

/**
 * Time budget for one crawl at the polite 2 req/s, with 50% headroom plus 5 minutes for
 * robots/sitemaps. The crawler stops itself at this budget; the queue job expires later.
 */
export function crawlBudgetSeconds(limits: PlanLimits): number {
  return Math.ceil((limits.pagesPerSite / 2) * 1.5) + 300;
}

/** pg-boss job expiry: always longer than the crawl's own time budget. */
export function crawlJobExpirySeconds(limits: PlanLimits): number {
  return crawlBudgetSeconds(limits) + 600;
}

/** A running crawl whose heartbeat is older than this is considered dead and reaped. */
export const STALE_HEARTBEAT_SECONDS = 10 * 60;
/** A crawl still queued after this long is considered lost (no job left to run it). */
export const STALE_QUEUED_SECONDS = 6 * 3600;
