import { db } from '../lib/db.js';
import { Fail, json, route } from '../lib/http.js';
import { playerOf } from '../lib/auth.js';
import { okDay } from '../lib/game.js';

const LIST = `with s as (
  select r.player_id, sum(r.score)::int as score, sum(r.saved)::int as saved, count(*)::int as nights, min(r.finished_at) as at
  from runs r where r.ranked and r.finished_at is not null and r.day between $1 and $2 group by r.player_id),
t as (select s.*, rank() over (order by score desc)::int as place, count(*) over ()::int as total from s)
select t.place, t.total, p.name, t.score, t.saved, t.nights, p.streak, p.last_day, (t.player_id = $3) as you
from t join players p on p.id = t.player_id where t.place <= 50 or t.player_id = $3 order by t.place, t.at limit 60`;

export const GET = route(async req => {
  const q = new URL(req.url, 'http://x').searchParams, day = Number(q.get('day')), scope = q.get('scope') || 'day';
  if (!okDay(day)) throw new Fail(400, 'day', 'That night is not open. Reload the page.');
  const from = { day, week: day - 6, all: -1e6 }[scope];
  if (from === undefined) throw new Fail(400, 'scope', 'Unknown board.');
  const me = await playerOf(req);
  const { rows } = await db().query(LIST, [from, day, me?.id ?? -1]);
  return json({ total: rows[0]?.total ?? 0, rows: rows.map(r => ({ place: r.place, name: r.name, score: r.score, saved: r.saved, nights: r.nights, streak: r.last_day >= day - 1 ? r.streak : 0, you: !!r.you })) });
});
