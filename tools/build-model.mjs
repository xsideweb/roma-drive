// Собирает салон и запекает глобальное освещение в вершины -> public/assets/cabin.bin.gz
//   node tools/build-model.mjs [--rays=192] [--fast]
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { MeshBVH, SAH } from 'three-mesh-bvh';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { ALBEDO, CLEAR, ROOF_T, CHANNELS } from '../model/matinfo.js';

const FILE = fileURLToPath(import.meta.url), ROOT = path.join(path.dirname(FILE), '..'), OUT = path.join(ROOT, 'public', 'assets');
const NC = CHANNELS.reduce((s, c) => s + c[1], 0); // 11
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? +a.split('=')[1] : d; };
const shared = (T, n) => new T(new SharedArrayBuffer(n * T.BYTES_PER_ELEMENT));

if (isMainThread) await main(); else work();

async function main() {
  const t0 = Date.now(), log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', ...a);
  const fast = process.argv.includes('--fast'), rays = arg('rays', fast ? 32 : 192);
  const { buildCabin } = await import('../model/cabin.js');
  const meshes = buildCabin();
  let nv = 0, nt = 0, bad = 0;
  for (const m of meshes) { nv += m.pos.length / 3; nt += m.idx.length / 3; for (const x of m.pos) if (!Number.isFinite(x)) bad++; for (const x of m.nor) if (!Number.isFinite(x)) bad++; }
  log(`геометрия: ${meshes.length} материалов, ${nv} вершин, ${nt} треугольников, NaN: ${bad}`);
  for (const m of [...meshes].sort((a, b) => b.idx.length - a.idx.length).slice(0, 9)) console.log('   ', m.mat, m.idx.length / 3);
  if (bad) for (const m of meshes) { let k = 0; for (const x of m.pos) if (!Number.isFinite(x)) k++; for (const x of m.nor) if (!Number.isFinite(x)) k++; if (k) console.log('    NaN в', m.mat, k); }

  // --- общий меш для трассировки
  const P = shared(Float32Array, nv * 3), N = shared(Float32Array, nv * 3), MI = shared(Uint8Array, nv), occ = [];
  const jobs = []; // вершины, для которых собираем свет
  const rep = shared(Int32Array, nv).fill(-1);
  let o = 0; const names = meshes.map((m) => m.mat), led = [];
  meshes.forEach((m, k) => {
    const n = m.pos.length / 3; m.base = o;
    P.set(m.pos, o * 3); N.set(m.nor, o * 3); MI.fill(k, o, o + n);
    if (!CLEAR.has(m.mat)) {
      if (!m.stride) for (let i = 0; i < m.idx.length; i++) occ.push(m.idx[i] + o);
      if (m.mat === 'led') for (let i = 0; i < n; i += Math.max(1, Math.floor(n / 72))) led.push(P[(o + i) * 3], P[(o + i) * 3 + 1], P[(o + i) * 3 + 2]);
      if (m.mat !== 'shell') for (let i = 0; i < n; i++) { if (m.stride) rep[o + i] = o + i - (i % m.stride) + 13; else rep[o + i] = o + i; if (rep[o + i] === o + i) jobs.push(o + i); }
    }
    o += n;
  });
  const I = shared(Uint32Array, occ.length); I.set(occ);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setIndex(new THREE.BufferAttribute(I, 1));
  const bvh = new MeshBVH(g, { strategy: SAH, useSharedArrayBuffer: true, maxLeafTris: 5 });
  const ser = MeshBVH.serialize(bvh, { cloneBuffers: false });
  log(`BVH готов, точек сбора: ${jobs.length}, лучей на точку: ${rays}, источников подсветки: ${led.length / 3}`);

  // --- окружения: уменьшаем до 128x64 (для диффузного света этого достаточно)
  const meta = JSON.parse(readFileSync(path.join(OUT, 'envs.json'), 'utf8')), envs = {};
  for (const k of ['day', 'sunset', 'night']) {
    const b = readFileSync(path.join(OUT, `env_${k}.hdr`));
    const h = new HDRLoader().setDataType(THREE.FloatType).parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
    const W = 128, H = 64, e = shared(Float32Array, W * H * 3), s = h.width / W;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) {
      let v = 0; for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) v += h.data[((y * s + j) * h.width + x * s + i) * 4 + c];
      e[(y * W + x) * 3 + c] = v / (s * s);
    }
    envs[k] = { data: blurEnv(e, W, H, 0.075), sun: meta[k].sun || null }; // размытие под телесный угол луча: без полос от точечных огней
  }

  const J = shared(Uint32Array, jobs.length); J.set(jobs);
  const E = [shared(Float32Array, nv * NC), shared(Float32Array, nv * NC)], D = shared(Float32Array, nv * NC), bad8 = shared(Uint8Array, nv), counter = shared(Int32Array, 1);
  const nW = Math.max(1, os.cpus().length - 1);
  const common = { P, N, MI, rep, names, J, E, D, bad8, counter, envs, led: new Float32Array(led), ser: { roots: ser.roots, index: I } };
  const workers = Array.from({ length: nW }, () => new Worker(FILE, { workerData: common }));
  const run = (task) => { counter[0] = 0; return Promise.all(workers.map((w) => new Promise((ok, no) => { w.once('message', ok); w.once('error', no); w.postMessage(task); }))); };
  await run({ kind: 'direct' }); log('прямой свет');
  await run({ kind: 'gather', rays: Math.ceil(rays / 3), from: -1, to: 0 }); log('отскок 1');
  await run({ kind: 'gather', rays, from: 0, to: 1 }); log('отскок 2');
  workers.forEach((w) => w.terminate());

  // --- вершины внутри других деталей: берём свет у соседей
  const R = E[1]; let inv = 0;
  for (let i = 0; i < nv; i++) if (bad8[i]) inv++;
  const edges = [];
  for (const m of meshes) for (let i = 0; i < m.idx.length; i += 3) for (let k = 0; k < 3; k++) { const a = m.idx[i + k] + m.base, b = m.idx[i + ((k + 1) % 3)] + m.base; if (bad8[a] || bad8[b]) edges.push(a, b); }
  for (let it = 0; it < 6; it++) {
    const acc = new Map();
    for (let i = 0; i < edges.length; i += 2) for (const [a, b] of [[edges[i], edges[i + 1]], [edges[i + 1], edges[i]]]) if (bad8[a] && !bad8[b]) { let s = acc.get(a); if (!s) acc.set(a, (s = new Float32Array(NC + 1))); for (let c = 0; c < NC; c++) s[c] += R[b * NC + c]; s[NC]++; }
    if (!acc.size) break;
    for (const [a, s] of acc) { for (let c = 0; c < NC; c++) R[a * NC + c] = s[c] / s[NC]; bad8[a] = 0; }
  }
  log(`скрытых вершин: ${inv}`);

  // --- запись
  const head = { channels: CHANNELS, meshes: [] }, chunks = []; let off = 0;
  const push = (ta) => { const b = Buffer.from(ta.buffer, ta.byteOffset, ta.byteLength), pad = (4 - (b.length % 4)) % 4, at = off; chunks.push(b, Buffer.alloc(pad)); off += b.length + pad; return [at, ta.length]; };
  const half = THREE.DataUtils.toHalfFloat;
  for (const m of meshes) {
    const n = m.pos.length / 3, nq = new Int16Array(n * 3), bk = new Uint16Array(n * NC);
    for (let i = 0; i < n * 3; i++) nq[i] = Math.round(Math.max(-1, Math.min(1, m.nor[i])) * 32767);
    for (let i = 0; i < n; i++) { const r = rep[m.base + i]; if (r >= 0) for (let c = 0; c < NC; c++) bk[i * NC + c] = half(Math.min(60000, R[r * NC + c])); }
    head.meshes.push({ mat: m.mat, pos: push(m.pos), nor: push(nq), uv: push(m.uv), idx: push(m.idx), bake: push(bk) });
  }
  const hj = Buffer.from(JSON.stringify(head)), hp = Buffer.concat([hj, Buffer.alloc((4 - (hj.length % 4)) % 4, 32)]), len = Buffer.alloc(4); len.writeUInt32LE(hp.length);
  const gz = gzipSync(Buffer.concat([len, hp, ...chunks]), { level: 6 });
  writeFileSync(path.join(OUT, 'cabin.bin.gz'), gz);
  log(`cabin.bin.gz ${(gz.length / 1e6).toFixed(1)} МБ`);
}

/** Сферическое гауссово размытие equirect-карты (sigma в радианах). */
function blurEnv(e, W, H, sig) {
  const out = shared(Float32Array, W * H * 3), D = [], R = Math.ceil((3 * sig) / (Math.PI / H));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const t = ((y + 0.5) / H) * Math.PI, p = ((x + 0.5) / W) * 2 * Math.PI; D.push([Math.sin(t) * Math.cos(p), Math.cos(t), Math.sin(t) * Math.sin(p), Math.sin(t)]); }
  for (let y = 0; y < H; y++) {
    const rx = Math.min(W / 2, Math.ceil(R / Math.max(0.05, D[y * W][3])));
    for (let x = 0; x < W; x++) {
      const c = D[y * W + x]; let w = 0, r = 0, g = 0, b = 0;
      for (let j = Math.max(0, y - R); j <= Math.min(H - 1, y + R); j++) for (let i = -rx; i < rx; i++) {
        const q = j * W + ((x + i + W) % W), d = D[q], k = Math.exp((c[0] * d[0] + c[1] * d[1] + c[2] * d[2] - 1) / (sig * sig)) * d[3];
        w += k; r += e[q * 3] * k; g += e[q * 3 + 1] * k; b += e[q * 3 + 2] * k;
      }
      const q = (y * W + x) * 3; out[q] = r / w; out[q + 1] = g / w; out[q + 2] = b / w;
    }
  }
  return out;
}

function work() {
  const { P, N, MI, rep, names, J, E, D, bad8, counter, envs, led, ser } = workerData;
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setIndex(new THREE.BufferAttribute(ser.index, 1));
  const bvh = MeshBVH.deserialize({ ...ser, version: 1 }, g, { setIndex: false });
  const alb = names.map((n) => ALBEDO[n] || [0.03, 0.03, 0.03]), SCREEN = names.indexOf('screen'), LED = names.indexOf('led');
  const ray = new THREE.Ray(), o = ray.origin, d = ray.direction, EK = ['day', 'sunset', 'night'].map((k) => envs[k].data);
  const suns = ['day', 'sunset'].map((k) => envs[k].sun);
  const roof = (r) => { // луч проходит через панорамную крышу?
    if (d.y <= 0.02) return false;
    const t = (1.215 - o.y) / d.y; if (t < 0) return false;
    const x = o.x + d.x * t, z = o.z + d.z * t;
    return Math.abs(x) < 0.47 && z > -0.1 && z < 1.25;
  };
  const env = (out, w) => {
    const u = (Math.atan2(d.z, d.x) / (2 * Math.PI) + 0.5) * 128 - 0.5, v = (Math.acos(Math.max(-1, Math.min(1, d.y))) / Math.PI) * 64 - 0.5;
    const x0 = Math.floor(u), y0 = Math.max(0, Math.min(63, Math.floor(v))), fx = u - x0, fy = Math.max(0, v - y0), y1 = Math.min(63, y0 + 1), a = (x0 + 128) % 128, b = (x0 + 129) % 128, T = roof() ? ROOF_T : null;
    for (let e = 0; e < 3; e++) for (let c = 0; c < 3; c++) {
      const D3 = EK[e], q = (D3[(y0 * 128 + a) * 3 + c] * (1 - fx) + D3[(y0 * 128 + b) * 3 + c] * fx) * (1 - fy) + (D3[(y1 * 128 + a) * 3 + c] * (1 - fx) + D3[(y1 * 128 + b) * 3 + c] * fx) * fy;
      out[e * 3 + c] += q * w * (T ? T[c] : 1);
    }
  };
  const acc = new Float64Array(NC), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), h = new THREE.Vector3(), bc = new THREE.Vector3();
  const nor = new THREE.Vector3(), t1 = new THREE.Vector3(), t2 = new THREE.Vector3(), org = new THREE.Vector3();
  const setup = (v) => {
    nor.fromArray(N, v * 3);
    if (MI[v] !== undefined && /^thread/.test(names[MI[v]])) nor.add(t1.fromArray(N, v * 3 + 3)); // стежок: «верх» между двумя рёбрами
    if (nor.lengthSq() < 1e-8) nor.set(0, 1, 0);
    nor.normalize();
    org.fromArray(P, v * 3).addScaledVector(nor, 0.0007);
    const s = nor.z >= 0 ? 1 : -1, k = -1 / (s + nor.z), m = nor.x * nor.y * k; // Duff et al. — непрерывный базис
    t1.set(1 + s * nor.x * nor.x * k, s * m, -s * nor.x); t2.set(m, s + nor.y * nor.y * k, -nor.y);
  };
  const each = (f) => { for (;;) { const i0 = Atomics.add(counter, 0, 256); if (i0 >= J.length) break; for (let i = i0; i < Math.min(J.length, i0 + 256); i++) f(J[i]); } };

  parentPort.on('message', (task) => {
    if (task.kind === 'direct') each((v) => {
      setup(v);
      suns.forEach((s, e) => {
        const cs = nor.x * s.dir[0] + nor.y * s.dir[1] + nor.z * s.dir[2]; if (cs <= 0) return;
        o.copy(org); d.set(...s.dir); if (bvh.raycastFirst(ray, THREE.DoubleSide)) return;
        const T = roof() ? ROOF_T : [1, 1, 1];
        for (let k = 0; k < 3; k++) D[v * NC + e * 3 + k] = s.irradiance[k] * cs * T[k];
      });
      if (MI[v] === LED) return;
      let q = 0; const n = led.length / 3;
      for (let i = 0; i < n; i++) {
        d.set(led[i * 3], led[i * 3 + 1], led[i * 3 + 2]).sub(org); const l = d.length(); if (l > 1.1 || l < 1e-4) continue;
        d.divideScalar(l); const cs = d.dot(nor); if (cs <= 0) continue;
        o.copy(org); const hit = bvh.raycastFirst(ray, THREE.DoubleSide, 0, l - 0.006); if (hit) continue;
        q += cs / (l * l + 0.0025);
      }
      D[v * NC + 9] = q / n;
    });
    if (task.kind === 'gather') {
      const { rays, from, to } = task, prev = from >= 0 ? E[from] : null, dst = E[to], dirs = [];
      for (let i = 0; i < rays; i++) { const r = Math.sqrt((i + 0.5) / rays), p = i * 2.399963229728653; dirs.push(r * Math.cos(p), r * Math.sin(p), Math.sqrt(1 - r * r)); }
      each((v) => {
        setup(v); acc.fill(0); let back = 0;
        for (let i = 0; i < rays; i++) {
          o.copy(org); d.set(0, 0, 0).addScaledVector(t1, dirs[i * 3]).addScaledVector(t2, dirs[i * 3 + 1]).addScaledVector(nor, dirs[i * 3 + 2]);
          const hit = bvh.raycastFirst(ray, THREE.DoubleSide);
          if (!hit) { env(acc, 1); continue; }
          const f = hit.face, m = MI[f.a];
          if (d.dot(f.normal) > 0) { back++; continue; }
          if (m === SCREEN) { acc[10] += 1; continue; }
          a.fromArray(P, f.a * 3); b.fromArray(P, f.b * 3); c.fromArray(P, f.c * 3); h.copy(o).addScaledVector(d, hit.distance);
          if (!THREE.Triangle.getBarycoord(h, a, b, c, bc)) continue;
          const A = alb[m];
          for (let k = 0; k < NC; k++) {
            let q = D[f.a * NC + k] * bc.x + D[f.b * NC + k] * bc.y + D[f.c * NC + k] * bc.z;
            if (prev) q += prev[f.a * NC + k] * bc.x + prev[f.b * NC + k] * bc.y + prev[f.c * NC + k] * bc.z;
            acc[k] += (q * (k < 9 ? A[k % 3] : A[0])) / Math.PI;
          }
        }
        bad8[v] = back > rays * 0.35 ? 1 : 0;
        const w = Math.PI / Math.max(1, rays - back); // E = pi * среднее при косинусном распределении
        for (let k = 0; k < NC; k++) dst[v * NC + k] = acc[k] * w;
        if (to === 1) dst[v * NC + 9] += D[v * NC + 9]; // прямую подсветку храним вместе с непрямой
      });
    }
    parentPort.postMessage('ok');
  });
}
