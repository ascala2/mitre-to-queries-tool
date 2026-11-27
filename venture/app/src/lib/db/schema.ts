import {
  pgTable,
  uuid,
  text,
  timestamp,
  integer,
  boolean,
  jsonb,
  index,
  uniqueIndex,
  primaryKey,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import type { JsonLdInfo, Hreflang } from '../crawler/types';

const ts = (name: string) => timestamp(name, { withTimezone: true });
const id = () => uuid('id').primaryKey().defaultRandom();

export const users = pgTable('users', {
  id: id(),
  email: text('email').notNull().unique(),
  /** Product/lifecycle emails (welcome, trial reminders). Transactional emails ignore this. */
  lifecycleEmails: boolean('lifecycle_emails').notNull().default(true),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const workspaces = pgTable('workspaces', {
  id: id(),
  name: text('name').notNull(),
  ownerId: uuid('owner_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  /** free | freelancer | agency | studio | agency_trial */
  plan: text('plan').notNull().default('free'),
  trialEndsAt: ts('trial_ends_at'),
  billingInterval: text('billing_interval'),
  subscriptionStatus: text('subscription_status'),
  stripeCustomerId: text('stripe_customer_id'),
  stripeSubscriptionId: text('stripe_subscription_id'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const memberships = pgTable(
  'memberships',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    role: text('role').notNull().default('owner'),
  },
  (t) => [primaryKey({ columns: [t.userId, t.workspaceId] })],
);

export const magicLinks = pgTable('magic_links', {
  id: id(),
  email: text('email').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: ts('expires_at').notNull(),
  usedAt: ts('used_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const sessions = pgTable('sessions', {
  /** sha256 of the cookie token */
  id: text('id').primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: ts('expires_at').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

/** Dev/test only: emails captured by DevMailer. */
export const devEmails = pgTable('dev_emails', {
  id: id(),
  to: text('to').notNull(),
  subject: text('subject').notNull(),
  text: text('text').notNull(),
  html: text('html'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const sites = pgTable(
  'sites',
  {
    id: id(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    url: text('url').notNull(),
    host: text('host').notNull(),
    sitemapUrl: text('sitemap_url'),
    ignorePatterns: jsonb('ignore_patterns').$type<string[]>().notNull().default([]),
    deployToken: text('deploy_token').notNull(),
    reportToken: text('report_token').notNull().unique(),
    slackWebhookUrl: text('slack_webhook_url'),
    alertEmail: boolean('alert_email').notNull().default(true),
    /** warning | critical | off */
    alertMinSeverity: text('alert_min_severity').notNull().default('warning'),
    baselineCrawlId: uuid('baseline_crawl_id'),
    lastCrawlAt: ts('last_crawl_at'),
    /** pending | ok | warning | critical | error */
    status: text('status').notNull().default('pending'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('sites_workspace_idx').on(t.workspaceId)],
);

export const crawls = pgTable(
  'crawls',
  {
    id: id(),
    siteId: uuid('site_id')
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    /** initial | scheduled | deploy | manual */
    trigger: text('trigger').notNull(),
    /** queued | running | done | failed */
    status: text('status').notNull().default('queued'),
    startedAt: ts('started_at'),
    /** Updated by the worker while a crawl runs; stale heartbeats are reaped. */
    heartbeatAt: ts('heartbeat_at'),
    finishedAt: ts('finished_at'),
    pageCount: integer('page_count').notNull().default(0),
    robotsStatus: integer('robots_status'),
    robotsTxt: text('robots_txt'),
    sitemapUrl: text('sitemap_url'),
    sitemapFound: boolean('sitemap_found'),
    sitemapUrlCount: integer('sitemap_url_count'),
    /** Final URL when the start URL redirected to another host. */
    effectiveUrl: text('effective_url'),
    /** Where the start URL ended up after redirects (used to detect off-site moves). */
    startFinalUrl: text('start_final_url'),
    newIssueCount: integer('new_issue_count').notNull().default(0),
    error: text('error'),
    notes: jsonb('notes').$type<string[]>().notNull().default([]),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('crawls_site_idx').on(t.siteId, t.createdAt),
    // At most one queued/running crawl per site, enforced by the database.
    uniqueIndex('crawls_one_active_per_site').on(t.siteId).where(sql`status in ('queued', 'running')`),
  ],
);

export const pages = pgTable(
  'pages',
  {
    id: id(),
    crawlId: uuid('crawl_id')
      .notNull()
      .references(() => crawls.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    finalUrl: text('final_url'),
    status: integer('status').notNull(),
    redirectChain: jsonb('redirect_chain').$type<{ url: string; status: number }[]>().notNull().default([]),
    contentType: text('content_type'),
    title: text('title'),
    metaDescription: text('meta_description'),
    h1: text('h1'),
    canonical: text('canonical'),
    metaRobots: text('meta_robots'),
    xRobotsTag: text('x_robots_tag'),
    hreflang: jsonb('hreflang').$type<Hreflang[]>().notNull().default([]),
    jsonld: jsonb('jsonld').$type<JsonLdInfo>(),
    internalLinkCount: integer('internal_link_count').notNull().default(0),
    contentHash: text('content_hash'),
    error: text('error'),
  },
  (t) => [uniqueIndex('pages_crawl_url_idx').on(t.crawlId, t.url)],
);

export const issues = pgTable(
  'issues',
  {
    id: id(),
    siteId: uuid('site_id')
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    firstCrawlId: uuid('first_crawl_id').notNull(),
    lastCrawlId: uuid('last_crawl_id').notNull(),
    rule: text('rule').notNull(),
    severity: text('severity').notNull(),
    url: text('url'),
    fingerprint: text('fingerprint').notNull(),
    before: text('before'),
    after: text('after'),
    /** open | snoozed | resolved */
    status: text('status').notNull().default('open'),
    snoozedUntil: ts('snoozed_until'),
    resolvedAt: ts('resolved_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('issues_site_idx').on(t.siteId, t.status), index('issues_fp_idx').on(t.siteId, t.fingerprint)],
);

export const instantChecks = pgTable('instant_checks', {
  id: id(),
  url: text('url').notNull(),
  ipHash: text('ip_hash').notNull(),
  /** queued | running | done | failed */
  status: text('status').notNull().default('queued'),
  result: jsonb('result'),
  error: text('error'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const rateLimits = pgTable(
  'rate_limits',
  {
    key: text('key').notNull(),
    windowStart: ts('window_start').notNull(),
    count: integer('count').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.key, t.windowStart] })],
);

export const events = pgTable(
  'events',
  {
    id: id(),
    name: text('name').notNull(),
    workspaceId: uuid('workspace_id'),
    userId: uuid('user_id'),
    props: jsonb('props').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('events_name_idx').on(t.name, t.createdAt)],
);

export const stripeEvents = pgTable('stripe_events', {
  id: text('id').primaryKey(),
  type: text('type').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

/** Idempotency log for lifecycle emails: one row per logical email (unique key). */
export const emailLog = pgTable('email_log', {
  key: text('key').primaryKey(),
  kind: text('kind').notNull(),
  to: text('to').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

/** Newsletter / checklist sign-ups (double opt-in). */
export const subscribers = pgTable('subscribers', {
  id: id(),
  email: text('email').notNull().unique(),
  /** pending | confirmed | unsubscribed */
  status: text('status').notNull().default('pending'),
  source: text('source').notNull().default('deploy-mistakes'),
  confirmTokenHash: text('confirm_token_hash'),
  ipHash: text('ip_hash'),
  createdAt: ts('created_at').notNull().defaultNow(),
  confirmedAt: ts('confirmed_at'),
});
