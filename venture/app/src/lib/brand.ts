/**
 * Single source of truth for product naming. Change here to rebrand.
 * Safe to import from client and server code.
 */
export const BRAND = {
  name: 'IndexSiren',
  /** placeholder domain; not yet purchased */
  domain: 'indexsiren.com',
  url: 'https://indexsiren.com',
  botName: 'IndexSirenBot',
  userAgent: 'IndexSirenBot/1.0 (+https://indexsiren.com/bot)',
  botInfoUrl: 'https://indexsiren.com/bot',
  tagline: 'Catch the deploy that breaks your client’s SEO — before Google does.',
  reportFooter: 'Monitored by IndexSiren',
  supportEmail: 'support@indexsiren.com',
} as const;
