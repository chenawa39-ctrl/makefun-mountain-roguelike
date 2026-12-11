// The mountain: a seeded pass of nine connected regions, one quest, true clue,
// gear-gated danger, and a pass that changes behind you. All rules live here;
// rendering lives in render.js, input in input.js, screenshots in shots.js.
import { createRandom, randInt, choice, shuffle } from './rng.js';

export const W = 78;
export const H = 40;

// Tile codes.
export const T_FLOOR = 0;
export const T_WALL = 1;
export const T_TREE = 2;
export const T_WATER = 3;
export const T_PIT = 4;
export const T_HIGH = 5;
export const T_RUBBLE = 6;
export const T_GATE = 7;

export const REGIONS = [
  { id: 1, name: 'Pinefoot Village', note: 'The last warm hearth.' },
  { id: 2, name: "Goatherd's Meadow", note: 'Bells, wind, and something watching.' },
  { id: 3, name: 'Whispering Pines', note: 'The trees repeat what you say.' },
  { id: 4, name: 'Old Quarry', note: 'Cut stone, cut rope, cut throats.' },
  { id: 5, name: 'The Switchbacks', note: 'Up, around, and up again.' },
  { id: 6, name: 'Frozen Tarn', note: 'The lake never thaws. It listens.' },
  { id: 7, name: 'Sunken Chapel', note: 'A bell under the floorboards.' },
  { id: 8, name: 'Windcut Ridge', note: 'The wind has a knife in it.' },
  { id: 9, name: 'The Summit', note: "The mountain's own front door." },
];

export const GEAR = {
  rope: { key: 'rope', name: 'Climbing Rope', glyph: 'o', blurb: 'Crosses the cliff pass.' },
  lantern: { key: 'lantern', name: 'Storm Lantern', glyph: 'l', blurb: 'Opens the dark gate.' },
  charm: { key: 'charm', name: 'Ward Charm', glyph: 'a', blurb: 'Turns back the howl.' },
  sword: { key: 'sword', name: 'Quarry Sword', glyph: '/', blurb: '+2 attack.' },
  shield: { key: 'shield', name: 'Pine Shield', glyph: ']', blurb: '-1 damage taken.' },
};

const GATE_NAMES = { lantern: 'dark gate', rope: 'cliff pass', charm: 'howling gate' };

// Region rectangles: interiors between the rock seams at x=25, x=52, y=13, y=26.
function regionRect(id) {
  const col = (id - 1) % 3;
  const row = Math.floor((id - 1) / 3);
  const xs = [1, 26, 53];
  const ys = [1, 14, 27];
  const xe = [24, 51, 76];
  const ye = [12, 25, 38];
  return { x0: xs[col], y0: ys[row], x1: xe[col], y1: ye[row] };
}

export function regionAt(x, y) {
  const col = x < 25 ? 0 : x < 52 ? 1 : 2;
  const row = y < 13 ? 0 : y < 26 ? 1 : 2;
  return row * 3 + col + 1;
}

const idx = (x, y) => y * W + x;
const inBounds = (x, y) => x >= 0 && x < W && y >= 0 && y < H;

function manhattan(ax, ay, bx, by) {
  return Math.abs(ax - bx) + Math.abs(ay - by);
}

/** A fresh game for `seed`. Nothing here reads the clock or the network. */
export function createGame(seed) {
  const rand = createRandom(seed);
  const tiles = new Uint8Array(W * H).fill(T_FLOOR);
  // Outer rock and the seams between regions.
  for (let x = 0; x < W; x += 1) { tiles[idx(x, 0)] = T_WALL; tiles[idx(x, H - 1)] = T_WALL; }
  for (let y = 0; y < H; y += 1) { tiles[idx(0, y)] = T_WALL; tiles[idx(W - 1, y)] = T_WALL; }
  for (let y = 1; y < H - 1; y += 1) { tiles[idx(25, y)] = T_WALL; tiles[idx(52, y)] = T_WALL; }
  for (let x = 1; x < W - 1; x += 1) { tiles[idx(x, 13)] = T_WALL; tiles[idx(x, 26)] = T_WALL; }
  // Corridors through the seams (one tile each, at each seam's midpoint).
  const corridors = [
    [25, 6], [25, 19], [25, 32], [52, 6], [52, 19], [52, 32],
    [12, 13], [38, 13], [64, 13], [12, 26], [38, 26], [64, 26],
  ];
  for (const [x, y] of corridors) tiles[idx(x, y)] = T_FLOOR;

  const questKind = seed % 3; // 0 relic, 1 curse, 2 beast
  const targetRegion = questKind === 0 ? 7 : questKind === 1 ? 8 : 9;
  const requiredGear = targetRegion === 7 ? 'lantern' : targetRegion === 8 ? 'rope' : 'charm';
  const quest = questKind === 0
    ? { kind: 'relic', label: 'Recover the Sunken Relic', target: 'the Sunken Relic', verb: 'Take the relic' }
    : questKind === 1
      ? { kind: 'curse', label: 'Break the Tarn Curse', target: 'the Tarn Curse', verb: 'Break the curse' }
      : { kind: 'beast', label: 'Drive Out the Summit Beast', target: 'the Summit Beast', verb: 'Drive out the beast' };
  quest.targetRegion = targetRegion;
  quest.requiredGear = requiredGear;
  quest.done = false;

  // The three gated corridors: each bars one road down to regions 7, 8, 9.
  const gates = [
    { x: 12, y: 26, gear: 'lantern' },
    { x: 38, y: 26, gear: 'rope' },
    { x: 64, y: 26, gear: 'charm' },
  ];
  for (const g of gates) tiles[idx(g.x, g.y)] = T_GATE;

  // The sealed side door, which only opens when the pass changes.
  const sealed = targetRegion === 7 ? { x: 25, y: 32 } : { x: 52, y: 32 };
  tiles[idx(sealed.x, sealed.y)] = T_GATE;
  // The new gap the rockfall opens when the pass changes: the way back is
  // never the way in, so the return always has a road home. It sits in the
  // same wall seam as the collapsed entry corridor, a few tiles aside.
  const newGap = targetRegion === 7 ? { x: 20, y: 26 } : targetRegion === 8 ? { x: 30, y: 26 } : { x: 56, y: 26 };

  const game = {
    seed,
    rand,
    tiles,
    gates,
    sealed,
    newGap,
    quest,
    phase: 'title', // title | play | encounter | over
    player: {
      x: 12, y: 6, hp: 20, maxHp: 20, baseAtk: 3,
      gear: new Set(), torch: 0, herb: 0,
      kills: 0, turns: 0, visited: new Set([1]),
    },
    enemies: [],
    items: [],
    waystone: { x: 64, y: 6, found: false },
    questTile: null,
    campfires: [{ x: 10, y: 10 }, { x: 40, y: 21 }],
    encounter: null,
    guard: false,
    changed: false,
    snow: [],
    outcome: null,
    log: [],
  };

  // Interior dressing, seeded per region.
  const scatter = (regionId, tile, count, avoid) => {
    const r = regionRect(regionId);
    let placed = 0;
    let guardN = 0;
    while (placed < count && guardN < 400) {
      guardN += 1;
      const x = randInt(rand, r.x0 + 1, r.x1 - 1);
      const y = randInt(rand, r.y0 + 1, r.y1 - 1);
      if (tiles[idx(x, y)] !== T_FLOOR) continue;
      if (avoid && avoid.some(([ax, ay]) => ax === x && ay === y)) continue;
      if (manhattan(x, y, 12, 6) < 3) continue;
      tiles[idx(x, y)] = tile;
      placed += 1;
    }
  };
  scatter(3, T_TREE, 14);
  scatter(2, T_TREE, 6);
  scatter(4, T_WALL, 8);
  scatter(7, T_WALL, 6);
  scatter(5, T_PIT, 6);
  scatter(9, T_PIT, 4);
  scatter(5, T_WALL, 4);
  scatter(8, T_HIGH, 8);
  scatter(9, T_HIGH, 4);
  scatter(1, T_TREE, 4);
  // The Frozen Tarn's pool.
  for (let x = 65; x <= 68; x += 1) for (let y = 19; y <= 20; y += 1) tiles[idx(x, y)] = T_WATER;

  // Quest tile and its guardian.
  const qt = targetRegion === 7 ? { x: 12, y: 32, glyph: '$' }
    : targetRegion === 8 ? { x: 38, y: 32, glyph: '&' }
      : { x: 64, y: 32, glyph: 'O' };
  game.questTile = qt;

  // The scatter above is random: make sure nothing landed on the tiles the
  // game must keep walkable — the waystone, the quest tile, the campfires.
  for (const [cx, cy] of [[64, 6], [qt.x, qt.y], [10, 10], [40, 21]]) tiles[idx(cx, cy)] = T_FLOOR;

  const jitter = (x, y) => {
    for (let tries = 0; tries < 12; tries += 1) {
      const nx = x + randInt(rand, -2, 2);
      const ny = y + randInt(rand, -2, 2);
      if (inBounds(nx, ny) && tiles[idx(nx, ny)] === T_FLOOR) return [nx, ny];
    }
    return [x, y];
  };
  const placeItem = (kind, x, y) => {
    const [px, py] = jitter(x, y);
    game.items.push({ kind, x: px, y: py });
  };
  placeItem('charm', 38, 9);
  placeItem('rope', 10, 20);
  placeItem('lantern', 66, 21);
  placeItem('sword', 36, 20);
  placeItem('shield', 58, 4);
  placeItem('torch', 9, 4);
  placeItem('torch', 42, 22);
  placeItem('herb', 7, 9);
  placeItem('herb', 16, 22);
  placeItem('herb', 60, 22);
  placeItem('herb', 35, 9);
  placeItem('herb', 36, 35);

  const placeEnemy = (kind, name, x, y, hp, atk, beast) => {
    const [px, py] = jitter(x, y);
    game.enemies.push({ kind, name, x: px, y: py, hp, maxHp: hp, atk, beast, fled: 0 });
  };
  placeEnemy('w', 'Snow Wolf', 41, 8, 5, 2, true);
  placeEnemy('w', 'Snow Wolf', 35, 17, 5, 2, true);
  placeEnemy('w', 'Snow Wolf', 41, 35, 5, 2, true);
  placeEnemy('b', 'Pine Bandit', 58, 9, 6, 2, false);
  placeEnemy('b', 'Pine Bandit', 35, 35, 6, 2, false);
  placeEnemy('r', 'Rock Imp', 9, 22, 4, 2, false);
  placeEnemy('r', 'Rock Imp', 44, 23, 4, 2, false);
  placeEnemy('s', 'Snow Wraith', 68, 22, 7, 3, true);
  placeEnemy('s', 'Snow Wraith', 60, 36, 7, 3, true);
  const guardian = questKind === 0
    ? { kind: 's', name: 'Chapel Wraith', hp: 9, atk: 3 }
    : questKind === 1
      ? { kind: 'b', name: 'Cursed Warden', hp: 9, atk: 3 }
      : { kind: 'B', name: 'Summit Beast', hp: 12, atk: 4 };
  placeEnemy(guardian.kind, guardian.name, qt.x, qt.y - 1, guardian.hp, guardian.atk, true);
  game.boss = game.enemies[game.enemies.length - 1];

  log(game, `Seed ${seed}. Quest: ${quest.label}.`);
  log(game, 'Nine regions climb ahead of you. Seek the waystone in Region 3.');
  return game;
}

// ---- small helpers ----

export function log(game, message) {
  game.log.push(message);
  if (game.log.length > 60) game.log.splice(0, game.log.length - 60);
}

export function tileAt(game, x, y) {
  return inBounds(x, y) ? game.tiles[idx(x, y)] : T_WALL;
}

export function enemyAt(game, x, y) {
  return game.enemies.find((e) => e.x === x && e.y === y) ?? null;
}

export function itemAt(game, x, y) {
  return game.items.find((i) => i.x === x && i.y === y) ?? null;
}

export function gateAt(game, x, y) {
  if (game.sealed.x === x && game.sealed.y === y) return { sealed: true };
  return game.gates.find((g) => g.x === x && g.y === y) ?? null;
}

export function isOpenGate(game, x, y) {
  if (game.sealed.x === x && game.sealed.y === y) return game.changed;
  const g = game.gates.find((gg) => gg.x === x && gg.y === y);
  if (!g) return false;
  return game.player.gear.has(g.gear);
}

export function walkable(game, x, y, forEnemy = false) {
  if (!inBounds(x, y)) return false;
  const t = tileAt(game, x, y);
  if (t === T_FLOOR || t === T_HIGH) return true;
  if (t === T_GATE) return isOpenGate(game, x, y);
  return false;
}

export function adjacentEnemy(game) {
  const p = game.player;
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  let best = null;
  for (const [dx, dy] of dirs) {
    const e = enemyAt(game, p.x + dx, p.y + dy);
    if (e && (best === null || e.hp < best.hp)) best = e;
  }
  return best;
}

/** The player's attack power right now (base + sword + high ground). */
export function playerAttackPower(game) {
  let dmg = game.player.baseAtk;
  if (game.player.gear.has('sword')) dmg += 2;
  if (tileAt(game, game.player.x, game.player.y) === T_HIGH) dmg += 1;
  return dmg;
}

function playerAttack(game) {
  return playerAttackPower(game);
}

function hurtPlayer(game, raw, source) {
  let dmg = raw;
  if (game.player.gear.has('shield')) dmg -= 1;
  if (game.guard) dmg = Math.floor(dmg / 2);
  dmg = Math.max(0, dmg);
  game.player.hp -= dmg;
  if (dmg === 0) log(game, `${source} strikes — the blow glances off.`);
  else log(game, `${source} hits you for ${dmg}. HP ${Math.max(0, game.player.hp)}/${game.player.maxHp}.`);
  if (game.player.hp <= 0) die(game, source);
}

function die(game, cause) {
  game.phase = 'over';
  game.outcome = { win: false, cause: `Slain by ${cause}`, turns: game.player.turns };
  log(game, `You die. The mountain keeps you.`);
}

function win(game) {
  game.phase = 'over';
  game.outcome = { win: true, cause: 'You came home.', turns: game.player.turns };
  log(game, 'You reach Pinefoot Village. The mountain releases you.');
}

function completeQuest(game) {
  game.quest.done = true;
  log(game, game.quest.kind === 'relic'
    ? 'You lift the Sunken Relic. Cold light runs up your arm.'
    : game.quest.kind === 'curse'
      ? 'The shrine cracks. The Tarn Curse breaks like thin ice.'
      : 'The Summit Beast turns and runs. The mountain goes quiet.');
  changePass(game);
}

/** The return journey: the way in collapses, a sealed door opens, the mountain stirs. */
function changePass(game) {
  game.changed = true;
  const entry = game.gates.find((g) => g.gear === game.quest.requiredGear);
  game.tiles[idx(entry.x, entry.y)] = T_RUBBLE;
  game.tiles[idx(game.sealed.x, game.sealed.y)] = T_FLOOR;
  game.tiles[idx(game.newGap.x, game.newGap.y)] = T_FLOOR;
  // Snow settles on the pass.
  const snow = [];
  let guardN = 0;
  while (snow.length < 90 && guardN < 900) {
    guardN += 1;
    const x = randInt(game.rand, 1, W - 2);
    const y = randInt(game.rand, 1, H - 2);
    if (tileAt(game, x, y) === T_FLOOR) snow.push([x, y]);
  }
  game.snow = snow;
  // The mountain stirs: fresh foes on the road home.
  const spots = shuffle(game.rand, [
    [38, 19], [40, 17], [36, 21], [64, 19], [60, 17], [12, 19], [38, 9], [64, 33],
  ]);
  const fresh = [
    { kind: 'w', name: 'Snow Wolf', hp: 5, atk: 2, beast: true },
    { kind: 's', name: 'Snow Wraith', hp: 7, atk: 3, beast: true },
    { kind: 'b', name: 'Pine Bandit', hp: 6, atk: 2, beast: false },
  ];
  for (let i = 0; i < fresh.length; i += 1) {
    const [x, y] = spots[i];
    game.enemies.push({ ...fresh[i], x, y, maxHp: fresh[i].hp, fled: 0 });
  }
  log(game, 'THE PASS HAS CHANGED — the way in has collapsed behind you.');
  log(game, 'A rockfall has opened a new gap in the wall. A sealed door grinds open. Fresh tracks in the snow.');
}

function pickup(game) {
  const p = game.player;
  const item = itemAt(game, p.x, p.y);
  if (!item) return;
  game.items.splice(game.items.indexOf(item), 1);
  if (item.kind === 'torch') { p.torch += 1; log(game, `Picked up a torch. (${p.torch} carried)`); }
  else if (item.kind === 'herb') { p.herb += 1; log(game, `Picked up moonherb. (${p.herb} carried)`); }
  else {
    p.gear.add(item.kind);
    log(game, `Picked up the ${GEAR[item.kind].name}. ${GEAR[item.kind].blurb}`);
  }
}

function checkWaystone(game) {
  const p = game.player;
  if (!game.waystone.found && p.x === game.waystone.x && p.y === game.waystone.y) {
    game.waystone.found = true;
    const q = game.quest;
    log(game, `WAYSTONE (true clue): ${q.target} waits in REGION ${q.targetRegion} — ${REGIONS[q.targetRegion - 1].name}. The ${GATE_NAMES[q.requiredGear]} bars the way: bring the ${GEAR[q.requiredGear].name}.`);
  }
}

function checkQuestTile(game) {
  const p = game.player;
  const q = game.questTile;
  if (game.quest.done || p.x !== q.x || p.y !== q.y) return;
  if (game.quest.kind === 'beast') return; // the beast must be driven out first
  completeQuest(game);
}

function checkWin(game) {
  const p = game.player;
  if (game.quest.done && regionAt(p.x, p.y) === 1) win(game);
}

function campfireHeal(game) {
  const p = game.player;
  if (p.hp >= p.maxHp) return;
  for (const c of game.campfires) {
    if (manhattan(p.x, p.y, c.x, c.y) === 1) {
      p.hp = Math.min(p.maxHp, p.hp + 1);
      log(game, 'The campfire warms you. +1 HP.');
      return;
    }
  }
}

function enemyStep(game, e) {
  const p = game.player;
  const d = manhattan(e.x, e.y, p.x, p.y);
  const tryStep = (dx, dy) => {
    const nx = e.x + dx;
    const ny = e.y + dy;
    if (!walkable(game, nx, ny, true)) return false;
    if (enemyAt(game, nx, ny)) return false;
    if (nx === p.x && ny === p.y) return false;
    e.x = nx;
    e.y = ny;
    return true;
  };
  if (e.fled > 0) {
    e.fled -= 1;
    const away = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) =>
      manhattan(e.x + dx, e.y + dy, p.x, p.y) > d);
    for (const [dx, dy] of shuffle(game.rand, away)) if (tryStep(dx, dy)) return;
    return;
  }
  if (d <= 6) {
    // Close the wider gap first: a foe that only ever steps sideways will
    // shadow you forever instead of catching you.
    const dx = p.x - e.x;
    const dy = p.y - e.y;
    const options = Math.abs(dx) >= Math.abs(dy)
      ? [[Math.sign(dx), 0], [0, Math.sign(dy)]]
      : [[0, Math.sign(dy)], [Math.sign(dx), 0]];
    for (const [ox, oy] of options) {
      if (ox === 0 && oy === 0) continue;
      if (manhattan(e.x + ox, e.y + oy, p.x, p.y) < d && tryStep(ox, oy)) return;
    }
    return;
  }
  if (game.rand() < 0.3) {
    const [dx, dy] = choice(game.rand, [[1, 0], [-1, 0], [0, 1], [0, -1]]);
    tryStep(dx, dy);
  }
}

function enemiesAct(game) {
  for (const e of [...game.enemies]) enemyStep(game, e);
}

/** After any player action: adjacent foes strike, and a live one opens the encounter. */
function afterAction(game) {
  const p = game.player;
  p.turns += 1;
  campfireHeal(game);
  enemiesAct(game);
  if (game.phase !== 'play' && game.phase !== 'encounter') return;
  const adj = game.enemies.filter((e) => manhattan(e.x, e.y, p.x, p.y) === 1);
  if (adj.length > 0) {
    for (const e of adj) hurtPlayer(game, e.atk, e.name);
    if (game.phase === 'over') return;
    game.guard = false;
    game.encounter = adj.sort((a, b) => a.hp - b.hp)[0];
    game.phase = 'encounter';
    log(game, `${game.encounter.name} closes in — choose: [A]ttack [S]hove [T]orch [G]uard [F]lee.`);
  } else {
    game.phase = 'play';
  }
  checkWin(game);
}

function killEnemy(game, e, how) {
  game.enemies.splice(game.enemies.indexOf(e), 1);
  game.player.kills += 1;
  log(game, how);
  if (e === game.boss && game.quest.kind === 'beast' && !game.quest.done) completeQuest(game);
}

// ---- player actions ----

export function startGame(game) {
  if (game.phase !== 'title') return;
  game.phase = 'play';
  log(game, 'You step out of Pinefoot Village. The mountain is waiting.');
}

export function tryMove(game, dx, dy) {
  if (game.phase !== 'play') return;
  const p = game.player;
  const nx = p.x + dx;
  const ny = p.y + dy;
  const foe = enemyAt(game, nx, ny);
  if (foe) {
    bumpAttack(game, foe);
    return;
  }
  const gate = gateAt(game, nx, ny);
  if (gate) {
    if (gate.sealed) {
      if (!game.changed) { log(game, 'A sealed door. No handle, no keyhole — it does not open yet.'); return; }
    } else if (!game.player.gear.has(gate.gear)) {
      log(game, `The ${GATE_NAMES[gate.gear]} bars the way. You need the ${GEAR[gate.gear].name}.`);
      return;
    }
  }
  if (!walkable(game, nx, ny)) {
    const t = tileAt(game, nx, ny);
    log(game, t === T_WATER ? 'The tarn is too cold to wade.' : t === T_PIT ? 'A dark pit. No way across.' : 'Rock. No way through.');
    return;
  }
  p.x = nx;
  p.y = ny;
  p.visited.add(regionAt(nx, ny));
  pickup(game);
  checkWaystone(game);
  checkQuestTile(game);
  if (game.phase !== 'play') return;
  afterAction(game);
}

function bumpAttack(game, foe) {
  const dmg = playerAttack(game);
  foe.hp -= dmg;
  log(game, `You strike the ${foe.name} for ${dmg}. (${Math.max(0, foe.hp)}/${foe.maxHp})`);
  if (foe.hp <= 0) {
    killEnemy(game, foe, `The ${foe.name} falls.`);
    game.encounter = null;
  }
  afterAction(game);
}

export function waitTurn(game) {
  if (game.phase !== 'play') return;
  log(game, 'You catch your breath.');
  afterAction(game);
}

export function useHerb(game) {
  const p = game.player;
  if (game.phase !== 'play' && game.phase !== 'encounter') return;
  if (p.herb <= 0) { log(game, 'No moonherb left.'); return; }
  p.herb -= 1;
  p.hp = Math.min(p.maxHp, p.hp + 6);
  log(game, `You chew moonherb. +6 HP. (${p.hp}/${p.maxHp})`);
  if (game.phase === 'encounter') encounterResolve(game, false); // the herb costs a turn
  else afterAction(game);
}

// ---- encounter choices ----

/** Resolve an encounter turn: adjacent foes strike, then the encounter stays open or closes. */
function encounterResolve(game, skipAttack) {
  const p = game.player;
  p.turns += 1;
  if (!skipAttack) {
    const adj = game.enemies.filter((e) => manhattan(e.x, e.y, p.x, p.y) === 1);
    for (const e of adj) hurtPlayer(game, e.atk, e.name);
    if (game.phase === 'over') return;
  }
  game.guard = false;
  const still = adjacentEnemy(game);
  if (still) {
    game.encounter = still;
    game.phase = 'encounter';
  } else {
    game.encounter = null;
    game.phase = 'play';
    checkWin(game);
  }
}

export function encounterAction(game, key) {
  if (game.phase !== 'encounter' || !game.encounter) return;
  const p = game.player;
  const foe = game.encounter;
  if (key === 'a') {
    const dmg = playerAttack(game);
    foe.hp -= dmg;
    log(game, `You strike the ${foe.name} for ${dmg}. (${Math.max(0, foe.hp)}/${foe.maxHp})`);
    if (foe.hp <= 0) {
      killEnemy(game, foe, `The ${foe.name} falls.`);
      game.encounter = null;
    }
    encounterResolve(game, false);
    return;
  }
  if (key === 's') {
    if (foe === game.boss || foe.maxHp >= 10) {
      log(game, `The ${foe.name} is far too heavy to shove.`);
      encounterResolve(game, false);
      return;
    }
    const dx = Math.sign(foe.x - p.x);
    const dy = Math.sign(foe.y - p.y);
    const tx = foe.x + dx;
    const ty = foe.y + dy;
    const t = tileAt(game, tx, ty);
    if (t === T_WATER || t === T_PIT) {
      killEnemy(game, foe, t === T_WATER
        ? `You shove the ${foe.name} into the tarn. It does not come back up.`
        : `You shove the ${foe.name} into the pit. The fall is a long one.`);
      game.encounter = null;
      encounterResolve(game, true);
      return;
    }
    if (!walkable(game, tx, ty) || enemyAt(game, tx, ty) || (tx === p.x && ty === p.y)) {
      log(game, `No room behind the ${foe.name} — the shove fails.`);
      encounterResolve(game, false);
      return;
    }
    foe.x = tx;
    foe.y = ty;
    log(game, `You shove the ${foe.name} back a step. Space to breathe.`);
    encounterResolve(game, true);
    return;
  }
  if (key === 't') {
    if (p.torch <= 0) { log(game, 'No torch to raise.'); encounterResolve(game, false); return; }
    p.torch -= 1;
    if (!foe.beast) {
      log(game, `The torchlight only angers the ${foe.name}.`);
      encounterResolve(game, false);
      return;
    }
    // Flee: three steps away from the player.
    for (let step = 0; step < 3; step += 1) {
      const d = manhattan(foe.x, foe.y, p.x, p.y);
      const away = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) =>
        manhattan(foe.x + dx, foe.y + dy, p.x, p.y) > d);
      let moved = false;
      for (const [dx, dy] of shuffle(game.rand, away)) {
        const nx = foe.x + dx;
        const ny = foe.y + dy;
        if (walkable(game, nx, ny) && !enemyAt(game, nx, ny) && !(nx === p.x && ny === p.y)) {
          foe.x = nx; foe.y = ny; moved = true; break;
        }
      }
      if (!moved) break;
    }
    foe.fled = 3;
    log(game, `The ${foe.name} flinches from the torchlight and bolts.`);
    game.encounter = null;
    game.phase = 'play';
    p.turns += 1;
    return;
  }
  if (key === 'g') {
    game.guard = true;
    p.hp = Math.min(p.maxHp, p.hp + 1);
    log(game, 'You plant your feet and guard. (+1 HP, next blows halved.)');
    encounterResolve(game, false);
    return;
  }
  if (key === 'f') {
    const away = [[1, 0], [-1, 0], [0, 1], [0, -1]]
      .map(([dx, dy]) => ({ dx, dy, d: manhattan(p.x + dx, p.y + dy, foe.x, foe.y) }))
      .filter((o) => walkable(game, p.x + o.dx, p.y + o.dy) && !enemyAt(game, p.x + o.dx, p.y + o.dy))
      .sort((a, b) => b.d - a.d);
    if (away.length === 0) {
      log(game, 'Nowhere to run — hemmed in.');
      encounterResolve(game, false);
      return;
    }
    p.x += away[0].dx;
    p.y += away[0].dy;
    p.visited.add(regionAt(p.x, p.y));
    // The foe loses your trail for a moment: it wanders off instead of
    // chasing you down the same turn.
    foe.fled = 2;
    log(game, 'You break away.');
    game.encounter = null;
    game.phase = 'play';
    p.turns += 1;
    return;
  }
}

// ---- pathfinding (for the screenshot autopilot) ----

/** BFS from (sx,sy) to (tx,ty); returns the step list or null. With `passEnemies`
 * foes count as walkable — stepping onto one is a bump attack, which is how a
 * climber clears a foe out of a narrow approach instead of dancing around it. */
export function bfsPath(game, sx, sy, tx, ty, passEnemies = false) {
  if (sx === tx && sy === ty) return [];
  const key = (x, y) => y * W + x;
  const prev = new Map();
  const queue = [[sx, sy]];
  prev.set(key(sx, sy), null);
  while (queue.length > 0) {
    const [x, y] = queue.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (!inBounds(nx, ny) || prev.has(key(nx, ny))) continue;
      if (!walkable(game, nx, ny)) continue;
      if (enemyAt(game, nx, ny) && !(nx === tx && ny === ty) && !passEnemies) continue;
      prev.set(key(nx, ny), [x, y]);
      if (nx === tx && ny === ty) {
        const path = [];
        let cur = [tx, ty];
        while (cur) {
          path.unshift(cur);
          cur = prev.get(key(cur[0], cur[1]));
        }
        path.shift();
        return path;
      }
      queue.push([nx, ny]);
    }
  }
  return null;
}

/** The shortest path to any tile adjacent to (tx,ty) — for walking up to a foe.
 * With `passEnemies`, foes on the way count as walkable: stepping onto one is
 * a bump attack, which clears a foe shadowing your approach. */
export function bfsAdjacent(game, sx, sy, tx, ty, passEnemies = false) {
  let best = null;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const ax = tx + dx;
    const ay = ty + dy;
    if (!inBounds(ax, ay) || !walkable(game, ax, ay) || enemyAt(game, ax, ay)) continue;
    const path = bfsPath(game, sx, sy, ax, ay, passEnemies);
    if (path && (best === null || path.length < best.length)) best = path;
  }
  return best;
}
