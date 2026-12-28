// Снимки игры: node tools/play.mjs имя:секунд[:код] …   код выполняется перед заездом (g — window.__game)
//   --fps замеряет реальную частоту кадров, --q=high|medium|low|ultra
import puppeteer from 'puppeteer-core';
import { mkdirSync, readFileSync } from 'node:fs';
const A = process.argv.slice(2), opt = (k, d) => { const a = A.find((x) => x.startsWith(`--${k}`)); return a ? a.split('=')[1] ?? true : d; }, W = +opt('w', 1600), H = +opt('h', 900);
mkdirSync('shots', { recursive: true });
const br = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', protocolTimeout: 600000, args: ['--force_high_performance_gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--disable-gpu-vsync', '--disable-frame-rate-limit', '--autoplay-policy=no-user-gesture-required', `--window-size=${W},${H}`] });
const p = await br.newPage(); await p.setViewport({ width: W, height: H }); const seen = new Set();
p.on('console', (m) => { const t = m.text(); if (['error', 'warn', 'warning'].includes(m.type()) && !seen.has(t.slice(0, 160))) { seen.add(t.slice(0, 160)); console.log(`[${m.type()}]`, t.slice(0, 1800)); } }); p.on('pageerror', (e) => console.log('[pageerror]', e.message, e.stack?.split('\n')[1]));
await p.evaluateOnNewDocument((q) => { try { localStorage.setItem('e8-drive', JSON.stringify({ quality: q })); } catch {} }, opt('q', 'high'));
await p.goto((opt('url', 'http://localhost:5178/')) + '?' + (opt('nodpr') ? 'z=1' : 'dpr=1') + (opt('x') ? '&' + opt('x').replace('_', '=') : '') + (opt('ui') ? '' : '&auto')); const t0 = Date.now(); await p.waitForFunction('window.__game?.ready', { timeout: 90000 }); console.log('готово за', Date.now() - t0, 'мс'); if (!opt('ui')) await p.evaluate(() => { document.body.classList.add('clean'); });
for (const j of A.filter((x) => !x.startsWith('--'))) {
  const [name, sec = '5', ...code] = j.split(':');
  const r = await p.evaluate((sec, code) => { const g = window.__game; g.hold = true; const f = code ? new Function('g', code) : null; const q = f?.(g); if (sec > 0) { g.advance(Math.max(0, sec - 2.5)); g.advance(Math.min(2.5, sec), 1 / 60, true); } g.draw(); const s = g.S; return { q, kmh: Math.round(g.car.kmh), s: Math.round(s.s), d: +s.d.toFixed(2), st: g.state, soc: +g.car.soc.toFixed(3), kW: Math.round(g.car.power / 1000), cons: +g.car.cons.toFixed(1), rain: +s.rain.toFixed(2) }; }, +sec, code.join(':') === 'PERF' ? readFileSync('tools/perf.js', 'utf8') : code.join(':'));
  await p.screenshot({ path: `shots/g_${name}.png` }); console.log(name, JSON.stringify(r, null, code[0] === 'PERF' ? 1 : 0));
}
if (opt('fps')) { const r = await p.evaluate(async () => { const g = window.__game; g.hold = false; g.state = 'drive'; const T = []; let l = performance.now(); await new Promise((ok) => { const f = (n) => { T.push(n - l); l = n; T.length < 500 ? requestAnimationFrame(f) : ok(); }; requestAnimationFrame(f); }); T.splice(0, 60); T.sort((a, b) => a - b); return { fps: Math.round(1000 / (T.reduce((a, b) => a + b) / T.length)), p95: +T[Math.floor(T.length * 0.95)].toFixed(1), max: +T[T.length - 1].toFixed(1), kmh: Math.round(g.car.kmh) }; }); console.log('частота кадров', JSON.stringify(r)); }
await br.close();
