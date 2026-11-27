/**
 * Lifecycle email templates. Pure: (kind, context) -> { subject, text, html }.
 * Every email carries a notification-preferences / unsubscribe link and the postal address
 * footer (MAIL_POSTAL_ADDRESS) that anti-spam laws (CAN-SPAM, PECR) expect.
 */
import { BRAND } from '../brand';
import { esc } from './mailer';

export type LifecycleKind = 'welcome' | 'first_check' | 'trial_ending' | 'trial_ended' | 'payment_failed';

/** Transactional emails are sent even if the user opted out of lifecycle email. */
export const TRANSACTIONAL: Record<LifecycleKind, boolean> = {
  welcome: false,
  first_check: false,
  trial_ending: false,
  trial_ended: false,
  payment_failed: true,
};

export interface TemplateContext {
  appUrl: string;
  prefsUrl: string;
  postalAddress: string;
  /** first_check */
  siteName?: string;
  siteUrl?: string;
  sitePath?: string;
  pagesChecked?: number;
  findings?: { severity: string; title: string }[];
  /** trial */
  trialEndsAt?: Date;
  siteCount?: number;
}

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

function wrap(ctx: TemplateContext, paragraphs: string[], cta?: { label: string; url: string }): RenderedEmail['html'] {
  const body = paragraphs.map((p) => `<p style="margin:0 0 14px;line-height:1.55">${p}</p>`).join('\n');
  const button = cta
    ? `<p style="margin:20px 0"><a href="${esc(cta.url)}" style="display:inline-block;background:#0f172a;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">${esc(cta.label)}</a></p>`
    : '';
  return `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;max-width:560px;color:#0f172a;font-size:15px">
${body}
${button}
<hr style="border:none;border-top:1px solid #e2e8f0;margin:28px 0 12px">
<p style="color:#64748b;font-size:12px;line-height:1.5;margin:0">${BRAND.name} · ${esc(ctx.postalAddress)}<br>
<a href="${esc(ctx.prefsUrl)}" style="color:#64748b">Email preferences / unsubscribe</a></p></div>`;
}

function footerText(ctx: TemplateContext): string {
  return `\n\n--\n${BRAND.name} · ${ctx.postalAddress}\nEmail preferences / unsubscribe: ${ctx.prefsUrl}\n`;
}

const fmtDay = (d: Date) => d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });

export function renderLifecycle(kind: LifecycleKind, ctx: TemplateContext): RenderedEmail {
  const app = ctx.appUrl;
  switch (kind) {
    case 'welcome': {
      const subject = `Welcome to ${BRAND.name}: one step left`;
      const l1 = `Thanks for signing up. Your 14-day Agency trial is running: up to 25 sites, daily checks, Slack alerts and client reports. No card needed.`;
      const l2 = `The step that makes ${BRAND.name} useful: connect your deploy hook. Each site has a secret URL; call it after every deploy and we check the site within minutes, while the change is still fresh in everyone's mind.`;
      const l3 = `It is one line in most pipelines (snippets for Vercel, Netlify and GitHub Actions are on each site's page):`;
      const code = `curl -fsS -X POST "<your site's deploy URL>"`;
      const url = `${app}/app`;
      return {
        subject,
        text: `${l1}\n\n${l2}\n\n${l3}\n\n  ${code}\n\nOpen your sites: ${url}${footerText(ctx)}`,
        html: wrap(
          ctx,
          [esc(l1), esc(l2), esc(l3) + `<br><code style="display:block;margin-top:8px;background:#0f172a;color:#e2e8f0;padding:10px;border-radius:6px;font-size:12px">${esc(code)}</code>`],
          { label: 'Add your deploy hook', url },
        ),
      };
    }
    case 'first_check': {
      const findings = ctx.findings ?? [];
      const serious = findings.filter((f) => f.severity !== 'info');
      const subject = serious.length
        ? `First check of ${ctx.siteName}: ${serious.length} thing${serious.length === 1 ? '' : 's'} worth a look`
        : `First check of ${ctx.siteName}: baseline saved`;
      const lines = [
        `We finished the first check of ${ctx.siteUrl} (${ctx.pagesChecked ?? 0} pages). This is now the baseline: from here on we compare every check against it and only email you when something changes for the worse.`,
        serious.length
          ? `While taking the baseline we noticed problems that already exist today:`
          : `We didn't see anything worrying on the pages we checked.`,
      ];
      const list = serious.slice(0, 6).map((f) => `- [${f.severity.toUpperCase()}] ${f.title}`);
      const url = `${app}${ctx.sitePath ?? '/app'}`;
      return {
        subject,
        text: `${lines.join('\n\n')}${list.length ? '\n' + list.join('\n') : ''}\n\nNext: connect the deploy hook so the next check happens right after a release.\nSite page: ${url}${footerText(ctx)}`,
        html: wrap(
          ctx,
          [
            ...lines.map(esc),
            ...(list.length ? [`<ul style="margin:0;padding-left:18px">${serious.slice(0, 6).map((f) => `<li><strong>${esc(f.severity.toUpperCase())}</strong> ${esc(f.title)}</li>`).join('')}</ul>`] : []),
            esc('Next: connect the deploy hook so the next check happens right after a release.'),
          ],
          { label: 'Open the site page', url },
        ),
      };
    }
    case 'trial_ending': {
      const when = ctx.trialEndsAt ? fmtDay(ctx.trialEndsAt) : 'in 3 days';
      const subject = `Your ${BRAND.name} trial ends ${ctx.trialEndsAt ? 'on ' + when : 'in 3 days'}`;
      const lines = [
        `Your Agency trial ends on ${when}. After that your workspace moves to the Free plan: 1 site, weekly checks, 100 pages, email alerts.`,
        ctx.siteCount && ctx.siteCount > 1
          ? `You're monitoring ${ctx.siteCount} sites. On Free, only the oldest one keeps being checked; the others are paused (not deleted) until you choose a plan.`
          : `Nothing is deleted when the trial ends.`,
        `Plans start at $19/month (Freelancer, 5 sites) or $49/month (Agency, 25 sites). Annual billing gives you 2 months free.`,
      ];
      const url = `${app}/app/billing`;
      return { subject, text: `${lines.join('\n\n')}\n\nChoose a plan: ${url}${footerText(ctx)}`, html: wrap(ctx, lines.map(esc), { label: 'Choose a plan', url }) };
    }
    case 'trial_ended': {
      const subject = `Your ${BRAND.name} trial has ended`;
      const lines = [
        `Your 14-day Agency trial has ended and your workspace is now on the Free plan: 1 site, weekly checks, 100 pages per site.`,
        ctx.siteCount && ctx.siteCount > 1
          ? `${ctx.siteCount - 1} of your ${ctx.siteCount} sites are paused. Their history is kept, and they resume as soon as you pick a plan.`
          : `Your site keeps being checked weekly.`,
        `If ${BRAND.name} caught something useful during the trial, Freelancer ($19/month) and Agency ($49/month) bring back daily checks and deploy-triggered crawls.`,
      ];
      const url = `${app}/app/billing`;
      return { subject, text: `${lines.join('\n\n')}\n\nSee plans: ${url}${footerText(ctx)}`, html: wrap(ctx, lines.map(esc), { label: 'See plans', url }) };
    }
    case 'payment_failed': {
      const subject = `${BRAND.name}: payment failed`;
      const lines = [
        `Your latest ${BRAND.name} payment didn't go through. Monitoring continues for now.`,
        `Please update your card in the billing portal. Stripe will retry automatically over the next few days.`,
      ];
      const url = `${app}/app/billing`;
      return { subject, text: `${lines.join('\n\n')}\n\nUpdate your card: ${url}${footerText(ctx)}`, html: wrap(ctx, lines.map(esc), { label: 'Update payment method', url }) };
    }
  }
}
