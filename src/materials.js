// Материалы салона: CC0-сканы (кожа, замша, ковролин) + процедурные карты (шпон, перфорация, лента ремня).
import * as THREE from 'three';

const MAX_ANISO = 16;
const loader = new THREE.TextureLoader();

function tex(url, rep, srgb = false) {
  const t = loader.load(url);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rep, rep);
  t.anisotropy = MAX_ANISO;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function dataTex(size, fn, { srgb = false, rep = [1, 1], rot = 0 } = {}) {
  const [w, h] = size, d = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = fn(x, y), i = (y * w + x) * 4;
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
  }
  const t = new THREE.DataTexture(d, w, h);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  t.anisotropy = MAX_ANISO; t.repeat.set(...rep); t.rotation = rot;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

/** Карта нормалей из функции высоты (бесшовная). */
function normalTex(size, height, k, opt) {
  const [w, h] = size, H = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) H[y * w + x] = height(x, y);
  const at = (x, y) => H[((y + h) % h) * w + ((x + w) % w)];
  return dataTex(size, (x, y) => {
    const dx = (at(x - 1, y) - at(x + 1, y)) * k, dy = (at(x, y - 1) - at(x, y + 1)) * k, l = Math.hypot(dx, dy, 1);
    return [(dx / l * 0.5 + 0.5) * 255, (dy / l * 0.5 + 0.5) * 255, (1 / l * 0.5 + 0.5) * 255];
  }, opt);
}

// периодический 2D-шум
function noise2(seed) {
  const r = (i) => { const s = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453; return s - Math.floor(s); };
  return (x, y, px, py) => {
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, m = (a, b) => ((a % b) + b) % b;
    const q = (i, j) => r(m(x0 + i, px) + m(y0 + j, py) * 57.31 + 1), sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    return (q(0, 0) * (1 - sx) + q(1, 0) * sx) * (1 - sy) + (q(0, 1) * (1 - sx) + q(1, 1) * sx) * sy;
  };
}

function woodMaps(rot) {
  const n = noise2(3), W = 1024, H = 1024;
  const g = (x, y) => {
    const u = x / W, v = y / H + 0.006 * (n(u * 3, 1.5, 3, 8) - 0.5);
    let s = 0;
    s += 0.34 * n(u * 3, v * 46, 3, 46) + 0.3 * n(u * 6, v * 128, 6, 128) + 0.36 * n(u * 14, v * 300, 14, 300);
    const pore = n(u * 22, v * 230, 22, 230) > 0.8 ? 1 : 0;
    return [s, pore];
  };
  const cache = new Float32Array(W * H * 2);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const [s, p] = g(x, y); cache[(y * W + x) * 2] = s; cache[(y * W + x) * 2 + 1] = p; }
  const o = { rep: [2.4, 9], rot };
  const c = (x, y) => [cache[(y * W + x) * 2], cache[(y * W + x) * 2 + 1]];
  return {
    map: dataTex([W, H], (x, y) => { const [s, p] = c(x, y), k = 63 + (s - 0.5) * 44 - p * 8; return [k * 1.05, k * 1.0, k * 0.955]; }, { ...o, srgb: true }),
    roughnessMap: dataTex([W, H], (x, y) => { const [s, p] = c(x, y), k = 255 * (0.62 + 0.16 * (0.5 - s) + 0.16 * p); return [k, k, 0]; }, o),
    normalMap: normalTex([W, H], (x, y) => { const [s, p] = c(x, y); return s * 0.8 - p * 0.35; }, 1.1, o),
  };
}

export function createMaterials() {
  const A = 'assets/tex/', P = THREE.MeshPhysicalMaterial, S = THREE.MeshStandardMaterial;
  const nl = tex(A + 'leather_n.jpg', 5), rl = tex(A + 'leather_r.jpg', 5);
  const ns = tex(A + 'suede_n.jpg', 7), rs = tex(A + 'suede_r.jpg', 7), nh = tex(A + 'suede_n.jpg', 4.2);
  const nc = tex(A + 'carpet_n.jpg', 6), cc = tex(A + 'carpet_c.jpg', 6, true);
  const v2 = (x) => new THREE.Vector2(x, x);
  // замшевый «начёс»: крупные мягкие пятна
  const nz = noise2(9);
  const nap = dataTex([512, 512], (x, y) => { const u = x / 512, v = y / 512, k = 0.42 * nz(u * 5, v * 5, 5, 5) + 0.3 * nz(u * 14, v * 14, 14, 14) + 0.28 * nz(u * 90, v * 90, 90, 90), q = 178 + 77 * k; return [q, q, q]; }, { srgb: true, rep: [3.1, 3.1] });
  // мелкая шагрень пластика
  const grain = normalTex([512, 512], (x, y) => { const u = x / 512, v = y / 512; return nz(u * 80, v * 80, 80, 80) + 0.5 * nz(u * 170, v * 170, 170, 170); }, 1.5, { rep: [9, 9] });
  // перфорация сеток динамиков
  const hole = (x, y, n, r) => { const s = 512 / n, row = Math.floor(y / s), cx = ((x / s + (row % 2) * 0.5) % 1) - 0.5, cy = (y / s - row) - 0.5; return Math.min(1, Math.max(0, (Math.hypot(cx, cy) - r) * 9)); };
  const perfC = dataTex([512, 512], (x, y) => { const k = 255 * (0.08 + 0.92 * hole(x, y, 16, 0.24)); return [k, k, k]; }, { srgb: true, rep: [28, 28] });
  const perfN = normalTex([512, 512], (x, y) => hole(x, y, 16, 0.24), 1.6, { rep: [28, 28] });
  // тканая лента ремня
  const weave = (x, y) => Math.abs(Math.sin(((x + y * 0.5) / 512) * Math.PI * 32)) * 0.6 + Math.abs(Math.sin((y / 512) * Math.PI * 64)) * 0.4;
  const beltN = normalTex([512, 512], weave, 2.2, { rep: [14, 14] });
  // соты резинового коврика
  const matH = (x, y) => { const s = 512 / 8, row = Math.floor(y / s), cx = ((x / s + (row % 2) * 0.5) % 1) - 0.5, cy = (y / s - row) - 0.5; return Math.min(1, Math.max(0, (0.44 - Math.max(Math.abs(cx), Math.abs(cx) * 0.5 + Math.abs(cy) * 0.9)) * 10)); };
  const matN = normalTex([512, 512], (x, y) => 1 - matH(x, y), 2.4, { rep: [9, 9] });
  const matC = dataTex([512, 512], (x, y) => { const k = 90 + 120 * (1 - matH(x, y)); return [k, k, k]; }, { srgb: true, rep: [9, 9] });

  const col = (r, g = r, b = r) => new THREE.Color().setRGB(r, g, b);
  const M = {
    shell: new S({ color: 0x000000, roughness: 1 }),
    leather: new P({ color: col(0.0165, 0.0165, 0.0172), roughness: 1.62, roughnessMap: rl, normalMap: nl, normalScale: v2(0.9), specularIntensity: 0.75, ior: 1.46 }),
    dashTop: new P({ color: col(0.0155, 0.0155, 0.0162), roughness: 0.82, normalMap: nl, normalScale: v2(0.6), specularIntensity: 0.55 }),
    suede: new P({ color: col(0.026, 0.026, 0.0275), map: nap, roughness: 0.96, normalMap: ns, normalScale: v2(0.8), roughnessMap: rs, sheen: 1, sheenColor: col(0.05, 0.05, 0.054), sheenRoughness: 0.55, specularIntensity: 0.35 }),
    headliner: new P({ color: col(0.028, 0.028, 0.0295), map: nap, roughness: 1, normalMap: nh, normalScale: v2(0.5), sheen: 1, sheenColor: col(0.05, 0.05, 0.053), sheenRoughness: 0.6, specularIntensity: 0.25 }),
    plastic: new P({ color: col(0.0135, 0.0135, 0.014), roughness: 0.7, normalMap: grain, normalScale: v2(0.6), specularIntensity: 0.6 }),
    rubber: new S({ color: col(0.01), roughness: 0.8 }),
    carpet: new P({ color: col(0.14, 0.13, 0.115), map: cc, roughness: 1, normalMap: nc, normalScale: v2(1), specularIntensity: 0.15 }),
    mat: new P({ color: col(0.022), map: matC, roughness: 0.72, normalMap: matN, normalScale: v2(1), specularIntensity: 0.6 }),
    black: new S({ color: col(0.004), roughness: 0.7 }),
    gloss: new P({ color: col(0.004, 0.004, 0.0045), roughness: 0.07, clearcoat: 1, clearcoatRoughness: 0.02 }),
    chrome: new P({ color: col(0.62, 0.62, 0.64), metalness: 1, roughness: 0.2 }),
    chromeB: new P({ color: col(0.8, 0.8, 0.82), metalness: 1, roughness: 0.09 }),
    satin: new P({ color: col(0.36, 0.36, 0.375), metalness: 1, roughness: 0.36 }),
    mirror: new P({ color: col(0.86, 0.88, 0.88), metalness: 1, roughness: 0.0 }),
    speaker: new P({ color: col(0.034), map: perfC, normalMap: perfN, normalScale: v2(0.9), roughness: 0.5, metalness: 0.3 }),
    thread: new S({ color: col(0.11, 0.108, 0.108), roughness: 0.62 }),
    threadD: new S({ color: col(0.075, 0.074, 0.075), roughness: 0.65 }),
    belt: new P({ color: col(0.013), roughness: 0.5, normalMap: beltN, normalScale: v2(0.9), sheen: 0.6, sheenColor: col(0.05), sheenRoughness: 0.4 }),
    red: new P({ color: col(0.42, 0.012, 0.012), roughness: 0.35 }),
    wood: new P({ ...woodMaps(0), normalScale: v2(0.45), specularIntensity: 0.6 }),
    woodZ: new P({ ...woodMaps(Math.PI / 2 - 0.1), normalScale: v2(0.45), specularIntensity: 0.6 }),
    screen: new P({ color: 0x000000, roughness: 0.09, clearcoat: 1, clearcoatRoughness: 0.03, emissive: 0xffffff, emissiveIntensity: 1 }),
    led: new S({ color: 0x050505, roughness: 0.5, emissive: 0xffffff, emissiveIntensity: 1 }),
    lamp: new S({ color: 0xbbbbbb, roughness: 0.35, emissive: 0xffe2c0, emissiveIntensity: 0.0 }),
    paint: new P({ color: col(0.03, 0.032, 0.035), metalness: 0.7, roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.03 }),
    crystal: new P({ color: col(0.93, 0.96, 1), roughness: 0, transmission: 1, thickness: 0.018, ior: 1.6, specularIntensity: 1 }),
    glass: new P({ color: col(0.02, 0.028, 0.026), roughness: 0.0, transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide }),
    glassRoof: new P({ color: col(0.004, 0.008, 0.0065), roughness: 0.0, transparent: true, opacity: 0.74, depthWrite: false, side: THREE.DoubleSide }),
  };
  M.gloss.envMapIntensity = 1;
  for (const k in M) M[k].name = k;
  return M;
}
