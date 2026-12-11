[![Competition](https://make.fun/badge/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890.svg)](https://make.fun/bounty/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890)
[![Rank](https://make.fun/badge/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890/chenawa39-ctrl/makefun-mountain-roguelike/rank.svg)](https://make.fun/bounty/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890#leaderboard)
[![Reward](https://make.fun/badge/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890/chenawa39-ctrl/makefun-mountain-roguelike/reward.svg)](https://make.fun/bounty/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890#leaderboard)

# When the Mountain Calls — an ASCII roguelike

One `@`, nine regions, one quest, one way home. A seeded mountain pass, drawn
entirely in ASCII on a canvas, playable offline in a desktop browser with the
keyboard alone. Built for the [When the Mountain Calls bounty](https://make.fun/bounty/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890)
on [make.fun](https://make.fun).

## The climb

Every seed builds a different mountain of nine connected regions, and sets
exactly one quest: **recover the Sunken Relic**, **break the Tarn Curse**, or
**drive out the Summit Beast**. The waystone in Region 3 (Whispering Pines)
carries the true clue — which region the quest waits in, and which gear opens
the way there. Gear gates danger: the Storm Lantern opens the dark gate, the
Climbing Rope opens the cliff pass, the Ward Charm opens the howling gate.
Finish the quest, then walk home to Pinefoot Village — but the pass will not
be the way you left it: the way in collapses, a rockfall opens a new gap, a
sealed door grinds open, and fresh tracks appear in the snow. Death ends the
run, and the run reports its outcome.

## The choice that matters

When a foe closes in, the game stops and makes you choose — this is an
ordinary encounter, not a boss, and the choice changes how it ends:

| Key | Choice |
| --- | ------ |
| A | Attack — your blow, right now |
| S | Shove — push it back, or into the tarn or a pit, where the mountain does the killing |
| T | Torch — beasts flee the flame (useless on bandits and imps) |
| G | Guard — halve the next blows, +1 HP |
| F | Flee — break away; the foe loses your trail for a moment |

High ground (`^`) adds +1 attack. Campfires warm you +1 HP a turn.
Moonherb (`+`, key E) heals 6.

## Controls

| Key | Action |
| --- | ------ |
| Arrows or hjkl | Move, one tile per turn (bump a foe to strike it) |
| . | Wait a turn |
| E | Chew moonherb (+6 HP) |
| ? | Help |
| R | New mountain (new seed) |
| N | Climb this seed again |

Add `?seed=N` to repeat a mountain. The four seeded views are listed in
[shots.json](shots.json).

## Run locally

Run `node serve.ts` with Node.js 22.18 or later and open
[localhost:8080](http://localhost:8080). No network, no build step, no
dependencies — `game/` is plain static files.

## Check it

- `node smoke.mjs` — the autopilot plays full runs headlessly: the shot seed
  wins, seeds 1–30 win 22 with zero stalls, every shot stages deterministically,
  and every encounter choice, herb, and gate is exercised.
- `node shoot.mjs` — retakes the four screenshots in `screenshots/` with local
  headless Chromium, and fails if the page makes any non-local request.

## Layout

- `game/src/world.js` — the mountain: generation, quest, gear, combat, the changed pass
- `game/src/render.js` — the canvas ASCII renderer and every panel
- `game/src/shots.js` — the screenshot autopilot (real play, scripted hands)
- `game/src/input.js` — keyboard input
- `game/src/main.js` — boot, loop, `?shot=` staging
- `game/src/rng.js` — seeded random numbers
- `main.ts` — the make.fun hand-in program (kit starter, unchanged in shape)
- `vendor/makefun-game.ts` — the kit's dossier library

## Credits

All ASCII art is original, drawn in code by the author. No external assets,
no itch.io packs, no libraries. Built for make.fun.
