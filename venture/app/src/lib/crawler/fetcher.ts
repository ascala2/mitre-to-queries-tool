import { Agent, request } from 'undici';
import zlib from 'node:zlib';
import { Readable } from 'node:stream';
import { assertPublicUrl, guardedLookup, SsrfError } from './ssrf';
import { USER_AGENT } from '../env';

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
  /** true when the body was cut at maxBytes (compressed or decompressed) */
  truncated?: boolean;
}

export interface FetchOptions {
  maxRedirects?: number;
  /** Max bytes read from the wire AND max bytes after decompression. */
  maxBytes?: number;
  /** Total deadline for the whole fetch (all redirect hops, headers and body). */
  deadlineMs?: number;
  /** Only read bodies for these content types. Default: html + xml + text. */
  readBodyFor?: (contentType: string) => boolean;
}

/** Size caps per resource kind (decompressed). */
export const LIMITS = {
  html: 5 * 1024 * 1024,
  /** Google ignores robots.txt content after 500 KiB. */
  robots: 512 * 1024,
  sitemap: 5 * 1024 * 1024,
};
export const DEFAULT_DEADLINE_MS = 20_000;

const defaultReadable = (ct: string) => ct === '' || ct.includes('html') || ct.includes('xml') || ct.startsWith('text/');

function flattenHeaders(h: Record<string, string | string[] | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(h)) {
    if (v === undefined) continue;
    out[k.toLowerCase()] = Array.isArray(v) ? v.join(', ') : v;
  }
  return out;
}

function decompressor(encoding: string | undefined): zlib.Gunzip | zlib.BrotliDecompress | zlib.Inflate | null {
  const enc = (encoding ?? '').toLowerCase().trim();
  if (enc.includes('gzip')) return zlib.createGunzip();
  if (enc.includes('br')) return zlib.createBrotliDecompress();
  if (enc.includes('deflate')) return zlib.createInflate();
  return null;
}

/**
 * Read a response body with a hard cap on BOTH the raw (wire) bytes and the decoded bytes.
 * Decompression is streamed and stopped as soon as the decoded output exceeds the cap, so a
 * decompression bomb never inflates in memory beyond maxBytes.
 */
export async function readBodyLimited(
  body: AsyncIterable<Buffer | Uint8Array>,
  encoding: string | undefined,
  maxBytes: number,
): Promise<{ buf: Buffer; truncated: boolean }> {
  let rawSize = 0;
  let rawTruncated = false;
  // Raw source limited to maxBytes of wire data.
  async function* limitedRaw() {
    for await (const c of body) {
      const chunk = Buffer.isBuffer(c) ? c : Buffer.from(c);
      rawSize += chunk.length;
      if (rawSize > maxBytes) {
        rawTruncated = true;
        yield chunk.subarray(0, chunk.length - (rawSize - maxBytes));
        return;
      }
      yield chunk;
    }
  }
  const dec = decompressor(encoding);
  const source: AsyncIterable<Buffer> = dec ? Readable.from(limitedRaw()).pipe(dec) : limitedRaw();
  const out: Buffer[] = [];
  let size = 0;
  let truncated = false;
  try {
    for await (const c of source) {
      const chunk = c as Buffer;
      size += chunk.length;
      if (size > maxBytes) {
        out.push(chunk.subarray(0, chunk.length - (size - maxBytes)));
        truncated = true;
        break;
      }
      out.push(chunk);
    }
  } catch {
    // Corrupt/truncated compressed stream: keep what we decoded so far.
    truncated = true;
  } finally {
    if (dec) dec.destroy();
  }
  return { buf: Buffer.concat(out), truncated: truncated || rawTruncated };
}

/** Fetch a URL following redirects manually, validating every hop with the SSRF guard. */
export async function safeFetch(url: string, opts: FetchOptions = {}): Promise<FetchResult> {
  const maxRedirects = opts.maxRedirects ?? 10;
  const maxBytes = opts.maxBytes ?? LIMITS.html;
  const deadlineMs = opts.deadlineMs ?? DEFAULT_DEADLINE_MS;
  const readable = opts.readBodyFor ?? defaultReadable;
  const chain: { url: string; status: number }[] = [];
  let current = url;
  const seen = new Set<string>();
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(new Error(`Timed out after ${Math.round(deadlineMs / 1000)}s`)), deadlineMs);
  const fail = (status: number, error: string, headers: Record<string, string> = {}): FetchResult => ({
    requestedUrl: url,
    finalUrl: current,
    status,
    headers,
    body: null,
    redirectChain: chain,
    error,
  });
  const abortMsg = () => (ac.signal.reason instanceof Error ? ac.signal.reason.message : 'Timed out');

  try {
    for (let hop = 0; hop <= maxRedirects; hop++) {
      try {
        await assertPublicUrl(current);
      } catch (e) {
        return fail(0, (e as Error).message);
      }
      let res;
      try {
        res = await request(current, {
          method: 'GET',
          dispatcher: getAgent(),
          signal: ac.signal,
          headers: {
            'user-agent': USER_AGENT,
            accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8,*/*;q=0.5',
            'accept-encoding': 'gzip, deflate, br',
          },
        });
      } catch (e) {
        if (ac.signal.aborted) return fail(0, abortMsg());
        const err = e as Error & { code?: string; cause?: Error };
        const msg =
          err instanceof SsrfError || err.cause instanceof SsrfError
            ? (err.cause ?? err).message
            : err.code
              ? `${err.code}: ${err.message}`
              : err.message;
        return fail(0, msg);
      }
      // We destroy bodies early (caps, deadline, non-HTML); never let that surface as an
      // unhandled 'error' event that would crash the worker.
      res.body.on('error', () => {});
      const headers = flattenHeaders(res.headers as Record<string, string | string[] | undefined>);
      const status = res.statusCode;
      if (status >= 300 && status < 400 && headers.location) {
        await res.body.dump().catch(() => {});
        chain.push({ url: current, status });
        let next: string;
        try {
          next = new URL(headers.location, current).toString();
        } catch {
          return fail(status, 'Invalid redirect location', headers);
        }
        if (seen.has(next) || next === current) {
          current = next;
          return fail(status, 'Redirect loop', headers);
        }
        seen.add(current);
        current = next;
        continue;
      }
      const ct = (headers['content-type'] ?? '').toLowerCase();
      let body: string | null = null;
      let truncated = false;
      if (readable(ct)) {
        try {
          const r = await readBodyLimited(res.body as unknown as AsyncIterable<Buffer>, headers['content-encoding'], maxBytes);
          body = r.buf.toString('utf8');
          truncated = r.truncated;
          if (truncated) res.body.destroy();
        } catch (e) {
          res.body.destroy();
          if (ac.signal.aborted) return fail(0, abortMsg(), headers);
          return fail(status, (e as Error).message, headers);
        }
        if (ac.signal.aborted) return fail(0, abortMsg(), headers);
      } else {
        res.body.destroy();
      }
      return { requestedUrl: url, finalUrl: current, status, headers, body, redirectChain: chain, error: null, truncated };
    }
    return fail(0, 'Too many redirects');
  } finally {
    clearTimeout(timer);
  }
}
