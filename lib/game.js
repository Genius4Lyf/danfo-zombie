import { Fail } from './http.js';

export const SEATS = 6, RUN = 180, EPOCH = Date.UTC(2026, 11, 23), MAX_STARTS = 3;

// Players use their own local date, so accept any day that it is somewhere on earth right now.
export function okDay(d, now = Date.now()) {
  const at = h => Math.floor((now + h * 36e5 - EPOCH) / 864e5) + 1;
  return Number.isInteger(d) && d >= Math.max(1, at(-12)) && d <= Math.max(1, at(14));
}

// Same sum as in the game. The browser sends what happened, never a score.
export const scoreOf = r => 100 * r.picked + 500 * r.saved + (r.saved === SEATS ? 1000 : 0)
  + 25 * (r.kills - r.big - r.hb) + 50 * r.hb + 120 * r.big + (r.ending === 'left' ? r.timeLeft * 5 + 250 : 0);

// Rejects results that the game cannot produce.
export function readResult(b, elapsed) {
  const r = {};
  for (const k of ['picked', 'saved', 'turned', 'kills', 'heads', 'big', 'hb', 'timeLeft']) {
    if (!Number.isInteger(b[k]) || b[k] < 0 || b[k] > 400) throw new Fail(400, 'result', 'That result does not add up.');
    r[k] = b[k];
  }
  r.ending = b.ending;
  const t = RUN - r.timeLeft;
  const ok = ['left', 'turned', 'missed'].includes(r.ending)
    && r.timeLeft <= RUN && r.picked <= SEATS && r.saved + r.turned <= r.picked
    && r.heads <= r.kills && r.hb <= r.heads && r.big + r.hb <= r.kills
    && r.kills <= 14 + t * 0.95 && r.big <= 1 + t * 0.12
    && (!r.saved || t >= 8 + r.saved * 5)
    && (r.ending !== 'left' || r.saved > 0 || r.timeLeft === 0)
    && (r.ending !== 'missed' || r.timeLeft <= RUN)
    && elapsed >= t - 12;
  if (!ok) throw new Fail(400, 'result', 'That result does not add up.');
  return r;
}
