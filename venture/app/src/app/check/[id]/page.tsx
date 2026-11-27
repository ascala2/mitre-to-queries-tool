import { notFound } from 'next/navigation';
import { MarketingShell } from '@/components/marketing';
import { getInstantCheck } from '@/lib/services/instant';
import { CheckResult } from './CheckResult';
import type { AuditResult } from '@/lib/diff/audit';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Instant check', robots: { index: false } };

export default async function CheckPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const row = await getInstantCheck(id);
  if (!row) notFound();
  return (
    <MarketingShell>
      <section className="mx-auto max-w-3xl px-5 py-12">
        <h1 className="mb-6 text-2xl font-semibold tracking-tight">Instant SEO check</h1>
        <CheckResult
          initial={{
            id: row.id,
            url: row.url,
            status: row.status as 'queued',
            result: (row.result as AuditResult | null) ?? null,
            error: row.error,
          }}
        />
      </section>
    </MarketingShell>
  );
}
