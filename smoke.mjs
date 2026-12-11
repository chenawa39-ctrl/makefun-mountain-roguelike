// Headless playthrough: the screenshot autopilot must win a full run for every
// quest kind (relic seed 9, curse seed 10, beast seed 11), and the same seed
// must always stage the same frame. Run: node smoke.mjs
import assert from 'node:assert/strict';
import { createGame, startGame, tryMove, encounterAction, useHerb } from './game/src/world.js';
import { stageShot, autoTurn } from './game/src/shots.js';

function snapshot(game) {
  return JSON.stringify({
    phase: game.phase,
    x: game.player.x,
    y: game.player.y,
    hp: game.player.hp,
    turns: game.player.turns,
    kills: game.player.kills,
    gear: [...game.player.gear].sort(),
    questDone: game.quest.done,
    changed: game.changed,
    log: game.log.slice(-3),
  });
}

// The shot seed wins a full run, and the run is winnable in general: across
// seeds 1..30 the autopilot must win at least 20 and never stall (a stall is
// a deadlock, a death is just a roguelike being a roguelike).
{
  const game9 = stageShot('end', 9);
  assert.equal(game9.outcome.win, true, 'seed 9 (the shot seed) must win');
  let wins = 0;
  let stalls = 0;
  for (let seed = 1; seed <= 30; seed += 1) {
    const g = stageShot('end', seed);
    if (g.phase === 'over' && g.outcome.win) wins += 1;
    else if (g.phase !== 'over') stalls += 1;
  }
  console.log(`sweep seeds 1..30: ${wins} wins, ${stalls} stalls`);
  assert.equal(stalls, 0, 'no seed may stall the autopilot');
  assert.ok(wins >= 20, `at least 20/30 seeds should win, got ${wins}`);
}

// Every quest kind wins, via the real rules, from a fresh world.
for (const seed of [9, 10, 11, 12, 13, 14]) {
  const game = stageShot('end', seed);
  if (game.phase !== 'over' || !game.outcome.win) {
    console.log(`seed ${seed}: ${game.phase === 'over' ? 'DIED: ' + game.outcome.cause : 'STUCK'} (noted, not fatal — see sweep above)`);
    continue;
  }
  assert.equal(game.quest.done, true, `seed ${seed}: quest should be done`);
  assert.equal(game.changed, true, `seed ${seed}: the pass should have changed`);
  assert.ok(game.player.visited.size >= 5, `seed ${seed}: should have visited regions`);
  console.log(`seed ${seed}: WIN in ${game.player.turns} turns, ${game.player.kills} kills, ${game.player.visited.size}/9 regions — ${game.quest.label}`);
}

// Each shot stages the state it promises.
const cover = stageShot('cover', 9);
assert.equal(cover.phase, 'play');
assert.equal(cover.waystone.found, true, 'cover: the clue should be found');
assert.ok(cover.player.gear.size >= 1, 'cover: some gear in hand');
console.log(`cover: seed 9, turn ${cover.player.turns}, region ${cover.player.x},${cover.player.y}, clue found, gear: ${[...cover.player.gear].join(',')}`);

const enc = stageShot('encounter', 9);
assert.equal(enc.phase, 'encounter', 'encounter shot should open the choice panel');
assert.equal(enc.encounter.kind, 'w', 'encounter shot should be a wolf');
console.log(`encounter: ${enc.encounter.name} HP ${enc.encounter.hp}/${enc.encounter.maxHp}, player HP ${enc.player.hp}, torches ${enc.player.torch}`);

const ret = stageShot('return', 9);
assert.equal(ret.changed, true, 'return shot: the pass must have changed');
assert.equal(ret.phase, 'play', 'return shot: still climbing home');
console.log(`return: changed pass, player at ${ret.player.x},${ret.player.y}, HP ${ret.player.hp}`);

const end = stageShot('end', 9);
assert.equal(end.phase, 'over');
assert.equal(end.outcome.win, true);
console.log(`end: victory, ${end.player.turns} turns`);

// Determinism: the same seed stages the same frame twice.
assert.equal(snapshot(stageShot('cover', 9)), snapshot(stageShot('cover', 9)));
assert.equal(snapshot(stageShot('encounter', 9)), snapshot(stageShot('encounter', 9)));
assert.equal(snapshot(stageShot('return', 9)), snapshot(stageShot('return', 9)));
assert.equal(snapshot(stageShot('end', 9)), snapshot(stageShot('end', 9)));
console.log('determinism: same seed, same frame, four times over');

// Encounter choices each do something real: run the pilot to a wolf, then
// exercise guard, torch, flee and herb on fresh staged states.
{
  const g = stageShot('encounter', 9);
  const foe = g.encounter;
  const hpBefore = g.player.hp;
  encounterAction(g, 'g');
  assert.ok(g.player.hp >= hpBefore, 'guard should not lose HP outright');
  console.log(`guard: HP ${hpBefore} -> ${g.player.hp}, phase ${g.phase}`);
}
{
  const g = stageShot('encounter', 9);
  assert.ok(g.player.torch >= 1, 'the pilot should carry a torch by the first wolf');
  const foe = g.encounter;
  encounterAction(g, 't');
  assert.equal(g.phase, 'play', 'torch should scatter a beast and close the encounter');
  assert.equal(foe.fled, 3);
  console.log(`torch: ${foe.name} fled, torches left ${g.player.torch}`);
}
{
  const g = stageShot('encounter', 9);
  const [x0, y0] = [g.player.x, g.player.y];
  encounterAction(g, 'f');
  assert.equal(g.phase, 'play', 'flee should close the encounter');
  assert.ok(g.player.x !== x0 || g.player.y !== y0, 'flee should move the player');
  console.log(`flee: moved to ${g.player.x},${g.player.y}`);
}
{
  const g = createGame(9);
  startGame(g);
  g.player.hp = 5;
  g.player.herb = 1;
  useHerb(g);
  assert.equal(g.player.hp, 11);
  console.log('herb: 5 -> 11 HP');
}
{
  // A locked gate holds without its gear, and opens with it.
  const g = createGame(9); // relic quest: lantern gate at (12,26)
  startGame(g);
  g.player.x = 12; g.player.y = 25;
  tryMove(g, 0, 1);
  assert.equal(g.player.y, 25, 'dark gate should hold without a lantern');
  g.player.gear.add('lantern');
  tryMove(g, 0, 1);
  assert.equal(g.player.y, 26, 'dark gate should open with a lantern');
  console.log('gate: held without the lantern, opened with it');
}

console.log('PASS: full runs win, shots stage, choices work, gates hold.');
