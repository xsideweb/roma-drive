// Геометрическое ядро: параметрические сетки, «подушки», протяжки, строчка, тесселяция.
// Чистый three.core без DOM — модель собирается в Node.
import * as THREE from 'three';
import { mergeVertices, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const V = (x, y, z) => new THREE.Vector3(x, y, z);
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const gauss = (d, w) => Math.exp(-(d * d) / (w * w));

/** Монотонная кубическая интерполяция по таблице [[x, y], ...]. */
export function curve1(pts) {
  const n = pts.length;
  const d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((pts[i + 1][1] - pts[i][1]) / (pts[i + 1][0] - pts[i][0]));
  for (let i = 0; i < n; i++) {
    if (i === 0) m.push(d[0]);
    else if (i === n - 1) m.push(d[n - 2]);
    else m.push(d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]));
  }
  return (x) => {
    if (x <= pts[0][0]) return pts[0][1];
    if (x >= pts[n - 1][0]) return pts[n - 1][1];
    let i = 0;
    while (x > pts[i + 1][0]) i++;
    const h = pts[i + 1][0] - pts[i][0], t = (x - pts[i][0]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * pts[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * pts[i + 1][1] + (t3 - t2) * h * m[i + 1];
  };
}

/** Точки сплайна Катмулла — Рома, равномерно по длине. */
export function spline(points, n, closed = false, tension = 0.5) {
  const c = new THREE.CatmullRomCurve3(points, closed, 'centripetal', tension);
  c.arcLengthDivisions = Math.max(200, n * 4);
  const p = c.getSpacedPoints(closed ? n : n - 1);
  if (closed) p.pop();
  return p;
}

function build(pos, idx, uv) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

export function flip(g) {
  const a = g.index.array;
  for (let i = 0; i < a.length; i += 3) { const t = a[i]; a[i] = a[i + 1]; a[i + 1] = t; }
  if (g.attributes.normal) { const n = g.attributes.normal.array; for (let i = 0; i < n.length; i++) n[i] = -n[i]; }
  return g;
}

function signedVolume(g) {
  const p = g.attributes.position.array, a = g.index.array;
  let v = 0;
  for (let i = 0; i < a.length; i += 3) {
    const [A, B, C] = [a[i] * 3, a[i + 1] * 3, a[i + 2] * 3];
    v += p[A] * (p[B + 1] * p[C + 2] - p[B + 2] * p[C + 1]) - p[A + 1] * (p[B] * p[C + 2] - p[B + 2] * p[C]) + p[A + 2] * (p[B] * p[C + 1] - p[B + 1] * p[C]);
  }
  return v;
}

/**
 * Параметрическая сетка fn(u, v) -> Vector3.
 * closeU — замкнута по u; caps — закрыть торцы веером; face — желаемое направление нормали.
 * split(u, v) -> имя материала: вернёт { имя: geometry } с общими нормалями.
 */
export function grid(nu, nv, fn, { closeU = false, caps = false, face = null, split = null, uv = false } = {}) {
  const pos = [], idx = [], par = [];
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const u = i / (closeU ? nu : nu - 1), v = j / (nv - 1), p = fn(u, v);
    pos.push(p.x, p.y, p.z); par.push(u, v);
  }
  const mu = closeU ? nu : nu - 1;
  const cell = [];
  for (let j = 0; j < nv - 1; j++) for (let i = 0; i < mu; i++) {
    const a = j * nu + i, b = j * nu + (i + 1) % nu, c = a + nu, d = b + nu;
    idx.push(a, b, d, a, d, c);
    cell.push((i + 0.5) / mu, (j + 0.5) / (nv - 1));
  }
  const nCells = cell.length / 2;
  if (caps) for (const j of [0, nv - 1]) {
    const c = V(0, 0, 0);
    for (let i = 0; i < nu; i++) { const k = (j * nu + i) * 3; c.x += pos[k]; c.y += pos[k + 1]; c.z += pos[k + 2]; }
    c.divideScalar(nu);
    const ci = pos.length / 3;
    pos.push(c.x, c.y, c.z); par.push(0.5, j ? 1 : 0);
    for (let i = 0; i < mu; i++) {
      const a = j * nu + i, b = j * nu + (i + 1) % nu;
      j ? idx.push(a, b, ci) : idx.push(b, a, ci);
    }
  }
  const g = build(pos, idx, uv ? par : null);
  g.computeVertexNormals();
  if (face) {
    const n = g.attributes.normal.array; let s = 0;
    for (let i = 0; i < n.length; i += 3) s += n[i] * face.x + n[i + 1] * face.y + n[i + 2] * face.z;
    if (s < 0) flip(g);
  } else if (closeU && signedVolume(g) < 0) flip(g);
  if (uv) g.userData.keepUV = true;
  if (!split) return g;
  const by = {}, ia = g.index.array;
  for (let c = 0; c < nCells; c++) {
    const k = split(cell[c * 2], cell[c * 2 + 1]);
    (by[k] ||= []).push(ia[c * 6], ia[c * 6 + 1], ia[c * 6 + 2], ia[c * 6 + 3], ia[c * 6 + 4], ia[c * 6 + 5]);
  }
  if (caps) { const k = split(0.5, 0); (by[k] ||= []).push(...ia.slice(nCells * 6)); }
  const out = {};
  for (const k in by) { const s = g.clone(); s.setIndex(by[k]); out[k] = compact(s); }
  return out;
}

/** Убирает неиспользуемые вершины. */
export function compact(g) {
  const map = new Map(), idx = g.index.array, ni = new Array(idx.length);
  for (let i = 0; i < idx.length; i++) { let m = map.get(idx[i]); if (m === undefined) { m = map.size; map.set(idx[i], m); } ni[i] = m; }
  const o = new THREE.BufferGeometry();
  for (const name of Object.keys(g.attributes)) {
    const a = g.attributes[name], s = a.itemSize, arr = new Float32Array(map.size * s);
    for (const [from, to] of map) for (let k = 0; k < s; k++) arr[to * s + k] = a.array[from * s + k];
    o.setAttribute(name, new THREE.BufferAttribute(arr, s));
  }
  o.setIndex(ni);
  o.userData = { ...g.userData };
  return o;
}

/** THREE.Shape из точек [a, b, r?] со скруглением углов. */
export function shapeOf(pts, holes = []) {
  const make = (P, T) => {
    const s = new T(), n = P.length;
    for (let i = 0; i < n; i++) {
      const p = P[i], a = P[(i + n - 1) % n], b = P[(i + 1) % n];
      const la = Math.hypot(a[0] - p[0], a[1] - p[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]);
      const r = Math.min(p[2] || 0, la * 0.49, lb * 0.49);
      const A = [p[0] + (a[0] - p[0]) / la * r, p[1] + (a[1] - p[1]) / la * r], B = [p[0] + (b[0] - p[0]) / lb * r, p[1] + (b[1] - p[1]) / lb * r];
      i ? s.lineTo(A[0], A[1]) : s.moveTo(A[0], A[1]);
      // кубическая аппроксимация, близкая к дуге
      if (r > 0) { const k = 0.55; s.bezierCurveTo(lerp(A[0], p[0], k), lerp(A[1], p[1], k), lerp(B[0], p[0], k), lerp(B[1], p[1], k), B[0], B[1]); }
    }
    s.closePath();
    return s;
  };
  const s = make(pts, THREE.Shape);
  for (const h of holes) s.holes.push(make(h, THREE.Path));
  return s;
}
export const rectPts = (w, h, r, cx = 0, cy = 0) => [[cx - w / 2, cy - h / 2, r], [cx + w / 2, cy - h / 2, r], [cx + w / 2, cy + h / 2, r], [cx - w / 2, cy + h / 2, r]];

/**
 * Призма вдоль оси axis от a до b.
 * Координаты контура: 'x' -> [z, y], 'y' -> [x, z], 'z' -> [x, y].
 */
export function prism(axis, pts, a, b, { bevel = 0.002, bs = 3, holes = [], cs = 6, crease = 0.6 } = {}) {
  const sw = axis === 'x' || axis === 'y' ? (P) => P.map((p) => [p[1], p[0], p[2]]) : (P) => P;
  const s = shapeOf(sw(pts), holes.map(sw));
  bevel = Math.min(bevel, (b - a) * 0.49);
  let g = new THREE.ExtrudeGeometry(s, { depth: b - a - 2 * bevel, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: bs, curveSegments: cs, steps: 1 });
  g.translate(0, 0, a + bevel);
  g.deleteAttribute('uv');
  const m = new THREE.Matrix4();
  if (axis === 'x') m.makeBasis(V(0, 1, 0), V(0, 0, 1), V(1, 0, 0));
  if (axis === 'y') m.makeBasis(V(0, 0, 1), V(1, 0, 0), V(0, 1, 0));
  g.applyMatrix4(m);
  g.deleteAttribute('normal');
  g = toCreasedNormals(g, crease);
  return mergeVertices(g, 1e-6);
}

/** Коробка со скруглением: три радиуса через суперэллипс не нужны — берём призму с фаской. */
export const box = (cx, cy, cz, w, h, d, r = 0.004, axis = 'y', opt = {}) => {
  const c = { x: [cx, w], y: [cy, h], z: [cz, d] }[axis];
  const P = axis === 'x' ? rectPts(d, h, r, cz, cy) : axis === 'y' ? rectPts(w, d, r, cx, cz) : rectPts(w, h, r, cx, cy);
  return prism(axis, P, c[0] - c[1] / 2, c[0] + c[1] / 2, { bevel: Math.min(r * 0.8, 0.006), ...opt });
};

/**
 * Протяжка замкнутого профиля вдоль точек. prof(t) -> [[side, out], ...], out(t, p) — вектор «наружу».
 */
export function sweep(pts, prof, outFn, { closed = false, caps = true, split = null } = {}) {
  const n = pts.length, frames = [];
  for (let i = 0; i < n; i++) {
    const a = pts[closed ? (i + n - 1) % n : Math.max(0, i - 1)], b = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    const T = b.clone().sub(a).normalize();
    const t = i / (closed ? n : n - 1);
    const O = outFn(t, pts[i]).clone(); O.addScaledVector(T, -O.dot(T)).normalize();
    frames.push([T.clone().cross(O).normalize(), O, prof(t)]);
  }
  const np = frames[0][2].length, m = closed ? n + 1 : n;
  return grid(np, m, (u, v) => {
    const i = Math.round(u * np) % np, j = Math.round(v * (m - 1)) % n, [S, O, P] = frames[j];
    return pts[j].clone().addScaledVector(S, P[i][0]).addScaledVector(O, P[i][1]);
  }, { closeU: true, caps: caps && !closed, split });
}
/** Профиль-суперэллипс для sweep. */
export const oval = (a, b, n = 16, p = 2, ox = 0, oy = 0) => Array.from({ length: n }, (_, i) => {
  const t = (i / n) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
  return [ox + a * Math.sign(c) * Math.abs(c) ** (2 / p), oy + b * Math.sign(s) * Math.abs(s) ** (2 / p)];
});
export const tube = (pts, r, n = 8, closed = false) => sweep(pts, () => oval(r, r, n), (t, p) => (Math.abs(p.y) < 1e9 ? V(0.123, 0.96, 0.21) : p), { closed });

/** Тело вращения вокруг Y: профиль [[r, y], ...]. */
export function lathe(prof, seg = 64, { crease = 0.6 } = {}) {
  let g = new THREE.LatheGeometry(prof.map((p) => new THREE.Vector2(Math.max(p[0], 0), p[1])), seg);
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  g = toCreasedNormals(g, crease);
  g = mergeVertices(g, 1e-6);
  if (signedVolume(g) < 0) flip(g);
  return g;
}

/** Расстояние до нулевой линии неявной функции (по численному градиенту). */
export function implicitDist(f, x, y) {
  const e = 1e-4, v = f(x, y), gx = (f(x + e, y) - v) / e, gy = (f(x, y + e) - v) / e;
  return v / Math.max(1e-6, Math.hypot(gx, gy));
}

/**
 * «Подушка»: тело с контуром W(h) (полуширина), лицевой стороной (−z) и спинкой (+z).
 * front(x, h) — добавочный объём лицевой стороны, disp(x, h) — рельеф швов (минус = внутрь).
 */
export function pad({ H, W, Tf, Tb, n = 3.6, nEnd = 4, nT = 2.6, front = () => 0, disp = () => 0, region = () => 'leather', back = 'leather', nf = 190, nb = 40, nh = 200, sideAt = 0.93 }) {
  const endR = (h, p) => Math.pow(Math.max(0, 1 - Math.abs(2 * h / H - 1) ** p), 1 / p);
  const width = (h) => W(h) * Math.max(0.02, endR(h, nEnd * 2));
  const F = (x, h) => {
    const s = clamp(Math.abs(x) / width(h));
    const e = endR(h, nT * 2), r = Math.pow(Math.max(0, 1 - s ** n), 1 / n);
    return -(Tf * e * r + front(x, h) * r * Math.min(1, e * 1.2) + disp(x, h) * Math.min(1, r * 2) * e);
  };
  const B = (x, h) => Tb * endR(h, nT * 2) * Math.pow(Math.max(0, 1 - clamp(Math.abs(x) / width(h)) ** n), 1 / n);
  const N = nf + nb;
  const hh = (v) => H * lerp(v, 0.5 - 0.5 * Math.cos(Math.PI * v), 0.65); // гуще к торцам
  const par = (u, v) => {
    const i = u * N, isF = i < nf, t = isF ? -1 + (2 * i) / nf : 1 - (2 * (i - nf)) / nb, h = hh(v);
    return [Math.sin((t * Math.PI) / 2) * width(h), h, isF, Math.abs(t)];
  };
  const geos = grid(N, nh, (u, v) => { const [x, h, f] = par(u, v); return V(x, h, f ? F(x, h) : B(x, h)); }, {
    closeU: true, caps: true,
    split: (u, v) => { const [x, h, f] = par(u, v); return f && Math.abs(x) < width(h) * sideAt ? region(x, h) : f ? 'leather' : back; },
  });
  const at = (x, h) => V(x, h, F(x, h));
  const nrm = (x, h) => { const e = 1.5e-3; return at(x, h + e).sub(at(x, h - e)).cross(at(x + e, h).sub(at(x - e, h))).normalize(); };
  return { geos, at, nrm, width };
}

/** Строчка: отдельные стежки вдоль точек. */
export function stitches(pts, nrm, { len = 0.0042, gap = 0.0018, r = 0.00042, lift = 0.00015 } = {}) {
  const pos = [], nor = [], idx = [];
  let acc = 0;
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push((acc += pts[i].distanceTo(pts[i - 1])));
  const at = (d) => {
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; cum[m] <= d ? (lo = m) : (hi = m); }
    const t = (d - cum[lo]) / Math.max(1e-9, cum[hi] - cum[lo]);
    return [pts[lo].clone().lerp(pts[hi], t), nrm[lo].clone().lerp(nrm[hi], t).normalize()];
  };
  const K = 6, R = 3;
  for (let d = 0; d + len < acc; d += len + gap) {
    const [a, n1] = at(d), [b] = at(d + len);
    const T = b.clone().sub(a).normalize(), S = T.clone().cross(n1).normalize(), base = pos.length / 3;
    for (let j = 0; j <= R; j++) {
      const t = j / R, w = Math.sin(Math.PI * clamp(t, 0.06, 0.94)) ** 0.45, c = a.clone().lerp(b, t).addScaledVector(n1, lift - r * 0.8 * (1 - w));
      for (let k = 0; k < K; k++) {
        const q = (k / K) * Math.PI * 2, nn = S.clone().multiplyScalar(Math.cos(q)).addScaledVector(n1, Math.sin(q));
        const p = c.clone().addScaledVector(nn, r * w);
        pos.push(p.x, p.y, p.z); nor.push(nn.x, nn.y, nn.z);
      }
    }
    for (let j = 0; j < R; j++) for (let k = 0; k < K; k++) {
      const A = base + j * K + k, B = base + j * K + (k + 1) % K;
      idx.push(A, B, B + K, A, B + K, A + K);
    }
  }
  if (!pos.length) return null;
  const g = build(pos, idx);
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  if (signedVolume(g) < 0) { const a = g.index.array; for (let i = 0; i < a.length; i += 3) { const t = a[i]; a[i] = a[i + 1]; a[i + 1] = t; } }
  g.userData.stride = K * (R + 1);
  return g;
}

/** UV в метрах по доминирующей оси треугольника. */
export function boxUV(g) {
  const s = g.toNonIndexed(), p = s.attributes.position.array, uv = new Float32Array((p.length / 3) * 2);
  const a = V(), b = V(), c = V();
  for (let i = 0; i < p.length; i += 9) {
    a.fromArray(p, i); b.fromArray(p, i + 3); c.fromArray(p, i + 6);
    b.sub(a); c.sub(a); b.cross(c);
    const x = Math.abs(b.x), y = Math.abs(b.y), z = Math.abs(b.z);
    const [U, W] = y >= x * 0.98 && y >= z * 0.98 ? [0, 2] : x >= z ? [2, 1] : [0, 1];
    for (let k = 0; k < 3; k++) { uv[(i / 3 + k) * 2] = p[i + k * 3 + U]; uv[(i / 3 + k) * 2 + 1] = p[i + k * 3 + W]; }
  }
  s.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const o = mergeVertices(s, 1e-6);
  o.userData = { ...g.userData };
  return o;
}

/** Делит рёбра длиннее max — нужно, чтобы запечённый свет ложился плавно. */
export function tessellate(g, max) {
  let P = Array.from(g.attributes.position.array), N = Array.from(g.attributes.normal.array), U = Array.from(g.attributes.uv.array), I = Array.from(g.index.array);
  for (let pass = 0; pass < 9; pass++) {
    const mid = new Map(), out = [];
    let changed = false;
    const L = (a, b) => Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]);
    const M = (a, b) => {
      if (L(a, b) <= max) return -1;
      const k = a < b ? a * 16777216 + b : b * 16777216 + a;
      let m = mid.get(k);
      if (m === undefined) {
        m = P.length / 3; mid.set(k, m);
        const n = [0, 1, 2].map((i) => N[a * 3 + i] + N[b * 3 + i]), l = Math.hypot(...n) || 1;
        for (let i = 0; i < 3; i++) { P.push((P[a * 3 + i] + P[b * 3 + i]) / 2); N.push(n[i] / l); }
        U.push((U[a * 2] + U[b * 2]) / 2, (U[a * 2 + 1] + U[b * 2 + 1]) / 2);
      }
      return m;
    };
    for (let i = 0; i < I.length; i += 3) {
      const [a, b, c] = [I[i], I[i + 1], I[i + 2]], x = M(a, b), y = M(b, c), z = M(c, a);
      const n = (x >= 0) + (y >= 0) + (z >= 0);
      if (!n) { out.push(a, b, c); continue; }
      changed = true;
      if (n === 3) out.push(a, x, z, x, b, y, z, y, c, x, y, z);
      else if (n === 1) x >= 0 ? out.push(a, x, c, x, b, c) : y >= 0 ? out.push(a, b, y, a, y, c) : out.push(a, b, z, z, b, c);
      else if (x < 0) out.push(a, b, y, a, y, z, z, y, c);
      else if (y < 0) out.push(a, x, z, x, b, c, x, c, z);
      else out.push(x, b, y, a, x, y, a, y, c);
    }
    I = out;
    if (!changed) break;
  }
  const o = build(P, I, U);
  o.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  o.userData = { ...g.userData };
  return o;
}

/** Сборщик деталей по материалам. */
export class Builder {
  constructor() { this.parts = []; this.m = new THREE.Matrix4(); }
  add(mat, g, { m = null, edge = 0.05 } = {}) {
    if (!g) return this;
    if (!g.isBufferGeometry) { for (const k in g) this.add(k, g[k], { m, edge }); return this; }
    g = g.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    if (m) g.applyMatrix4(m);
    this.parts.push({ mat, g, edge });
    return this;
  }
  /** Деталь + её зеркальная копия относительно x = 0. */
  both(mat, g, o = {}) {
    if (!g) return this;
    if (!g.isBufferGeometry) { for (const k in g) this.both(k, g[k], o); return this; }
    this.add(mat, g, o);
    let c = g.clone(); if (o.m) c.applyMatrix4(o.m);
    c.scale(-1, 1, 1);
    const a = c.index.array; for (let i = 0; i < a.length; i += 3) { const t = a[i]; a[i] = a[i + 1]; a[i + 1] = t; }
    return this.add(mat, c, { edge: o.edge });
  }
  finish() {
    const by = {};
    for (const { mat, g, edge } of this.parts) {
      let q = g.userData.keepUV ? g : boxUV(g);
      if (!g.userData.stride) q = tessellate(q, edge);
      else { q = g; const n = g.attributes.position.count; q.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2)); }
      (by[mat] ||= []).push(q);
    }
    const out = [];
    for (const mat in by) {
      let nv = 0, ni = 0;
      for (const q of by[mat]) { nv += q.attributes.position.count; ni += q.index.count; }
      const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), idx = new Uint32Array(ni);
      let v = 0, i = 0;
      const stride = by[mat].every((q) => q.userData.stride) ? by[mat][0].userData.stride : 0;
      for (const q of by[mat]) {
        pos.set(q.attributes.position.array, v * 3); nor.set(q.attributes.normal.array, v * 3); uv.set(q.attributes.uv.array, v * 2);
        const a = q.index.array; for (let k = 0; k < a.length; k++) idx[i + k] = a[k] + v;
        v += q.attributes.position.count; i += a.length;
      }
      out.push({ mat, pos, nor, uv, idx, stride });
    }
    return out;
  }
}
