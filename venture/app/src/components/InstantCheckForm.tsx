'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { BRAND } from '@/lib/brand';

export function InstantCheckForm({ size = 'lg' }: { size?: 'lg' | 'sm' }) {
  const router = useRouter();
  const [url, setUrl] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/instant-check', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Something went wrong');
      router.push(`/check/${data.id}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  const lg = size === 'lg';
  return (
    <form onSubmit={submit} className="w-full" aria-label="Free instant SEO check">
      <div className={`flex flex-col gap-2 sm:flex-row ${lg ? 'sm:rounded-lg sm:border sm:border-slate-300 sm:bg-white sm:p-1.5 sm:shadow-sm' : ''}`}>
        <input
          name="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="yourclient.com"
          className={`input flex-1 ${lg ? 'text-base sm:border-0 sm:shadow-none sm:focus:ring-0' : ''}`}
          required
          aria-label="Website URL"
        />
        <button className="btn btn-accent whitespace-nowrap" disabled={busy}>
          {busy ? 'Starting…' : 'Run free check'}
        </button>
      </div>
      {error ? (
        <p className="mt-2 text-sm text-red-700" role="alert">
          {error}
        </p>
      ) : null}
      <p className="mt-2 text-xs text-slate-500">No signup. Checks up to 25 pages once, politely, as {BRAND.botName}.</p>
    </form>
  );
}
