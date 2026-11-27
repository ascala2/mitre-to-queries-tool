import { login, get, actionForms, q, FIX, BASE } from './lib.mjs';
const c = await login('probe-a@example.com');
const r = await get('/app/sites/new', c);
const [a] = actionForms(r.text);
// progressive-enhancement (no-JS) path: a plain multipart POST of the form, as the browser does without JS
const html = r.text;
const hidden = [...html.matchAll(/<input type="hidden" name="([^"]+)"(?: value="([^"]*)")?/g)];
const fd = new FormData();
for (const m of hidden) fd.append(m[1], (m[2]??'').replace(/&quot;/g,'"').replace(/&amp;/g,'&'));
fd.append('url', FIX); fd.append('name','probe');
const res = await fetch(BASE + '/app/sites/new', { method: 'POST', body: fd, headers: { cookie: c }, redirect: 'manual' });
console.log(res.status, res.headers.get('location'), [...hidden].map(m=>m[1]));
console.log(await q('select id,name,url,host from sites'));
process.exit(0);
