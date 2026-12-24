// Serves public/ and runs the api/ functions the way Vercel does. For local use only.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const root = new URL('../public/', import.meta.url).pathname;
const TYPE = { '.html': 'text/html; charset=utf-8', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.glb': 'model/gltf-binary', '.svg': 'image/svg+xml', '.js': 'text/javascript' };
export function serve(port) {
  const s = createServer(async (q, r) => {
    const u = new URL(q.url, `http://${q.headers.host}`);
    try {
      const m = u.pathname.match(/^\/api\/([a-z]+)$/);
      if (m) {
        const mod = await import(`../api/${m[1]}.js`), c = [];
        for await (const x of q) c.push(x);
        const fn = mod[q.method];
        if (!fn) { r.writeHead(405).end(); return; }
        const a = await fn(new Request(u, { method: q.method, headers: q.headers, body: q.method === 'GET' ? undefined : Buffer.concat(c) }));
        r.writeHead(a.status, Object.fromEntries(a.headers)).end(Buffer.from(await a.arrayBuffer()));
        return;
      }
      const f = normalize(decodeURIComponent(u.pathname)).replace(/^\/$/, '/index.html');
      const b = await readFile(join(root, f));
      r.writeHead(200, { 'content-type': TYPE[extname(f)] || 'application/octet-stream' }).end(b);
    } catch (e) { r.writeHead(404).end('Not found'); }
  });
  return new Promise(ok => s.listen(port, () => ok(s)));
}
