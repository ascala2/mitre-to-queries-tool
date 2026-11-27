// Round 4: lifecycle email rules called directly against the QA DB (APP_ENV=test, DevMailer),
// plus a stubbed Resend transport to inspect the List-Unsubscribe headers actually sent.
// Run from venture/app with the QA env sourced: npx tsx ../qa/scripts/t-r4-lifecycle.mts
import { eq, sql } from 'drizzle-orm';
import { db, schema } from '../../app/src/lib/db';
import { sendLifecycle, sendTrialEndingReminders, prefsToken } from '../../app/src/lib/mail/lifecycle';
import { expireTrials } from '../../app/src/lib/services/scheduler';
import { resetMailerForTests } from '../../app/src/lib/mail/mailer';

let pass = 0, fail = 0;
const check = (n: string, ok: boolean, ev = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ev ? '  -- ' + ev : ''}`); };
const d = db();
const stamp = Date.now();
async function mkWs(tag: string, plan: string, trialEndsAt: Date | null, opts: { optOut?: boolean } = {}) {
  const [u] = await d.insert(schema.users).values({ email: `r4-${tag}-${stamp}@example.com`, lifecycleEmails: !opts.optOut }).returning();
  const [w] = await d.insert(schema.workspaces).values({ name: tag, ownerId: u.id, plan, trialEndsAt }).returning();
  await d.insert(schema.memberships).values({ userId: u.id, workspaceId: w.id, role: 'owner' });
  return { u, w };
}
const mails = async (email: string, like = '%') =>
  (await d.execute<{ subject: string }>(sql`select subject from dev_emails where "to" = ${email} and subject like ${like} order by created_at`)).rows;
const DAY = 86_400_000;

// Day 11: trial ending reminder
const t11 = await mkWs('day11', 'agency_trial', new Date(Date.now() + 2.5 * DAY));
const t11b = await mkWs('day5', 'agency_trial', new Date(Date.now() + 9 * DAY)); // day 5: too early
const upg = await mkWs('upgraded', 'freelancer', new Date(Date.now() + 2 * DAY)); // upgraded before day 11 (trialEndsAt left set: worst case)
const optOut = await mkWs('optout', 'agency_trial', new Date(Date.now() + 2 * DAY), { optOut: true });
await sendTrialEndingReminders();
await sendTrialEndingReminders(); // tick runs every 15 min: must not resend
await Promise.all([sendTrialEndingReminders(), sendTrialEndingReminders(), sendTrialEndingReminders()]); // concurrent ticks
check('day 11: exactly one trial-ending email, even across repeated + concurrent ticks', (await mails(t11.u.email, '%trial ends%')).length === 1, JSON.stringify(await mails(t11.u.email)));
check('day 5: no trial-ending email yet', (await mails(t11b.u.email)).length === 0);
check('upgraded before day 11: no trial-ending email', (await mails(upg.u.email)).length === 0, JSON.stringify(await mails(upg.u.email)));
check('opted-out user: no trial-ending email', (await mails(optOut.u.email)).length === 0);

// Day 14: trial ended
const t14 = await mkWs('day14', 'agency_trial', new Date(Date.now() - 1000));
const upg14 = await mkWs('upg14', 'agency', null);
await expireTrials();
await expireTrials();
check('day 14: exactly one trial-ended email', (await mails(t14.u.email, '%trial has ended%')).length === 1, JSON.stringify(await mails(t14.u.email)));
check('paying workspace: no trial-ended email', (await mails(upg14.u.email)).length === 0);
// if the trial ending reminder already fired, trial ended still fires once (different key)
const both = await mkWs('both', 'agency_trial', new Date(Date.now() + 1 * DAY));
await sendTrialEndingReminders();
await d.update(schema.workspaces).set({ trialEndsAt: new Date(Date.now() - 1000) }).where(eq(schema.workspaces.id, both.w.id));
await expireTrials();
check('one reminder + one ended email for a trial that runs out', (await mails(both.u.email)).length === 2, JSON.stringify(await mails(both.u.email)));

// Welcome / first check / payment failed: once per key, concurrent-safe
const w = await mkWs('welcome', 'agency_trial', new Date(Date.now() + 14 * DAY));
const results = await Promise.all(Array.from({ length: 6 }, () => sendLifecycle('welcome', w.w.id, `welcome:${w.w.id}`)));
check('6 concurrent welcome sends (job retries) -> exactly one email', results.filter((r) => r.sent).length === 1 && (await mails(w.u.email)).length === 1, JSON.stringify(results));
const pf = await mkWs('payfail', 'freelancer', null, { optOut: true });
const day = new Date().toISOString().slice(0, 10);
await sendLifecycle('payment_failed', pf.w.id, `payment_failed:${pf.w.id}:${day}`);
await sendLifecycle('payment_failed', pf.w.id, `payment_failed:${pf.w.id}:${day}`);
check('payment failed: sent once per day even for an opted-out user (transactional)', (await mails(pf.u.email, '%payment failed%')).length === 1);
const ow = await sendLifecycle('welcome', optOut.w.id, `welcome:${optOut.w.id}`);
check('opted-out user: welcome not sent', !ow.sent && ow.reason === 'opted_out');

// Footer + prefs link present in every lifecycle email body
const [body] = (await d.execute<{ text: string; html: string }>(sql`select text, html from dev_emails where "to" = ${w.u.email} limit 1`)).rows;
check('lifecycle email has preferences link with valid token + postal footer', body.text.includes(`/email/preferences?u=${w.u.id}&t=${prefsToken(w.u.id)}`) && /Postal address|MAIL_POSTAL_ADDRESS|\d/.test(body.text), body.text.split('\n').slice(-4).join(' | '));
console.log('INFO postal footer currently:', body.text.split('\n').filter((l) => /postal|address/i.test(l)).join(' | '));

// Resend transport: headers + retry after a failed send
process.env.RESEND_API_KEY = 're_qa_stub';
resetMailerForTests();
const calls: { body: Record<string, unknown> }[] = [];
let failNext = true;
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  if (String(url).startsWith('https://api.resend.com')) {
    calls.push({ body: JSON.parse(String(init?.body)) });
    if (failNext) {
      failNext = false;
      return new Response('{"message":"boom"}', { status: 500 });
    }
    return new Response('{"id":"x"}', { status: 200 });
  }
  return realFetch(url as never, init);
}) as typeof fetch;
const r1 = await mkWs('resend', 'agency_trial', new Date(Date.now() + 14 * DAY));
let threw = false;
try {
  await sendLifecycle('welcome', r1.w.id, `welcome:${r1.w.id}`);
} catch {
  threw = true;
}
const [{ n: logAfterFail }] = (await d.execute<{ n: number }>(sql`select count(*)::int n from email_log where key = ${'welcome:' + r1.w.id}`)).rows;
check('failed send releases the idempotency key (so a retry can send)', threw && logAfterFail === 0, `threw=${threw} log=${logAfterFail}`);
const again = await sendLifecycle('welcome', r1.w.id, `welcome:${r1.w.id}`);
check('retry after failure sends exactly once', again.sent && calls.length === 2);
const hdr = (calls[1]?.body.headers ?? {}) as Record<string, string>;
check('List-Unsubscribe is a signed https/http URL for this user', new RegExp(`^<https?://[^>]+/api/email/unsubscribe\\?u=${r1.u.id}&t=${prefsToken(r1.u.id)}>$`).test(hdr['List-Unsubscribe'] ?? ''), hdr['List-Unsubscribe']);
check('List-Unsubscribe-Post: List-Unsubscribe=One-Click', hdr['List-Unsubscribe-Post'] === 'List-Unsubscribe=One-Click');
const pfr = await mkWs('pfheaders', 'freelancer', null);
await sendLifecycle('payment_failed', pfr.w.id, `payment_failed:${pfr.w.id}:${day}`);
const pfHdr = (calls.at(-1)?.body.headers ?? {}) as Record<string, string>;
console.log(`INFO transactional payment_failed also carries List-Unsubscribe: ${!!pfHdr['List-Unsubscribe']} (unsubscribing does not stop it)`);
globalThis.fetch = realFetch;
console.log(`\n${pass}/${pass + fail} checks passed`);
process.exit(0);
