import { describe, it, expect } from 'vitest';
import { renderStatus, type StatusData } from '@/lib/status';

const base: StatusData = {
  generatedAt: new Date('2026-12-01T09:00:00Z'),
  days: [{ day: '2026-12-01', signups: 3, instantChecks: 20, sitesAdded: 4, checkouts: 2, newPaid: 1, cancellations: 0, subscribers: 2 }],
  activeTrials: 5,
  paidByPlan: { freelancer: 2, agency: 2 },
  pastDue: 0,
  mrr: 136,
  freeWorkspaces: 7,
  totals30: { signups: 41, instantChecks: 300, newPaid: 4, cancellations: 1, trialsEnded: 16, subscribers: 9 },
  last7: { signups: 10, instantChecks: 70 },
  spend: { currency: 'USD', budgets: { tools_domain_hosting: 150, ads: 150 }, entries: [{ date: '2026-11-30', category: 'tools_domain_hosting', vendor: 'Registrar', amount: 12 }] },
  source: 'localhost/indexsiren',
};

describe('STATUS.md renderer', () => {
  const md = renderStatus(base);
  it('shows scoreboard vs BRIEF targets', () => {
    expect(md).toContain('| Paying customers | 4 | ≥ 5 within 30 days of launch | ⬜ |');
    expect(md).toContain('| MRR | $136.00 | ≥ $150 | ⬜ |');
    expect(md).toContain('| Instant checks, last 7 days | 70 | ≥ 60 / week | ✅ |');
    expect(md).toContain('| Signups, last 30 days | 41 | ≥ 40 | ✅ |');
    expect(md).toContain('20.0% (4/20)');
  });
  it('computes conversion and churn', () => {
    expect(md).toContain('Instant check → signup: 13.7%');
    expect(md).toContain('Churn: 20.0% (1 cancellations / 5 paying');
  });
  it('renders spend against caps and flags overspend', () => {
    expect(md).toContain('| tools_domain_hosting | $12.00 | $150.00 | $138.00 |');
    expect(md).toContain('| ads | $0.00 | $150.00 | $150.00 |');
    const over = renderStatus({ ...base, spend: { ...base.spend, entries: [{ date: 'x', category: 'ads', vendor: 'v', amount: 151 }] } });
    expect(over).toContain('OVER CAP');
  });
  it('names the data source without credentials', () => {
    expect(md).toContain('(localhost/indexsiren)');
    expect(md).not.toMatch(/postgres:\/\//);
  });
});
