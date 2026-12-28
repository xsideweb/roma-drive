// Снимает импосторы деревьев (цвет + прозрачность и нормали) с моделей из .cache/trees.
//   python tools/fetch_world.py && node tools/bake-trees.mjs   (нужен запущенный npm run dev)
import puppeteer from 'puppeteer-core';
import { writeFileSync, mkdirSync } from 'node:fs';
mkdirSync('.cache/imp', { recursive: true });
const br = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', protocolTimeout: 900000, args: ['--ignore-gpu-blocklist', '--force_high_performance_gpu', '--use-angle=d3d11'] });
const p = await br.newPage(); p.on('console', (m) => console.log(m.text().slice(0, 400))); p.on('pageerror', (e) => console.log('ERR', e.message));
await p.goto('http://localhost:5178/tools/bake-trees.html'); await p.waitForFunction('window.bake', { timeout: 60000 });
const only = process.argv.slice(2);
for (const m of ['shrub_02', 'fir_sapling_medium', 'tree_small_02', 'fir_tree_01'].filter((x) => !only.length || only.includes(x))) {
  const r = await p.evaluate((m) => window.bake(m), m);
  for (const { name, c, n, w, h } of r) { console.log(name, w.toFixed(2), 'x', h.toFixed(2), 'м'); for (const [k, d] of [['c', c], ['n', n]]) writeFileSync(`.cache/imp/${name}_${k}.png`, Buffer.from(d.split(',')[1], 'base64')); writeFileSync(`.cache/imp/${name}.json`, JSON.stringify({ w, h })); }
}
await br.close();
