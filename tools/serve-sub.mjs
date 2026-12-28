// Проверка сборки в подпапке, как на GitHub Pages: node tools/serve-sub.mjs → http://localhost:5180/roma-drive/
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
const T = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.png': 'image/png', '.gz': 'application/gzip' }, B = '/roma-drive/';
createServer(async (q, r) => { const u = decodeURIComponent(new URL(q.url, 'http://x').pathname); try { if (!u.startsWith(B)) throw 0; const p = normalize(u.slice(B.length) || 'index.html'); if (p.startsWith('..')) throw 0; const b = await readFile(join('dist', p)); r.writeHead(200, { 'content-type': T[extname(p)] || 'application/octet-stream' }); r.end(b); } catch { console.log('404', u); r.writeHead(404); r.end(); } }).listen(5180, '127.0.0.1', () => console.log('готово'));
