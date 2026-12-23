# Last Danfo

A realistic first-person rescue shooter set on a Lagos street at harmattan sunset. You have three minutes to find six people, get them onto the last danfo and leave before dark.

- The street changes every day and is the same for everyone.
- One scored run a day, with a streak and ranks. Practice runs are unlimited.
- You name the people you are rescuing. If one is caught, they turn, and you have to deal with it.
- You can lead three people at a time, so every full rescue needs a second trip.
- Plays in the browser on desktop, phone and gamepad.

## Run it

It is a static site with no build step. Serve the folder and open it:

```
npx serve .
```

On Vercel, import the repo and deploy it as it is, with no framework preset. three.js and the fonts load from public CDNs.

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

- `index.html`: the whole game, in readable sections: engine and post effects, world, people, guns, gameplay, interface.
- `assets/`: characters, textures and first-person arms. Files ending in `_m` are the lighter phone versions.

Progress is kept in the player's own browser (`localStorage`). There is no server yet, so there is no shared leaderboard.

See `CREDITS.md` for the sources of the assets.
