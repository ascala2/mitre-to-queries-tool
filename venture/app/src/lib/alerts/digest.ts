import { eq } from 'drizzle-orm';
import { db, schema } from '../db';
import { appUrl, isTest } from '../env';
import { getMailer, esc } from '../mail/mailer';
import { groupIssues, type IssueGroup, type IssueLike } from '../diff/summarize';
import { SEVERITY_RANK, type Severity } from '../diff/engine';
import type { PlanLimits } from '../plans';
import { BRAND } from '../brand';

export interface DigestInput {
  siteName: string;
  siteUrl: string;
  siteLink: string;
  trigger: string;
  issues: IssueLike[];
  threshold: Severity;
}

export interface Digest {
  subject: string;
  text: string;
  html: string;
  slack: { text: string };
  groups: IssueGroup[];
}

const ICON: Record<string, string> = { critical: '🔴', warning: '🟠', info: '🔵' };
const LABEL: Record<string, string> = { critical: 'CRITICAL', warning: 'WARNING', info: 'INFO' };
const MAX_URLS = 5;

/** Pure: render a digest for a set of new issues. */
export function buildDigest(input: DigestInput): Digest {
  const relevant = input.issues.filter((i) => SEVERITY_RANK[i.severity as Severity] >= SEVERITY_RANK[input.threshold]);
  const infoCount = input.issues.length - relevant.length;
  const groups = groupIssues(relevant);
  const crit = groups.filter((g) => g.severity === 'critical').reduce((a, g) => a + g.count, 0);
  const warn = groups.filter((g) => g.severity === 'warning').reduce((a, g) => a + g.count, 0);
  const parts = [crit ? `${crit} critical` : '', warn ? `${warn} warning${warn === 1 ? '' : 's'}` : ''].filter(Boolean).join(', ');
  const subject = `${crit ? '[Critical] ' : ''}${input.siteName}: ${parts || 'changes detected'}`;
  const triggerText = input.trigger === 'deploy' ? 'after a deploy' : input.trigger === 'scheduled' ? 'on a scheduled check' : 'on a check';

  const textLines = [`${BRAND.name} found new SEO problems on ${input.siteUrl} ${triggerText}.`, ''];
  for (const g of groups) {
    textLines.push(`${LABEL[g.severity]}: ${g.headline}`);
    textLines.push(`  ${g.impact}`);
    for (const u of g.urls.slice(0, MAX_URLS)) textLines.push(`  - ${u}`);
    if (g.urls.length > MAX_URLS) textLines.push(`  …and ${g.urls.length - MAX_URLS} more`);
    textLines.push('');
  }
  if (infoCount) textLines.push(`Plus ${infoCount} informational change${infoCount === 1 ? '' : 's'} (title edits, new pages, etc.).`, '');
  textLines.push(`Review and snooze or accept: ${input.siteLink}`, '', `— ${BRAND.name}. You get one email per check, only when something needs attention.`);

  const htmlGroups = groups
    .map(
      (g) => `<div style="margin:0 0 16px;padding:12px 14px;border-left:4px solid ${g.severity === 'critical' ? '#dc2626' : '#d97706'};background:#fafafa">
<div style="font-size:12px;font-weight:600;color:${g.severity === 'critical' ? '#dc2626' : '#b45309'}">${LABEL[g.severity]}</div>
<div style="font-weight:600;margin:2px 0">${esc(g.headline)}</div>
<div style="color:#444;margin-bottom:6px">${esc(g.impact)}</div>
<ul style="margin:0;padding-left:18px;color:#333;font-size:13px">${g.urls
        .slice(0, MAX_URLS)
        .map((u) => `<li>${esc(u)}</li>`)
        .join('')}${g.urls.length > MAX_URLS ? `<li>…and ${g.urls.length - MAX_URLS} more</li>` : ''}</ul></div>`,
    )
    .join('\n');
  const html = `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;max-width:600px;color:#111">
<p>${BRAND.name} found new SEO problems on <strong>${esc(input.siteUrl)}</strong> ${triggerText}.</p>
${htmlGroups}
${infoCount ? `<p style="color:#555">Plus ${infoCount} informational change${infoCount === 1 ? '' : 's'}.</p>` : ''}
<p><a href="${esc(input.siteLink)}" style="display:inline-block;background:#111;color:#fff;padding:8px 14px;border-radius:6px;text-decoration:none">Review issues</a></p>
<p style="color:#888;font-size:12px">One email per check, only when something needs attention.</p></div>`;

  const slackLines = [`*${input.siteName}* — ${BRAND.name} found new SEO problems ${triggerText}:`];
  for (const g of groups) {
    slackLines.push(`${ICON[g.severity]} *${g.headline}* — ${g.impact}`);
    for (const u of g.urls.slice(0, 3)) slackLines.push(`    • ${u}`);
    if (g.urls.length > 3) slackLines.push(`    • …and ${g.urls.length - 3} more`);
  }
  slackLines.push(`<${input.siteLink}|Review in ${BRAND.name}>`);

  return { subject, text: textLines.join('\n'), html, slack: { text: slackLines.join('\n') }, groups };
}

export async function postSlack(webhookUrl: string, payload: { text: string }) {
  if (isTest()) {
    console.log('[slack:test] would post to', webhookUrl, '\n' + payload.text);
    return;
  }
  const res = await fetch(webhookUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
  if (!res.ok) throw new Error(`Slack ${res.status}`);
}

export async function sendDigest(o: {
  ws: typeof schema.workspaces.$inferSelect;
  site: typeof schema.sites.$inferSelect;
  crawl: { trigger: string };
  newIssues: IssueLike[];
  limits: PlanLimits;
}) {
  const threshold = (o.site.alertMinSeverity === 'critical' ? 'critical' : 'warning') as Severity;
  const digest = buildDigest({
    siteName: o.site.name,
    siteUrl: o.site.url,
    siteLink: `${appUrl()}/app/sites/${o.site.id}`,
    trigger: o.crawl.trigger,
    issues: o.newIssues,
    threshold,
  });
  if (!digest.groups.length) return;
  if (o.site.alertEmail) {
    const [owner] = await db().select().from(schema.users).where(eq(schema.users.id, o.ws.ownerId));
    if (owner) {
      try {
        await getMailer().send({ to: owner.email, subject: digest.subject, text: digest.text, html: digest.html });
      } catch (e) {
        console.error('[digest] email failed', e);
      }
    }
  }
  if (o.site.slackWebhookUrl && o.limits.slack) {
    try {
      await postSlack(o.site.slackWebhookUrl, digest.slack);
    } catch (e) {
      console.error('[digest] slack failed', e);
    }
  }
}
