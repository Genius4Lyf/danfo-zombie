# Last Danfo

A realistic first-person rescue shooter set on a Lagos street at harmattan sunset. You have three minutes to find six people, get them onto the last danfo and leave before dark.

- The street changes every day and is the same for everyone.
- The first run each night is scored and goes on the shared leaderboard. Practice runs are unlimited.
- You name the people you are rescuing. If one is caught, they turn, and you have to deal with it.
- You can lead three people at a time, so every full rescue needs a second trip.
- Plays in the browser on desktop, phone and gamepad. Nobody has to sign in to play.

## Run it

```
npm install
DATABASE_URL=postgres://... npm run dev
```

Open http://localhost:3000. Without `DATABASE_URL` the game still runs, and the leaderboard says it is not switched on.

Tests need an empty Postgres database, because they drop the tables first:

```
DATABASE_URL=postgres://localhost/danfo_test npm test
```

## Hosting

Vercel serves `public/` and runs the functions in `api/`. There is no build step. The only setting is the database: in the Vercel project, open **Storage**, create a Neon Postgres database and connect it. That adds `DATABASE_URL`. The tables are created on the first request.

## Accounts

- Sign-up asks for a player name, email, password, and a secret question with an answer. Passwords and answers are stored only as salted scrypt hashes, so nobody can read them, including the owner.
- A forgotten password is reset by answering the secret question. Five tries an hour, twelve a day.
- If a player has forgotten the answer too, the owner can give them a code that works once, for 24 hours. Send a code only to the email address on the account.
- To make your own account the owner, sign up in the game, then run this once in the Neon SQL editor. **Help a player** then appears in your account box.

```sql
update players set helper = true where email = 'you@example.com';
```

## Scores

The browser never sends a score. It sends what happened (saved, turned, put down, time left), and the server checks that the game could have produced it in the time that passed, then works out the score. That stops casual cheating. A determined cheater could still fake a believable run.

## Controls

| | Keyboard and mouse | Phone | Gamepad |
|---|---|---|---|
| Move | WASD | Left thumb | Left stick |
| Run | Shift | Push the stick to its edge | Left stick click |
| Look | Mouse | Right thumb | Right stick |
| Shoot | Left click | Automatic on target, or Fire | Right trigger |
| Aim | Right click | Aim | Left trigger |
| Reload, swap | R, Q | Load, Swap | X, Y |
| Leave | E at the danfo | Leave now | X at the danfo |

## Layout

- `public/index.html`: the whole game, in readable sections: engine and post effects, world, people, guns, gameplay, interface, accounts.
- `public/assets/`: characters, textures and first-person arms. Files ending in `_m` are the lighter phone versions.
- `api/`: `auth` (accounts), `runs` (start, finish, claim), `board` (leaderboard).
- `lib/`: database, passwords, request checks and scoring rules.

See `CREDITS.md` for the sources of the assets.
