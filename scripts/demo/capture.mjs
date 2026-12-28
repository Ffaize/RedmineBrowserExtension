/**
 * Скріншоти для README: demo-сторінки (vite) + headless Chrome через DevTools Protocol, без залежностей.
 *   npm run screenshots                     → docs/screenshots/{uk,en}/{light,dark}/*.png
 *   CHROME_PATH=... npm run screenshots     → свій шлях до Chrome / Edge / Chromium
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

const OUT = 'docs/screenshots';
const PORT = 9333;
const LANGS = ['uk', 'en'];
const THEMES = ['light', 'dark'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Екрани: сторінка, параметри, розмір, що зробити перед знімком. */
const SHOTS = [
  { name: 'overview', page: 'popup' },
  {
    name: 'day', page: 'popup',
    steps: [
      // Клік по вчорашньому дню (перший рядок із записами — сьогодні; у понеділок п’ятниця вже закрита — тоді сьогодні) → екран дня, дві галочки, панель «Дата»
      `(([today, prev]) => (prev ?? today).click())([...document.querySelectorAll('div[title]')].filter((d) => /записи дня|day’s entries/.test(d.title)))`,
      `document.querySelectorAll('[role=checkbox]')[1].click()`,
      `document.querySelectorAll('[role=checkbox]')[3].click()`,
      `[...document.querySelectorAll('button[aria-pressed]')][0].click()`,
    ],
  },
  {
    name: 'calendar', page: 'popup',
    steps: [`[...document.querySelectorAll('button')].find((b) => /^(Календар|Calendar)$/.test(b.ariaLabel)).click()`],
  },
  { name: 'log-pick', page: 'popup', query: 'intent=pick' },
  { name: 'log-details', page: 'popup', query: 'intent=details&issue=4210' },
  { name: 'tasks', page: 'popup', query: 'tab=tasks' },
  { name: 'meetings', page: 'popup', query: 'intent=meetings' },
  { name: 'dashboard', page: 'dashboard', width: 1280, height: 1060 },
  { name: 'graph', page: 'graph', width: 1280, height: 800 },
  { name: 'settings', page: 'options', width: 960, height: 900 },
];

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ];
  const found = candidates.find((p) => p && existsSync(p));
  if (!found) throw new Error('Не знайдено Chrome — задай CHROME_PATH');
  return found;
}

/** Мінімальний клієнт CDP поверх WebSocket (Node 22+). */
async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  const events = [];
  ws.onmessage = (m) => {
    const msg = JSON.parse(String(m.data));
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) rej(new Error(msg.error.message)); else res(msg.result);
    } else if (msg.method) events.push(msg.method);
  };
  const send = (method, params = {}) => new Promise((res, rej) => {
    pending.set(++id, { res, rej });
    ws.send(JSON.stringify({ id, method, params }));
  });
  return { send, close: () => ws.close() };
}

async function evaluate(cdp, expression) {
  const r = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(`${expression}\n${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
  return r.result.value;
}

/** Чекаємо, доки сторінка домалюється: немає спінерів/скелетонів і DOM не змінюється 600 мс. */
async function settle(cdp) {
  let last = '';
  let stable = 0;
  for (let i = 0; i < 80 && stable < 3; i++) {
    await sleep(200);
    const html = await evaluate(cdp, `document.querySelector('.animate-spin, .animate-pulse') ? 'busy' : document.body.innerHTML`);
    stable = html !== 'busy' && html === last ? stable + 1 : 0;
    last = html;
  }
}

async function main() {
  const server = await createServer({ configFile: 'scripts/demo/vite.config.ts', logLevel: 'warn', server: { port: 5198 } });
  await server.listen();
  const base = `http://localhost:${server.config.server.port}/scripts/demo`;

  const profile = mkdtempSync(join(tmpdir(), 'rts-shots-'));
  const chrome = spawn(findChrome(), [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
    '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--force-color-profile=srgb', 'about:blank',
  ], { stdio: 'ignore' });

  try {
    let target;
    for (let i = 0; i < 50 && !target; i++) {
      await sleep(200);
      target = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' }).then((r) => r.json()).catch(() => undefined);
    }
    if (!target) throw new Error('Chrome не відповідає на DevTools-порт');
    const cdp = await connect(target.webSocketDebuggerUrl);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');

    for (const lang of LANGS) {
      for (const theme of THEMES) {
        const dir = join(OUT, lang, theme);
        mkdirSync(dir, { recursive: true });
        for (const shot of SHOTS) {
          const width = shot.width ?? 420;
          const height = shot.height ?? 600;
          await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: false });
          await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
          const url = `${base}/${shot.page}.html?static=1&lang=${lang}&theme=${theme}${shot.query ? `&${shot.query}` : ''}`;
          await cdp.send('Page.navigate', { url });
          await settle(cdp);
          for (const step of shot.steps ?? []) {
            await evaluate(cdp, step);
            await settle(cdp);
          }
          await evaluate(cdp, `document.activeElement?.blur()`);
          const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
          const file = join(dir, `${shot.name}.png`);
          writeFileSync(file, Buffer.from(data, 'base64'));
          console.log(file);
        }
      }
    }
    cdp.close();
  } finally {
    chrome.kill();
    await server.close();
    await sleep(300);
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

await main();
