import { updateSettingsAction } from '../../actions';
import { SubmitButton } from '@/components/SubmitButton';

interface Props {
  siteId: string;
  slackAllowed: boolean;
  saved?: boolean;
  error?: string;
  initial: { name: string; sitemapUrl: string; slackWebhookUrl: string; alertMinSeverity: string; alertEmail: boolean; ignorePatterns: string };
}

/** Server-rendered settings form; works with and without JavaScript (redirects back with status). */
export function SettingsForm({ siteId, slackAllowed, saved, error, initial }: Props) {
  return (
    <form action={updateSettingsAction.bind(null, siteId)} className="card mt-3 grid gap-4 p-6 md:grid-cols-2" id="settings">
      <div>
        <label className="label" htmlFor="name">
          Name
        </label>
        <input id="name" name="name" className="input" defaultValue={initial.name} />
      </div>
      <div>
        <label className="label" htmlFor="sitemapUrl">
          Sitemap URL
        </label>
        <input id="sitemapUrl" name="sitemapUrl" className="input" defaultValue={initial.sitemapUrl} placeholder="auto-detect" />
      </div>
      <div>
        <label className="label" htmlFor="alertMinSeverity">
          Send a digest when a check finds
        </label>
        <select id="alertMinSeverity" name="alertMinSeverity" className="input" defaultValue={initial.alertMinSeverity}>
          <option value="warning">Warnings or critical issues</option>
          <option value="critical">Critical issues only</option>
          <option value="off">Never (dashboard only)</option>
        </select>
        <label className="mt-2 flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" name="alertEmail" defaultChecked={initial.alertEmail} /> Email me
        </label>
      </div>
      <div>
        <label className="label" htmlFor="slackWebhookUrl">
          Slack incoming webhook URL
        </label>
        <input
          id="slackWebhookUrl"
          name="slackWebhookUrl"
          className="input"
          defaultValue={initial.slackWebhookUrl}
          placeholder={slackAllowed ? 'https://hooks.slack.com/services/…' : 'Available on Freelancer and above'}
          disabled={!slackAllowed}
        />
      </div>
      <div className="md:col-span-2">
        <label className="label" htmlFor="ignorePatterns">
          Ignore URL patterns <span className="font-normal text-slate-500">(one per line)</span>
        </label>
        <textarea
          id="ignorePatterns"
          name="ignorePatterns"
          rows={3}
          className="input font-mono"
          defaultValue={initial.ignorePatterns}
          placeholder={'/tag/**\n/search*\n**?utm_*'}
        />
        <p className="mt-1 text-xs text-slate-500">Matched against the path and query. * matches within one path segment, ** matches across segments.</p>
      </div>
      <div className="flex flex-wrap items-center gap-3 md:col-span-2">
        <SubmitButton pendingText="Saving…">Save settings</SubmitButton>
        {error ? (
          <span className="text-sm text-red-700" role="alert">
            {error}
          </span>
        ) : null}
        {saved && !error ? <span className="text-sm text-emerald-700">Settings saved.</span> : null}
      </div>
    </form>
  );
}
