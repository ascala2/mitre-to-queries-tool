import { Agent, request } from 'undici';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { assertPublicUrl, guardedLookup, SsrfError } from './ssrf';
import { USER_AGENT } from '../env';

const gunzip = promisify(zlib.gunzip);
const inflate = promisify(zlib.inflate);
const brotli = promisify(zlib.brotliDecompress);

let agent: Agent | null = null;
function getAgent() {
  if (!agent) {
    agent = new Agent({
      connect: { lookup: guardedLookup as never, timeout: 10_000 },
      headersTimeout: 15_000,
      bodyTimeout: 15_000,
      connections: 8,
    });
  }
  return agent;
}

export interface FetchResult {
  requestedUrl: string;
  finalUrl: string;
  status: number;
  headers: Record<string, string>;
  body: string | null;
  redirectChain: { url: string; status: number }[];
  error: string | null;
}

export interface FetchOptions {
  maxRedirects?: number;
  maxBytes?: number;
  /** Only read bodies for these content types (prefix match). Default: html + xml + text. */
  readBodyFor?: (contentType: string) => boolean;
}

const defaultReadable = (ct: string) =>
  ct === '' || ct.includes('html') || ct.includes('xml') || ct.startsWith('text/');

function flattenHeaders(h: Record<string, string | string[] | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(h)) {
    if (v === undefined) continue;
    out[k.toLowerCase()] = Array.isArray(v) ? v.join(', ') : v;
  }
  return out;
}

async function readLimited(body: AsyncIterable<Buffer>, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of body) {
    size += c.length;
    if (size > maxBytes) {
      chunks.push(c.subarray(0, Math.max(0, c.length - (size - maxBytes))));
      break;
    }
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

async function decode(buf: Buffer, encoding: string | undefined): Promise<Buffer> {
  const enc = (encoding ?? '').toLowerCase();
  try {
    if (enc.includes('gzip')) return await gunzip(buf);
    if (enc.includes('br')) return await brotli(buf);
    if (enc.includes('deflate')) return await inflate(buf);
  } catch {
    /* fall through with raw */
  }
  return buf;
}

/** Fetch a URL following redirects manually, validating every hop with the SSRF guard. */
export async function safeFetch(url: string, opts: FetchOptions = {}): Promise<FetchResult> {
  const maxRedirects = opts.maxRedirects ?? 10;
  const maxBytes = opts.maxBytes ?? 5 * 1024 * 1024;
  const readable = opts.readBodyFor ?? defaultReadable;
  const chain: { url: string; status: number }[] = [];
  let current = url;
  const seen = new Set<string>();

  for (let hop = 0; hop <= maxRedirects; hop++) {
    try {
      await assertPublicUrl(current);
    } catch (e) {
      return { requestedUrl: url, finalUrl: current, status: 0, headers: {}, body: null, redirectChain: chain, error: (e as Error).message };
    }
    let res;
    try {
      res = await request(current, {
        method: 'GET',
        dispatcher: getAgent(),
        headers: {
          'user-agent': USER_AGENT,
          accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8,*/*;q=0.5',
          'accept-encoding': 'gzip, deflate, br',
        },
      });
    } catch (e) {
      const err = e as Error & { code?: string; cause?: Error };
      const msg = err instanceof SsrfError || err.cause instanceof SsrfError ? (err.cause ?? err).message : err.code ? `${err.code}: ${err.message}` : err.message;
      return { requestedUrl: url, finalUrl: current, status: 0, headers: {}, body: null, redirectChain: chain, error: msg };
    }
    const headers = flattenHeaders(res.headers as Record<string, string | string[] | undefined>);
    const status = res.statusCode;
    if (status >= 300 && status < 400 && headers.location) {
      await res.body.dump().catch(() => {});
      chain.push({ url: current, status });
      let next: string;
      try {
        next = new URL(headers.location, current).toString();
      } catch {
        return { requestedUrl: url, finalUrl: current, status, headers, body: null, redirectChain: chain, error: 'Invalid redirect location' };
      }
      if (seen.has(next)) {
        return { requestedUrl: url, finalUrl: next, status, headers, body: null, redirectChain: chain, error: 'Redirect loop' };
      }
      seen.add(current);
      current = next;
      continue;
    }
    const ct = (headers['content-type'] ?? '').toLowerCase();
    let body: string | null = null;
    if (readable(ct)) {
      try {
        const raw = await readLimited(res.body as unknown as AsyncIterable<Buffer>, maxBytes);
        body = (await decode(raw, headers['content-encoding'])).toString('utf8');
      } catch (e) {
        return { requestedUrl: url, finalUrl: current, status, headers, body: null, redirectChain: chain, error: (e as Error).message };
      }
    } else {
      await res.body.dump().catch(() => {});
    }
    return { requestedUrl: url, finalUrl: current, status, headers, body, redirectChain: chain, error: null };
  }
  return { requestedUrl: url, finalUrl: current, status: 0, headers: {}, body: null, redirectChain: chain, error: 'Too many redirects' };
}
