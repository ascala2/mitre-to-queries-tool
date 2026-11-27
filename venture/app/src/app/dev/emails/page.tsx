import { notFound } from 'next/navigation';
import { desc } from 'drizzle-orm';
import { db, schema } from '@/lib/db';
import { isDevLike } from '@/lib/env';
import { fmtDate } from '@/components/ui';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Dev inbox', robots: { index: false } };

/** Dev/test only: inbox of emails captured by DevMailer. */
export default async function DevEmails() {
  if (!isDevLike()) notFound();
  const rows = await db().select().from(schema.devEmails).orderBy(desc(schema.devEmails.createdAt)).limit(50);
  return (
    <div className="mx-auto max-w-4xl px-5 py-10">
      <h1 className="text-2xl font-semibold">Dev inbox</h1>
      <p className="mt-1 text-sm text-slate-600">Emails captured by DevMailer (RESEND_API_KEY not set). Never enabled in production.</p>
      <div className="mt-6 space-y-4">
        {rows.map((m) => (
          <article key={m.id} className="card p-4" data-testid="dev-email">
            <div className="text-xs text-slate-500">
              {fmtDate(m.createdAt)} · to {m.to}
            </div>
            <h2 className="mt-1 font-medium">{m.subject}</h2>
            {m.html ? (
              <div className="mt-3 rounded border border-slate-100 p-3" dangerouslySetInnerHTML={{ __html: m.html }} />
            ) : (
              <pre className="mt-3 whitespace-pre-wrap text-sm text-slate-700">{m.text}</pre>
            )}
          </article>
        ))}
        {rows.length === 0 ? <p className="text-sm text-slate-500">No emails yet.</p> : null}
      </div>
    </div>
  );
}
