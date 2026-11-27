import { redirect } from 'next/navigation';
import { Logo, Flash } from '@/components/ui';
import { getCurrentUser } from '@/lib/auth';
import { LoginForm } from './LoginForm';
import { BRAND } from '@/lib/brand';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Sign in' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  if (await getCurrentUser()) redirect('/app');
  const sp = await searchParams;
  return (
    <div className="flex min-h-screen items-center justify-center px-5">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex justify-center">
          <Logo />
        </div>
        <div className="card p-6">
          <h1 className="text-lg font-semibold">Sign in or create an account</h1>
          <p className="mb-5 mt-1 text-sm text-slate-600">No password. New accounts start a 14-day Agency trial, no card needed.</p>
          {sp.error === 'expired' ? (
            <div className="mb-4">
              <Flash kind="error">That sign-in link has expired or was already used. Request a new one.</Flash>
            </div>
          ) : null}
          <LoginForm next={sp.next} />
        </div>
        <p className="mt-6 text-center text-xs text-slate-500">
          By continuing you agree to the {BRAND.name} <a href="/terms" className="underline">terms</a> and{' '}
          <a href="/privacy" className="underline">privacy policy</a> (drafts).
        </p>
      </div>
    </div>
  );
}
