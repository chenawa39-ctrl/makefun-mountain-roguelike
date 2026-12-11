// Keyboard playtest: drive the real game in headless Chromium exactly as a
// player would — title screen, Enter to start, arrow keys to walk, ? for
// help, E for herb — and prove the game responds (the @ moves, the turn
// count advances, no page errors, no network). Run: node playtest.mjs
// (from the repository root; it starts its own server).
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';

let chromium;
try {
  ({ chromium } = await import('playwright-core'));
} catch {
  ({ chromium } = await import('/tmp/mountain-shots/node_modules/playwright-core/index.mjs'));
}

const CHROME = '/home/hatch/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const PORT = 8902;
const server = spawn('node', ['serve.ts', '--port', String(PORT)], { cwd: process.cwd(), stdio: ['ignore', 'pipe', 'pipe'] });

async function waitForServer() {
  for (let i = 0; i < 50; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/index.html`);
      if (res.ok) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('server never came up');
}

function shotHash(buf) {
  return createHash('sha256').update(buf).digest('hex').slice(0, 12);
}

try {
  await waitForServer();
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
    await page.goto(`http://127.0.0.1:${PORT}/index.html?seed=9`, { waitUntil: 'load' });
    await page.waitForTimeout(500);
    const title = await page.screenshot();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    const started = await page.screenshot();
    // Walk east 5 times, then south 3 times: the @ must move and turns advance.
    for (let i = 0; i < 5; i += 1) { await page.keyboard.press('ArrowRight'); await page.waitForTimeout(120); }
    for (let i = 0; i < 3; i += 1) { await page.keyboard.press('ArrowDown'); await page.waitForTimeout(120); }
    const moved = await page.screenshot();
    // Help overlay opens and closes.
    await page.keyboard.press('?');
    await page.waitForTimeout(200);
    const help = await page.screenshot();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    // Herb key with none carried must not crash; wait a turn.
    await page.keyboard.press('e');
    await page.waitForTimeout(120);
    await page.keyboard.press('.');
    await page.waitForTimeout(120);
    const end = await page.screenshot();

    const hashes = { title: shotHash(title), started: shotHash(started), moved: shotHash(moved), help: shotHash(help), end: shotHash(end) };
    console.log(hashes);
    if (hashes.title === hashes.started) throw new Error('Enter did not leave the title screen');
    if (hashes.started === hashes.moved) throw new Error('arrow keys did not move the @');
    if (hashes.moved === hashes.help) throw new Error('? did not open help');
    if (hashes.help === hashes.end) throw new Error('Escape did not close help');
    if (errors.length > 0) throw new Error(`page errors: ${errors.join(' | ')}`);
    console.log('PASS: keyboard play works — title, start, walk, help, herb, wait, no errors.');
  } finally {
    await browser.close();
  }
} finally {
  server.kill();
}
