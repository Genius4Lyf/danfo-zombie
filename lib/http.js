import { createHash } from 'node:crypto';
import { db, dbUrl, migrate } from './db.js';

export class Fail extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });

const sha = s => createHash('sha256').update(s).digest('hex');
export const hashToken = sha;

// Wraps a handler: same-site check, database check, and errors as JSON.
export const route = fn => async req => {
  try {
    if (req.method !== 'GET') {
      const o = req.headers.get('origin'), h = req.headers.get('x-forwarded-host') || req.headers.get('host');
      if (!o || new URL(o).host !== h) throw new Fail(403, 'origin', 'This request came from another site.');
      if (!/^application\/json/.test(req.headers.get('content-type') || '')) throw new Fail(415, 'type', 'Send JSON.');
    }
    if (!dbUrl()) throw new Fail(503, 'not_ready', 'The leaderboard is not switched on yet.');
    await migrate();
    return await fn(req);
  } catch (e) {
    if (e instanceof Fail) return json({ error: e.code, message: e.message }, e.status);
    console.error(req.method, new URL(req.url, 'http://x').pathname, e);
    return json({ error: 'server', message: 'Something went wrong on our side. Try again.' }, 500);
  }
};

export async function body(req) {
  const t = await req.text();
  if (t.length > 4000) throw new Fail(413, 'size', 'That is too much data.');
  let b; try { b = JSON.parse(t); } catch { throw new Fail(400, 'json', 'That was not valid JSON.'); }
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw new Fail(400, 'json', 'That was not valid JSON.');
  return b;
}

const ip = req => req.headers.get('x-real-ip') || (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'local';

// Counts attempts per key in a fixed window. Addresses are stored only as hashes.
export async function limit(req, what, max, minutes, extra = '') {
  const key = sha(`${what}|${extra || ip(req)}`);
  const { rows: [r] } = await db().query(
    `insert into hits (key, n, resets_at) values ($1, 1, now() + make_interval(mins => $2))
     on conflict (key) do update set
       n = case when hits.resets_at < now() then 1 else hits.n + 1 end,
       resets_at = case when hits.resets_at < now() then excluded.resets_at else hits.resets_at end
     returning n`, [key, minutes]);
  if (r.n > max) throw new Fail(429, 'slow_down', 'Too many tries. Wait a few minutes and try again.');
  if (Math.random() < 0.01) await db().query('delete from hits where resets_at < now()');
}
