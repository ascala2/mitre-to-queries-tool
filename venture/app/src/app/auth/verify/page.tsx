import { Logo } from '@/components/ui';

export const metadata = { title: 'Confirm sign-in', robots: { index: false } };

/**
 * Magic links land here and the user confirms with a POST. This stops email security scanners
 * that pre-fetch links (GET) from consuming the one-time token.
 */
export default async function VerifyPage({ searchParams }: { searchParams: Promise<{ token?: string; next?: string }> }) {
  const sp = await searchParams;
  return (
    <div className="flex min-h-screen items-center justify-center px-5">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex justify-center">
          <Logo />
        </div>
        <form method="post" action="/api/auth/verify" className="card space-y-4 p-6 text-center">
          <h1 className="text-lg font-semibold">Confirm sign-in</h1>
          <input type="hidden" name="token" value={sp.token ?? ''} />
          <input type="hidden" name="next" value={sp.next ?? ''} />
          <button className="btn btn-primary w-full">Continue to dashboard</button>
        </form>
      </div>
    </div>
  );
}
