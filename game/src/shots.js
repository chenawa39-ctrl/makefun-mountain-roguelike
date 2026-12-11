// Screenshot staging: each shot plays the real game forward from a fresh world
// for its seed, steered by a small autopilot that only uses the game's own
// actions (walk, bump, encounter choices, herb). A shot is therefore a real
// render of the game's own code, and the same seed always gives the same frame.
import { createGame, startGame, tryMove, waitTurn, useHerb, encounterAction, adjacentEnemy, bfsPath, bfsAdjacent, tileAt, walkable, enemyAt, playerAttackPower, T_WATER, T_PIT, regionAt } from './world.js';

const SHOT_SEED = 9; // relic quest: the Sunken Relic in Region 7, past the dark gate.

/** One autopilot turn. Returns false when the run is over or the pilot is stuck. */
export function autoTurn(game) {
  if (game.phase === 'over') return false;
  if (game.phase === 'title') { startGame(game); return true; }
  const p = game.player;
  if (game.phase === 'encounter' && game.encounter) {
    const foe = game.encounter;
    const dx = Math.sign(foe.x - p.x);
    const dy = Math.sign(foe.y - p.y);
    const t = tileAt(game, foe.x + dx, foe.y + dy);
    if ((t === T_WATER || t === T_PIT) && foe.maxHp < 10) { encounterAction(game, 's'); return true; }
    if (p.hp <= 5 && p.herb > 0) { useHerb(game); return true; }
    // One blow would finish it: take the kill instead of running.
    if (foe.hp <= playerAttackPower(game)) { encounterAction(game, 'a'); return true; }
    // A torch is a better escape than your legs: beasts flee the flame and
    // give you three turns of clear road.
    if (p.hp <= 5 && foe.beast && p.torch > 0) { encounterAction(game, 't'); return true; }
    if (p.hp <= 3) { encounterAction(game, 'f'); return true; }
    encounterAction(game, 'a');
    return true;
  }
  if (game.phase !== 'play') return false;
  if (p.hp <= 6 && p.herb > 0) { useHerb(game); return true; }

  // Hurt and hunted: break off and put distance between you and the nearest
  // foe instead of walking toward the next fight.
  const nearestFoe = game.enemies.reduce((best, e) => {
    const d = Math.abs(e.x - p.x) + Math.abs(e.y - p.y);
    return best === null || d < best.d ? { e, d } : best;
  }, null);
  if (p.hp <= 3 && nearestFoe && nearestFoe.d <= 4) {
    const options = [[1, 0], [-1, 0], [0, 1], [0, -1]]
      .map(([dx, dy]) => ({ dx, dy, nx: p.x + dx, ny: p.y + dy }))
      .filter((o) => walkable(game, o.nx, o.ny) && !enemyAt(game, o.nx, o.ny))
      .map((o) => ({
        ...o,
        d: Math.min(...game.enemies.map((e) => Math.abs(e.x - o.nx) + Math.abs(e.y - o.ny))),
      }))
      .sort((a, b) => b.d - a.d);
    if (options.length > 0 && options[0].d >= nearestFoe.d) {
      tryMove(game, options[0].dx, options[0].dy);
      return true;
    }
  }

  // Nearest reachable item of a kind, by path length.
  const nearestItem = (kind) => {
    let best = null;
    for (const item of game.items.filter((i) => i.kind === kind)) {
      const path = bfsPath(game, p.x, p.y, item.x, item.y, true);
      if (path && (best === null || path.length < best.length)) best = { item, path };
    }
    return best;
  };
  // A tile to rest on beside a campfire (the fire warms you +1 HP a turn).
  const campfireRest = () => {
    for (const c of game.campfires) {
      if (Math.abs(c.x - p.x) + Math.abs(c.y - p.y) === 1) return 'rest';
    }
    let best = null;
    for (const c of game.campfires) {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const path = bfsPath(game, p.x, p.y, c.x + dx, c.y + dy, true);
        if (path && (best === null || path.length < best.length)) best = path;
      }
    }
    return best;
  };

  // Pick the goal: survival first (a campfire rest when hurt and herb-less),
  // then the clue, then a herb when hurt, then the sword, then the gear the
  // clue names, then the quest, then home.
  let goal = null;
  let goalKind = '';
  // Resting: beside a campfire and hurt, stay and warm up until HP >= 12.
  for (const c of game.campfires) {
    if (Math.abs(c.x - p.x) + Math.abs(c.y - p.y) === 1 && p.hp < 12) { waitTurn(game); return true; }
  }
  if (p.hp <= 5 && p.herb === 0) {
    const rest = campfireRest();
    if (rest === 'rest') { waitTurn(game); return true; }
    if (rest) {
      const [nx, ny] = rest[0];
      tryMove(game, nx - p.x, ny - p.y);
      return true;
    }
  }
  if (!game.waystone.found) {
    // First, the torch by the village gate: a lit torch is the difference
    // between a wolf encounter and a wolf problem.
    if (p.torch === 0) {
      const t = nearestItem('torch');
      if (t) { goal = [t.item.x, t.item.y]; goalKind = 'gear'; }
    }
    if (!goal) { goal = [game.waystone.x, game.waystone.y]; goalKind = 'waystone'; }
  } else if (p.hp <= 8 && p.herb === 0 && nearestItem('herb')) {
    goal = [nearestItem('herb').item.x, nearestItem('herb').item.y];
    goalKind = 'gear';
  }
  if (!goal) {
    if (!p.gear.has('sword')) {
      const item = game.items.find((i) => i.kind === 'sword');
      if (item) { goal = [item.x, item.y]; goalKind = 'gear'; }
    } else if (!p.gear.has(game.quest.requiredGear)) {
      const item = game.items.find((i) => i.kind === game.quest.requiredGear);
      if (item) { goal = [item.x, item.y]; goalKind = 'gear'; }
    } else if (!game.quest.done) {
      if (game.quest.kind === 'beast') {
        // Never walk up to the Summit Beast hurt and empty-handed: fetch a
        // herb first, or rest by a campfire, and only then go in.
        const ready = p.hp >= 12 && (p.herb > 0 || p.torch > 0);
        if (!ready) {
          const herb = nearestItem('herb');
          if (herb) { goal = [herb.item.x, herb.item.y]; goalKind = 'gear'; }
          else {
            const rest = campfireRest();
            if (rest === 'rest') { waitTurn(game); return true; }
            if (rest) {
              const [nx, ny] = rest[0];
              tryMove(game, nx - p.x, ny - p.y);
              return true;
            }
            goal = [game.boss.x, game.boss.y]; goalKind = 'boss';
          }
        } else { goal = [game.boss.x, game.boss.y]; goalKind = 'boss'; }
      }
      else { goal = [game.questTile.x, game.questTile.y]; goalKind = 'quest'; }
    } else {
      goal = [12, 6];
      goalKind = 'home';
    }
  }
  if (!goal) return false;
  let path = null;
  if (goalKind === 'boss') path = bfsAdjacent(game, p.x, p.y, goal[0], goal[1], true);
  else path = bfsPath(game, p.x, p.y, goal[0], goal[1], true);
  if (!path || path.length === 0) {
    const foe = adjacentEnemy(game);
    if (foe) { tryMove(game, foe.x - p.x, foe.y - p.y); return true; }
    // A foe may be standing in a one-tile corridor, blocking the only way
    // through: walk up to the nearest one and clear it out of the way.
    let best = null;
    for (const e of game.enemies) {
      const toFoe = bfsAdjacent(game, p.x, p.y, e.x, e.y, true);
      if (toFoe && (best === null || toFoe.length < best.length)) best = toFoe;
    }
    if (best && best.length > 0) {
      const [nx, ny] = best[0];
      tryMove(game, nx - p.x, ny - p.y);
      return true;
    }
    waitTurn(game);
    return true;
  }
  const [nx, ny] = path[0];
  tryMove(game, nx - p.x, ny - p.y);
  return true;
}

/** Run the autopilot for up to `maxTurns` turns, or until `stop(game)` says so. */
function runUntil(game, maxTurns, stop) {
  for (let i = 0; i < maxTurns; i += 1) {
    if (!autoTurn(game)) break;
    if (stop && stop(game)) break;
  }
  return game;
}

/**
 * Stage `name` on a fresh world and return the game in that frame's state.
 * cover: mid-climb, clue found, gear in hand. encounter: a wolf has closed in
 * and the choice panel is open. return: the quest is done and the changed
 * pass is underfoot. end: the run is over — victory, home in Pinefoot.
 */
export function stageShot(name, seed = SHOT_SEED) {
  const game = createGame(seed);
  if (name === 'cover') {
    runUntil(game, 150, (g) => g.waystone.found && g.player.gear.size >= 1 && g.player.turns >= 40);
    return game;
  }
  if (name === 'encounter') {
    runUntil(game, 400, (g) => g.phase === 'encounter' && g.encounter && g.encounter.kind === 'w');
    return game;
  }
  if (name === 'return') {
    runUntil(game, 600, (g) => g.changed && g.player.turns >= 0 && regionAt(g.player.x, g.player.y) !== g.quest.targetRegion);
    // Walk a few steps into the return so the changed pass shows in the log.
    runUntil(game, 6, null);
    return game;
  }
  // end: play the whole run home.
  runUntil(game, 1200, (g) => g.phase === 'over');
  return game;
}
