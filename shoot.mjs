// Take the four screenshots in shots.json with local headless Chromium.
// Serves game/ on a local port (serve.ts), opens each ?shot= URL at
// 1280x800, waits for window.__shotReady, and writes screenshots/<name>.
// Fails if the page makes any request that is not to localhost, or if any
// request fails: the game must open in desktop Chrome with no network.
// Run: node shoot.mjs  (from the repository root; serve.ts must be runnable)
import { spawn } from 'node:child_process';
import { readFileSync, mkdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// playwright-core lives in /tmp/mountain-shots (installed for this task); a
// repository-local install works too via the bare import below.
let chromium;
try {
  ({ chromium } = await import('playwright-core'));
} catch {
  ({ chromium } = await import('/tmp/mountain-shots/node_modules/playwright-core/index.mjs'));
}

const here = dirname(fileURLToPath(import.meta.url));
const shots = JSON.parse(readFileSync(join(here, 'shots.json'), 'utf8'));
const CHROME = '/home/hatch/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const PORT = 8901;

const server = spawn('node', ['serve.ts', '--port', String(PORT)], { cwd: here, stdio: ['ignore', 'pipe', 'pipe'] });
let serverLog = '';
server.stdout.on('data', (d) => { serverLog += d; });
server.stderr.on('data', (d) => { serverLog += d; });

async function waitForServer() {
  for (let i = 0; i < 50; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/index.html`);
      if (res.ok) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`server never came up: ${serverLog}`);
}

try {
  await waitForServer();
  mkdirSync(join(here, 'screenshots'), { recursive: true });
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  try {
    for (const shot of shots) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      const outside = [];
      const failed = [];
      page.on('request', (req) => {
        const url = req.url();
        if (!url.startsWith(`http://127.0.0.1:${PORT}/`) && !url.startsWith('data:')) outside.push(url);
      });
      page.on('requestfailed', (req) => failed.push(`${req.url()} ${req.failure()?.errorText}`));
      page.on('pageerror', (err) => failed.push(`pageerror: ${err.message}`));
      await page.goto(`http://127.0.0.1:${PORT}/index.html${shot.query}`, { waitUntil: 'load' });
      await page.waitForFunction(() => window.__shotReady === true, null, { timeout: 30000 });
      const out = join(here, 'screenshots', shot.name);
      await page.screenshot({ path: out });
      const bytes = statSync(out).size;
      console.log(`${shot.name}: ${bytes} bytes${bytes > 262144 ? '  OVER THE 256 KiB CAP' : ''}`);
      if (outside.length > 0) throw new Error(`${shot.name}: non-local requests: ${outside.join(', ')}`);
      if (failed.length > 0) throw new Error(`${shot.name}: failed requests: ${failed.join(', ')}`);
      await page.close();
    }
  } finally {
    await browser.close();
  }
  console.log('PASS: all screenshots taken, no network, no failed requests.');
} finally {
  server.kill();
}
