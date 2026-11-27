import { login, get, parseForms } from './lib.mjs';
const c = await login('probe-a@example.com');
const r = await get('/app/sites/12c66dd9-3b6d-44e1-bc74-cb745b668ede', c);
for (const f of parseForms(r.text)) console.log(JSON.stringify({t: f.text.slice(0,60), h: f.hidden, n: f.names}));
process.exit(0);
