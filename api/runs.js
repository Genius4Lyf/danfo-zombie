import { randomUUID } from 'node:crypto';
import { db, tx } from '../lib/db.js';
import { Fail, body, json, limit, route } from '../lib/http.js';
import { card, playerOf } from '../lib/auth.js';
import { MAX_STARTS, okDay, readResult, scoreOf } from '../lib/game.js';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

// Puts a finished run on a player's record. The first finished run of a day is the scored one.
async function award(c, run, pid, practice) {
  const { rows: [p] } = await c.query('select * from players where id = $1 for update', [pid]);
  if (!p) throw new Fail(401, 'signin', 'Sign in first.');
  const { rows: [had] } = await c.query('select id from runs where player_id = $1 and day = $2 and ranked and id <> $3', [pid, run.day, run.id]);
  const ranked = !had && !practice;
  await c.query('update runs set player_id = $2, ranked = $3 where id = $1', [run.id, pid, ranked]);
  let { streak, last_day } = p;
  if (ranked && run.day > last_day) { streak = run.day === last_day + 1 ? streak + 1 : 1; last_day = run.day; }
  const { rows: [q] } = await c.query('update players set xp = xp + $2, best = greatest(best, $3), streak = $4, last_day = $5, runs = runs + 1, saved = saved + $6, kills = kills + $7, heads = heads + $8 where id = $1 returning *', [pid, run.score, ranked ? run.score : 0, streak, last_day, run.saved, run.kills, run.heads]);
  return { ranked, player: card(q) };
}
export async function placeOf(day, score) {
  const { rows: [r] } = await db().query(`select count(*) filter (where score > $2)::int + 1 as place, count(*)::int as of from runs where day = $1 and ranked and finished_at is not null`, [day, score]);
  return r;
}

export const POST = route(async req => {
  const b = await body(req), me = await playerOf(req);

  if (b.action === 'start') {
    if (!okDay(b.day)) throw new Fail(400, 'day', 'That night is not open. Reload the page.');
    await limit(req, 'start', 90, 60);
    if (Math.random() < 0.02) await db().query(`delete from runs where player_id is null and started_at < now() - interval '3 days'`);
    const id = randomUUID();
    if (!me) { await db().query('insert into runs (id, day) values ($1, $2)', [id, b.day]); return json({ id, ranked: null }, 201); }
    return json(await tx(async c => {
      await c.query('select id from players where id = $1 for update', [me.id]);
      const { rows: [r] } = await c.query('select id, finished_at, starts from runs where player_id = $1 and day = $2 and ranked', [me.id, b.day]);
      // A scored run that never finished (a crash, a lost connection) can be started again, but not endlessly.
      if (r && !r.finished_at && r.starts < MAX_STARTS) { await c.query('update runs set id = $2, starts = starts + 1, started_at = now() where id = $1', [r.id, id]); return { id, ranked: true }; }
      await c.query('insert into runs (id, player_id, day, ranked) values ($1, $2, $3, $4)', [id, me.id, b.day, !r]);
      return { id, ranked: !r };
    }), 201);
  }

  if (b.action === 'finish' || b.action === 'claim') {
    if (!UUID.test(b.id || '')) throw new Fail(400, 'run', 'Unknown run.');
    const out = await tx(async c => {
      const { rows: [run] } = await c.query('select *, extract(epoch from now() - started_at)::float as elapsed from runs where id = $1 for update', [b.id]);
      if (!run) throw new Fail(404, 'run', 'Unknown run.');
      if (run.player_id && run.player_id !== me?.id) throw new Fail(403, 'run', 'That run belongs to another player.');
      if (b.action === 'finish' && !run.finished_at) {
        if (run.elapsed > 12 * 3600) throw new Fail(410, 'run', 'That run is too old to count.');
        const r = readResult(b, run.elapsed);
        Object.assign(run, r, { score: scoreOf(r), fresh: true });
        await c.query('update runs set finished_at = now(), score = $2, saved = $3, turned = $4, kills = $5, heads = $6, ending = $7 where id = $1', [run.id, run.score, r.saved, r.turned, r.kills, r.heads, r.ending]);
      }
      if (!run.finished_at && !run.fresh) throw new Fail(409, 'run', 'That run is not finished.');
      if (!me) return { score: run.score, day: run.day, claimable: true };
      // Already on this player's record: say so again, without counting it twice.
      if (run.player_id && !run.fresh) return { score: run.score, day: run.day, ranked: run.ranked, player: card(me) };
      return { score: run.score, day: run.day, ...await award(c, run, me.id, run.player_id ? !run.ranked : b.practice === true) };
    });
    if (out.ranked) Object.assign(out, await placeOf(out.day, out.score));
    return json(out);
  }
  throw new Fail(400, 'action', 'Unknown action.');
});
