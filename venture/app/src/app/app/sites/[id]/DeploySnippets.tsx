'use client';
import { useState } from 'react';

export function DeploySnippets({ url }: { url: string }) {
  const tabs: Record<string, { note: string; code: string }> = {
    curl: { note: 'Run after any deploy (CI, shell script, Makefile).', code: `curl -fsS -X POST "${url}"` },
    'GitHub Actions': {
      note: 'Add a repository secret INDEXSIREN_DEPLOY_HOOK with the URL above, then add this step after your deploy step.',
      code: `- name: Notify IndexSiren
  run: curl -fsS -X POST "\${{ secrets.INDEXSIREN_DEPLOY_HOOK }}"`,
    },
    Vercel: {
      note: 'With Vercel’s GitHub integration, Vercel reports deployments to GitHub. This workflow fires after each successful production deployment.',
      code: `# .github/workflows/indexsiren.yml
name: IndexSiren check
on: deployment_status
jobs:
  notify:
    if: github.event.deployment_status.state == 'success' && github.event.deployment.environment == 'Production'
    runs-on: ubuntu-latest
    steps:
      - run: curl -fsS -X POST "\${{ secrets.INDEXSIREN_DEPLOY_HOOK }}"`,
    },
    Netlify: {
      note: 'Netlify: Site configuration → Notifications → Deploy notifications → Add notification → HTTP POST request. Event: “Deploy succeeded”. URL:',
      code: url,
    },
  };
  const names = Object.keys(tabs);
  const [tab, setTab] = useState(names[0]);
  const [copied, setCopied] = useState(false);
  const t = tabs[tab];
  return (
    <div className="card mt-3 p-4">
      <div className="flex min-w-0 items-center gap-2">
        <input readOnly value={url} aria-label="Deploy webhook URL" className="input min-w-0 font-mono text-xs" data-testid="deploy-url" onFocus={(e) => e.currentTarget.select()} />
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={async () => {
            await navigator.clipboard?.writeText(url).catch(() => {});
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <div className="mt-4 flex flex-wrap gap-1 border-b border-slate-200">
        {names.map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => setTab(n)}
            className={`-mb-px border-b-2 px-3 py-1.5 text-sm ${n === tab ? 'border-slate-900 font-medium text-slate-900' : 'border-transparent text-slate-500'}`}
          >
            {n}
          </button>
        ))}
      </div>
      <p className="mt-3 text-sm text-slate-600">{t.note}</p>
      <pre className="code mt-2">{t.code}</pre>
    </div>
  );
}
