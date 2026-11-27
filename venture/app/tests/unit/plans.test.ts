import { describe, it, expect } from 'vitest';
import { PLANS, effectivePlan, canAddSite, canUseSlack, canUseReports, isCrawlDue, activeSiteIds, trialDaysLeft, annualSavings } from '@/lib/plans';

const now = new Date('2026-12-01T00:00:00Z');
const days = (n: number) => new Date(now.getTime() + n * 86400_000);

describe('plans', () => {
  it('matches BRIEF pricing', () => {
    expect([PLANS.free, PLANS.freelancer, PLANS.agency, PLANS.studio].map((p) => [p.priceMonthly, p.sites, p.pagesPerSite])).toEqual([
      [0, 1, 100],
      [19, 5, 500],
      [49, 25, 2000],
      [99, 75, 5000],
    ]);
    expect(PLANS.free.frequency).toBe('weekly');
    expect(PLANS.freelancer.frequency).toBe('daily');
    expect(PLANS.free.deployCrawlsPerDay).toBe(1);
    expect(annualSavings(PLANS.agency)).toBe(98); // 2 months free
  });

  it('trial is agency until expiry, then free', () => {
    expect(effectivePlan({ plan: 'agency_trial', trialEndsAt: days(3) }, now).id).toBe('agency_trial');
    expect(effectivePlan({ plan: 'agency_trial', trialEndsAt: days(3) }, now).sites).toBe(25);
    expect(effectivePlan({ plan: 'agency_trial', trialEndsAt: days(-1) }, now).id).toBe('free');
    expect(effectivePlan({ plan: 'agency_trial', trialEndsAt: null }, now).id).toBe('free');
    expect(effectivePlan({ plan: 'bogus', trialEndsAt: null }, now).id).toBe('free');
    expect(trialDaysLeft({ plan: 'agency_trial', trialEndsAt: days(13.5) }, now)).toBe(14);
    expect(trialDaysLeft({ plan: 'agency', trialEndsAt: null }, now)).toBeNull();
  });

  it('site limits', () => {
    expect(canAddSite(PLANS.free, 0).ok).toBe(true);
    const r = canAddSite(PLANS.free, 1);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/1 site\./);
    expect(canAddSite(PLANS.agency, 24).ok).toBe(true);
    expect(canAddSite(PLANS.agency, 25).ok).toBe(false);
  });

  it('feature gates', () => {
    expect(canUseSlack(PLANS.free).ok).toBe(false);
    expect(canUseSlack(PLANS.freelancer).ok).toBe(true);
    expect(canUseReports(PLANS.free).ok).toBe(false);
    expect(PLANS.freelancer.unbrandedReports).toBe(false);
    expect(PLANS.agency.unbrandedReports).toBe(true);
    expect(PLANS.agency_trial.multiClientDashboard).toBe(true);
  });

  it('crawl due', () => {
    expect(isCrawlDue(PLANS.free, null, now)).toBe(true);
    expect(isCrawlDue(PLANS.free, days(-3), now)).toBe(false);
    expect(isCrawlDue(PLANS.free, days(-7), now)).toBe(true);
    expect(isCrawlDue(PLANS.agency, days(-1), now)).toBe(true);
    expect(isCrawlDue(PLANS.agency, days(-0.5), now)).toBe(false);
  });

  it('keeps oldest sites active after downgrade', () => {
    const s = [
      { id: 'b', createdAt: days(-1) },
      { id: 'a', createdAt: days(-5) },
      { id: 'c', createdAt: days(0) },
    ];
    expect([...activeSiteIds(s, PLANS.free)]).toEqual(['a']);
  });
});
