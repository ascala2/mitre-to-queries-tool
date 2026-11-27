/** CLI: run the fixture site. PORT env (default 4010). */
import { createFixtureSite } from './site';

const port = Number(process.env.FIXTURE_PORT ?? process.env.PORT ?? 4010);
const site = createFixtureSite();
site.listen(port).then((p) => console.log(`[fixture] listening on http://127.0.0.1:${p}`));
