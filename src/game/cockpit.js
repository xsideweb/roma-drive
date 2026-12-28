// Кабина в игре: та же модель салона, разобранная на слои.
//   слой 0 — салон, 1 — мир, 2 — наружные детали (капот, зеркала, щётки; видны сквозь мокрое стекло), 3 — то, что видно в салонном зеркале
import * as THREE from 'three';
import { loadCabin, uniforms } from '../cabin.js';
import { railX, railY, belt } from '../../model/cabin.js';
import { RainGlass, WIPERS, glassMaterial } from './glass.js';
import { U } from './glsl.js';
import { TOUCH } from './device.js';

const lerp = THREE.MathUtils.lerp, V3 = THREE.Vector3;

/** Отрезает от меша треугольники, центр которых проходит проверку, и возвращает их новым мешем. */
function extract(mesh, test, inv) {
  const g = mesh.geometry, p = g.attributes.position.array, ix = g.index.array, keep = [], out = [];
  for (let i = 0; i < ix.length; i += 3) { const a = ix[i] * 3, b = ix[i + 1] * 3, c = ix[i + 2] * 3; (test((p[a] + p[b] + p[c]) / 3, (p[a + 1] + p[b + 1] + p[c + 1]) / 3, (p[a + 2] + p[b + 2] + p[c + 2]) / 3) ? out : keep).push(ix[i], ix[i + 1], ix[i + 2]); }
  if (!out.length) return null;
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(keep), 1));
  const map = new Map(), q = new THREE.BufferGeometry(), id = new Uint32Array(out.length); out.forEach((v, i) => { let k = map.get(v); if (k === undefined) map.set(v, (k = map.size)); id[i] = k; });
  for (const name in g.attributes) { const A = g.attributes[name], n = A.itemSize, arr = new A.array.constructor(map.size * n); for (const [v, k] of map) for (let j = 0; j < n; j++) arr[k * n + j] = A.array[v * n + j]; q.setAttribute(name, A.isFloat16BufferAttribute ? new THREE.Float16BufferAttribute(arr, n) : new THREE.BufferAttribute(arr, n)); }
  q.setIndex(new THREE.BufferAttribute(id, 1)); if (inv) q.applyMatrix4(inv);
  const m = new THREE.Mesh(q, mesh.material); m.name = mesh.name; m.castShadow = mesh.castShadow; m.receiveShadow = mesh.receiveShadow; return m;
}

/** Наружный материал: не смазывается движением (альфа кадра мира — множитель смаза). */
function still(mat, tweak) {
  const m = mat.clone(), prev = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  m.onBeforeCompile = (s, r) => { prev.call(m, s, r); s.fragmentShader = s.fragmentShader.replace('#include <dithering_fragment>', 'gl_FragColor.a = 0.;'); }; m.customProgramCacheKey = () => key + 'still'; tweak?.(m); return m;
}

export const WIND_LEN = 0.925;
/** Точка лобового стекла: X, Y — метры по стеклу; off — отступ наружу. */
export function windPoint(X, Y, off = 0, o = new V3()) {
  const v = Y / WIND_LEN, z = lerp(-1.15, -0.355, v), s = X / railX(THREE.MathUtils.clamp(z, -1.15, -0.355)), c = 1 - s * s;
  return o.set(X, railY(z) + 0.012 + 0.028 * c + off * 0.87, z - lerp(0.17, 0.075, v) * c - off * 0.5);
}

export async function createCockpit(renderer, comp, onProgress) {
  const cabin = await loadCabin(onProgress), { group, meshes, materials: M, mirrors } = cabin, root = new THREE.Group(); root.add(group);
  for (const m of Object.values(meshes)) { m.geometry.setAttribute('aIrr', m.userData.sets.night); m.userData.sets = null; }
  // --- руль: всё, что лежит в объёме обода и ступицы
  const W = new THREE.Matrix4().compose(new V3(-0.37, 0.662, -0.385), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.42, 0, 0)), new V3(1, 1, 1)), Wi = W.clone().invert(), t = new V3();
  const wheel = new THREE.Group(), pivot = new THREE.Group(); W.decompose(pivot.position, pivot.quaternion, pivot.scale); pivot.add(wheel); root.add(pivot);
  const inWheel = (x, y, z) => { t.set(x, y, z).applyMatrix4(Wi); return Math.abs(t.x) < 0.21 && Math.abs(t.y) < 0.18 && t.z > -0.0285 && t.z < 0.07; };
  for (const k of ['leather', 'suede', 'thread', 'satin', 'gloss', 'chrome', 'chromeB']) { const e = extract(meshes[k], inWheel, Wi); if (e) { e.castShadow = k === 'leather' || k === 'suede'; wheel.add(e); } }
  // --- педали
  const pedals = [[-0.33, 0.2, -0.9, 0.06, 0.05], [-0.215, 0.13, -0.88, 0.04, 0.1]].map(([x, y, z, hx, hy]) => { const g = new THREE.Group(), top = new V3(x, y + 0.22, z - 0.06), T = new THREE.Matrix4().makeTranslation(-top.x, -top.y, -top.z); g.position.copy(top); for (const k of ['satin', 'rubber']) { const e = extract(meshes[k], (a, b, c) => Math.abs(a - x) < hx && Math.abs(b - y) < hy && Math.abs(c - z) < 0.09, T); if (e) g.add(e); } root.add(g); return g; });
  // --- наружное
  const ext = new THREE.Group(); root.add(ext);
  const outside = { paint: () => true, gloss: (x, y) => Math.abs(x) > 0.785 && y > 0.6, plastic: (x, y) => Math.abs(x) > 0.785 && y > 0.72, black: (x, y, z) => (Math.abs(x) > 0.79 && y > 0.7) || (z < -1.02 && y > 0.7 && (y < 0.772 || z < -1.24)) };
  for (const k in outside) { const e = extract(meshes[k], outside[k]); if (!e) continue; e.material = still(M[k], (m) => { if (k === 'paint') { m.color.setRGB(0.012, 0.0125, 0.014); m.roughness = 0.3; m.metalness = 0.4; } }); e.castShadow = k === 'paint'; ext.add(e); }
  // --- щётки
  const bladeM = still(M.plastic, (m) => { m.color.setRGB(0.012, 0.012, 0.013); m.roughness = 0.45; m.normalMap = null; });
  const nB = 22, blades = WIPERS.map(() => { const g = new THREE.BufferGeometry(), n = (nB + 1) * 4 + 12 * 4; for (const [k, c] of [['position', 3], ['normal', 3], ['uv', 2], ['aIrr', 3], ['aFx', 2]]) g.setAttribute(k, new THREE.Float32BufferAttribute(new Float32Array(n * c).fill(k === 'aIrr' ? 0.05 : 0), c)); const ix = []; for (const [b, m] of [[0, nB], [(nB + 1) * 4, 11]]) for (let i = 0; i < m; i++) for (let k = 0; k < 4; k++) { const a = b + i * 4 + k, c = b + i * 4 + ((k + 1) % 4); ix.push(a, c, c + 4, a, c + 4, a + 4); } g.setIndex(ix); const m = new THREE.Mesh(g, bladeM); m.frustumCulled = false; ext.add(m); return m; });
  const p0 = new V3(), p1 = new V3(), u = new V3(), w = new V3();
  function poseBlades(ang) {
    WIPERS.forEach((q, k) => {
      const P = blades[k].geometry.attributes.position, N = blades[k].geometry.attributes.normal, a = ang[k], put = (i, base, X, Y, dirA, hw, h0, h1) => {
        const c = Math.cos(dirA), s = Math.sin(dirA), X2 = [[-hw, h0], [hw, h0], [hw * 0.6, h1], [-hw * 0.6, h1]]; X2.forEach(([d, h], j) => { windPoint(X - s * d, Y + c * d, h, p0); P.setXYZ(base + i * 4 + j, p0.x, p0.y, p0.z); u.set(-s * Math.sign(d) * (j < 2 ? 0.8 : 0.5), c * Math.sign(d) * 0.5 + (j < 2 ? -0.1 : 0.7), j < 2 ? 0 : -0.5).normalize(); N.setXYZ(base + i * 4 + j, u.x, u.y, u.z); });
      };
      for (let i = 0; i <= nB; i++) { const r = lerp(q.r0, q.r1, i / nB), tip = Math.min(1, Math.min(i, nB - i) / 2 + 0.35); put(i, 0, q.x + Math.cos(a) * r, q.y + Math.sin(a) * r, a, 0.0055 * tip + (Math.abs(i - nB / 2) < 2 ? 0.004 : 0), 0.001, 0.016 * tip + 0.004); }
      // поводок идёт от оси к середине щётки чуть под углом
      const mid = lerp(q.r0, q.r1, 0.5), ox = -Math.sin(a) * -0.03, oy = Math.cos(a) * -0.03; for (let i = 0; i < 12; i++) { const f = i / 11, r = mid * f, b = (1 - f) * 1; put(i, (nB + 1) * 4, q.x + Math.cos(a) * r + ox * b, q.y + Math.sin(a) * r + oy * b, a, lerp(0.011, 0.006, f), 0.016, 0.026 + 0.008 * Math.sin(f * 3)); }
      P.needsUpdate = N.needsUpdate = true;
    });
  }
  poseBlades([0.035, 0.035]);

  // --- стёкла с дождём
  meshes.glass.visible = false;
  const surf = (nu, nv, f) => { const g = new THREE.PlaneGeometry(1, 1, nu, nv), P = g.attributes.position, q = g.attributes.uv; for (let i = 0; i < P.count; i++) { f(q.getX(i), q.getY(i), t); P.setXYZ(i, t.x, t.y, t.z); } g.computeVertexNormals(); return g; };
  const glasses = {
    front: { rg: new RainGlass(renderer, { w: 2048, h: 1280, hw: [railX(-1.15), railX(-0.355)], len: WIND_LEN, max: TOUCH ? 1800 : 3800, tilt: 0.49, rate: 330, wipers: WIPERS, flow: (v) => [0, 0.0066 * v * v] }), geo: surf(48, 28, (a, b, o) => { const z = lerp(-1.15, -0.355, b); windPoint((2 * a - 1) * railX(z), b * WIND_LEN, 0, o); }) },
  };
  for (const s of [-1, 1]) glasses[s < 0 ? 'left' : 'right'] = {
    // у бокового стекла X — вдоль кузова (вперёд +), поток сносит капли назад
    rg: new RainGlass(renderer, { w: 2048, h: 512, hw: [0.725, 0.725], len: 0.36, max: TOUCH ? 700 : s < 0 ? 1700 : 1200, tilt: 0.88, rate: 270, flow: (v) => [-0.018 * v * v, 0.0072 * v * v] }),
    geo: surf(30, 12, (a, b, o) => { const z = lerp(0.45, -1.0, a); o.set(s * lerp(0.782, railX(z) + 0.022, b), lerp(belt(z) - 0.02, railY(z), b), z); }),
  };
  for (const k in glasses) { const G = glasses[k]; G.mat = glassMaterial(G.rg, comp); G.mesh = new THREE.Mesh(G.geo, G.mat); G.mesh.renderOrder = -1; root.add(G.mesh); }

  // --- слои
  root.traverse((o) => o.layers.set(0)); ext.traverse((o) => o.layers.set(2)); for (const i of [0, 2]) mirrors.list[i].layers.set(2);
  const back = extract(meshes.leather, (x, y, z) => z > 0.2 && y > 0.68); if (back) { back.castShadow = false; back.layers.set(0); back.layers.enable(3); root.add(back); }
  for (const k of ['headliner', 'suede']) meshes[k].layers.enable(3); meshes.glassRoof.layers.enable(3);
  for (const k in meshes) meshes[k].castShadow = ['shell', 'headliner', 'dashTop', 'plastic', 'black'].includes(k);

  // --- всё, что за спиной водителя, рисуется только когда он туда смотрит (или видно в зеркале)
  const behind = back ? [back] : []; for (const k in meshes) { const m = meshes[k]; if (!m.visible || ['shell', 'headliner', 'mirror', 'screen', 'keys', 'glassRoof'].includes(k)) continue; const e = extract(m, (x, y, z) => z > 0.17); if (!e) continue; e.castShadow = false; e.layers.mask = m.layers.mask; e.renderOrder = m.renderOrder; m.layers.disable(3); root.add(e); behind.push(e); }
  let shown = true; const showBehind = (on) => { if (on !== shown) { shown = on; for (const m of behind) on ? m.layers.enable(0) : m.layers.disable(0); } };

  // --- свет двух ближайших фонарей с настоящими тенями
  const lights = [0, 1].map(() => { const l = new THREE.DirectionalLight(0xffffff, 0); l.castShadow = true; l.shadow.mapSize.set(1536, 1536); l.shadow.bias = -0.0006; l.shadow.normalBias = 0.004; l.shadow.radius = 2.4; Object.assign(l.shadow.camera, { left: -1.7, right: 1.7, top: 1.7, bottom: -1.7, near: 0.5, far: 9 }); l.target.position.set(0, 0.7, 0.05); l.layers.enableAll(); root.add(l, l.target); return l; });

  return { cabin, root, ext, wheel, pedals, glasses, poseBlades, showBehind, lights, M, mirrors, uniforms };
}

/** Окружение для бликов: ночная дымка с рядами ламп и чёрная земля. */
export function nightEnv(pmrem) {
  const s = new THREE.Scene(), g = new THREE.SphereGeometry(40, 32, 24), m = new THREE.ShaderMaterial({ side: THREE.BackSide, vertexShader: 'varying vec3 d; void main(){ d = normalize( position ); gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1. ); }', fragmentShader: 'varying vec3 d; void main(){ vec3 n = normalize( d ); vec3 c = mix( vec3( .05, .055, .068 ), vec3( .16, .14, .12 ), exp( -abs( n.y - .03 ) * 6. ) ); c *= smoothstep( -.12, .05, n.y ) * .9 + .1; gl_FragColor = vec4( c, 1. ); }' });
  s.add(new THREE.Mesh(g, m)); const l = new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 6.2, 3.4) });
  for (let i = 0; i < 7; i++) { const q = new THREE.Mesh(new THREE.SphereGeometry(0.35 + i * 0.01, 10, 8), l); q.position.set(-4, 5.5, -6 - i * 5).multiplyScalar(1); s.add(q); if (i < 3) { const b = q.clone(); b.position.z = 6 + i * 5; s.add(b); } }
  return pmrem.fromScene(s, 0.01).texture;
}

export { U };
