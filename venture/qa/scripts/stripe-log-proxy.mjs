// Logs every request body sent to Stripe (stripe-mock) so QA can verify price IDs per plan/interval.
// node stripe-log-proxy.mjs 12112 http://localhost:12111 /path/to/log.jsonl
import http from 'node:http';
import fs from 'node:fs';
const [port = 12112, target = 'http://localhost:12111', log = 'stripe-requests.jsonl'] = process.argv.slice(2);
http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  fs.appendFileSync(log, JSON.stringify({ t: Date.now(), method: req.method, url: req.url, body: decodeURIComponent(body.replace(/\+/g, ' ')) }) + '\n');
  const r = await fetch(target + req.url, { method: req.method, headers: { ...req.headers, host: new URL(target).host }, body: req.method === 'GET' ? undefined : body });
  res.writeHead(r.status, { 'content-type': r.headers.get('content-type') ?? 'application/json' });
  res.end(Buffer.from(await r.arrayBuffer()));
}).listen(Number(port), () => console.log('stripe log proxy on', port));
