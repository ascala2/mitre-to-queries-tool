'use client';
import { useActionState } from 'react';
import { addSiteAction, type FormState } from '../../actions';

export function AddSiteForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(addSiteAction, undefined);
  return (
    <form action={action} className="card space-y-4 p-6">
      <div>
        <label className="label" htmlFor="url">
          Site URL
        </label>
        <input id="url" name="url" className="input" placeholder="https://www.client-site.com" required />
        <p className="mt-1 text-xs text-slate-500">We crawl this host only, starting from this URL.</p>
      </div>
      <div>
        <label className="label" htmlFor="name">
          Name <span className="font-normal text-slate-400">(optional)</span>
        </label>
        <input id="name" name="name" className="input" placeholder="Client name" />
      </div>
      <div>
        <label className="label" htmlFor="sitemapUrl">
          Sitemap URL <span className="font-normal text-slate-400">(optional)</span>
        </label>
        <input id="sitemapUrl" name="sitemapUrl" className="input" placeholder="https://www.client-site.com/sitemap.xml" />
        <p className="mt-1 text-xs text-slate-500">Leave empty and we’ll look in robots.txt and /sitemap.xml.</p>
      </div>
      {state?.error ? (
        <p className="text-sm text-red-700" role="alert">
          {state.error}
        </p>
      ) : null}
      <button className="btn btn-primary" disabled={pending}>
        {pending ? 'Adding…' : 'Add site and take baseline'}
      </button>
    </form>
  );
}
