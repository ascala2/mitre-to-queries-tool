/** Email capture (double opt-in). Plain form POST, works without JavaScript. */
export function SubscribeForm({ status, error, back = '/deploy-mistakes' }: { status?: string; error?: string; back?: string }) {
  return (
    <div id="subscribe" className="rounded-lg border border-slate-200 bg-white p-5">
      <p className="font-medium">Get the checklist by email</p>
      <p className="mt-1 text-sm text-slate-600">A printable copy, plus an occasional note when we publish a new guide. No spam; unsubscribe from any email.</p>
      {status === 'check-email' ? (
        <p className="mt-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900" data-testid="subscribe-status">
          Check your inbox and click the confirmation link to finish.
        </p>
      ) : status === 'already' ? (
        <p className="mt-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900" data-testid="subscribe-status">
          You’re already subscribed.
        </p>
      ) : (
        <form method="post" action="/api/subscribe" className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input type="hidden" name="back" value={back} />
          <label htmlFor="sub-email" className="sr-only">
            Email address
          </label>
          <input id="sub-email" name="email" type="email" required placeholder="you@agency.com" className="input flex-1" />
          <button className="btn btn-primary">Send me the checklist</button>
        </form>
      )}
      {error ? (
        <p className="mt-2 text-sm text-red-700" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
