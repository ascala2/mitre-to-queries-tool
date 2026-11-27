import { addSiteAction } from '../../actions';
import { SubmitButton } from '@/components/SubmitButton';

/** Server-rendered form; works with and without JavaScript. Errors arrive via ?error=. */
export function AddSiteForm({ error }: { error?: string }) {
  return (
    <form action={addSiteAction} className="card space-y-4 p-6">
      <div>
        <label className="label" htmlFor="url">
          Site URL
        </label>
        <input id="url" name="url" className="input" placeholder="https://www.client-site.com" required />
        <p className="mt-1 text-xs text-slate-500">We crawl this site only, starting from this URL. www and non-www count as the same site.</p>
      </div>
      <div>
        <label className="label" htmlFor="name">
          Name <span className="font-normal text-slate-500">(optional)</span>
        </label>
        <input id="name" name="name" className="input" placeholder="Client name" />
      </div>
      <div>
        <label className="label" htmlFor="sitemapUrl">
          Sitemap URL <span className="font-normal text-slate-500">(optional)</span>
        </label>
        <input id="sitemapUrl" name="sitemapUrl" className="input" placeholder="https://www.client-site.com/sitemap.xml" />
        <p className="mt-1 text-xs text-slate-500">Leave empty and we’ll look in robots.txt and /sitemap.xml.</p>
      </div>
      {error ? (
        <p className="text-sm text-red-700" role="alert">
          {error}
        </p>
      ) : null}
      <SubmitButton pendingText="Adding…">Add site and take baseline</SubmitButton>
    </form>
  );
}
