// Поток машин: попутные держат дистанцию и перестраиваются, встречные идут за отбойником.
import * as THREE from 'three';
import { Builder, solidFS, solidVS } from './world.js';
import { laneD } from './road.js';
import { LIGHT, NC, U, shader } from './glsl.js';

const lerp = THREE.MathUtils.lerp, clamp = THREE.MathUtils.clamp, R = Math.random, V3 = THREE.Vector3;
const PAINT = (k = 1) => [-k, 0, 0], GLASS = [0.012, 0.014, 0.016], BLK = [0.014, 0.014, 0.015], CHR = [0.1, 0.102, 0.108];
const MP = [0.24, 1, 0], MG = [0.08, 1, 0], MB = [0.6, 0.3, 0], TAIL = [1, 0.03, 0.02], HEAD = [1, 0.95, 0.86], TURN = [1, 0.42, 0.03], ID = (x, y, z) => [x, y, z];

function gridPatch(b, rows, col, m) {
  const w = rows[0].length, h = rows.length, k = b.p.length / 3, a = new V3(), c = new V3();
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const p = rows[j][i], A = rows[j][Math.min(w - 1, i + 1)], B = rows[j][Math.max(0, i - 1)], C = rows[Math.min(h - 1, j + 1)][i], D = rows[Math.max(0, j - 1)][i];
    a.set(A[0] - B[0], A[1] - B[1], A[2] - B[2]); c.set(C[0] - D[0], C[1] - D[1], C[2] - D[2]); a.cross(c).normalize(); b.p.push(...p); b.n.push(a.x, a.y, a.z); b.c.push(...col); b.m.push(...m);
    if (i && j) { const q = k + (j - 1) * w + i - 1, r = k + j * w + i - 1; b.i.push(q, q + 1, r + 1, q, r + 1, r); }
  }
}

/** Легковой кузов из сечений: [z, полуширина, низ, пояс, крыша, полуширина крыши]. */
function carGeo({ st, len, wheels, r, tailY, tailW, bar, headY, suv }) {
  const b = new Builder(), sec = [];
  // сечения уплотняются, чтобы линия крыши была гладкой
  for (let i = 0; i + 1 < st.length; i++) for (let k = 0; k < 5; k++) { const t = k / 5, e = t * t * (3 - 2 * t); sec.push(st[i].map((v, q) => lerp(v, st[i + 1][q], q ? lerp(t, e, 0.5) : t))); } sec.push(st[st.length - 1]);
  for (const s of [-1, 1]) {
    const row = (f) => sec.map(([z, w, y0, yb, yr, wr]) => f(w, y0, yb, yr, wr).map(([x, y]) => [s * x, y, z]));
    gridPatch(b, row((w, y0) => [[0, y0], [w * 0.9, y0], [w * 0.985, y0 + 0.12]]), BLK, MB);
    gridPatch(b, row((w, y0, yb) => [[w * 0.985, y0 + 0.12], [w, lerp(y0, yb, 0.45)], [w * 0.99, lerp(y0, yb, 0.78)], [w * 0.95, yb]]), PAINT(), MP);
    gridPatch(b, row((w, y0, yb, yr, wr) => [[w * 0.95, yb], [lerp(w * 0.95, wr, 0.55), lerp(yb, yr, 0.6)], [wr, lerp(yb, yr, 0.96)]]), GLASS, MG);
    gridPatch(b, row((w, y0, yb, yr, wr) => [[wr, lerp(yb, yr, 0.96)], [wr * 0.86, yr], [0, yr + 0.015]]), PAINT(), MP);
  }
  // торцы
  for (const [q, s] of [[sec[0], -1], [sec[sec.length - 1], 1]]) { const [z, w, y0, yb, yr] = q; b.box(ID, -w * 0.94, w * 0.94, y0 + 0.02, Math.min(yb, yr), z - 0.03, z + 0.03, PAINT(), MP); b.box(ID, -w * 0.9, w * 0.9, y0, y0 + 0.24, z + s * 0.02 - 0.05, z + s * 0.02 + 0.05, BLK, MB); }
  for (const z of wheels) for (const s of [-1, 1]) { b.tube([[s * 0.68, r, z], [s * 0.93, r, z]], r, BLK, MB, 20); b.tube([[s * 0.9, r, z], [s * 0.945, r, z]], r * 0.66, CHR, [0.35, 0.8, 0], 12); }
  const zf = sec[0][0], zr = sec[sec.length - 1][0], W = tailW;
  for (const s of [-1, 1]) {
    b.box(ID, Math.min(s * W, s * (W - 0.34)), Math.max(s * W, s * (W - 0.34)), tailY - 0.045, tailY + 0.045, zr - 0.05, zr + 0.055, TAIL, [0.3, 0, 1]);
    b.box(ID, Math.min(s * W, s * (W - 0.12)), Math.max(s * W, s * (W - 0.12)), tailY - 0.1, tailY - 0.055, zr - 0.05, zr + 0.055, TURN, [0.3, 0, 3]);
    b.box(ID, Math.min(s * (W + 0.02), s * (W - 0.3)), Math.max(s * (W + 0.02), s * (W - 0.3)), headY - 0.05, headY + 0.035, zf - 0.055, zf + 0.05, HEAD, [0.3, 0, 2]);
  }
  if (bar) b.box(ID, -W, W, tailY - 0.012, tailY + 0.014, zr - 0.05, zr + 0.058, TAIL, [0.3, 0, 1]);
  b.box(ID, -0.26, 0.26, 0.5, 0.61, zr + 0.03, zr + 0.06, [0.6, 0.6, 0.58], [0.5, 0, 0.2]);
  for (const s of [-1, 1]) b.box(ID, s > 0 ? 0.9 : -1.1, s > 0 ? 1.1 : -0.9, suv ? 1.12 : 0.98, suv ? 1.26 : 1.11, -0.75, -0.62, PAINT(), MP);
  return { g: b.geometry(), len, w: 1.86, tail: [W - 0.17, tailY, zr + 0.06], head: [W - 0.14, headY, zf - 0.06] };
}

function truckGeo() {
  const b = new Builder(), W = 1.25, box = (...a) => b.box(ID, ...a);
  box(-W, W, 1.15, 4.0, -5.2, 8.25, [0.3, 0.31, 0.33], [0.55, 0.5, 0]); box(-W, W, 0.95, 1.15, -5, 8.2, BLK, MB); box(-W + 0.02, W - 0.02, 1.2, 3.95, 8.24, 8.29, [0.24, 0.25, 0.27], [0.5, 0.5, 0]); box(-0.02, 0.02, 1.2, 3.95, 8.28, 8.31, BLK, MB);
  box(-1.24, 1.24, 0.95, 3.6, -8.1, -5.7, PAINT(), MP); box(-1.18, 1.18, 2.0, 3.0, -8.16, -8.05, GLASS, MG); box(-1.24, 1.24, 0.4, 1.1, -8.18, -6.9, BLK, MB); box(-0.5, 0.5, 0.6, 1.2, -6, 7, BLK, MB);
  for (const z of [-7.3, -4.3, 4.6, 5.9, 7.2]) for (const s of [-1, 1]) b.tube([[s * 0.86, 0.5, z], [s * 1.24, 0.5, z]], 0.5, BLK, MB, 20);
  for (const s of [-1, 1]) {
    box(Math.min(s * 1.2, s * 0.8), Math.max(s * 1.2, s * 0.8), 0.82, 0.94, 8.24, 8.33, TAIL, [0.3, 0, 1]); box(Math.min(s * 1.2, s * 1.05), Math.max(s * 1.2, s * 1.05), 0.7, 0.8, 8.24, 8.33, TURN, [0.3, 0, 3]);
    box(Math.min(s * 1.2, s * 1.1), Math.max(s * 1.2, s * 1.1), 3.86, 3.94, 8.25, 8.31, TAIL, [0.3, 0, 1]); box(Math.min(s * 1.15, s * 0.75), Math.max(s * 1.15, s * 0.75), 0.72, 0.9, -8.24, -8.15, HEAD, [0.3, 0, 2]);
    for (let z = -4; z < 8; z += 2.4) box(s > 0 ? W : -W - 0.02, s > 0 ? W + 0.02 : -W, 1.0, 1.06, z, z + 0.12, [1, 0.4, 0.05], [0.4, 0, 0.35]);
  }
  for (let i = 0; i < 9; i++) box(-1.2 + i * 0.27, -1.2 + i * 0.27 + 0.2, 0.52, 0.62, 8.26, 8.3, i % 2 ? [0.8, 0.8, 0.8] : [0.8, 0.05, 0.03], [0.5, 0, 0.3]);
  return { g: b.geometry(), len: 16.6, w: 2.5, tail: [1, 0.88, 8.35], head: [0.95, 0.81, -8.26], truck: true };
}

const TYPES = () => [
  carGeo({ len: 4.8, wheels: [-1.42, 1.42], r: 0.33, tailY: 0.86, tailW: 0.84, bar: true, headY: 0.68, st: [[-2.38, 0.78, 0.24, 0.62, 0.64, 0.6], [-2.1, 0.88, 0.2, 0.76, 0.79, 0.7], [-1.0, 0.92, 0.2, 0.9, 0.95, 0.72], [-0.25, 0.92, 0.2, 0.93, 1.38, 0.6], [0.55, 0.92, 0.2, 0.95, 1.44, 0.6], [1.45, 0.92, 0.2, 0.97, 1.24, 0.62], [2.05, 0.9, 0.22, 0.98, 1.03, 0.68], [2.38, 0.84, 0.3, 0.94, 0.97, 0.68]] }),
  carGeo({ suv: true, len: 4.7, wheels: [-1.38, 1.38], r: 0.36, tailY: 1.0, tailW: 0.86, bar: false, headY: 0.82, st: [[-2.32, 0.8, 0.32, 0.86, 0.88, 0.66], [-2.05, 0.9, 0.28, 0.98, 1.01, 0.74], [-1.05, 0.94, 0.28, 1.08, 1.13, 0.76], [-0.4, 0.94, 0.28, 1.1, 1.62, 0.66], [0.5, 0.94, 0.28, 1.11, 1.7, 0.66], [1.7, 0.94, 0.28, 1.12, 1.64, 0.66], [2.15, 0.91, 0.32, 1.1, 1.24, 0.72], [2.32, 0.86, 0.4, 1.04, 1.08, 0.72]] }),
  truckGeo(),
];
const TINT = [[0.35, 0.36, 0.38], [0.02, 0.021, 0.024], [0.5, 0.5, 0.5], [0.13, 0.14, 0.155], [0.16, 0.012, 0.012], [0.02, 0.045, 0.12], [0.09, 0.085, 0.075]];

export class Traffic {
  constructor(root, road, density = 1) {
    this.road = road; this.T = TYPES(); this.cars = []; this.density = density; const mat = shader(solidVS, solidFS, {}, { side: THREE.DoubleSide });
    this.im = this.T.map((t) => { const m = new THREE.InstancedMesh(t.g, mat, 26); m.frustumCulled = false; m.count = 0; m.layers.set(1); t.g.setAttribute('iTint', new THREE.InstancedBufferAttribute(new Float32Array(26 * 4), 4)); t.g.setAttribute('iFx', new THREE.InstancedBufferAttribute(new Float32Array(26 * 3), 3)); root.add(m); return m; });
    // брызги из-под колёс: мягкие облака за каждой машиной
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); this.sp = new THREE.InstancedBufferAttribute(new Float32Array(260 * 4), 4); this.sc = new THREE.InstancedBufferAttribute(new Float32Array(260 * 2), 2); g.setAttribute('iP', this.sp); g.setAttribute('iC', this.sc); g.instanceCount = 0;
    this.spray = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { ...U }, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      vertexShader: `${LIGHT} attribute vec4 iP; attribute vec2 iC; varying vec2 vQ; varying vec3 vC; varying float vA, vS; void main(){ vec4 v = viewMatrix * vec4( iP.xyz, 1. ); vQ = position.xy; vA = iC.x; vS = iC.y; v.xy += position.xy * iP.w * vec2( 1.15, .8 ); v.z += .6; gl_Position = projectionMatrix * v; vec3 p = iP.xyz, V = normalize( cameraPosition - p ), s = uHaze * 1.4 + uAmb * .4;
        for ( int i = 0; i < NL; i++ ) { if ( uLamp[ i ].w <= 0. ) continue; vec3 L = p - uLamp[ i ].xyz; float r2 = dot( L, L ); L /= sqrt( r2 ); s += uLampC[ i ] * uLamp[ i ].w * lampI( -dot( L, uUp ) ) / r2 * .035; }
        for ( int i = 0; i < NC; i++ ) { if ( uCar[ i ].w == 0. ) continue; vec3 L = p - uCar[ i ].xyz; float r2 = dot( L, L ) + 1.5; L /= sqrt( r2 ); s += carI( i, L ) / r2 * .11; }
        vec3 h = headQ( p ); s += HEADC * 13000. * uHead.w * beam( h ) / ( dot( h, h ) + 4. ) * .022; vC = s; }`,
      fragmentShader: `varying vec2 vQ; varying vec3 vC; varying float vA, vS; uniform float uTime; float n2( vec2 p ){ return sin( p.x * 3.1 + vS * 40. ) * sin( p.y * 2.7 + vS * 70. + uTime * 3. ); } void main(){ float r = length( vQ ), a = smoothstep( 1., .1, r ) * vA * ( .75 + .25 * n2( vQ * 2. ) ); gl_FragColor = vec4( vC * a, a * .8 ); }` }));
    this.spray.frustumCulled = false; this.spray.layers.set(1); this.spray.renderOrder = 5; root.add(this.spray); this.o = {}; this.m = new THREE.Matrix4(); this.e = new THREE.Euler(0, 0, 0, 'YXZ'); this.q = new THREE.Quaternion(); this.v = new V3();
  }

  reset(s) {
    this.cars = []; const D = this.density; if (!D) return;
    for (let i = 0; i < Math.round(12 * D); i++) this.add(1, s + 60 + i * (560 / (12 * D)) + R() * 24); for (let i = 0; i < Math.round(11 * D); i++) this.add(-1, s + i * (760 / (11 * D)) + R() * 40);
  }

  add(dir, s) {
    const truck = R() < (dir > 0 ? 0.24 : 0.2), type = truck ? 2 : R() < 0.55 ? 0 : 1, lane = truck ? 2 : dir > 0 ? [0, 1, 1, 2, 2][(R() * 5) | 0] : (R() * 3) | 0, v0 = (truck ? 80 + R() * 10 : [118, 104, 90][lane] + R() * 14) / 3.6;
    this.cars.push({ dir, s, lane, d: laneD(lane), type, v: v0, v0, a: 0, tint: TINT[(R() * TINT.length) | 0], cd: 2 + R() * 8, turn: 0, sd: R(), wob: R() * 9 });
  }

  /** p = { s, d, v } — игрок. */
  update(dt, p, time) {
    const cs = this.cars;
    for (const c of cs) {
      if (c.dir < 0) { c.s -= c.v * dt; if (c.s < p.s - 160) { c.s = p.s + 720 + R() * 160; Object.assign(c, { v: c.v0 }); } else if (c.s > p.s + 1000) c.s = p.s - 100; continue; }
      const L = this.T[c.type].len; let gap = 1e4, dv = 0, side = [1e4, 1e4], back = [1e4, 1e4];
      const see = (s, d, v, len) => { const x = s - c.s, g = Math.abs(x) - (L + len) / 2, l = Math.abs(d - c.d) < 2.1; if (l && x > 0 && g < gap) { gap = g; dv = c.v - v; } for (const k of [0, 1]) if (Math.abs(d - (c.d + (k ? 3.75 : -3.75))) < 2.2) { if (x > 0) side[k] = Math.min(side[k], g); else back[k] = Math.min(back[k], g - Math.max(0, v - c.v) * 3.5); } };
      for (const o of cs) if (o !== c && o.dir > 0) see(o.s, o.d, o.v, this.T[o.type].len); see(p.s, p.d, p.v, 5);
      // модель разумного водителя
      const T = 1.35, a0 = c.type === 2 ? 0.8 : 1.5, b0 = 2.2, sx = 3 + Math.max(0, c.v * T + (c.v * dv) / (2 * Math.sqrt(a0 * b0))); let a = a0 * (1 - (c.v / c.v0) ** 4 - (sx / Math.max(gap, 0.5)) ** 2); a = clamp(a, -8.5, a0); c.a = lerp(c.a, a, Math.min(1, dt * 6)); c.v = Math.max(0, c.v + c.a * dt); c.s += c.v * dt;
      c.cd -= dt; if (c.cd < 0 && Math.abs(c.d - laneD(c.lane)) < 0.1) { c.cd = 3 + R() * 6; const slow = gap < c.v * 2.4 && dv > 1; if (slow && c.lane > 0 && c.type !== 2 && side[0] > c.v * 1.4 && back[0] > 14) { c.lane--; c.turn = -1; } else if (!slow && c.lane < 2 && R() < 0.3 && side[1] > c.v * 2.4 && back[1] > 14) { c.lane++; c.turn = 1; } }
      const td = laneD(c.lane), e = td - c.d; c.d += clamp(e, -1, 1) * Math.min(1, dt * 1.1) * (Math.abs(e) > 0.05 ? 1 : 0.4); if (Math.abs(e) < 0.3) c.turn = 0;
      if (c.s < p.s - 170 || c.s > p.s + 760) { const ahead = c.s < p.s; this.respawn(c, p, ahead); }
    }
  }

  respawn(c, p, ahead) {
    c.lane = c.type === 2 ? 2 : (R() * 3) | 0; c.d = laneD(c.lane); c.turn = 0; if (c.type !== 2) c.v0 = ([118, 104, 90][c.lane] + R() * 14) / 3.6;
    const slower = c.v0 < p.v + 1; c.s = slower || ahead && p.v > 15 ? p.s + 560 + R() * 180 : p.s - 130 - R() * 30; if (!slower && c.s < p.s) c.v0 = Math.max(c.v0, p.v + 3); c.v = slower ? c.v0 : Math.max(c.v0, 8);
    for (const o of this.cars) if (o !== c && o.dir > 0 && Math.abs(o.s - c.s) < 26 && Math.abs(o.d - c.d) < 2) { c.s += c.s > p.s ? 34 : -34; }
  }

  /** Столкновение с игроком: возвращает машину и глубину. */
  hit(p) { for (const c of this.cars) { const t = this.T[c.type], ds = c.s - p.s, d = c.dir > 0 ? c.d : -c.d, dd = d - p.d, x = (t.len + 4.95) / 2 - Math.abs(ds), y = (t.w + 1.9) / 2 - Math.abs(dd); if (x > 0 && y > 0) return { c, x, y, ds, dd }; } return null; }

  /** Матрицы, свет и блики в системе автомобиля. */
  render(pose, anchor, p, pipe, time) {
    const A = pose.matrix(anchor), o = this.o, n = [0, 0, 0], L = [], vk = Math.max(p.v, 3), v = this.v; let sn = 0;
    for (const c of this.cars) {
      const t = this.T[c.type], d = c.dir > 0 ? c.d : -c.d, i = n[c.type]; if (i >= 26) continue; if (c.dir < 0 && c.s < 0) continue; n[c.type]++;
      this.road.point(c.s, d, 0, o); this.e.set(Math.atan(o.g) * c.dir - c.a * 0.003, o.h + (c.dir < 0 ? Math.PI : 0) - (c.turn ? clamp(laneD(c.lane) - c.d, -1, 1) * 0.022 * c.dir : 0), 0); this.m.makeRotationFromEuler(this.e).setPosition(o.x - anchor.x, o.y - anchor.y, o.z - anchor.z).premultiply(A);
      this.im[c.type].setMatrixAt(i, this.m); const g = t.g.attributes, blink = c.turn && time * 1.5 % 1 < 0.55 ? 1 : 0, br = c.a < -0.9 ? 1 : 0; g.iTint.setXYZW(i, ...c.tint, 1); g.iFx.setXYZ(i, clamp((p.v - c.dir * c.v) / vk, -3, 3), br, blink);
      const at = (q, s) => v.set(q[0] * s, q[1], q[2]).applyMatrix4(this.m), fx = -this.m.elements[8], fy = -this.m.elements[9], fz = -this.m.elements[10], pos = at([0, 0, 0], 0), z = -pos.z, dist = pos.length();
      const back = c.dir > 0 && z > -2; // видим корму
      if (back) { for (const s of [-1, 1]) pipe.addGlare(at(t.tail, s), RED, 26 + 90 * br, 0.25); const q = at([0, t.tail[1], t.tail[2] + 0.1], 1); L.push([dist, q.x, q.y, q.z, 7 + 20 * br, -fx, -fy, -fz, 0]); if (blink) pipe.addGlare(at(t.tail, c.turn), AMB, 60, 0.2); }
      else if (c.dir < 0 ? z > -4 : z < 4) { for (const s of [-1, 1]) pipe.addGlare(at(t.head, s), WHT, c.dir < 0 ? 1500 : 160, 1); const q = at([0, t.head[1], t.head[2] - 0.1], 1); L.push([c.dir > 0 ? dist * 0.8 : dist, q.x, q.y, q.z, c.dir > 0 ? 1100 : 4200, fx, fy, fz, 1]); }
      else if (c.dir < 0) for (const s of [-1, 1]) pipe.addGlare(at(t.tail, s), RED, 26, 0.2);
      if (dist < 170 && c.v > 9) { const k = U.uRain.value * clamp((c.v - 8) / 24, 0, 1) * (t.truck ? 1.7 : 1), N = t.truck ? 9 : 6; for (let j = 0; j < N && sn < 258; j++) { const f = (j / N + time * c.v * 0.05 + c.sd) % 1, w = v.set((j % 2 ? 0.55 : -0.55) * (t.w / 1.8), 0.35 + f * 1.1, t.len / 2 + 0.2 + f * (t.truck ? 13 : 8.5)).applyMatrix4(this.m); this.sp.setXYZW(sn, w.x, w.y, w.z, 0.55 + f * (t.truck ? 2.6 : 1.7)); this.sc.setXY(sn++, 0.42 * k * (1 - f) * Math.min(1, f * 9), c.sd + j * 0.13); } }
    }
    this.im.forEach((m, k) => { m.count = n[k]; m.instanceMatrix.needsUpdate = m.geometry.attributes.iTint.needsUpdate = m.geometry.attributes.iFx.needsUpdate = true; }); this.sp.needsUpdate = this.sc.needsUpdate = true; this.spray.geometry.instanceCount = sn;
    L.sort((a, b) => a[0] - b[0]); for (let i = 0; i < NC; i++) { const l = L[i], a = U.uCar.value[i], b = U.uCarD.value[i]; if (!l || l[0] > 420) { a.set(0, 1e4, 0, 0); continue; } a.set(l[1], l[2], l[3], l[4] * (i > NC - 3 ? 0.6 : 1)); b.set(l[5], l[6], l[7], l[8]); }
    return L;
  }
}
const RED = new V3(1, 0.05, 0.03), WHT = new V3(1, 0.95, 0.88), AMB = new V3(1, 0.45, 0.05);
