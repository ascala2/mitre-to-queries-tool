'use client';
import { useState } from 'react';

export function LoginForm({ next }: { next?: string }) {
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState('busy');
    setError(null);
    const res = await fetch('/api/auth/request', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, next }),
    });
    if (res.ok) setState('sent');
    else {
      setError((await res.json().catch(() => ({}))).error ?? 'Something went wrong');
      setState('idle');
    }
  }

  if (state === 'sent') {
    return (
      <div className="rounded-md border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900" data-testid="link-sent">
        Check your inbox. We sent a sign-in link to <strong>{email}</strong>. It expires in 20 minutes.
      </div>
    );
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <label className="label" htmlFor="email">
        Work email
      </label>
      <input id="email" type="email" required className="input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@agency.com" />
      {error ? (
        <p className="text-sm text-red-700" role="alert">
          {error}
        </p>
      ) : null}
      <button className="btn btn-primary w-full" disabled={state === 'busy'}>
        {state === 'busy' ? 'Sending…' : 'Email me a sign-in link'}
      </button>
    </form>
  );
}
