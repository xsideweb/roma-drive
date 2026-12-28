import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { loadCabin, uniforms } from './cabin.js';
import { Post } from './post.js';
import { Rig, VIEWS } from './camera.js';
import './style.css';

const $ = (s) => document.querySelector(s);
const Q = new URLSearchParams(location.search);

// Свет: экспозиция, яркость фона, подсветка и экран (яркости относительные, как в HDR-панорамах)
export const LIGHTS = {
  day: { name: 'День', exposure: 8, bg: 0.42, led: 0.05, screen: 0.6, ui: 'day', sunK: 0.26, sunW: 0.55, soft: 0.006, gi: [1.36, 1.25, 1.12], sat: 0.45, wb: [1.02, 1, 0.97] },
  sunset: { name: 'Закат', exposure: 4.2, bg: 0.45, led: 0.3, screen: 0.55, ui: 'day', sunK: 1, sunW: 0, soft: 0.012, gi: [1.14, 1.04, 0.92], sat: 0.8, wb: [1, 1, 1] },
  night: { name: 'Ночь', exposure: 5, bg: 0.24, led: 1.25, screen: 0.3, ui: 'night', sunK: 0, soft: 0, gi: [0.6, 0.6, 0.62], sat: 0.8, wb: [1, 1, 1] },
};
export const AMBIENT = { ice: ['Ледяной', '#8fd0ff'], amber: ['Янтарь', '#ffb066'], violet: ['Фиолет', '#a98bff'], red: ['Красный', '#ff4a3a'], mint: ['Мята', '#74ffc8'] };
const STITCH = { graphite: ['Графит', 0.11, 0.108, 0.108], red: ['Красная', 0.36, 0.012, 0.012] };

const state = { view: Q.get('view') || 'driver', light: Q.get('light') || 'day', ambient: Q.get('ambient') || 'ice', stitch: Q.get('stitch') || 'graphite' };

const canvas = $('#view');
const renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance', antialias: false, preserveDrawingBuffer: true });
renderer.toneMapping = THREE.AgXToneMapping;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 1, 0.02, 60);
const post = new Post(renderer), rig = new Rig(camera, canvas);
const pmrem = new THREE.PMREMGenerator(renderer);
const sun = new THREE.DirectionalLight(0xffffff, 1);
sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); sun.shadow.bias = -0.00015; sun.shadow.normalBias = 0.0012; sun.shadow.radius = 1.6;
Object.assign(sun.shadow.camera, { left: -1.9, right: 1.9, top: 1.9, bottom: -1.9, near: 0.5, far: 12 });
sun.target.position.set(0, 0.6, 0.1);
scene.add(sun, sun.target);

const app = { scene, camera, renderer, state, sun, env: {}, frame: 0, ready: false, FRAMES: 64 };
window.__app = app;
let dirty = true;
const restart = () => { app.frame = 0; dirty = true; };

const progress = (p, s) => { $('#bar i').style.width = `${Math.round(p * 100)}%`; if (s) $('#stage').textContent = s; };

async function loadEnv(id) {
  if (app.env[id]) return app.env[id];
  const [hdr, bg] = await Promise.all([new HDRLoader().loadAsync(`assets/env_${id}.hdr`), new THREE.TextureLoader().loadAsync(`assets/bg_${id}.jpg`)]);
  hdr.mapping = bg.mapping = THREE.EquirectangularReflectionMapping;
  bg.colorSpace = THREE.SRGBColorSpace; bg.generateMipmaps = false; bg.minFilter = THREE.LinearFilter;
  return (app.env[id] = { hdr, bg, info: app.envs[id], pm: pmrem.fromEquirectangular(hdr).texture });
}

/** Снимает зонд отражений внутри салона в текущем свете. */
function captureProbe(E) {
  const rt = new THREE.WebGLCubeRenderTarget(1024, { type: THREE.HalfFloatType }), cube = new THREE.CubeCamera(0.03, 60, rt);
  cube.position.copy(uniforms.uProbe.value); scene.add(cube);
  const keep = scene.backgroundIntensity; scene.backgroundIntensity = E.info.bgScale;
  const tm = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping;
  scene.environment = E.pm;
  app.cabin.mirrors.live(false);
  let old = null;
  for (let i = 0; i < 2; i++) { cube.update(renderer, scene); const t = pmrem.fromCubemap(rt.texture); scene.environment = t.texture; old?.dispose(); old = t; }
  app.cabin.mirrors.live(true);
  app.probe?.dispose(); app.probe = old;
  renderer.toneMapping = tm; scene.backgroundIntensity = keep; scene.remove(cube); rt.dispose();
}

function placeSun(j = [0, 0]) {
  const d = new THREE.Vector3(...app.cur.info.sun.dir).normalize(), a = new THREE.Vector3(0, 1, 0).cross(d).normalize(), b = d.clone().cross(a);
  sun.position.copy(sun.target.position).addScaledVector(d, 6).addScaledVector(a, j[0] * 6).addScaledVector(b, j[1] * 6);
  sun.updateMatrixWorld(); renderer.shadowMap.needsUpdate = true;
}

function applyFx() {
  const L = LIGHTS[state.light], M = app.cabin.materials, led = new THREE.Color(AMBIENT[state.ambient][1]);
  M.led.emissive.copy(led); M.led.emissiveIntensity = L.led * 6; uniforms.uLed.value.copy(led).multiplyScalar(L.led * 6);
  const ui = app.cabin.screens[L.ui]; M.screen.emissiveMap = ui; M.screen.emissiveIntensity = L.screen; uniforms.uScr.value.copy(ui.avg).multiplyScalar(L.screen);
  M.keys.emissiveIntensity = L.screen * 0.9; M.lamp.emissiveIntensity = 0;
  const [, ...c] = STITCH[state.stitch]; M.thread.color.setRGB(...c); M.threadD.color.setRGB(...c.map((x) => x * 0.68)); M.belt.color.setRGB(...(state.stitch === 'red' ? [0.2, 0.006, 0.007] : [0.013, 0.013, 0.013]));
}

async function setLight(id) {
  state.light = id;
  const E = await loadEnv(id), L = LIGHTS[id]; if (state.light !== id) return;
  app.cur = E;
  scene.background = E.bg; scene.backgroundIntensity = E.info.bgScale * L.bg;
  for (const m of Object.values(app.cabin.meshes)) m.geometry.setAttribute('aIrr', m.userData.sets[id]);
  const s = E.info.sun; sun.visible = !!s && L.sunK > 0;
  if (sun.visible) { const [r, g, b] = s.irradiance, k = Math.max(r, g, b); sun.color.setRGB(r / k, g / k, b / k).lerp(new THREE.Color(1, 1, 1), L.sunW); sun.intensity = k * L.sunK; placeSun(); }
  app.cabin.materials.paint.envMap = E.pm;
  uniforms.uOuter.value = E.pm; uniforms.uOutK.value = L.bg * 1.1; // снаружи отражения той же яркости, что и фон
  uniforms.uOutLod.value = Math.log2(E.pm.image?.width || 256) - 3;
  uniforms.uGI.value.set(...L.gi); uniforms.uSat.value = L.sat ?? 1;
  applyFx();
  renderer.toneMappingExposure = L.exposure; post.out.uniforms.wb.value.set(...L.wb);
  captureProbe(E);
  restart();
}

function refreshFx() { applyFx(); captureProbe(app.cur); restart(); }

function resize() {
  const w = innerWidth, h = innerHeight, d = +Q.get('dpr') || Math.min(devicePixelRatio, 2);
  renderer.setPixelRatio(d); renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  const s = renderer.getDrawingBufferSize(new THREE.Vector2()); post.setSize(s.x, s.y); app.size = s; restart();
}

const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };

let last = performance.now();
function tick(now) {
  requestAnimationFrame(tick);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (app.paused || !app.ready) return;
  if (rig.update(dt)) app.frame = 0, dirty = true;
  if (app.frame >= app.FRAMES) return;
  const n = app.frame, { x: w, y: h } = app.size, soft = LIGHTS[state.light].soft;
  if (n > 0) {
    camera.setViewOffset(w, h, halton(n, 2) - 0.5, halton(n, 3) - 0.5, w, h);
    if (sun.visible) { const r = Math.sqrt(halton(n, 5)) * soft, a = halton(n, 7) * Math.PI * 2; placeSun([r * Math.cos(a), r * Math.sin(a)]); app.sunJ = true; }
  } else { camera.clearViewOffset(); if (app.sunJ) { if (sun.visible) placeSun(); app.sunJ = false; } }
  if (n === 0) app.cabin.mirrors.update(renderer, scene, camera);
  post.render(scene, camera, n); app.frame++; dirty = false;
}

// ---------- интерфейс
function buildUI() {
  const seg = (el, items, key, on) => {
    el.innerHTML = '';
    for (const [id, name, sw] of items) {
      const b = document.createElement('button'); b.type = 'button'; b.dataset.id = id;
      if (sw) { b.className = 'sw'; b.style.setProperty('--c', sw); b.title = name; b.setAttribute('aria-label', name); } else b.textContent = name;
      b.onclick = () => { on(id); mark(); }; el.append(b);
    }
    const mark = () => el.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.id === state[key]));
    mark();
  };
  seg($('#views'), Object.entries(VIEWS).map(([k, v]) => [k, v.name]), 'view', (id) => { state.view = id; rig.go(id); });
  seg($('#lights'), Object.entries(LIGHTS).map(([k, v]) => [k, v.name]), 'light', (id) => { state.light = id; setLight(id); });
  seg($('#ambient'), Object.entries(AMBIENT).map(([k, v]) => [k, v[0], v[1]]), 'ambient', (id) => { state.ambient = id; refreshFx(); });
  seg($('#stitch'), Object.entries(STITCH).map(([k, v]) => [k, v[0]]), 'stitch', (id) => { state.stitch = id; refreshFx(); });
  $('#photo').onclick = () => photo();
  addEventListener('keydown', (e) => { if (e.key === 'h' || e.key === 'р') document.body.classList.toggle('clean'); });
}

async function photo(opts) {
  if (app.paused) return;
  camera.clearViewOffset(); app.paused = true;
  try { const { openPhoto } = await import('./photo.js'); await openPhoto(app, LIGHTS[state.light], opts); }
  catch (e) { console.error(e); $('#toast').textContent = e.message; $('#toast').classList.add('on'); setTimeout(() => $('#toast').classList.remove('on'), 6000); }
  app.paused = false; restart();
}

Object.assign(app, { photo, setLight, go: (id, inst = true) => { state.view = id; rig.go(id, inst); restart(); }, rig, uniforms, post, LIGHTS, restart, refreshFx,
  look: (eye, at, fov = 60) => { VIEWS._ = { name: '', eye, at, fov }; rig.go('_', true); restart(); } });

(async () => {
  try {
    if (Q.has('clean')) document.body.classList.add('clean');
    addEventListener('resize', resize); resize();
    progress(0.02, 'Загрузка модели');
    app.envs = await (await fetch('assets/envs.json')).json();
    app.cabin = await loadCabin((p) => progress(0.02 + p * 0.78));
    scene.add(app.cabin.group);
    progress(0.85, 'Свет и отражения');
    await new Promise((r) => { THREE.DefaultLoadingManager.onLoad = r; setTimeout(r, 6000); });
    await setLight(state.light);
    buildUI(); rig.go(state.view, true);
    app.ready = true; progress(1);
    document.body.classList.add('ready');
  } catch (e) { console.error(e); $('#stage').textContent = 'Не удалось запустить: ' + e.message; }
})();
requestAnimationFrame(tick);
