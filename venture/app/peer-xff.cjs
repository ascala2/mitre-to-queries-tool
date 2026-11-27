/**
 * Preload for the standalone production server (Docker/Railway):
 *   node -r ./peer-xff.cjs server.js
 * Appends the TCP peer address to X-Forwarded-For on every request before Next.js sees it, so
 * the right-most entry is always the real peer and TRUSTED_PROXY_HOPS counts proxies reliably
 * (same behaviour as server.ts). Also sets the marker that src/instrumentation.ts requires in
 * production, so a bare `next start` / `node server.js` without this preload refuses to serve.
 */
'use strict';
const http = require('node:http');

process.env.INDEXSIREN_SERVER = 'server.ts';

const origEmit = http.Server.prototype.emit;
http.Server.prototype.emit = function (event, req, ...rest) {
  if (event === 'request' && req && req.headers) {
    const peer = String((req.socket && req.socket.remoteAddress) || 'unknown').replace(/^::ffff:/, '');
    const prior = req.headers['x-forwarded-for'];
    const priorStr = Array.isArray(prior) ? prior.join(', ') : prior;
    req.headers['x-forwarded-for'] = priorStr ? `${priorStr}, ${peer}` : peer;
  }
  return origEmit.call(this, event, req, ...rest);
};
