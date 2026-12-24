import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { db } from './db.js';
import { Fail, hashToken } from './http.js';

const kdf = promisify(scrypt), OPT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, DAYS = 60, COOKIE = '__Host-danfo';

export async function hashPass(p) {
  const salt = randomBytes(16);
  return `s1$${salt.toString('base64url')}$${(await kdf(p.normalize('NFKC'), salt, 32, OPT)).toString('base64url')}`;
}
let decoy;
export async function checkPass(p, stored) {
  // An unknown email still costs one hash, so timing does not reveal who has an account.
  decoy ??= await hashPass(randomBytes(12).toString('hex'));
  const [, salt, h] = (stored || decoy).split('$');
  const got = await kdf(p.normalize('NFKC'), Buffer.from(salt, 'base64url'), 32, OPT);
  return timingSafeEqual(got, Buffer.from(h, 'base64url')) && !!stored;
}

const RESERVED = new Set(['admin', 'administrator', 'moderator', 'mod', 'support', 'lastdanfo', 'danfo', 'driver', 'conductor', 'official', 'system', 'you']);
const RUDE = /(fuck|nigg|cunt|bitch|whore|rapist|faggot|hitler|nazi|ashawo|olosho|oloshi)/;
export const nameKey = n => n.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
export function cleanName(v) {
  const n = String(v ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim();
  if (n.length < 3 || n.length > 16 || !/^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._-]*$/u.test(n) || nameKey(n).length < 3)
    throw new Fail(400, 'name', 'Player names are 3 to 16 letters or numbers.');
  const plain = nameKey(n).replace(/0/g, 'o').replace(/1/g, 'i').replace(/3/g, 'e').replace(/4/g, 'a');
  if (RESERVED.has(nameKey(n)) || RUDE.test(plain)) throw new Fail(400, 'name', 'Pick a different player name.');
  return n;
}
export function cleanEmail(v) {
  const e = String(v ?? '').trim().toLowerCase();
  if (e.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) throw new Fail(400, 'email', 'Enter a valid email address.');
  return e;
}
export function cleanPass(v) {
  if (typeof v !== 'string' || v.length < 8 || v.length > 200) throw new Fail(400, 'password', 'Use at least 8 characters for your password.');
  return v;
}

export const QUESTIONS = ['What was the name of your first school?', 'Which street or area did you grow up in?', 'What was your childhood nickname?', 'What was the name of your first pet?', 'Who was your favourite teacher?', 'What food did you hate as a child?'];
export function cleanQuestion(q) {
  if (!Number.isInteger(q) || !QUESTIONS[q]) throw new Fail(400, 'question', 'Pick a secret question.');
  return q;
}
// "St. Mary's  School" and "st marys school" are the same answer.
export const plainAnswer = a => String(a ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '').slice(0, 100);
export function cleanAnswer(a) {
  const p = plainAnswer(a);
  if (p.length < 3) throw new Fail(400, 'answer', 'Give an answer of at least 3 letters.');
  return p;
}
export function cleanPeople(v) {
  if (!Array.isArray(v) || v.length > 6) throw new Fail(400, 'people', 'That is not a list of six names.');
  return v.map(n => String(n ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 12));
}
// No 0/O or 1/I/L, so a code can be read out over the phone.
export const newCode = () => Array.from(randomBytes(10), b => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[b % 31]).join('').replace(/(.{5})/, '$1-');
export const plainCode = c => String(c ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

const cookie = (v, age) => `${COOKIE}=${v}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
export const clearCookie = cookie('', 0);
const tokenOf = req => (req.headers.get('cookie') || '').split(/;\s*/).find(c => c.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);

export async function openSession(id) {
  const t = randomBytes(32).toString('base64url');
  await db().query('insert into sessions values ($1, $2, now() + make_interval(days => $3))', [hashToken(t), id, DAYS]);
  await db().query('delete from sessions where player_id = $1 and expires_at < now()', [id]);
  return cookie(t, DAYS * 86400);
}
export async function closeSession(req) {
  const t = tokenOf(req);
  if (t) await db().query('delete from sessions where token_hash = $1', [hashToken(t)]);
}
export async function playerOf(req) {
  const t = tokenOf(req);
  if (!t) return null;
  const { rows } = await db().query('select p.* from sessions s join players p on p.id = s.player_id where s.token_hash = $1 and s.expires_at > now()', [hashToken(t)]);
  return rows[0] || null;
}
export const card = p => p && { name: p.name, xp: Number(p.xp), best: p.best, streak: p.streak, lastDay: p.last_day, tot: { r: p.runs, s: p.saved, k: p.kills, h: p.heads }, people: p.people, ...(p.helper && { helper: true }) };
