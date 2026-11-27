import { notFound } from 'next/navigation';
import { eq } from 'drizzle-orm';
import { db, schema } from '@/lib/db';
import { verifyPrefsToken } from '@/lib/mail/lifecycle';
import { Logo, Flash } from '@/components/ui';
import { BRAND } from '@/lib/brand';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Email preferences', robots: { index: false, follow: false } };

export default async function EmailPreferences({ searchParams }: { searchParams: Promise<{ u?: string; t?: string; saved?: string }> }) {
  const sp = await searchParams;
  const userId = sp.u ?? '';
  const token = sp.t ?? '';
  if (!verifyPrefsToken(userId, token)) notFound();
  const [user] = await db().select().from(schema.users).where(eq(schema.users.id, userId));
  if (!user) notFound();
  return (
    <div className="flex min-h-screen items-center justify-center px-5">
      <div className="w-full max-w-md">
        <div className="mb-8 flex justify-center">
          <Logo />
        </div>
        <form method="post" action="/api/email/preferences" className="card space-y-4 p-6">
          <h1 className="text-lg font-semibold">Email preferences</h1>
          <p className="text-sm text-slate-600">For {user.email}</p>
          {sp.saved ? <Flash kind="success">Saved.</Flash> : null}
          <input type="hidden" name="u" value={userId} />
          <input type="hidden" name="t" value={token} />
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" name="lifecycle" defaultChecked={user.lifecycleEmails} className="mt-1" data-testid="lifecycle-toggle" />
            <span>
              <span className="font-medium">Product emails</span>
              <span className="block text-slate-600">Welcome, first-check results and trial reminders.</span>
            </span>
          </label>
          <p className="text-sm text-slate-600">
            Alert digests are set per site (Settings &amp; alerts on each site page). Sign-in links and billing notices (for example a failed
            payment) are always sent.
          </p>
          <button className="btn btn-primary">Save preferences</button>
          <p className="text-xs text-slate-500">{BRAND.name}</p>
        </form>
      </div>
    </div>
  );
}
