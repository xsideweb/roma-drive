// Капли на стекле. Каждая крупная капля — частица в метрах по поверхности стекла: держится, пока не наберёт массу,
// стекает под уклон или ползёт вверх под напором воздуха, собирает мелкие и оставляет дорожку. Дворник стирает всё на своём пути.
import * as THREE from 'three';
import { NOISE, U } from './glsl.js';
import { TOUCH } from './device.js';

const { clamp, smoothstep } = THREE.MathUtils, R = Math.random, LITE = TOUCH ? 0.5 : 1;
const QV = `attribute vec4 iA; attribute vec4 iB; varying vec2 vQ; varying vec4 vB; uniform vec2 uSz; uniform vec2 uHw; void main(){ vQ = position.xy; vB = iB; float hw = mix( uHw.x, uHw.y, iA.y / uSz.y );
  vec2 d = vec2( cos( iB.x ), sin( iB.x ) ), q = position.xy * iA.zw; vec2 p = iA.xy + d * q.x + vec2( -d.y, d.x ) * q.y; gl_Position = vec4( p.x / hw, p.y / uSz.y * 2. - 1., 0., 1. ); }`;
// нормаль и толщина капли: приплюснутая линза с неровным краем
const QF = `varying vec2 vQ; varying vec4 vB; uniform float uMode; ${NOISE}
void main(){ float a = atan( vQ.y, vQ.x ), r = length( vQ ); float e = 1. + ( vn( vec2( a * 1.4 + 9., vB.y * 91. ) ) - .5 ) * .34 * vB.z; r *= e; if ( r > 1. ) discard;
  float h = sqrt( 1. - r * r ); vec2 n = vQ / max( length( vQ ), 1e-3 ) * r; vec2 d = vec2( cos( vB.x ), sin( vB.x ) ); n = d * n.x + vec2( -d.y, d.x ) * n.y;
  gl_FragColor = vec4( n * .5 + .5, h, smoothstep( 1., .72, r ) * vB.w ); }`;

// водяная дорожка: валик воды вдоль пути капли, нормаль только поперёк
const TF = `varying vec2 vQ; varying vec4 vB; void main(){ float y = vQ.y, h = sqrt( max( 0., 1. - y * y ) ); vec2 n = vec2( -sin( vB.x ), cos( vB.x ) ) * y; gl_FragColor = vec4( n * .5 + .5, h, smoothstep( 1., .6, abs( y ) ) * vB.w ); }`;

function batch(max, blend) {
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  const A = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4), B = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4); A.usage = B.usage = THREE.DynamicDrawUsage; g.setAttribute('iA', A); g.setAttribute('iB', B);
  const m = new THREE.ShaderMaterial({ vertexShader: QV, fragmentShader: blend === 'erase' ? QF.replace(/gl_FragColor = .*?;/, 'gl_FragColor = vec4( 0., 0., 0., smoothstep( 1., .55, length( vQ ) ) * vB.w );') : blend === 'trail' ? TF : QF, uniforms: { uSz: { value: new THREE.Vector2() }, uHw: { value: new THREE.Vector2() }, uMode: { value: 0 } }, depthTest: false, depthWrite: false, transparent: true, toneMapped: false });
  if (blend === 'erase') Object.assign(m, { blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor });
  else Object.assign(m, { blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false;
  return { mesh, A, B, n: 0, max, add(x, y, rx, ry, ang, seed, wob, al) { if (this.n >= max) return; const i = this.n++ * 4; A.array[i] = x; A.array[i + 1] = y; A.array[i + 2] = rx; A.array[i + 3] = ry; B.array[i] = ang; B.array[i + 1] = seed; B.array[i + 2] = wob; B.array[i + 3] = al; }, flush() { g.instanceCount = this.n; A.clearUpdateRanges(); B.clearUpdateRanges(); A.addUpdateRange(0, this.n * 4); B.addUpdateRange(0, this.n * 4); A.needsUpdate = B.needsUpdate = true; this.n = 0; } };
}

/** Дворники лобового стекла, метры по стеклу: ось, радиусы щётки, рабочий угол. */
export const WIPERS = [{ x: -0.615, y: -0.03, r0: 0.15, r1: 0.8, a0: 0.035, a1: 1.56 }, { x: 0.02, y: -0.03, r0: 0.13, r1: 0.66, a0: 0.035, a1: 1.5 }];

export class RainGlass {
  /** hw — полуширина стекла снизу и сверху (м), len — длина по скату (м), flow(speed) → ускорение потока [ax, ay]. */
  constructor(renderer, { w, h, hw, len, max, flow, tilt, rate, wipers }) {
    Object.assign(this, { r: renderer, hw, len, max, flow, tilt, rate, wipers: wipers || null, n: 0 });
    const o = { depthBuffer: false, type: THREE.UnsignedByteType, minFilter: THREE.LinearFilter };
    this.mist = new THREE.WebGLRenderTarget(w, h, o); this.drops = new THREE.WebGLRenderTarget(w, h, o); this.film = new THREE.WebGLRenderTarget(w >> 2, h >> 2, o); this.trail = new THREE.WebGLRenderTarget(w >> 1, h >> 1, { ...o, type: THREE.HalfFloatType });
    this.big = batch(max); this.small = batch(2600); this.erase = batch(4000, 'erase'); this.path = batch(2400, 'trail'); this.cam = new THREE.OrthographicCamera();
    for (const b of [this.big, this.small, this.erase, this.path]) { b.mesh.material.uniforms.uSz.value.set(hw[0], len); b.mesh.material.uniforms.uHw.value.set(...hw); }
    for (const k of ['x', 'y', 'm', 'vx', 'vy', 'th', 'sd', 'tr']) this[k] = new Float32Array(max);
    this.grid = new Map(); this.phase = 0; this.sweep = 0; this.dir = 1; this.busy = false; this.wait = 0; this.ang = [0, 0]; this.prev = [0, 0];
    // стирание щёткой: сектор между прошлым и текущим положением
    const g = new THREE.BufferGeometry(); this.secP = new THREE.Float32BufferAttribute(new Float32Array(2 * 18 * 3), 3); this.secR = new THREE.Float32BufferAttribute(new Float32Array(2 * 18), 1); g.setAttribute('position', this.secP); g.setAttribute('aR', this.secR);
    const ix = []; for (let k = 0; k < 2; k++) for (let i = 0; i < 8; i++) { const a = k * 18 + i * 2; ix.push(a, a + 1, a + 3, a, a + 3, a + 2); } g.setIndex(ix);
    const sv = 'attribute float aR; varying float vR; void main(){ vR = aR; gl_Position = vec4( position.xy, 0., 1. ); }';
    this.wipeM = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: sv, fragmentShader: 'void main(){ gl_FragColor = vec4( 0. ); }', blending: THREE.NoBlending, side: THREE.DoubleSide, depthTest: false }));
    this.wipeF = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: sv, fragmentShader: `varying float vR; uniform float uS; ${NOISE} void main(){ float n = vn( vec2( vR * 90., uS ) ) * .6 + vn( vec2( vR * 260., uS ) ) * .4; gl_FragColor = vec4( .06 + .5 * smoothstep( .5, .95, n ), n, 0., 1. ); }`, uniforms: { uS: { value: 0 } }, blending: THREE.NoBlending, side: THREE.DoubleSide, depthTest: false }));
    this.wipeM.frustumCulled = this.wipeF.frustumCulled = false;
    // плёнка воды: медленно нарастает к равновесию
    const t = new THREE.BufferGeometry(); t.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.grow = new THREE.Mesh(t, new THREE.ShaderMaterial({ vertexShader: 'void main(){ gl_Position = vec4( position.xy, 0., 1. ); }', fragmentShader: 'uniform vec2 k; void main(){ gl_FragColor = vec4( k.x, .5, 0., k.y ); }', uniforms: { k: { value: new THREE.Vector2(0.5, 0.01) } }, transparent: true, depthTest: false })); this.grow.frustumCulled = false;
    // дорожки высыхают за несколько секунд
    this.fade = new THREE.Mesh(t, new THREE.ShaderMaterial({ vertexShader: 'void main(){ gl_Position = vec4( position.xy, 0., 1. ); }', fragmentShader: 'uniform float k; void main(){ gl_FragColor = vec4( 0., 0., 0., k ); }', uniforms: { k: { value: 0 } }, transparent: true, depthTest: false, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor })); this.fade.frustumCulled = false;
    for (const q of [this.mist, this.drops, this.film, this.trail]) { renderer.setRenderTarget(q); renderer.setClearColor(0, 0); renderer.clear(); } renderer.setRenderTarget(null);
  }

  half(y) { return this.hw[0] + (this.hw[1] - this.hw[0]) * (y / this.len); }

  spawn(x, y, m) {
    let i = this.n < this.max ? this.n++ : (R() * this.max) | 0;
    this.x[i] = x; this.y[i] = y; this.m[i] = m; this.vx[i] = this.vy[i] = 0; this.th[i] = 0.75 + R() * 0.9; this.sd[i] = R(); this.tr[i] = 0; return i;
  }
  kill(i) { const l = --this.n; if (i !== l) for (const k of ['x', 'y', 'm', 'vx', 'vy', 'th', 'sd', 'tr']) this[k][i] = this[k][l]; }

  /** mode: 0 выкл, 1 авто, 2 быстро. rain 0…1 с учётом скорости */
  wipe(dt, mode, load) {
    if (!this.wipers) return; this.prev[0] = this.ang[0]; this.prev[1] = this.ang[1];
    if (!this.busy) { this.wait -= dt; if (mode === 2 || (mode && this.wait <= 0 && load > 0.03)) { this.busy = true; this.sweep = 0; } }
    if (this.busy) { const T = mode === 2 || load > 0.75 ? 1.0 : 1.35; this.sweep += dt / T; if (this.sweep >= 1) { this.sweep = 0; this.busy = false; this.wait = mode === 2 ? 0 : clamp(1.6 / Math.max(load, 0.05) - 1.6, 0.05, 4); } }
    const k = 0.5 - 0.5 * Math.cos(this.sweep * Math.PI * 2); this.wipers.forEach((w, i) => { this.ang[i] = w.a0 + (w.a1 - w.a0) * k; });
  }

  update(dt, { rain, speed, ax = 0, ay = 0, mode = 0, warm = false, heavy = 0 }) {
    const load = rain * (0.35 + 0.35 * heavy + Math.min(1.4, speed / 26)); this.load = load; this.wipe(dt, mode, load);
    const [fx, fy] = this.flow(speed), len = this.len, grav = 9.81 * this.tilt, { x, y, m, vx, vy, th, tr } = this;
    // падение новых капель; m — «масса», радиус r = m^(1/3)
    const area = (this.hw[0] + this.hw[1]) * len, put = load * this.rate * area * dt * (1 + 1.4 * heavy) * (heavy ? LITE : 1); let k = Math.floor(put) + (R() < put % 1 ? 1 : 0);
    while (k--) { const q = R(), r = q < 0.72 ? 0.0011 + R() * 0.0013 : q < 0.965 ? 0.0021 + R() * 0.0014 : 0.0034 + R() * 0.0018, Y = R() * len; this.spawn((R() * 2 - 1) * this.half(Y), Y, r ** 3); }
    // в ливень часть воды сразу сбегает струями
    let q0 = heavy * area * (this.wipers ? 26 : 24) * dt; q0 = Math.floor(q0) + (R() < q0 % 1 ? 1 : 0); while (q0--) { const Y = R() * len, i = this.spawn((R() * 2 - 1) * this.half(Y), Y, (0.0031 + R() * 0.0017) ** 3); th[i] = 0.12; }
    let s = Math.min(330 + 900 * heavy * LITE, load * this.rate * area * (5.5 + 30 * heavy * LITE) * dt); s = Math.floor(s) + (R() < s % 1 ? 1 : 0);
    while (s--) { const Y = R() * len, X = (R() * 2 - 1) * this.half(Y), r = 0.0005 + R() * R() * (0.0013 + 0.0011 * heavy); if (r > 0.0008) this.erase.add(X, Y, r * 1.75, r * 1.75, 0, 0, 0, 1); /* капля вбирает соседей, вокруг остаётся чистое стекло */ this.small.add(X, Y, r, r * (0.8 + R() * 0.4), R() * 6, R(), 1, 1); }
    // сетка для слияния
    const G = this.grid, C = 0.012; G.clear(); for (let i = 0; i < this.n; i++) { const c = ((x[i] + 2) / C | 0) * 4096 + (y[i] / C | 0); const a = G.get(c); if (a) a.push(i); else G.set(c, [i]); }
    const dead = new Set();
    for (let i = 0; i < this.n; i++) {
      if (dead.has(i)) continue; const r = Math.cbrt(m[i]);
      // удельная сила: тяжесть ~ r², сцепление со стеклом ~ r, поток ~ r
      const gx = ay * 0.55 + (this.wipers ? (x[i] / this.hw[0]) * Math.min(3.2, speed * speed * 0.0032) : 0) + fx * (0.0022 / r) * (0.25 + 0.75 * Math.min(1.7, r / 0.002)), gy = -grav + ax * 0.25 + fy * (0.0022 / r), moving = Math.abs(vx[i]) + Math.abs(vy[i]) > 0.004;
      const f = Math.hypot(gx, gy), hold = (th[i] * (moving ? 0.55 : 1) * 0.0155) / r;
      if (f > hold) { const a = (f - hold) / f, u = 2.6 + 0.011 / r; const e = Math.exp(-u * 18 * dt), q = a / (u * 6); vx[i] = vx[i] * e + gx * q * (1 - e); vy[i] = vy[i] * e + gy * q * (1 - e); if (R() < dt * 5) { vx[i] += (R() - 0.5) * 0.09 * Math.min(1, Math.abs(vy[i]) * 9 + 0.1); vy[i] += (R() - 0.5) * 0.07 * Math.min(1, Math.abs(vx[i]) * 9); } } else { vx[i] *= 1 - Math.min(1, dt * 14); vy[i] *= 1 - Math.min(1, dt * 14); }
      const sp = Math.hypot(vx[i], vy[i]); if (sp < 0.004) continue;
      const ox = x[i], oy = y[i]; x[i] += vx[i] * dt; y[i] += vy[i] * dt;
      // дорожка: стирает бисер, теряет массу и роняет мелкие капли
      const d = sp * dt, an = Math.atan2(vy[i], vx[i]); this.erase.add((ox + x[i]) / 2, (oy + y[i]) / 2, d / 2 + r * 1.1, r * 1.12, an, 0, 0, 1); if (r > 0.0017) this.path.add((ox + x[i]) / 2, (oy + y[i]) / 2, d / 2 + r * 0.25, r * 0.46, an, 0, 0, 0.45 + 0.55 * heavy); tr[i] += d;
      if (tr[i] > 0.007 + R() * 0.02) { tr[i] = 0; const q = r * (0.16 + R() * R() * 0.4), bk = r - R() * d, sd = (R() - 0.5) * r * 1.3, bx = ox - Math.cos(an) * bk - Math.sin(an) * sd, by = oy - Math.sin(an) * bk + Math.cos(an) * sd; if (R() < 0.55) this.small.add(bx, by, q, q * 0.8, R() * 6, R(), 1, 1); else if (this.n < this.max) this.spawn(bx, by, q ** 3); m[i] -= q ** 3 * (1.1 - 0.6 * heavy); if (m[i] < 2e-10) { dead.add(i); continue; } if (R() < 0.12) th[i] = th[i] < 0.5 ? 0.12 + R() * 0.3 : 0.75 + R() * 1.1; }
      const cx = (x[i] + 2) / C | 0, cy = y[i] / C | 0;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const L = G.get((cx + a) * 4096 + cy + b); if (L) for (const j of L) if (j !== i && !dead.has(j) && j < this.n) { const q = Math.cbrt(m[j]); if (Math.hypot(x[j] - x[i], y[j] - y[i]) < (r + q) * 0.88 && m[j] <= m[i]) { m[i] = Math.min(m[i] + m[j], 1.6e-7); dead.add(j); } } }
      if (y[i] < -0.01 || y[i] > len + 0.01 || Math.abs(x[i]) > this.half(clamp(y[i], 0, len)) + 0.01) dead.add(i);
    }
    // щётки
    const moved = this.wipers && Math.abs(this.ang[0] - this.prev[0]) > 1e-5;
    if (moved) for (let i = 0; i < this.n; i++) for (let w = 0; w < 2; w++) { const W = this.wipers[w], dx = x[i] - W.x, dy = y[i] - W.y, q = Math.hypot(dx, dy); if (q < W.r0 || q > W.r1) continue; const a = Math.atan2(dy, dx), lo = Math.min(this.ang[w], this.prev[w]) - 0.012, hi = Math.max(this.ang[w], this.prev[w]) + 0.012; if (a > lo && a < hi) dead.add(i); }
    for (const i of [...dead].sort((a, b) => b - a)) if (i < this.n) this.kill(i);
    if (warm) { this.small.n = Math.min(this.small.n, 2600); this.erase.n = 0; }
    for (let i = 0; i < this.n; i++) { const r = Math.cbrt(m[i]), sp = Math.hypot(vx[i], vy[i]), st = 1 + Math.min(1.5, sp * 5); this.big.add(x[i], y[i], r * st, r / Math.sqrt(st), sp > 0.004 ? Math.atan2(vy[i], vx[i]) : 1.57, this.sd[i], 1, 1); }
    this.draw(dt, moved, load, heavy);
  }

  pass(mesh, rt) { this.r.setRenderTarget(rt); this.r.render(mesh, this.cam); }

  draw(dt, moved, load, heavy) {
    const r = this.r, auto = r.autoClear; r.autoClear = false;
    if (this.erase.n) { this.erase.flush(); this.pass(this.erase.mesh, this.mist); }
    if (this.small.n) { this.small.flush(); this.pass(this.small.mesh, this.mist); }
    this.fade.material.uniforms.k.value = 1 - Math.exp(-dt * (0.22 + 0.1 * heavy)); this.pass(this.fade, this.trail); if (this.path.n) { this.path.flush(); this.pass(this.path.mesh, this.trail); }
    this.grow.material.uniforms.k.value.set(clamp(load * 0.75, 0, 0.7 + 0.3 * heavy), clamp(dt * (0.12 + load * 0.5), 0.004, 0.3)); this.pass(this.grow, this.film);
    if (moved) {
      const P = this.secP.array, Q = this.secR.array;
      this.wipers.forEach((W, k) => { const a = this.prev[k] - Math.sign(this.ang[k] - this.prev[k]) * 0.01, b = this.ang[k]; for (let i = 0; i < 9; i++) { const q = W.r0 + ((W.r1 - W.r0) * i) / 8; [a, b].forEach((t, j) => { const X = W.x + Math.cos(t) * q, Y = W.y + Math.sin(t) * q, o = (k * 18 + i * 2 + j) * 3; P[o] = X / this.half(Y); P[o + 1] = (Y / this.len) * 2 - 1; Q[o / 3] = q; }); } });
      this.secP.needsUpdate = this.secR.needsUpdate = true; this.wipeF.material.uniforms.uS.value = this.dir * 3.7 + Math.floor(U.uTime.value / 4) * 5.1; this.dir = this.sweep < 0.5 ? 1 : -1;
      this.pass(this.wipeM, this.mist); this.pass(this.wipeM, this.trail); this.pass(this.wipeF, this.film);
    }
    r.setRenderTarget(this.drops); r.setClearColor(0, 0); r.clear(); this.big.flush(); this.pass(this.big.mesh, this.drops);
    r.autoClear = auto; r.setRenderTarget(null);
  }
}

/** Материал стекла: мир за ним преломляется в каплях и чуть расплывается в плёнке воды. */
export function glassMaterial(g, comp) {
  return new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 vUv; varying vec3 vP, vN; void main(){ vUv = uv; vP = position; vN = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1. ); }',
    fragmentShader: `varying vec2 vUv; varying vec3 vP, vN; uniform sampler2D tW, tM, tD, tF, tT; uniform vec2 uRes; uniform float uTint; uniform vec3 uIn; ${NOISE}
    vec3 lens( vec4 q, vec2 s, float k, float lod ){ vec2 n = q.xy * 2. - 1.; float r = length( n ); vec2 o = -n * ( .35 + .9 * r * r ) * k; vec3 c = textureLod( tW, clamp( s + o * vec2( uRes.y / uRes.x, 1. ), .003, .997 ), lod ).rgb;
      return c * ( 1.12 - .85 * smoothstep( .62, 1., r ) ) + textureLod( tW, clamp( s + vec2( 0., .16 ) + o, .003, .997 ), lod + 2.5 ).rgb * .3 * smoothstep( .3, .9, n.y ) + textureLod( tW, vec2( .5, .55 ), 7. ).rgb * .55 * smoothstep( .25, .8, n.y ) * smoothstep( 1., .8, r ); }
    void main(){ vec2 s = gl_FragCoord.xy / uRes; vec4 f = texture2D( tF, vUv ), m = texture2D( tM, vUv ), d = texture2D( tD, vUv ), w = texture2D( tT, vUv );
      vec2 wob = ( vec2( vn( vUv * vec2( 90., 60. ) ), vn( vUv.yx * vec2( 70., 110. ) + 7. ) ) - .5 ) * .001 * f.r; vec3 c = textureLod( tW, s + wob, f.r * 2.1 ).rgb * mix( 1., .93, f.r );
      c += textureLod( tW, s, 4.5 ).rgb * ( .025 + .05 * f.r ); // рассеяние на мокром стекле
      if ( m.a > .02 ) c = mix( c, lens( vec4( m.rgb / max( m.a, .01 ), 1. ), s, .12, 2. ), smoothstep( .25, .75, m.a ) );
      if ( w.a > .03 ) c = mix( c, lens( vec4( w.rgb / max( w.a, .01 ), 1. ), s, .3, 1.6 ), smoothstep( .12, .5, w.a ) );
      if ( d.a > .02 ) c = mix( c, lens( vec4( d.rgb / max( d.a, .01 ), 1. ), s, .24, 2. ), smoothstep( .2, .6, d.a ) );
      vec3 V = normalize( cameraPosition - vP ); float F = .03 + .5 * pow( 1. - abs( dot( normalize( vN ), V ) ), 5. ); c = c * ( 1. - F ) * uTint + uIn * F;
      gl_FragColor = vec4( c, 1. ); }`,
    uniforms: { tW: { value: comp }, tM: { value: g.mist.texture }, tD: { value: g.drops.texture }, tF: { value: g.film.texture }, tT: { value: g.trail.texture }, uRes: { value: new THREE.Vector2(1, 1) }, uTint: { value: 0.86 }, uIn: { value: new THREE.Color(0, 0, 0) } },
    side: THREE.DoubleSide, toneMapped: false,
  });
}
