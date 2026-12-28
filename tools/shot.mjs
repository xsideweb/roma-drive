// Скриншоты: node tools/shot.mjs view[:light[:ambient]] ... [--photo[=samples]] [--w=1600 --h=900] [--ui] [--look=x,y,z,x,y,z,fov]
import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';

const A = process.argv.slice(2), opt = (k, d) => { const a = A.find((x) => x.startsWith(`--${k}`)); return a ? a.split('=')[1] ?? true : d; };
const jobs = A.filter((x) => !x.startsWith('--')), W = +opt('w', 1600), H = +opt('h', 900), photo = opt('photo', 0), url = opt('url', 'http://localhost:5178/');
mkdirSync('shots', { recursive: true });
const br = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', protocolTimeout: 900000, args: ['--enable-unsafe-webgpu', '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', `--window-size=${W},${H}`] });
const p = await br.newPage(); await p.setViewport({ width: W, height: H });
const seen = new Set();
p.on('console', (m) => { const t = m.text(); if (['error', 'warn', 'warning'].includes(m.type()) && !seen.has(t.slice(0, 200))) { seen.add(t.slice(0, 200)); console.log(`[${m.type()}]`, t.slice(0, 2500)); } });
p.on('pageerror', (e) => console.log('[pageerror]', e.message));
await p.goto(url + '?dpr=1' + (opt('ui') ? '' : '&clean')); const t0 = Date.now();
await p.waitForFunction('window.__app?.ready', { timeout: 120000 }); console.log('готово за', Date.now() - t0, 'мс'); await new Promise((r) => setTimeout(r, 1100));
for (const j of jobs) {
  const [view, light = 'day', ambient = 'ice'] = j.split(':'), look = opt('look');
  await p.evaluate(async (v, l, a, look) => { const x = window.__app; x.state.ambient = a; await x.setLight(l); if (look) { const n = look.split(',').map(Number); x.look(n.slice(0, 3), n.slice(3, 6), n[6]); } else x.go(v); }, view, light, ambient, look || null);
  const t = Date.now(); await p.waitForFunction('window.__app.frame >= window.__app.FRAMES', { timeout: 180000 });
  let f = `shots/${view}_${light}.png`;
  if (photo) { f = `shots/${view}_${light}_photo.png`; await p.evaluate((s) => { window.__app.photoDone = false; window.__app.photo({ samples: s }); }, +photo || 100); await p.waitForFunction('window.__app.photoDone', { timeout: 800000 }); await new Promise((r) => setTimeout(r, 600)); }
  await p.screenshot({ path: f }); console.log(f, Date.now() - t, 'мс');
  if (photo) await p.evaluate(() => window.__app.photoClose());
}
await br.close();
