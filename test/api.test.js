// Needs an empty Postgres database: DATABASE_URL=postgres://... npm test
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { serve } from './server.js';
import { close, db } from '../lib/db.js';
import { EPOCH, okDay } from '../lib/game.js';

const base = 'http://localhost:3911', day = Math.max(1, Math.floor((Date.now() - EPOCH) / 864e5) + 1);
let srv, n = 0;
class Player {
  cookie = ''; ip = `10.0.0.${++n}`;
  async call(path, body, headers = {}) {
    const r = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'x-real-ip': this.ip, cookie: this.cookie, ...(body && { origin: base, 'content-type': 'application/json' }), ...headers }, body: body && JSON.stringify(body) });
    const c = r.headers.get('set-cookie'); if (c) this.cookie = c.split(';')[0];
    return { status: r.status, setCookie: c, ...(await r.json()) };
  }
  signup(name, o = {}) { return this.call('/api/auth', { action: 'signup', name, email: `${name.replace(/\W/g, '')}@example.com`, password: 'correct horse', question: 2, answer: 'Baba Ijebu!', ...o }); }
  start() { return this.call('/api/runs', { action: 'start', day }); }
  async finish(id, o = {}, ago = 200) { if (ago) await db().query('update runs set started_at = now() - make_interval(secs => $2) where id = $1', [id, ago]); return this.call('/api/runs', { action: 'finish', id, ...GOOD, ...o }); }
  board(scope = 'day') { return this.call(`/api/board?day=${day}&scope=${scope}`); }
}
const GOOD = { picked: 6, saved: 6, turned: 0, kills: 30, heads: 12, big: 2, hb: 11, timeLeft: 80, ending: 'left' };
const SUM = 600 + 3000 + 1000 + 25 * 17 + 50 * 11 + 240 + 400 + 250;

before(async () => { srv = await serve(3911); await db().query('drop table if exists hits, reset_codes, sessions, runs, players'); });
after(async () => { srv.close(); srv.closeAllConnections(); await close(); });

test('sign up, stay signed in, sign out, sign in', async () => {
  const a = new Player(), r = await a.signup('Amaka');
  assert.equal(r.status, 201); assert.equal(r.player.name, 'Amaka');
  assert.match(r.setCookie, /^__Host-danfo=.+; Path=\/; HttpOnly; Secure; SameSite=Lax/);
  assert.ok(!JSON.stringify(r.player).includes('@'), 'email is never sent back');
  assert.equal((await a.call('/api/auth')).player.name, 'Amaka');
  const old = a.cookie; await a.call('/api/auth', { action: 'signout' });
  a.cookie = old; assert.equal((await a.call('/api/auth')).player, null, 'an old cookie is dead after signing out');
  assert.equal((await a.call('/api/auth', { action: 'signin', email: ' AMAKA@example.com', password: 'correct horse' })).status, 200);
  assert.equal((await a.call('/api/auth', { action: 'signin', email: 'amaka@example.com', password: 'wrong wrong' })).status, 401);
  assert.equal((await a.call('/api/auth', { action: 'signin', email: 'ghost@example.com', password: 'wrong wrong' })).status, 401);
  const { rows: [p] } = await db().query('select pass from players'); assert.ok(p.pass.startsWith('s1$') && !p.pass.includes('horse'));
});

test('bad sign-ups are refused', async () => {
  const p = new Player();
  assert.equal((await p.signup('AMAKA', { email: 'x@example.com' })).error, 'name');
  assert.equal((await p.signup('A.m-a k_a', { email: 'x@example.com' })).error, 'name');
  assert.equal((await p.signup('Other', { email: 'amaka@example.com' })).error, 'email');
  assert.equal((await p.signup('Okoro', { password: 'short' })).error, 'password');
  for (const bad of ['ab', '<b>Sola</b>', 'x'.repeat(17), 'Admin', 'f.u.c.k you']) assert.equal((await p.signup(bad, { email: 'y@example.com' })).error, 'name', bad);
});

test('only this site can post', async () => {
  const p = new Player();
  assert.equal((await p.call('/api/runs', { action: 'start', day }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await p.call('/api/runs', { action: 'start', day }, { 'content-type': 'text/plain' })).status, 415);
});

test('password guessing is slowed down', async () => {
  let last; for (let i = 0; i < 12; i++) { const p = new Player(); last = await p.call('/api/auth', { action: 'signin', email: 'target@example.com', password: 'guess guess' }); }
  assert.equal(last.status, 429);
});

test('first run of the night counts, later ones are practice', async () => {
  const p = new Player(); await p.signup('Tunde');
  const s = await p.start(); assert.equal(s.ranked, true);
  const f = await p.finish(s.id); assert.equal(f.status, 200); assert.equal(f.score, SUM); assert.equal(f.ranked, true); assert.equal(f.place, 1); assert.equal(f.player.streak, 1);
  const again = await p.finish(s.id, {}, 0); assert.equal(again.score, SUM); assert.equal(again.player.xp, SUM, 'sending twice does not count twice');
  const s2 = await p.start(); assert.equal(s2.ranked, false);
  const f2 = await p.finish(s2.id, { kills: 60 }); assert.equal(f2.ranked, false); assert.equal(f2.player.best, SUM);
  const b = await p.board(); assert.equal(b.total, 1); assert.equal(b.rows[0].score, SUM); assert.equal(b.rows[0].you, true);
});

test('impossible results are refused', async () => {
  const p = new Player(); await p.signup('Cheat 1'); const s = await p.start();
  for (const o of [{ kills: 390 }, { saved: 7, picked: 7 }, { heads: 31 }, { big: 40 }, { timeLeft: 179 }, { timeLeft: -5 }, { kills: 1.5 }, { ending: 'won' }, { picked: 2 }, { hb: 13 }])
    assert.equal((await p.finish(s.id, o)).error, 'result', JSON.stringify(o));
  assert.equal((await p.finish(s.id, {}, 20)).error, 'result', '100 seconds of play in 20 seconds');
  const f = await p.finish(s.id, { score: 999999 }); assert.equal(f.score, SUM, 'a score sent by the browser is ignored');
});

test('a run belongs to one player', async () => {
  const a = new Player(), b = new Player(); await a.signup('Bisi'); await b.signup('Emeka');
  const s = await a.start(); assert.equal((await b.finish(s.id)).status, 403); assert.equal((await new Player().finish(s.id)).status, 403);
});

test('a crashed scored run can be restarted, up to a limit', async () => {
  const p = new Player(); await p.signup('Zainab'); const r = [];
  for (let i = 0; i < 4; i++) r.push((await p.start()).ranked);
  assert.deepEqual(r, [true, true, true, false]);
});

test('a guest can play, then sign up and keep the score', async () => {
  const g = new Player(), s = await g.start(); assert.equal(s.ranked, null);
  const f = await g.finish(s.id, { saved: 3, picked: 4, turned: 1 }); assert.equal(f.claimable, true);
  assert.equal((await g.board()).rows.length, 2, 'guests are not on the board');
  await g.signup('Halima'); const c = await g.call('/api/runs', { action: 'claim', id: s.id });
  assert.equal(c.ranked, true); assert.equal(c.place, 3); assert.equal(c.player.streak, 1);
  const o = new Player(); await o.signup('Thief'); assert.equal((await o.call('/api/runs', { action: 'claim', id: s.id })).status, 403);
  assert.equal((await g.call('/api/runs', { action: 'claim', id: s.id })).player.xp, c.score, 'claiming twice does not count twice');
});

test('streaks grow night by night and reset after a gap', async () => {
  const p = new Player(); await p.signup('Uche');
  const set = d => db().query(`update players set streak = 4, last_day = $1 where name = 'Uche'`, [d]);
  await set(day - 1); let s = await p.start(); assert.equal((await p.finish(s.id)).player.streak, 5);
  const q = new Player(); await q.signup('Kemi'); await db().query(`update players set streak = 4, last_day = $1 where name = 'Kemi'`, [day - 2]);
  s = await q.start(); assert.equal((await q.finish(s.id)).player.streak, 1);
});

test('week and all-time boards add up nights', async () => {
  const { rows: [t] } = await db().query(`select id from players where name = 'Tunde'`);
  await db().query(`insert into runs (id, player_id, day, ranked, finished_at, score, saved) values (gen_random_uuid(), $1, $2, true, now(), 1000, 1), (gen_random_uuid(), $1, $3, true, now(), 500, 1)`, [t.id, day - 3, day - 30]);
  const p = new Player(), of = b => b.rows.find(r => r.name === 'Tunde');
  assert.equal(of(await p.board('day')).score, SUM); assert.equal(of(await p.board('week')).score, SUM + 1000); assert.equal(of(await p.board('all')).score, SUM + 1500);
  assert.equal((await p.board('month')).status, 400); assert.equal((await p.call('/api/board?day=9999')).status, 400);
});

test('double taps do not make two scored runs', async () => {
  const p = new Player(); await p.signup('Ngozi'); const r = await Promise.all([p.start(), p.start(), p.start()]);
  assert.ok(r.every(x => x.status === 201)); const { rows: [c] } = await db().query(`select count(*)::int as n from runs r join players p on p.id = r.player_id where p.name = 'Ngozi' and ranked`); assert.equal(c.n, 1);
});

test('a forgotten password can be reset with the secret answer', async () => {
  const p = new Player(); await p.signup('Sola'); const old = p.cookie, g = new Player();
  assert.match((await g.call('/api/auth', { action: 'question', email: 'sola@example.com' })).question, /nickname/);
  const u = () => g.call('/api/auth', { action: 'question', email: 'nobody@example.com' }), q = (await u()).question;
  assert.ok(q && q === (await u()).question, 'an unknown email looks the same');
  const reset = o => g.call('/api/auth', { action: 'reset', email: 'sola@example.com', password: 'brand new one', ...o });
  assert.equal((await reset({ answer: 'wrong' })).error, 'answer'); assert.equal((await reset({})).error, 'answer');
  assert.equal((await reset({ answer: 'baba ijebu', password: 'short' })).error, 'password');
  assert.equal((await reset({ answer: ' BABA-IJEBU ' })).player.name, 'Sola');
  p.cookie = old; assert.equal((await p.call('/api/auth')).player, null, 'other devices are signed out');
  assert.equal((await p.call('/api/auth', { action: 'signin', email: 'sola@example.com', password: 'correct horse' })).status, 401);
  assert.equal((await p.call('/api/auth', { action: 'signin', email: 'sola@example.com', password: 'brand new one' })).status, 200);
  const { rows: [r] } = await db().query(`select answer from players where name = 'Sola'`); assert.ok(r.answer.startsWith('s1$'), 'the answer is stored hashed');
  let last; for (let i = 0; i < 6; i++) { const h = new Player(); last = await h.call('/api/auth', { action: 'reset', email: 'sola@example.com', password: 'brand new one', answer: 'guess' + i }); }
  assert.equal(last.status, 429, 'answers cannot be guessed forever');
});

test('the owner can send a one-time reset code', async () => {
  const o = new Player(), p = new Player(); await o.signup('Owner Dan'); await p.signup('Locked Out');
  const help = x => x.call('/api/auth', { action: 'help', email: 'lockedout@example.com' });
  assert.equal((await help(o)).status, 403); assert.equal((await help(new Player())).status, 403);
  assert.equal((await o.signup('Sneaky', { helper: true, email: 's@example.com' })).player.helper, undefined);
  await o.call('/api/auth', { action: 'signin', email: 'ownerdan@example.com', password: 'correct horse' }); await db().query(`update players set helper = true where email = 'ownerdan@example.com'`);
  const { code, name } = await help(o); assert.equal(name, 'Locked Out'); assert.match(code, /^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
  const use = c => new Player().call('/api/auth', { action: 'reset', email: 'lockedout@example.com', code: c, password: 'back in again' });
  assert.equal((await use('AAAAA-AAAAA')).error, 'code'); assert.equal((await use(code.toLowerCase().replace('-', ' '))).player.name, 'Locked Out'); assert.equal((await use(code)).error, 'code', 'works once');
});

test('progress is saved to the account', async () => {
  const p = new Player(); await p.signup('Mide'); const people = ['Sola', '<b>Tobi</b>', '', 'x'.repeat(30)];
  assert.equal((await p.call('/api/auth', { action: 'save', people })).ok, true); assert.equal((await new Player().call('/api/auth', { action: 'save', people })).status, 401);
  const s = await p.start(); await p.finish(s.id); const s2 = await p.start(); await p.finish(s2.id);
  const q = new Player(), r = (await q.call('/api/auth', { action: 'signin', email: 'mide@example.com', password: 'correct horse' })).player;
  assert.deepEqual(r.people, ['Sola', '<b>Tobi</b>', '', 'x'.repeat(12)]); assert.deepEqual(r.tot, { r: 2, s: 12, k: 60, h: 24 }); assert.equal(r.xp, SUM * 2); assert.equal(r.streak, 1);
});

test('a guest practice run never becomes the scored one', async () => {
  const g = new Player(), s = await g.start(); await g.finish(s.id); await g.signup('Guesty');
  assert.equal((await g.call('/api/runs', { action: 'claim', id: s.id, practice: true })).ranked, false); assert.equal((await g.start()).ranked, true);
});

test('deleting an account removes its scores', async () => {
  const p = new Player(); await p.signup('Ibrahim'); const s = await p.start(); await p.finish(s.id);
  assert.equal((await p.call('/api/auth', { action: 'delete', password: 'nope nope' })).status, 401);
  assert.equal((await p.call('/api/auth', { action: 'delete', password: 'correct horse' })).player, null);
  assert.ok(!(await p.board()).rows.some(r => r.name === 'Ibrahim'));
});

test('only nights that are open somewhere on earth are accepted', () => {
  const t = EPOCH + 9 * 864e5 + 6 * 36e5; assert.ok(okDay(10, t) && okDay(9, t)); assert.ok(!okDay(8, t) && !okDay(12, t) && !okDay(0, t) && !okDay(10.5, t));
});
