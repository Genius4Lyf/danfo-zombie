import pg from 'pg';

// Neon adds DATABASE_URL when the database is connected to the project. A custom prefix works too.
export function dbUrl() {
  const e = process.env;
  if (e.DATABASE_URL || e.POSTGRES_URL) return e.DATABASE_URL || e.POSTGRES_URL;
  const k = Object.keys(e).find(k => /_(DATABASE|POSTGRES)_URL$/.test(k) && !/UNPOOLED|NON_POOLING/.test(k));
  return k ? e[k] : null;
}

const SCHEMA = `
create table if not exists players (
  id bigint generated always as identity primary key,
  name text not null,
  name_key text not null unique,
  email text not null unique,
  pass text not null,
  question int not null,
  answer text not null,
  helper boolean not null default false,
  people jsonb not null default '[]',
  runs int not null default 0,
  saved int not null default 0,
  kills int not null default 0,
  heads int not null default 0,
  xp bigint not null default 0,
  best int not null default 0,
  streak int not null default 0,
  last_day int not null default 0,
  created_at timestamptz not null default now()
);
create table if not exists sessions (
  token_hash text primary key,
  player_id bigint not null references players(id) on delete cascade,
  expires_at timestamptz not null
);
create table if not exists runs (
  id uuid primary key,
  player_id bigint references players(id) on delete cascade,
  day int not null,
  ranked boolean not null default false,
  starts int not null default 1,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  score int, saved int, turned int, kills int, heads int, ending text
);
create unique index if not exists runs_one_ranked on runs (player_id, day) where ranked;
create index if not exists runs_board on runs (day, score desc) where ranked and finished_at is not null;
create index if not exists sessions_player on sessions (player_id);
create table if not exists reset_codes (
  player_id bigint primary key references players(id) on delete cascade,
  code_hash text not null,
  expires_at timestamptz not null
);
create table if not exists hits (
  key text primary key,
  n int not null,
  resets_at timestamptz not null
);`;

let pool, ready;
export function db() {
  if (!pool) {
    pool = new pg.Pool({ connectionString: dbUrl().replace(/sslmode=(require|prefer|verify-ca)/, 'sslmode=verify-full'), max: 4, idleTimeoutMillis: 5000, connectionTimeoutMillis: 9000 });
    pool.on('error', e => console.error('idle database client', e.message));
  }
  return pool;
}

export async function tx(fn) {
  const c = await db().connect();
  try {
    await c.query('begin');
    const r = await fn(c);
    await c.query('commit');
    return r;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

// Creates the tables on first use. The lock stops two cold starts from racing.
export function migrate() {
  ready ??= tx(async c => {
    await c.query('select pg_advisory_xact_lock(724001)');
    await c.query(SCHEMA);
  }).catch(e => { ready = null; throw e; });
  return ready;
}

export async function close() { await pool?.end(); pool = ready = null; }
