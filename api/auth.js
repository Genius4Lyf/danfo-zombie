import { db, tx } from '../lib/db.js';
import { Fail, body, hashToken, json, limit, route } from '../lib/http.js';
import { createHash } from 'node:crypto';
import { QUESTIONS, card, checkPass, cleanAnswer, cleanEmail, cleanName, cleanPass, cleanPeople, cleanQuestion, clearCookie, closeSession, hashPass, nameKey, newCode, openSession, plainAnswer, plainCode, playerOf } from '../lib/auth.js';

export const GET = route(async req => json({ player: card(await playerOf(req)) }));

export const POST = route(async req => {
  const b = await body(req);
  if (b.action === 'signout') { await closeSession(req); return json({ player: null }, 200, { 'set-cookie': clearCookie }); }

  if (b.action === 'signup') {
    const name = cleanName(b.name), email = cleanEmail(b.email), pass = cleanPass(b.password), q = cleanQuestion(b.question), a = cleanAnswer(b.answer);
    await limit(req, 'signup', 12, 60);
    try {
      const { rows: [p] } = await db().query('insert into players (name, name_key, email, pass, question, answer) values ($1, $2, $3, $4, $5, $6) returning *', [name, nameKey(name), email, await hashPass(pass), q, await hashPass(a)]);
      return json({ player: card(p) }, 201, { 'set-cookie': await openSession(p.id) });
    } catch (e) {
      if (e.code !== '23505') throw e;
      if (/name_key/.test(e.constraint)) throw new Fail(409, 'name', 'That player name is taken.');
      throw new Fail(409, 'email', 'There is already an account with that email. Sign in instead.');
    }
  }

  if (b.action === 'signin') {
    const email = cleanEmail(b.email);
    await limit(req, 'signin', 30, 15);
    await limit(req, 'signin-as', 10, 15, email);
    const { rows: [p] } = await db().query('select * from players where email = $1', [email]);
    if (!await checkPass(String(b.password ?? '').slice(0, 200), p?.pass)) throw new Fail(401, 'credentials', 'That email and password do not match.');
    return json({ player: card(p) }, 200, { 'set-cookie': await openSession(p.id) });
  }

  if (b.action === 'question') {
    const email = cleanEmail(b.email);
    await limit(req, 'question', 20, 15);
    const { rows: [p] } = await db().query('select question from players where email = $1', [email]);
    // An unknown email gets a question too, always the same one, so this does not reveal who has an account.
    return json({ question: QUESTIONS[p ? p.question : createHash('sha256').update('q|' + email).digest()[0] % QUESTIONS.length] });
  }

  if (b.action === 'reset') {
    const email = cleanEmail(b.email), pass = cleanPass(b.password), code = plainCode(b.code), how = code ? 'code' : 'answer';
    await limit(req, 'reset', 20, 60);
    await limit(req, `reset-${how}-hour`, 5, 60, email);
    await limit(req, `reset-${how}-day`, 12, 1440, email);
    const { rows: [p] } = await db().query('select p.*, c.code_hash from players p left join reset_codes c on c.player_id = p.id and c.expires_at > now() where p.email = $1', [email]);
    const ok = code ? !!p?.code_hash && p.code_hash === hashToken(code) : await checkPass(plainAnswer(b.answer), p?.answer);
    if (!ok) throw new Fail(401, how, code ? 'That code is wrong or has run out.' : 'That answer does not match.');
    const hash = await hashPass(pass);
    await tx(async c => {
      await c.query('update players set pass = $2 where id = $1', [p.id, hash]);
      await c.query('delete from sessions where player_id = $1', [p.id]);
      await c.query('delete from reset_codes where player_id = $1', [p.id]);
    });
    return json({ player: card(p) }, 200, { 'set-cookie': await openSession(p.id) });
  }

  if (b.action === 'save') {
    const p = await playerOf(req), people = cleanPeople(b.people);
    if (!p) throw new Fail(401, 'signin', 'Sign in first.');
    await limit(req, 'save', 60, 10, String(p.id));
    await db().query('update players set people = $2 where id = $1', [p.id, JSON.stringify(people)]);
    return json({ ok: true });
  }

  // For the person who runs the game: a one-time code to send to a player who is locked out.
  if (b.action === 'help') {
    const me = await playerOf(req);
    if (!me?.helper) throw new Fail(403, 'helper', 'Only the game owner can do that.');
    const { rows: [p] } = await db().query('select id, name from players where email = $1', [cleanEmail(b.email)]);
    if (!p) throw new Fail(404, 'email', 'No account uses that email.');
    const code = newCode();
    await db().query(`insert into reset_codes values ($1, $2, now() + interval '24 hours') on conflict (player_id) do update set code_hash = excluded.code_hash, expires_at = excluded.expires_at`, [p.id, hashToken(plainCode(code))]);
    return json({ name: p.name, code });
  }

  if (b.action === 'delete') {
    const p = await playerOf(req);
    if (!p) throw new Fail(401, 'signin', 'Sign in first.');
    await limit(req, 'delete', 8, 15, String(p.id));
    if (!await checkPass(String(b.password ?? '').slice(0, 200), p.pass)) throw new Fail(401, 'credentials', 'That password is not right.');
    await db().query('delete from players where id = $1', [p.id]);
    return json({ player: null }, 200, { 'set-cookie': clearCookie });
  }
  throw new Fail(400, 'action', 'Unknown action.');
});
