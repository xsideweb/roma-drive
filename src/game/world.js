// Мир вокруг трассы: участки по 80 м строятся впереди и разбираются сзади.
// Геометрия хранится относительно плавающего начала координат, поэтому точность не падает и через тысячу километров.
import * as THREE from 'three';
import { CHUNK, DS, LAMP_STEP, PROFILE as PR, citiesAhead, hash, kmAt, scenery } from './road.js';
import { NL, U, shader } from './glsl.js';

const AHEAD = 10, BEHIND = 3, lerp = (a, b, t) => a + (b - a) * t, V3 = THREE.Vector3;
export const LAMP_COL = { sodium: new V3(1.0, 0.47, 0.13), led: new V3(0.86, 0.94, 1.08) };
const LAMP_I = { sodium: 1250, led: 1150 };

// ---------- построитель геометрии с цветом и свойствами поверхности
export class Builder {
  constructor() { this.p = []; this.n = []; this.c = []; this.m = []; this.i = []; }
  /** Четырёхугольник a-b-c-d (против часовой). m = [шероховатость, блик, свечение/возврат]. */
  quad(a, b, c, d, col, m, n) {
    const k = this.p.length / 3; if (!n) { const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]]; n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; const l = Math.hypot(...n) || 1; n = n.map((x) => x / l); }
    for (const q of [a, b, c, d]) { this.p.push(...q); this.n.push(...n); this.c.push(...col); this.m.push(...m); }
    this.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  /** Коробка: f(x, y, z) переводит локальные координаты в мир. */
  box(f, x0, x1, y0, y1, z0, z1, col, m) {
    const q = [f(x0, y0, z0), f(x1, y0, z0), f(x1, y1, z0), f(x0, y1, z0), f(x0, y0, z1), f(x1, y0, z1), f(x1, y1, z1), f(x0, y1, z1)];
    for (const [a, b, c, d] of [[4, 5, 6, 7], [1, 0, 3, 2], [5, 1, 2, 6], [0, 4, 7, 3], [7, 6, 2, 3], [0, 1, 5, 4]]) this.quad(q[a], q[b], q[c], q[d], col, m);
  }
  /** Труба между точками с радиусами. */
  tube(pts, rad, col, m, seg = 8) {
    const k0 = this.p.length / 3, t = new V3(), u = new V3(), w = new V3();
    pts.forEach((p, j) => {
      const a = pts[Math.max(0, j - 1)], b = pts[Math.min(pts.length - 1, j + 1)]; t.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(); u.set(Math.abs(t.y) > 0.9 ? 1 : 0, Math.abs(t.y) > 0.9 ? 0 : 1, 0).cross(t).normalize(); w.crossVectors(t, u);
      const r = Array.isArray(rad) ? rad[j] : rad;
      for (let i = 0; i < seg; i++) { const c = Math.cos((i / seg) * 6.2832), s = Math.sin((i / seg) * 6.2832), n = [u.x * c + w.x * s, u.y * c + w.y * s, u.z * c + w.z * s]; this.p.push(p[0] + n[0] * r, p[1] + n[1] * r, p[2] + n[2] * r); this.n.push(...n); this.c.push(...col); this.m.push(...m); }
      if (j) for (let i = 0; i < seg; i++) { const a0 = k0 + (j - 1) * seg + i, b0 = k0 + (j - 1) * seg + ((i + 1) % seg); this.i.push(a0, b0, b0 + seg, a0, b0 + seg, a0 + seg); }
    });
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    for (const [k, a, n] of [['position', this.p, 3], ['normal', this.n, 3], ['color', this.c, 3], ['aMat', this.m, 3]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, n));
    g.setIndex(this.i); return g;
  }
}

// ---------- материалы
const VP = 'vec4 w = modelMatrix * vec4( position, 1. ); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;';
export const solidVS = `attribute vec3 color; attribute vec3 aMat; varying vec3 vP, vN, vC, vM;
#ifdef USE_INSTANCING
attribute vec4 iTint; attribute vec3 iFx; varying vec3 vF;
#endif
void main(){ mat4 M = modelMatrix; vec3 c = color;
#ifdef USE_INSTANCING
  M = modelMatrix * instanceMatrix; if ( color.r < 0. ) c = iTint.rgb * -color.r; vF = iFx;
#endif
  vC = c; vM = aMat; vec4 w = M * vec4( position, 1. ); vP = w.xyz; vN = mat3( M ) * normal; gl_Position = projectionMatrix * viewMatrix * w; }`;
export const solidFS = `varying vec3 vP, vN, vC, vM;
#ifdef USE_INSTANCING
varying vec3 vF;
#endif
void main(){ vec3 N = normalize( vN ); if ( dot( N, cameraPosition - vP ) < 0. ) N = -N; float vel = 1.; vec3 em = vec3( 0. ); float retro = 0.;
#ifdef USE_INSTANCING
  vel = vF.x;
  // свечение: 1 — габарит и стоп, 2 — фары, 3 — поворотники
  if ( vM.z > 2.5 ) em = vC * 30. * vF.z; else if ( vM.z > 1.5 ) em = vC * 60.; else if ( vM.z > .5 ) em = vC * ( 5. + 26. * vF.y );
#else
  if ( vM.z > .5 ) em = vC * vM.z; else retro = vM.z * 14.;
#endif
  vec3 c = vC * ( .92 + .16 * vn( vP.xy * 9. + vP.z ) ); gl_FragColor = finish( shade( vP, N, c, vM.x * vM.x, vM.y, retro, 0. ) + em, vP, vel ); }`;

const roadVS = `attribute vec2 aR; varying vec3 vP, vN; varying vec2 vR; void main(){ vR = aR; vN = mat3( modelMatrix ) * normal; ${VP} }`;
const roadFS = `varying vec3 vP, vN; varying vec2 vR; uniform sampler2D tC, tN, tH;
// круги от капель: три слоя с разной фазой
vec2 rings( vec2 p ){ vec2 o = vec2( 0. ); for ( int k = 0; k < 3; k++ ) { float fk = float( k ); vec2 g = p * ( 3.1 + fk * .9 ) + fk * 17.3, i = floor( g ); float t = uTime * 1.7 + h12( i + fk * 9.1 ) * 7., n = floor( t ); t = fract( t ); vec2 c = .28 + .44 * h22( i + n * 1.37 ), d = fract( g ) - c; float r = length( d ), w = sin( ( r - t * .42 ) * 44. ) * smoothstep( .1, .0, abs( r - t * .42 ) ) * ( 1. - t ) * ( 1. - t ); o += d / max( r, 1e-3 ) * w; } return o; }
void main(){
  float d = vR.x, s = vR.y, ad = abs( d ), dist = distance( vP, cameraPosition );
  vec2 uv = vec2( d, s ) / 4.; vec3 t = texture2D( tC, uv ).rgb; float h = texture2D( tH, uv ).r; vec3 tn = texture2D( tN, uv ).xyz * 2. - 1.;
  float big = vn( vec2( d * .32, s * .045 ) ), mid = vn( vec2( d * 1.3, s * .3 ) + 31. );
  // колеи: в них вода стоит глубже
  float lane = ( ad - ${PR.inner.toFixed(2)} ) / ${PR.lane.toFixed(2)}, on = step( 0., lane ) * step( lane, 3. ), lx = ( fract( lane ) - .5 ) * ${PR.lane.toFixed(2)};
  float rut = on * exp( -pow( ( abs( lx ) - .82 ) * 3.2, 2. ) ), edge = smoothstep( 13.2, 16.6, ad ) * .28;
  float level = uWet * ( .2 + .42 * rut + edge + .75 * smoothstep( .42, .85, big ) + .22 * ( mid - .5 ) );
  float w = smoothstep( h - .2, h + .22, level * 1.06 );
  // заплаты и швы асфальта
  float age = vn( vec2( floor( lane * 2. ) * 7.7, floor( s / 40. ) ) ); vec3 alb = t * t * mix( .105, .165, age ) * mix( 1., .5, uWet ) * mix( 1., .72, w ) * ( 1. - .18 * rut );
  // разметка
  float px = fwidth( ad ) * .7 + .012, dash = step( mod( s, 12. ), 4. ), wear = smoothstep( .16, .5, vn( vec2( d * 9., s * 2.1 ) ) * .6 + h * .5 );
  float l1 = 1. - smoothstep( .075 - px, .075 + px, min( abs( ad - ${(PR.inner + PR.lane).toFixed(2)} ), abs( ad - ${(PR.inner + 2 * PR.lane).toFixed(2)} ) ) );
  float l2 = 1. - smoothstep( .1 - px, .1 + px, min( abs( ad - ${PR.inner.toFixed(2)} ), abs( ad - ${PR.outer.toFixed(2)} ) ) );
  float mk = max( l1 * dash, l2 ) * mix( .55, 1., wear ); alb = mix( alb, vec3( .46, .47, .46 ), mk );
  vec3 N = normalize( vN ); vec2 dn = tn.xy * ( 1. - w ) * .42 * exp( -dist * .035 );
  float near = exp( -dist * .075 ) * uRain; if ( near > .02 ) dn += rings( vec2( d, s ) ) * w * .34 * near;
  dn += ( vec2( vn( vec2( d * 2.3 + uTime * .7, s * 2.3 ) ), vn( vec2( s * 2.1 - uTime * .6, d * 2.6 ) ) ) - .5 ) * .02 * w;
  N = normalize( N + vec3( dn.x, 0., -dn.y ) );
  float rough = mix( mix( .62, .4, uWet ), .115 + .06 * uRain, w );
  vec3 c = shade( vP, N, alb, rough * rough, mix( .35, 1., uWet ), mk * .05 * ( 1. - .5 * w ), 0. );
  gl_FragColor = finish( c, vP, 1. ); }`;

const groundVS = `attribute vec2 aR; varying vec3 vP, vN; varying vec2 vR; void main(){ vR = aR; vN = mat3( modelMatrix ) * normal; ${VP} }`;
const groundFS = `varying vec3 vP, vN; varying vec2 vR; uniform sampler2D tC; void main(){ vec3 t = texture2D( tC, vR / 5. ).rgb, q = texture2D( tC, vR / 20. + .3 ).rgb; t = t * t * ( .4 + 1.1 * q.g ); float ad = abs( vR.x );
  vec3 alb = mix( vec3( .055 ) * ( .6 + t.g ), t * vec3( .36, .34, .26 ), smoothstep( 17.9, 19.4, ad + vn( vR ) * .9 ) ); gl_FragColor = finish( shade( vP, normalize( vN + vec3( t.r - .15, 0., t.b - .1 ) * .5 ), alb, .5, .12, 0., .1 ), vP, 1. ); }`;

const treeVS = `attribute vec4 iPos; attribute vec4 iT; varying vec3 vP, vR; varying vec2 vUv; varying float vH;
void main(){ vec3 c = ( modelMatrix * vec4( iPos.xyz, 1. ) ).xyz, up = normalize( mat3( modelMatrix ) * vec3( 0., 1., 0. ) ), to = cameraPosition - c; vec3 r = normalize( cross( up, to ) ); vR = r;
  float sway = sin( uTime * 1.3 + iPos.w * 40. ) * .012 + sin( uTime * 2.9 + iPos.w * 90. ) * .005; vec3 p = c + r * ( position.x * iT.y + sway * iT.z * position.y * position.y ) + up * position.y * iT.z; vH = position.y;
  vP = p; vUv = vec2( ( iT.x + .5 + position.x * iT.w ) / 8., position.y ); gl_Position = projectionMatrix * viewMatrix * vec4( p, 1. ); }`;
const treeFS = `varying vec3 vP, vR; varying vec2 vUv; varying float vH; uniform sampler2D tC, tN;
void main(){ vec4 t = texture2D( tC, vUv ); float a = ( t.a - .42 ) / max( fwidth( t.a ), .001 ) + .5; if ( a < .5 ) discard;
  vec3 n = texture2D( tN, vUv ).xyz * 2. - 1., F = normalize( cross( vR, uUp ) ), N = normalize( vR * n.x + uUp * ( n.y + .15 ) + F * max( n.z, .2 ) );
  vec3 alb = t.rgb * t.rgb * vec3( .95, 1., .92 ) * ( .35 + .65 * vH ); gl_FragColor = finish( shade( vP, N, alb, .3, .16, 0., .35 ), vP, 1. ); }`;

const signFS = `varying vec3 vP, vN; varying vec2 vR; uniform sampler2D tC; void main(){ vec3 t = texture2D( tC, vR ).rgb; bool f = gl_FrontFacing; gl_FragColor = finish( shade( vP, normalize( f ? vN : -vN ), f ? t : vec3( .12 ), .16, .5, f ? .09 : 0., 0. ), vP, 1. ); }`;

function signTexture(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }

export class World {
  constructor(road, tex) {
    this.road = road; this.group = new THREE.Group(); this.group.matrixAutoUpdate = false; this.chunks = new Map(); this.k = null; this.lampList = []; this.heads = [];
    const t = (v) => ({ value: v });
    this.mat = {
      road: shader(roadVS, roadFS, { tC: t(tex.asphaltC), tN: t(tex.asphaltN), tH: t(tex.asphaltH) }), ground: shader(groundVS, groundFS, { tC: t(tex.grassC) }),
      solid: shader(solidVS, solidFS, {}, { side: THREE.DoubleSide }), tree: shader('uniform float uTime;\n' + treeVS, treeFS, { tC: t(tex.treesC), tN: t(tex.treesN) }, { side: THREE.DoubleSide }),
    };
    this.trees = tex.trees; this.anchor = { x: 0, y: 0, z: 0 };
    // деревья: один инстансный меш на весь видимый лес
    const q = new THREE.InstancedBufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3)); q.setIndex([0, 1, 2, 0, 2, 3]);
    this.maxT = 5200; q.setAttribute('iPos', new THREE.InstancedBufferAttribute(new Float32Array(this.maxT * 4), 4)); q.setAttribute('iT', new THREE.InstancedBufferAttribute(new Float32Array(this.maxT * 4), 4));
    this.forest = new THREE.Mesh(q, this.mat.tree); this.forest.frustumCulled = false; this.group.add(this.forest);
  }

  build(c) {
    const R = this.road, o = R.at(c * CHUNK), org = { x: o.x, y: o.y, z: o.z }, sc = scenery(c), rows = CHUNK / DS, tmp = {}, S0 = ((c * CHUNK) % 2400 + 2400) % 2400;
    const at = (s, d, y) => { R.point(c * CHUNK + s, d, y, tmp); return [tmp.x - org.x, tmp.y - org.y, tmp.z - org.z]; };
    const g = new THREE.Group(), ch = { g, org, sc, trees: [], lamps: [], c, sign: null };
    // --- лента: полотно и обочины
    const strip = (D, H, mat, flat) => {
      const p = [], n = [], r = [], ix = [], w = D.length;
      for (let j = 0; j <= rows; j++) for (let i = 0; i < w; i++) {
        const s = j * DS, d = D[i]; p.push(...at(s, d, H(d, c * CHUNK + s))); r.push(d, S0 + s);
        if (flat) n.push(0, 1, 0); else { const e = (H(d + 0.4, c * CHUNK + s) - H(d - 0.4, c * CHUNK + s)) / 0.8, h = tmp.h, l = Math.hypot(e, 1); n.push((-e * Math.cos(h)) / l, 1 / l, (e * Math.sin(h)) / l); }
        if (j && i) { const a = (j - 1) * w + i - 1, b = j * w + i - 1; ix.push(a, a + 1, b + 1, a, b + 1, b); }
      }
      const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); q.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); q.setAttribute('aR', new THREE.Float32BufferAttribute(r, 2)); q.setIndex(ix);
      g.add(new THREE.Mesh(q, mat));
    };
    strip([-17.9, -16.9, -13.85, -10.1, -6.35, -2.6, 0, 2.6, 6.35, 10.1, 13.85, 16.9, 17.9], () => 0, this.mat.road, true);
    const rel = (d, s) => { const a = Math.abs(d), e = a - 17.9; if (e <= 0) return 0; const n = Math.sin(s * 0.021 + a * 0.11 + (d > 0 ? 0 : 9)) + Math.sin(s * 0.0083 + a * 0.05); return -1.15 * Math.min(1, e / 4.2) ** 1.4 + Math.max(0, e - 6) * 0.055 + n * 0.45 * Math.min(1, e / 16); };
    strip([17.9, 19, 20.5, 22.1, 24, 27, 33, 42, 56, 78], rel, this.mat.ground); strip([-78, -56, -42, -33, -27, -24, -22.1, -20.5, -19, -17.9], rel, this.mat.ground);

    // --- ограждения, опоры, мосты
    const b = new Builder(), CON = [0.2, 0.2, 0.195], ZN = [0.24, 0.25, 0.26], DK = [0.05, 0.052, 0.055], mc = [0.75, 0.25, 0], mz = [0.42, 0.9, 0];
    const sweep = (prof, col, m, s0 = 0, s1 = CHUNK) => { for (let s = s0; s < s1; s += DS) for (let i = 0; i + 1 < prof.length; i++) { const [d0, y0] = prof[i], [d1, y1] = prof[i + 1]; b.quad(at(s, d0, y0), at(s + DS, d0, y0), at(s + DS, d1, y1), at(s, d1, y1), col, m); } };
    sweep([[-0.3, 0], [-0.3, 0.09], [-0.14, 0.34], [-0.085, 0.86], [0.085, 0.86], [0.14, 0.34], [0.3, 0.09], [0.3, 0]], CON, mc);
    const loc = (s, d) => { const q = R.point(c * CHUNK + s, d, 0, {}), cs = Math.cos(q.h), sn = Math.sin(q.h), X = q.x - org.x, Y = q.y - org.y, Z = q.z - org.z; return (x, y, z) => [X + x * cs + z * sn, Y + y, Z - x * sn + z * cs]; };
    for (const sd of [-1, 1]) {
      const e = PR.rail; sweep([[0, 0.45], [-0.045, 0.5], [0, 0.56], [0, 0.62], [-0.045, 0.68], [0, 0.74], [0.03, 0.75]].map(([d, y]) => [sd * (e + d), y]), ZN, mz);
      for (let s = 2; s < CHUNK; s += 4) { const f = loc(s, sd * (e + 0.09)); b.box(f, -0.03, 0.03, -0.3, 0.72, -0.05, 0.05, ZN, [0.6, 0.4, 0]); }
      for (let s = 5; s < CHUNK; s += 20) b.box(loc(s, sd * (e - 0.05)), -0.012, 0.012, 0.56, 0.66, -0.045, 0.045, sd > 0 ? [0.9, 0.9, 0.9] : [0.9, 0.2, 0.05], [0.5, 0, 0.35]);
      for (let s = 10; s < CHUNK; s += 20) b.box(loc(s, sd * 0.12), -0.012, 0.012, 0.6, 0.7, -0.05, 0.05, [0.9, 0.42, 0.05], [0.5, 0, 0.35]);
      if (sc.kind === 'wall') { // шумозащитные экраны
        for (let s = 0; s < CHUNK; s += 4) { const f = loc(s, sd * 20.4); b.box(f, -0.09, 0.09, -0.8, 4.3, -0.09, 0.09, ZN, [0.5, 0.5, 0]); }
        for (let y = 0; y < 5; y++) sweep([[sd * 20.4, y * 0.84 - 0.1], [sd * 20.36, y * 0.84 + 0.68]], y === 4 ? [0.09, 0.12, 0.14] : hash(sc.zone, 3) < 0.5 ? [0.1, 0.125, 0.115] : [0.13, 0.12, 0.105], y === 4 ? [0.12, 1, 0] : [0.7, 0.3, 0]);
      }
    }
    // фонари
    if (sc.lamps !== 'none') for (let s = LAMP_STEP / 2; s < CHUNK; s += LAMP_STEP) {
      const em = LAMP_COL[sc.lamps].toArray(), add = (d, y, sd) => { const f = loc(s, d), q = f(0, y, 0); ch.lamps.push({ p: q, kind: sc.lamps, w: sd }); b.box(f, -0.36, 0.36, y - 0.02, y + 0.09, -0.15, 0.15, DK, [0.5, 0.5, 0]); b.quad(f(-0.3, y - 0.025, -0.12), f(0.3, y - 0.025, -0.12), f(0.3, y - 0.025, 0.12), f(-0.3, y - 0.025, 0.12), em, [0.5, 0, 90]); };
      if (sc.twin) {
        const f = loc(s, 0); b.tube([f(0, 0.8, 0), f(0, 5, 0), f(0, 10.6, 0)], [0.12, 0.1, 0.07], ZN, mz);
        for (const q of [-1, 1]) { b.tube([f(0, 10.1, 0), f(q * 0.9, 10.75, 0), f(q * 2.5, 11, 0)], [0.05, 0.045, 0.04], ZN, mz, 6); add(q * 2.8, 11, 1); }
      } else for (const sd of [-1, 1]) {
        const f = loc(s + (sd < 0 ? LAMP_STEP / 2 - 0.01 : 0), sd * 18.2); b.tube([f(0, -0.4, 0), f(0, 5, 0), f(0, 10, 0), f(-sd * 0.5, 10.7, 0), f(-sd * 2.4, 11, 0)], [0.13, 0.1, 0.075, 0.06, 0.045], ZN, mz);
        const h = loc(s + (sd < 0 ? LAMP_STEP / 2 - 0.01 : 0), sd * 15.6), q = h(0, 11, 0); ch.lamps.push({ p: q, kind: sc.lamps, w: 1 }); b.box(h, -0.36, 0.36, 10.98, 11.09, -0.15, 0.15, DK, [0.5, 0.5, 0]); b.quad(h(-0.3, 10.975, -0.12), h(0.3, 10.975, -0.12), h(0.3, 10.975, 0.12), h(-0.3, 10.975, 0.12), em, [0.5, 0, 90]);
      }
    }
    if (sc.bridge) { // путепровод
      const f = loc(40, 0); b.box(f, -34, 34, 5.7, 7.1, -6, 6, CON, mc); b.box(f, -34, 34, 7.1, 8, -6, -5.8, CON, mc); b.box(f, -34, 34, 7.1, 8, 5.8, 6, CON, mc);
      for (const x of [-20.5, 0, 20.5]) for (const z of [-4, 0, 4]) b.tube([f(x, -1, z), f(x, 5.7, z)], 0.42, CON, mc, 12);
      for (const x of [-20.5, 0, 20.5]) b.box(f, x - 0.7, x + 0.7, 5.05, 5.7, -5.4, 5.4, CON, mc);
      for (const q of [-1, 1]) b.box(f, q > 0 ? 27 : -34, q > 0 ? 34 : -27, -1, 5.7, -6.4, 6.4, CON, mc);
      b.box(f, 9.4, 12.6, 5.95, 6.75, 6.02, 6.06, [0.5, 0.36, 0.02], [0.5, 0, 0.3]);
    }
    if (sc.gantry) { // рамка с указателем
      const f = loc(30, 0), P = [0.2, 0.21, 0.22]; for (const x of [0, 18.3]) b.tube([f(x, 0, 0), f(x, 8, 0)], 0.16, P, mz, 10);
      for (const [y, z] of [[6.7, -0.35], [6.7, 0.35], [7.7, -0.35], [7.7, 0.35]]) b.tube([f(0, y, z), f(18.3, y, z)], 0.055, P, mz, 6);
      for (let x = 0.6; x < 18; x += 1.4) { b.tube([f(x, 6.7, 0.35), f(x + 0.7, 7.7, 0.35)], 0.03, P, mz, 4); b.tube([f(x + 0.7, 7.7, 0.35), f(x + 1.4, 6.7, 0.35)], 0.03, P, mz, 4); }
      const [[A, ka], [B, kb]] = citiesAhead(c * CHUNK);
      this.sign(ch, [f(5.4, 5.5, 0.5), f(12.6, 5.5, 0.5), f(12.6, 8.5, 0.5), f(5.4, 8.5, 0.5)], 1024, 426, (x, w, h) => {
        x.fillStyle = '#0a5a36'; x.fillRect(0, 0, w, h); x.strokeStyle = '#fff'; x.lineWidth = 8; x.beginPath(); x.roundRect(14, 14, w - 28, h - 28, 26); x.stroke(); x.fillStyle = '#fff'; x.textBaseline = 'middle';
        x.font = '600 100px "Segoe UI", sans-serif'; x.fillText(A, 60, 128); x.fillText(B, 60, 300); x.textAlign = 'right'; x.fillText(String(Math.round(ka)), w - 190, 128); x.fillText(String(Math.round(kb)), w - 190, 300); const Y = A === 'Заправка' ? 128 : 300; x.fillStyle = '#1f5fbf'; x.beginPath(); x.roundRect(w - 156, Y - 54, 104, 104, 14); x.fill(); x.fillStyle = '#fff'; x.fillRect(w - 134, Y - 36, 40, 66); x.fillRect(w - 140, Y + 28, 52, 8); x.fillStyle = '#1f5fbf'; x.fillRect(w - 127, Y - 28, 26, 20); x.strokeStyle = '#fff'; x.lineWidth = 6; x.beginPath(); x.moveTo(w - 94, Y - 2); x.lineTo(w - 84, Y - 2); x.lineTo(w - 84, Y + 18); x.quadraticCurveTo(w - 76, Y + 30, w - 69, Y + 18); x.lineTo(w - 69, Y - 18); x.lineTo(w - 82, Y - 32); x.stroke();
      });
    }
    if (sc.sign) { // ограничение скорости
      const f = loc(12, 18.4); b.tube([f(0, -0.6, 0), f(0, 3.4, 0)], 0.04, ZN, mz, 6);
      this.sign(ch, [f(-0.45, 2.4, 0.06), f(0.45, 2.4, 0.06), f(0.45, 3.3, 0.06), f(-0.45, 3.3, 0.06)], 256, 256, (x) => { x.fillStyle = '#000'; x.clearRect(0, 0, 256, 256); x.fillStyle = '#c8161c'; x.beginPath(); x.arc(128, 128, 126, 0, 7); x.fill(); x.fillStyle = '#fff'; x.beginPath(); x.arc(128, 128, 98, 0, 7); x.fill(); x.fillStyle = '#111'; x.font = '700 ' + (sc.speed > 99 ? 96 : 118) + 'px "Segoe UI", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(String(sc.speed), 128, 134); });
    }
    if (c % 25 === 0 && c > 0) { // километровый столбик
      const f = loc(6, 18.6); b.tube([f(0, -0.6, 0), f(0, 2.2, 0)], 0.035, ZN, mz, 6); const km = kmAt(c * CHUNK);
      this.sign(ch, [f(-0.32, 1.7, 0.05), f(0.32, 1.7, 0.05), f(0.32, 2.2, 0.05), f(-0.32, 2.2, 0.05)], 256, 200, (x) => { x.fillStyle = '#0d3f9c'; x.fillRect(0, 0, 256, 200); x.fillStyle = '#fff'; x.font = '700 120px "Segoe UI", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(String(Math.round(km)), 128, 106); });
    }
    g.add(new THREE.Mesh(b.geometry(), this.mat.solid));

    // --- лес
    const wall = sc.kind === 'wall', field = sc.kind === 'field'; let id = 0;
    for (const sd of [-1, 1]) for (let row = 0; row < 7; row++) {
      if (wall && row < 1) continue; const step = field ? 26 : [3.4, 3.1, 3, 3.2, 3.8, 4.4, 5][row];
      for (let s = 0; s < CHUNK; s += step) {
        const k = c * 4096 + id++, r = (q) => hash(k, q + (sd > 0 ? 0 : 50)); if (r(0) < (field ? 0.35 : 0.14)) continue;
        const d = sd * (23.4 + row * 4.1 + (r(1) - 0.5) * 4.6 + (row ? 0 : 1)), ss = s + (r(2) - 0.5) * step, a = r(3);
        let tile = a < 0.17 ? 0 : a < 0.34 ? 1 : a < 0.5 ? 2 : a < 0.64 ? 3 : a < 0.7 ? 4 : a < 0.84 ? 5 : 6; if (row < 2 && r(5) < 0.5) tile = r(6) < 0.5 ? 5 : 6; if (row < 1 && r(7) < 0.16) tile = 7;
        const m = this.trees[tile], sz = tile === 7 ? 1 + r(4) * 0.5 : tile > 4 ? 0.55 + r(4) * 0.85 : 0.78 + r(4) * 0.42;
        if (sc.bridge && Math.abs(ss - 40) < 9 && Math.abs(d) < 38) continue; const p = at(ss, d, rel(d, c * CHUNK + ss) - 0.15); ch.trees.push(p[0], p[1], p[2], r(8), tile, m.w * sz, m.h * sz, r(9) < 0.5 ? -0.96 : 0.96);
      }
    }
    return ch;
  }

  sign(ch, [a, b, c, d], w, h, draw) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...d], 3)); g.setAttribute('aR', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2)); g.setIndex([0, 1, 2, 0, 2, 3]); g.computeVertexNormals();
    const m = shader(roadVS, signFS, { tC: { value: signTexture(w, h, draw) } }, { side: THREE.DoubleSide }); ch.g.add(new THREE.Mesh(g, m)); (ch.own ||= []).push(m);
  }

  drop(ch) { this.group.remove(ch.g); ch.g.traverse((o) => o.geometry?.dispose()); for (const m of ch.own || []) { m.uniforms.tC.value.dispose(); m.dispose(); } }

  /** s — положение машины на оси; M — матрица «мир → автомобиль» с двойной точностью относительно anchor. */
  update(s, car, camPos) {
    const k = Math.floor(s / CHUNK);
    let changed = false; if (!this.chunks.has(k)) this.k = null; // прыжок на другое место: строим всё сразу
    for (let c = k - BEHIND, made = 0; c <= k + AHEAD; c++) if (!this.chunks.has(c)) { if (this.k !== null && made++ > 0) break; const ch = this.build(c); ch.g.traverse((o) => o.layers.set(1)); this.chunks.set(c, ch); this.group.add(ch.g); changed = true; }
    for (const [c, ch] of this.chunks) if (c < k - BEHIND - 1 || c > k + AHEAD + 1) { this.drop(ch); this.chunks.delete(c); changed = true; }
    if (changed || this.k !== k) {
      this.k = k; const a = (this.anchor = this.chunks.get(k).org), P = this.forest.geometry.attributes.iPos, T = this.forest.geometry.attributes.iT; let n = 0; this.lampList = [];
      for (const ch of [...this.chunks.values()].sort((x, y) => x.c - y.c)) {
        const x = ch.org.x - a.x, y = ch.org.y - a.y, z = ch.org.z - a.z, q = ch.trees; ch.g.position.set(x, y, z); ch.g.updateMatrix();
        for (let i = 0; i < q.length && n < this.maxT; i += 8, n++) { P.setXYZW(n, q[i] + x, q[i + 1] + y, q[i + 2] + z, q[i + 3]); T.setXYZW(n, q[i + 4], q[i + 5], q[i + 6], q[i + 7]); }
        for (const l of ch.lamps) this.lampList.push({ p: new V3(l.p[0] + x, l.p[1] + y, l.p[2] + z), kind: l.kind, gap: ch.sc.twin ? LAMP_STEP : LAMP_STEP / 2 });
      }
      P.needsUpdate = T.needsUpdate = true; this.forest.geometry.instanceCount = n;
    }
    // матрица группы: обратная поза автомобиля относительно начала координат участка
    const a = this.anchor; this.group.matrix.copy(car.matrix(a)); this.group.matrixWorldNeedsUpdate = true; U.uUp.value.set(0, 1, 0).transformDirection(this.group.matrix);
    // ближайшие лампы — в шейдер
    const L = this.lampList, M = this.group.matrix; this.heads.length = 0; const near = [];
    for (const l of L) { const p = l.c ||= new V3(); p.copy(l.p).applyMatrix4(M); this.heads.push(l); const z = -p.z; if (z > -90 && z < 420) near.push([z < 0 ? -z * 2.2 : z, l, z]); }
    near.sort((x, y) => x[0] - y[0]);
    for (let i = 0; i < NL; i++) { const e = near[i], u = U.uLamp.value[i], c = U.uLampC.value[i]; if (!e) { u.w = 0; u.set(0, 1e4, 0, 0); continue; } const p = e[1].c, z = e[2]; u.set(p.x, p.y, p.z, LAMP_I[e[1].kind] * THREE.MathUtils.smoothstep(z, -90, -60) * (1 - THREE.MathUtils.smoothstep(z, 170, 230))); c.copy(LAMP_COL[e[1].kind]); }
    return scenery(k);
  }

  /** Близость моста над машиной: 1 — под путепроводом. */
  cover(s) { const c = Math.floor(s / CHUNK), sc = scenery(c); if (!sc.bridge) return 0; const x = Math.abs(s - (c * CHUNK + 40)); return x < 6.2 ? 1 : 0; }
}
