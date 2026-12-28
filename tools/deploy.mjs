// Публикация собранной игры в ветку gh-pages: npm run deploy
// Исходники и текущая ветка не трогаются: коммит собирается из папки dist во временном индексе.
import { execFileSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
if (!existsSync('dist/index.html')) throw new Error('Нет dist/index.html, сначала npm run build');
const env = { ...process.env, GIT_INDEX_FILE: resolve('.git/pages-index') }, git = (...a) => execFileSync('git', a, { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 1e8 }).trim();
rmSync(env.GIT_INDEX_FILE, { force: true }); git('--work-tree=dist', 'add', '-A', '-f', '.'); const tree = git('write-tree'); rmSync(env.GIT_INDEX_FILE, { force: true });
let parent = []; try { git('fetch', '-q', 'origin', 'gh-pages'); parent = ['-p', git('rev-parse', 'FETCH_HEAD')]; } catch { console.log('ветки gh-pages ещё нет, создаю'); }
const sha = git('commit-tree', tree, ...parent, '-m', 'Публикация игры'); if (process.argv.includes('--dry')) console.log('собран коммит', sha); else { git('push', 'origin', `${sha}:refs/heads/gh-pages`); console.log('опубликовано', sha.slice(0, 7)); }
