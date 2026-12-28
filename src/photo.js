// Режим «Фото»: та же сцена, но честная трассировка пути на WebGPU и шумоподавление OIDN.
import * as THREE from 'three/webgpu';
import { WebGPUPathTracer, OIDNDenoiser, TRANSMISSIVE_BACKGROUND_ENVIRONMENT } from 'three-gpu-pathtracer/webgpu';
import { GenerateMeshBVHWorker } from 'three-mesh-bvh/worker';
import { initUNetFromURL } from 'oidn-webgpu';

const $ = (s) => document.querySelector(s);
let ctx = null;

/** Та же балансировка рассеянного света, что и у запечённого освещения. */
function gradeEnv(E, L) {
  if (E.graded) return E.graded;
  const { fromHalfFloat: f, toHalfFloat: h } = THREE.DataUtils, src = E.hdr.image, half = src.data instanceof Uint16Array, d = new Uint16Array(src.data.length), s = L.sat ?? 1;
  for (let i = 0; i < d.length; i += 4) {
    const c = [0, 1, 2].map((k) => (half ? f(src.data[i + k]) : src.data[i + k])), l = c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
    for (let k = 0; k < 3; k++) d[i + k] = h(Math.min(60000, (l + (c[k] - l) * s) * L.gi[k]));
    d[i + 3] = h(1);
  }
  const t = new THREE.DataTexture(d, src.width, src.height, THREE.RGBAFormat, THREE.HalfFloatType);
  t.mapping = THREE.EquirectangularReflectionMapping; t.flipY = E.hdr.flipY; t.minFilter = t.magFilter = THREE.LinearFilter; t.colorSpace = E.hdr.colorSpace; t.needsUpdate = true;
  return (E.graded = t);
}

function buildScene(app, L) {
  const { cabin, cur, sun } = app, s = new THREE.Scene(), src = cabin.materials;
  for (const [id, mesh] of Object.entries(cabin.meshes)) {
    if (id === 'glass' || id === 'mirror') continue; // боковые стёкла почти не влияют на картинку, но сильно шумят
    const g = new THREE.BufferGeometry();
    for (const a of ['position', 'normal', 'uv']) g.setAttribute(a, mesh.geometry.attributes[a]);
    g.setIndex(mesh.geometry.index);
    const m = src[id].clone(); m.envMap = null; m.onBeforeCompile = () => {};
    if (id === 'crystal') { m.transparent = false; m.opacity = 1; m.depthWrite = true; m.transmission = 1; m.color.setRGB(0.95, 0.97, 1); m.clearcoat = 0; m.ior = 1.6; m.thickness = 0.02; m.side = THREE.FrontSide; }
    if (id === 'glassRoof') { m.depthWrite = true; m.opacity = 0.8; }
    s.add(new THREE.Mesh(g, m));
  }
  const k = cabin.group.userData.keys, km = new THREE.MeshStandardMaterial({ color: 0, roughness: 1, emissive: 0xffffff, emissiveMap: k.material.emissiveMap, emissiveIntensity: k.material.emissiveIntensity, alphaMap: k.material.emissiveMap, transparent: true });
  k.updateWorldMatrix(true, false); const kq = new THREE.Mesh(k.geometry.clone().applyMatrix4(k.matrixWorld), km); s.add(kq);
  // стёкла зеркал; наружные отражают только улицу, поэтому приводим её яркость к яркости фона
  for (const q of cabin.mirrors.list) { const m = src.mirror.clone(); m.onBeforeCompile = () => {}; m.envMap = null; m.color.multiplyScalar(q.userData.outside ? L.bg * 1.1 : 0.8); s.add(new THREE.Mesh(q.geometry, m)); }
  s.environment = gradeEnv(cur, L); s.environmentIntensity = 1;
  s.background = cur.bg; s.backgroundIntensity = cur.info.bgScale * L.bg;
  // контурная подсветка: те же точки, по которым её считает запекание (tools/build-model.mjs)
  const led = s.children.find((m) => m.material?.name === 'led'), lp = led.geometry.attributes.position, step = Math.max(1, Math.floor(lp.count / 72)), n = Math.ceil(lp.count / step);
  led.visibleToShadowRays = false;
  for (let i = 0; i < lp.count; i += step) { const l = new THREE.PointLight(src.led.emissive, src.led.emissiveIntensity / n, 0, 2); l.position.fromBufferAttribute(lp, i); s.add(l); }
  if (sun.visible) { const d = new THREE.DirectionalLight(sun.color, sun.intensity); d.position.fromArray(cur.info.sun.dir).multiplyScalar(6); s.add(d, d.target); }
  s.updateMatrixWorld(true);
  return s;
}

export async function openPhoto(app, L, { samples = 220, scale = 1 } = {}) {
  if (!navigator.gpu || !(await navigator.gpu.requestAdapter())) throw new Error('Для режима «Фото» нужен браузер с WebGPU: свежий Chrome или Edge.');
  const box = $('#shot'), msg = $('#shotmsg'), save = $('#shotsave');
  box.classList.add('on'); save.disabled = true; msg.textContent = 'Подготовка сцены…';
  if (ctx) { ctx.pt.dispose(); ctx.renderer.dispose(); ctx.renderer.domElement.remove(); ctx = null; }
  const renderer = new THREE.WebGPURenderer({ antialias: false, trackTimestamp: true, powerPreference: 'high-performance' });
  await renderer.init();
  renderer.toneMapping = THREE.AgXToneMapping; renderer.toneMappingExposure = L.exposure;
  renderer.setPixelRatio(1); renderer.setSize(Math.round(app.size.x * scale), Math.round(app.size.y * scale), false);
  box.prepend(renderer.domElement);
  const camera = app.camera.clone(); camera.clearViewOffset(); camera.updateMatrixWorld(true);
  const pt = new WebGPUPathTracer(renderer);
  pt.setBVHWorker(GenerateMeshBVHWorker);
  pt.maxBounces = 7; pt.maxSamples = samples; pt.filterGlossyFactor = 0.6; pt.clampIndirect = 6; pt.clampDirect = 6; pt.targetFrameTime = 40;
  pt.transmissiveBackground = TRANSMISSIVE_BACKGROUND_ENVIRONMENT;
  pt.setDenoiser(new OIDNDenoiser({ initUNetFromURL, auxWeightsUrl: new URL('assets/rt_hdr_alb_nrm.tza', document.baseURI).href }));
  ctx = { pt, renderer };
  const stage = { building: 'Строю сцену', compiling: 'Готовлю трассировку', rendering: 'Считаю свет', denoising: 'Убираю шум' };
  pt.addEventListener('progress', (e) => { app.photoState = e.stage; msg.textContent = `${stage[e.stage] || e.stage}${e.progress != null ? ` · ${Math.round(e.progress * 100)}%` : '…'}`; });
  let done = false, open = true, want = false;
  pt.addEventListener('complete', () => { done = true; app.photoDone = true; msg.textContent = 'Готово'; });
  app.photoDone = false; app.pt = pt;
  await pt.setScene(buildScene(app, L), camera);
  save.disabled = false;
  await new Promise((resolve) => {
    const close = () => { open = false; removeEventListener('keydown', key); resolve(); };
    const key = (e) => { if (e.key === 'Escape') close(); };
    addEventListener('keydown', key); $('#shotclose').onclick = close; app.photoClose = close;
    save.onclick = () => { want = true; };
    const loop = () => {
      if (!open) return;
      pt.renderSample();
      if (want) { want = false; const cv = document.createElement('canvas'), el = renderer.domElement; cv.width = el.width; cv.height = el.height; const c = cv.getContext('2d'); c.filter = 'url(#grade)'; c.drawImage(el, 0, 0); cv.toBlob((b) => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `geely-e8-${app.state.view}-${app.state.light}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }); }
      requestAnimationFrame(loop);
    };
    loop();
  });
  box.classList.remove('on');
  pt.dispose(); renderer.dispose(); renderer.domElement.remove(); ctx = null;
}
