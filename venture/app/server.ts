/**
 * Production web server: Next.js behind a tiny wrapper that APPENDS the TCP peer address to
 * X-Forwarded-For. Next itself only sets X-Forwarded-For when it is absent, which would let
 * clients choose their own rate-limit identity. With this wrapper the right-most entry is
 * always the real peer, so TRUSTED_PROXY_HOPS counts proxies reliably:
 *   1 (default) = clients connect directly to this server
 *   2           = one reverse proxy (nginx, Caddy, Fly, Render...) in front of it
 * A too-low value is fail-safe: users behind the proxy share one rate-limit bucket.
 *
 * Usage: npm run build && npm start   (PORT, BIND_HOST env vars)
 */
import './src/lib/loadenv';
import http from 'node:http';
import next from 'next';

const port = Number(process.env.PORT ?? 3000);
const hostname = process.env.BIND_HOST ?? '0.0.0.0';

async function main() {
  // Marker checked by src/instrumentation.ts: production must run through this wrapper.
  process.env.INDEXSIREN_SERVER = 'server.ts';
  const app = next({ dev: false, hostname, port });
  const handle = app.getRequestHandler();
  await app.prepare();
  http
    .createServer((req, res) => {
      const peer = (req.socket.remoteAddress ?? 'unknown').replace(/^::ffff:/, '');
      const prior = req.headers['x-forwarded-for'];
      const priorStr = Array.isArray(prior) ? prior.join(', ') : prior;
      req.headers['x-forwarded-for'] = priorStr ? `${priorStr}, ${peer}` : peer;
      void handle(req, res);
    })
    .listen(port, hostname, () => console.log(`[web] listening on http://${hostname}:${port}`));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
