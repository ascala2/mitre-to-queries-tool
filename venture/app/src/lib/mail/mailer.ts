import { db, schema } from '../db';
import { isDevLike } from '../env';
import { BRAND } from '../brand';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
  /** Extra headers, e.g. List-Unsubscribe. */
  headers?: Record<string, string>;
}

export interface Mailer {
  send(msg: MailMessage): Promise<void>;
}

/** Sends via the Resend HTTP API. */
export class ResendMailer implements Mailer {
  constructor(
    private apiKey: string,
    private from = process.env.MAIL_FROM ?? `${BRAND.name} <alerts@${BRAND.domain}>`,
  ) {}
  async send(msg: MailMessage) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${this.apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: this.from, to: [msg.to], subject: msg.subject, text: msg.text, html: msg.html, headers: msg.headers }),
    });
    if (!res.ok) throw new Error(`Resend error ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
}

/** Dev/test: logs to console and stores in dev_emails so tests can read magic links. */
export class DevMailer implements Mailer {
  constructor() {
    if (!isDevLike()) throw new Error('DevMailer cannot be used when APP_ENV=production');
  }
  async send(msg: MailMessage) {
    console.log(`\n[DevMailer] to=${msg.to} subject=${msg.subject}\n${msg.text}\n`);
    await db().insert(schema.devEmails).values({ to: msg.to.toLowerCase(), subject: msg.subject, text: msg.text, html: msg.html ?? null });
  }
}

let mailer: Mailer | null = null;
export function getMailer(): Mailer {
  if (mailer) return mailer;
  const key = process.env.RESEND_API_KEY;
  if (key) mailer = new ResendMailer(key);
  else if (isDevLike()) mailer = new DevMailer();
  else {
    // Never fall back to DevMailer (it stores sign-in links in the DB) in production.
    throw new Error('RESEND_API_KEY is not set and APP_ENV=production: refusing to use DevMailer. Configure Resend or set APP_ENV=development.');
  }
  return mailer;
}

/** For tests: inject a capturing mailer. */
export function setMailerForTests(m: Mailer | null) {
  mailer = m;
}

/** For tests. */
export function resetMailerForTests() {
  mailer = null;
}

/** Minimal HTML escaping for templated emails. */
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
