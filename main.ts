// When the Mountain Calls — an ASCII roguelike for the make.fun bounty
// u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890.
//
// This is the hand-in program: it stages the entry beside it (game/, the
// playable mountain, and screenshots/, its four staged renders) into the
// output directory and writes dossier.json there, the summary the judge
// reads, using the vendored make.fun library. Node 22, standard library
// only, no build step, no network.
//
//   node main.ts                          stage to /output (or MAKEFUN_OUTPUT_DIR)
//   MAKEFUN_OUTPUT_DIR=out node main.ts   stage to out/ instead
//   node main.ts --out out                same, as a flag
//   node main.ts --seed 9                 hand in the shots staged from seed 9
//   node main.ts --check-only             stage to a scratch dir, validate, throw it away
//   node main.ts --help                   this usage
//
// The seed matters because the screenshots are renders of one mountain:
// shots.json records the seed every shot was staged from (9, the Sunken
// Relic quest), and --seed must agree with it. Handing in a different seed
// without re-rendering the shots would show the judge a mountain the game
// never built, so a mismatch stops the run and says to re-run shoot.mjs.

import { closeSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';
import { DOSSIER_MAX_BYTES, DOSSIER_MAX_IMAGES, DossierError, GAME_PATH_MAX_BYTES, INDEX_HTML_MAX_BYTES, type DossierCaps } from './vendor/makefun-game.ts';

// ---------------------------------------------------------------------------
// settings

/** Where the staged entry goes when neither --out nor MAKEFUN_OUTPUT_DIR says otherwise. */
const DEFAULT_OUTPUT_DIR = '/output';

/** The shot seed the entry's screenshots were staged from, unless --seed says otherwise. */
const DEFAULT_SEED = 9;

// The scorer's own caps (reference/gate.json): only text_max_bytes shapes the
// bytes; the others refuse an entry the scorer would refuse — more than 4
// screenshots or one over 256 KiB; more than 993 files in game/ or 48 MiB of
// game files in all, or a path under game/ over 1000 bytes. game/ counts
// beside /output's own 1000-entry cap, its screenshots/ and dossier.json.
const CAPS: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

const USAGE = `When the Mountain Calls — hand in the entry beside this file.

usage: node main.ts [--out <dir>] [--seed <n>] [--check-only] [--quiet] [--help]

  --out <dir>    stage the entry into <dir> (default: $MAKEFUN_OUTPUT_DIR, else /output)
  --seed <n>     the seed the screenshots were staged from; must match shots.json
                 (default ${DEFAULT_SEED}, the Sunken Relic quest)
  --check-only   stage into a scratch directory, build the dossier, report, delete it
  --quiet        stage and write the dossier without the summary line
  --help, -h     print this usage and exit

The entry is game/ (the playable mountain, index.html at its root) and
screenshots/ (four PNG renders, the first by name the cover). The run writes
<dir>/dossier.json and exits 1, naming every refusal, when the entry is one
the scorer would refuse.`;

interface CliOptions {
  outDir: string | null;
  seed: number | null;
  checkOnly: boolean;
  quiet: boolean;
}

/** A usage problem: printed as `main.ts: <message>` with the usage, exit 2. */
class UsageError extends Error {}

/** What staging copied, for the summary line. */
interface StageCounts {
  gameEntries: number;
  screenshots: number;
}

// ---------------------------------------------------------------------------
// command line

/** The flags after `node main.ts`, parsed into options. Anything unknown, a flag with no value, or a seed that is not a whole non-negative number is a UsageError. */
function parseCli(argv: string[]): CliOptions {
  const opts: CliOptions = { outDir: null, seed: null, checkOnly: false, quiet: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === '--help' || arg === '-h') {
      console.log(USAGE);
      process.exit(0);
    }
    if (arg === '--check-only') {
      opts.checkOnly = true;
      continue;
    }
    if (arg === '--quiet') {
      opts.quiet = true;
      continue;
    }
    if (arg === '--out' || arg === '--seed') {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('-')) throw new UsageError(`${arg} needs a value`);
      i += 1;
      if (arg === '--out') {
        opts.outDir = value;
        continue;
      }
      const seed = Number(value);
      if (!Number.isSafeInteger(seed) || seed < 0) throw new UsageError(`--seed needs a whole number, 0 or more, not ${JSON.stringify(value)}`);
      opts.seed = seed;
      continue;
    }
    throw new UsageError(`unknown argument ${JSON.stringify(arg)}`);
  }
  return opts;
}

/** The output directory: --out first, then MAKEFUN_OUTPUT_DIR, then /output. */
function resolveOutputDir(opts: CliOptions): string {
  const fromEnv = process.env.MAKEFUN_OUTPUT_DIR;
  return resolve(opts.outDir ?? (fromEnv !== undefined && fromEnv !== '' ? fromEnv : DEFAULT_OUTPUT_DIR));
}

// ---------------------------------------------------------------------------
// the seed the shots show

/** One shot of shots.json: its file and the query that staged it (?shot=cover&seed=9). */
interface ShotSpec {
  name: string;
  query: string;
}

/** shots.json's shots, or null when the file is missing or not the shape above. */
function readShotSpecs(root: string): ShotSpec[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(join(root, 'shots.json'), 'utf8'));
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  const specs: ShotSpec[] = [];
  for (const entry of parsed) {
    if (typeof entry !== 'object' || entry === null) return null;
    const { name, query } = entry as { name?: unknown; query?: unknown };
    if (typeof name !== 'string' || typeof query !== 'string') return null;
    specs.push({ name, query });
  }
  return specs;
}

/** The seed a shot's query stages (?seed=N), or null when the query names none. */
function seedOfQuery(query: string): number | null {
  let search: URLSearchParams;
  try {
    search = new URL(query, 'http://localhost').searchParams;
  } catch {
    return null;
  }
  const raw = search.get('seed');
  if (raw === null) return null;
  const seed = Number(raw);
  return Number.isSafeInteger(seed) && seed >= 0 ? seed : null;
}

/**
 * The one seed every shot in shots.json was staged from, or null when there is
 * no shots.json, a shot names no seed, or the shots disagree. A single seed is
 * what makes the four screenshots one mountain.
 */
function stagedSeed(root: string): number | null {
  const specs = readShotSpecs(root);
  if (specs === null || specs.length === 0) return null;
  const seeds = specs.map((s) => seedOfQuery(s.query));
  if (seeds.includes(null)) return null;
  const first = seeds[0]!;
  return seeds.every((s) => s === first) ? first : null;
}

/**
 * The seed this run hands in, and whether it agrees with the screenshots:
 * --seed wins when given, else the seed shots.json records, else the default.
 * A --seed that disagrees with shots.json is a UsageError — the shots would
 * show a mountain the seed never built.
 */
function resolveSeed(opts: CliOptions, root: string): number {
  const recorded = stagedSeed(root);
  if (opts.seed !== null) {
    if (recorded !== null && opts.seed !== recorded) {
      throw new UsageError(
        `--seed ${opts.seed} does not match shots.json (seed ${recorded}): re-render the screenshots with \`node shoot.mjs\` for seed ${opts.seed}, or hand in seed ${recorded}`,
      );
    }
    return opts.seed;
  }
  return recorded ?? DEFAULT_SEED;
}

// ---------------------------------------------------------------------------
// staging

/** Whether `path` is a directory (false when it is missing or anything else). */
function isDirectory(path: string): boolean {
  try {
    return lstatSync(path).isDirectory();
  } catch {
    return false;
  }
}

/**
 * What is wrong with the entry before anything is copied, one line each:
 * game/ missing, no index.html at its root, screenshots/ missing or holding
 * no image. An empty list means staging can start.
 */
function preflightProblems(root: string): string[] {
  const problems: string[] = [];
  const gameDir = join(root, 'game');
  if (!isDirectory(gameDir)) {
    problems.push('game/ is missing or not a directory (the playable game, its index.html at its root)');
    return problems;
  }
  if (!existsSync(join(gameDir, 'index.html'))) problems.push('game/index.html is missing (the page a browser opens, at game/\'s root)');
  const shotsDir = join(root, 'screenshots');
  if (!isDirectory(shotsDir)) {
    problems.push('screenshots/ is missing or not a directory (it holds the PNG renders, the first by name the cover)');
  } else {
    let names: string[] = [];
    try {
      names = readdirSync(shotsDir).filter((n) => !n.startsWith('.'));
    } catch {
      problems.push('screenshots/ cannot be read');
    }
    if (names.length === 0) problems.push('screenshots/ holds no image (the first by name is the cover)');
  }
  return problems;
}

/** Count the files and directories under `dir`, following no links. */
function countEntries(dir: string): number {
  let count = 0;
  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop()!;
    let entries;
    try {
      entries = readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      count += 1;
      if (entry.isDirectory()) stack.push(join(current, entry.name));
    }
  }
  return count;
}

/**
 * Stage the entry into `out`: game/ copied whole, screenshots/ copied whole
 * beside it. Returns what was staged, for the summary.
 */
function stageEntry(root: string, out: string): StageCounts {
  mkdirSync(out, { recursive: true });
  cpSync(join(root, 'game'), join(out, 'game'), { recursive: true });
  const gameEntries = countEntries(join(out, 'game'));
  mkdirSync(join(out, 'screenshots'), { recursive: true });
  let shots = 0;
  if (existsSync(join(root, 'screenshots'))) {
    cpSync(join(root, 'screenshots'), join(out, 'screenshots'), { recursive: true });
    shots = readdirSync(join(out, 'screenshots')).filter((n) => !n.startsWith('.')).length;
  }
  return { gameEntries, screenshots: shots };
}

/**
 * Build the dossier for the staged entry and write it as dossier.json.
 * Returns its bytes. A DossierError becomes a refusal report on stderr and
 * exit 1; any other error is rethrown.
 */
function writeDossier(out: string): number {
  let dossier: Uint8Array;
  try {
    dossier = buildDossier(out, CAPS);
  } catch (err) {
    if (!(err instanceof DossierError)) throw err;
    console.error(refusalReport(out, err));
    process.exit(1);
  }
  writeFileSync(join(out, 'dossier.json'), dossier);
  return dossier.length;
}

/** One line on stdout saying what the run staged and where. */
function printSummary(out: string, seed: number, counts: StageCounts, dossierBytes: number): void {
  const n = (v: number): string => v.toLocaleString('en-US');
  console.log(
    `main.ts: staged ${n(counts.gameEntries)} game entries and ${n(counts.screenshots)} screenshots (seed ${seed}) into ${out}; dossier.json is ${n(dossierBytes)} bytes`,
  );
}

// ---------------------------------------------------------------------------
// dossier refusals: every reason buildDossier would refuse, not just the first
//
// buildDossier stops at its first refusal; this section finds them all, so a
// local run names everything to fix at once. It reads only directory listings
// and each screenshot's first 8 bytes, and walks game/ the way buildDossier
// does: every file, directory and link is an entry, the files' sizes summed.

/** A directory listing, or [] with a refusal recorded when the directory cannot be read. */
function listDir(path: string, shown: string, found: string[]): import('node:fs').Dirent[] {
  try {
    return readdirSync(path, { withFileTypes: true });
  } catch {
    found.push(`dossier: ${shown} cannot be read`);
    return [];
  }
}

const formatCount = (v: number): string => v.toLocaleString('en-US');

/** Every refusal buildDossier would make of the staged game/ tree, one line each. */
function gameTreeRefusals(dir: string): string[] {
  const found: string[] = [];
  const treeDir = join(dir, 'game');
  if (!isDirectory(treeDir)) {
    found.push('dossier: game/ is missing or not a directory (it is a directory of static files, its index.html at its root)');
    return found;
  }
  const files: { path: string; bytes: number }[] = [];
  const directories: string[] = [];
  const longPaths: string[] = [];
  const underTop = new Map<string, number>();
  let entries = 0;
  const stack = [''];
  while (stack.length > 0) {
    const rel = stack.pop()!;
    const shown = rel === '' ? 'game/' : `game/${rel}/`;
    for (const entry of listDir(rel === '' ? treeDir : join(treeDir, rel), shown, found)) {
      const path = rel === '' ? entry.name : `${rel}/${entry.name}`;
      if (Buffer.byteLength(path) > GAME_PATH_MAX_BYTES) {
        longPaths.push(`dossier cap: game/${path} is a path of ${formatCount(Buffer.byteLength(path))} bytes (max ${formatCount(GAME_PATH_MAX_BYTES)})`);
      }
      entries += 1;
      const top = path.split('/')[0]!;
      if (rel !== '') underTop.set(top, (underTop.get(top) ?? 0) + 1);
      let stat;
      try {
        stat = lstatSync(join(treeDir, path));
      } catch {
        found.push(`dossier: game/${path} cannot be read`);
        continue;
      }
      if (stat.isDirectory()) {
        directories.push(path);
        stack.push(path);
      } else if (stat.isFile()) {
        files.push({ path, bytes: stat.size });
      } else {
        found.push(`dossier: game/${path} is a symbolic link or special file (game/ holds plain files and directories only)`);
      }
    }
  }
  found.push(...longPaths.slice(0, 5));
  if (longPaths.length > 5) {
    found.push(`dossier cap: ... and ${formatCount(longPaths.length - 5)} more paths under game/ over ${formatCount(GAME_PATH_MAX_BYTES)} bytes`);
  }
  const maxEntries = CAPS.game_max_files ?? Infinity;
  if (entries > maxEntries) {
    const most = [...underTop]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([top, count]) => `game/${top}/ (${formatCount(count)})`);
    found.push(
      `dossier cap: game/ has ${formatCount(entries)} files and directories (max ${formatCount(maxEntries)})${most.length > 0 ? `; the most in ${most.join(', ')}` : ''}`,
    );
  }
  const maxBytes = CAPS.game_max_bytes ?? Infinity;
  const total = files.reduce((sum, f) => sum + f.bytes, 0);
  if (total > maxBytes) {
    const largest = [...files]
      .sort((a, b) => b.bytes - a.bytes)
      .slice(0, 3)
      .map((f) => `game/${f.path} (${formatCount(f.bytes)} bytes)`);
    found.push(`dossier cap: game/'s files come to ${formatCount(total)} bytes (max ${formatCount(maxBytes)}); the largest: ${largest.join(', ')}`);
  }
  const index = files.find((f) => f.path === 'index.html');
  if (directories.includes('index.html')) found.push('dossier: game/index.html is a directory, not the page');
  else if (index === undefined) found.push(`dossier: game/index.html is missing (the page a browser opens, at game/'s root)`);
  else if (index.bytes > INDEX_HTML_MAX_BYTES) {
    found.push(`dossier cap: game/index.html is ${formatCount(index.bytes)} bytes (max ${formatCount(INDEX_HTML_MAX_BYTES)})`);
  }
  return found;
}

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const SHOT_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** A file's first 8 bytes, or null when the file cannot be opened or read. */
function firstBytes(path: string): Buffer | null {
  let fd: number;
  try {
    fd = openSync(path, 'r');
  } catch {
    return null;
  }
  try {
    const head = Buffer.alloc(8);
    readSync(fd, head, 0, 8, 0);
    return head;
  } catch {
    return null;
  } finally {
    closeSync(fd);
  }
}

/** Every refusal buildDossier would make of the staged screenshots/, one line each. */
function screenshotRefusals(dir: string): string[] {
  const found: string[] = [];
  const shotsDir = join(dir, 'screenshots');
  const maxShots = Math.min(CAPS.screenshots?.max ?? DOSSIER_MAX_IMAGES, DOSSIER_MAX_IMAGES);
  const maxShotBytes = Math.min(CAPS.screenshots?.max_bytes ?? DOSSIER_MAX_BYTES, DOSSIER_MAX_BYTES);
  if (!isDirectory(shotsDir)) {
    found.push('dossier: screenshots/ is missing or not a directory (it holds the PNG renders, the first by name the cover)');
    return found;
  }
  const shots = listDir(shotsDir, 'screenshots/', found)
    .filter((e) => e.isFile() && !e.name.startsWith('.'))
    .map((e) => e.name)
    .sort();
  if (shots.length === 0) found.push('dossier: screenshots/ holds no image (the first by name is the cover)');
  if (shots.length > maxShots) {
    found.push(`dossier cap: screenshots/ has ${formatCount(shots.length)} files (max ${formatCount(maxShots)}): ${shots.join(', ')}`);
  }
  for (const name of shots) {
    const path = join(shotsDir, name);
    if (!SHOT_NAME.test(name)) {
      found.push(`dossier: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters, not starting with . or -`);
    }
    let bytes = 0;
    try {
      bytes = lstatSync(path).size;
    } catch {
      found.push(`dossier: screenshots/${name} cannot be read`);
      continue;
    }
    if (bytes > maxShotBytes) {
      found.push(`dossier cap: screenshots/${name} is ${formatCount(bytes)} bytes (max ${formatCount(maxShotBytes)})`);
    }
    const head = firstBytes(path);
    if (head === null) {
      found.push(`dossier: screenshots/${name} cannot be read`);
    } else if (!head.equals(PNG_MAGIC) && !(head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff)) {
      found.push(`dossier: screenshots/${name} is neither a PNG nor a JPEG (screenshots/ holds only the images: keep a file such as shots.json beside it)`);
    }
  }
  return found;
}

/** Every refusal buildDossier would make of the staged entry, game/ and screenshots/ together. */
function collectRefusals(dir: string): string[] {
  return [...gameTreeRefusals(dir), ...screenshotRefusals(dir)];
}

/** What main.ts prints on stderr when buildDossier refuses: every refusal found, then buildDossier's own words. */
function refusalReport(dir: string, err: Error): string {
  let found: string[] = [];
  try {
    found = collectRefusals(dir);
  } catch {
    // A file that went away mid-walk: buildDossier's own words below still name what it refused.
  }
  if (found.length === 0) return `main.ts: no dossier.json written: ${err.message}`;
  return [
    `main.ts: no dossier.json written: buildDossier refuses this entry (${found.length === 1 ? '1 reason' : `${found.length} reasons`}):`,
    ...found.map((line) => `  ${line}`),
    `(buildDossier stopped at the first it met: ${err.message})`,
  ].join('\n');
}

// ---------------------------------------------------------------------------
// the run

function main(): void {
  const root = fileURLToPath(new URL('.', import.meta.url));
  let opts: CliOptions;
  try {
    opts = parseCli(process.argv.slice(2));
  } catch (err) {
    if (!(err instanceof UsageError)) throw err;
    console.error(`main.ts: ${err.message}\n\n${USAGE}`);
    process.exitCode = 2;
    return;
  }
  let seed: number;
  try {
    seed = resolveSeed(opts, root);
  } catch (err) {
    if (!(err instanceof UsageError)) throw err;
    console.error(`main.ts: ${err.message}\n\n${USAGE}`);
    process.exitCode = 2;
    return;
  }
  const out = resolveOutputDir(opts);
  const problems = preflightProblems(root);
  if (problems.length > 0) {
    console.error(['main.ts: this entry cannot be staged:', ...problems.map((p) => `  ${p}`)].join('\n'));
    process.exitCode = 1;
    return;
  }
  if (opts.checkOnly) {
    const scratch = mkdtempSync(join(tmpdir(), 'mountain-calls-'));
    try {
      const counts = stageEntry(root, scratch);
      const dossierBytes = writeDossier(scratch);
      if (!opts.quiet) printSummary(scratch, seed, counts, dossierBytes);
      console.log('main.ts: check passed — the staged entry builds a dossier; nothing was kept');
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
    return;
  }
  const counts = stageEntry(root, out);
  const dossierBytes = writeDossier(out);
  if (!opts.quiet) printSummary(out, seed, counts, dossierBytes);
}

main();
