// Seeded random numbers (mulberry32) and small helpers. Every run of the game
// with the same seed produces the same mountain, so a seed is a promise.
export function createRandom(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Integer in [min, max] from `rand`. */
export function randInt(rand, min, max) {
  return min + Math.floor(rand() * (max - min + 1));
}

/** One element of `list`, uniformly. */
export function choice(rand, list) {
  return list[Math.floor(rand() * list.length)];
}

/** A shuffled copy of `list` (Fisher-Yates, driven by `rand`). */
export function shuffle(rand, list) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}
