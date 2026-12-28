// Салон Geely Galaxy E8 — процедурная модель по фото-референсам.
// Метры. x — вправо, y — вверх, −z — вперёд. y = 0 — пол. Левый руль.
import * as THREE from 'three';
import { V, clamp, lerp, smooth, gauss, curve1, spline, grid, prism, box, rectPts, sweep, oval, tube, lathe, implicitDist, pad, stitches, shapeOf, Builder } from './geo.js';

const M = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V(1, 1, 1));
const along = (dir, p) => new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir.clone().normalize()), V(1, 1, 1));
const range = (n, f) => Array.from({ length: n }, (_, i) => f(n > 1 ? i / (n - 1) : 0, i));

// --- несущие линии кузова -------------------------------------------------
export const railX = curve1([[-1.14, 0.765], [-0.8, 0.7], [-0.45, 0.625], [-0.1, 0.575], [0.3, 0.553], [0.75, 0.553], [1.2, 0.568], [1.6, 0.607], [2.05, 0.67]]);
export const railY = curve1([[-1.14, 0.745], [-0.8, 0.93], [-0.45, 1.09], [-0.1, 1.178], [0.3, 1.21], [0.75, 1.2], [1.2, 1.13], [1.6, 0.995], [2.05, 0.82]]);
export const belt = (z) => 0.735 + 0.012 * (z + 0.7);
const crown = (x, z) => 1 - clamp(Math.abs(x) / railX(z)) ** 2;
const roofY = (x, z) => railY(z) + 0.04 * crown(x, z);
const doorX = (y) => 0.742 + (0.72 - y) * 0.02;

/** Контур со скруглениями, равномерно разбитый на n точек. */
const contour = (pts, n) => { const p = shapeOf(pts).getSpacedPoints(n); p.length = n; return p.map((q) => [q.x, q.y]); };
/** Идеально плоская пластина: без фасок и сглаживания нормалей, поэтому отражение не искажается. */
const flatGlass = (c, k, z) => { const g = new THREE.ShapeGeometry(new THREE.Shape(c.map(([x, y]) => new THREE.Vector2(x * k, y * k)))); g.translate(0, 0, z); return g; };

function body(b) {
  // внешняя оболочка: не пропускает свет, снаружи не видна
  b.both('shell', box(0.82, 0.34, 0.4, 0.03, 0.77, 3.5, 0.002, 'x'), { edge: 0.2 });
  b.add('shell', box(0, -0.035, 0.4, 1.66, 0.03, 3.5, 0.002), { edge: 0.2 });
  b.add('shell', box(0, 0.36, -1.35, 1.66, 0.8, 0.03, 0.002, 'z'), { edge: 0.2 });
  b.add('shell', box(0, 0.39, 2.12, 1.66, 0.86, 0.03, 0.002, 'z'), { edge: 0.2 });

  // стойка А + боковая дуга крыши
  const rail = range(110, (t) => { const z = lerp(-1.16, 2.06, t); return V(railX(z), railY(z), z); });
  b.both('headliner', sweep(rail, (t) => oval(lerp(0.05, 0.036, smooth(0.1, 0.4, t)), 0.02, 18, 3), () => V(-0.75, -0.66, 0)));
  // стойка B
  const bp = spline([V(0.748, 0.64, 0.475), V(0.712, 0.86, 0.475), V(0.64, 1.06, 0.472), V(0.556, 1.2, 0.468)], 30);
  b.both('headliner', sweep(bp, (t) => oval(lerp(0.068, 0.058, t), 0.02, 20, 4), () => V(-1, -0.35, 0)));
  b.both('plastic', box(0.745, 0.35, 0.475, 0.05, 0.66, 0.145, 0.012, 'y'));
  // стойка С
  b.both('headliner', grid(24, 14, (u, v) => { const z = lerp(1.36, 2.08, u); return V(lerp(0.755, railX(z) - 0.005, v) - 0.012 * Math.sin(v * Math.PI), lerp(0.66, railY(z), v), z); }, { face: V(-1, 0, 0) }));
  b.both('plastic', sweep(range(8, (t) => { const z = lerp(1.37, 1.37, t); return V(lerp(0.752, railX(z), t), lerp(0.7, railY(z), t), z + 0.012); }), () => oval(0.022, 0.014, 12, 4), () => V(-1, -0.3, 0)));

  // потолок с проёмом панорамы
  const zF = (x) => -0.36 - 0.07 * crown(x, -0.36), zR = (x) => 1.41 + 0.05 * crown(x, 1.4);
  const se = (a, p) => { const c = Math.cos(a), s = Math.sin(a), k = (Math.abs(c) ** p + Math.abs(s) ** p) ** (-1 / p); return [c * k, s * k]; };
  const G = { x: 0.425, z0: -0.02, z1: 1.16 };
  b.add('headliner', grid(160, 24, (u, v) => {
    const a = u * Math.PI * 2, [ox, oz] = se(a, 40), [ix, iz] = se(a, 9);
    const k = Math.min(1, v / 0.88), lip = Math.max(0, v - 0.88) / 0.12;
    const oX = ox * 0.985, zz = lerp(zF(oX * 0.6), zR(oX * 0.6), (oz + 1) / 2);
    const x = lerp(oX * (railX(zz) - 0.012), ix * (G.x + 0.004 * lip), k), z = lerp(zz, lerp(G.z0, G.z1, (iz + 1) / 2) + iz * 0.004 * lip, k);
    const e = gauss(v, 0.05);
    return V(x, roofY(x, z) - 0.012 + 0.03 * lip * lip + 0.012 * e, z);
  }, { closeU: true, face: V(0, -1, 0) }));
  b.add('glassRoof', grid(30, 50, (u, v) => { const x = lerp(-0.45, 0.45, u), z = lerp(-0.045, 1.185, v); return V(x, roofY(x, z) + 0.016, z); }, { face: V(0, -1, 0) }), { edge: 0.1 });
  // передняя кромка потолка
  b.add('headliner', sweep(range(50, (t) => { const x = lerp(-0.6, 0.6, t), z = zF(x) - 0.004; return V(x, roofY(x, z) + 0.004, z); }), () => oval(0.02, 0.014, 12, 2.4), () => V(0, -1, 0)));
  b.add('headliner', sweep(range(50, (t) => { const x = lerp(-0.57, 0.57, t), z = zR(x) + 0.004; return V(x, roofY(x, z) + 0.002, z); }), () => oval(0.022, 0.014, 12, 2.4), () => V(0, -1, 0)));

  // стёкла
  b.add('glass', grid(40, 24, (u, v) => { const s = 2 * u - 1, z = lerp(-1.15, -0.355, v), c = 1 - s * s; return V(s * railX(z), railY(z) + 0.012 + 0.028 * c, z - lerp(0.17, 0.075, v) * c); }, { face: V(0, 0, 1) }), { edge: 0.2 });
  b.add('glass', grid(40, 20, (u, v) => { const s = 2 * u - 1, z = lerp(1.41, 2.05, v), c = 1 - s * s; return V(s * railX(z), railY(z) + 0.012 + 0.036 * c, z + 0.05 * c); }, { face: V(0, 0, -1) }), { edge: 0.2 });
  const side = (z0, z1) => grid(24, 12, (u, v) => { const z = lerp(z0, z1, u); return V(lerp(0.782, railX(z) + 0.022, v), lerp(belt(z) - 0.02, railY(z), v), z); }, { face: V(-1, 0, 0) });
  b.both('glass', side(-1.0, 0.45), { edge: 0.2 });
  b.both('glass', side(0.5, 1.37), { edge: 0.2 });
  // треугольник зеркала
  b.both('plastic', grid(12, 8, (u, v) => { const z = lerp(-1.14, -0.83, u); return V(lerp(0.77, railX(z), v) - 0.004, lerp(belt(z) - 0.03, railY(z), v), z); }, { face: V(-1, 0, 0) }));
  b.both('plastic', sweep([V(0.768, belt(-0.83) - 0.01, -0.822), V(0.735, 0.83, -0.822), V(0.7, 0.92, -0.818)], () => oval(0.011, 0.01, 10, 3), () => V(-1, 0, 0)));
  // подоконная линия с уплотнителем
  const bl = (z0, z1) => range(40, (t) => { const z = lerp(z0, z1, t); return V(0.772, belt(z) - 0.012, z); });
  b.both('plastic', sweep(bl(-1.2, 1.42), () => oval(0.036, 0.014, 16, 3.5), () => V(0, 1, 0)));
  b.both('rubber', sweep(range(40, (t) => { const z = lerp(-0.84, 1.36, t); return V(0.779, belt(z) + 0.004, z); }), () => oval(0.005, 0.006, 8), () => V(0, 1, 0)));

  // полка за задним рядом
  b.add('carpet', box(0, 0.82, 1.86, 1.36, 0.02, 0.5, 0.004));
  // пол и моторный щит
  b.add('carpet', grid(40, 90, (u, v) => { const s = v * 3.3, x = lerp(-0.77, 0.77, u); const z = -1.32 + s; return V(x, 0.36 * smooth(-0.86, -1.32, z) + (z > 0.86 ? 0.02 * smooth(0.86, 0.95, z) : 0), z); }, { face: V(0, 1, 0) }));
  b.both('plastic', grid(14, 16, (u, v) => V(0.744, lerp(0, 0.74, v), lerp(-1.32, -0.69, u)), { face: V(-1, 0, 0) }));
  b.both('plastic', prism('x', [[-0.72, 0], [1.4, 0], [1.4, 0.075, 0.02], [-0.72, 0.075, 0.02]], 0.68, 0.76, { bevel: 0.012 }));

  // козырьки, плафон, зеркало
  for (const s of [-1, 1]) {
    b.add('headliner', prism('y', rectPts(0.38, 0.135, 0.022), -0.009, 0.009, { bevel: 0.007, bs: 4 }), { m: M(s * 0.315, 1.142, -0.255, -0.2, 0, s * -0.06) });
    b.add('chrome', prism('y', rectPts(0.3, 0.003, 0.001), -0.001, 0.001, { bevel: 0.0004 }), { m: M(s * 0.315, 1.131, -0.2, -0.2, 0, s * -0.06) });
  }
  b.add('headliner', prism('y', [[-0.13, -0.09, 0.05], [0.13, -0.09, 0.05], [0.095, 0.09, 0.05], [-0.095, 0.09, 0.05]], -0.016, 0.012, { bevel: 0.01, bs: 4, cs: 12 }), { m: M(0, 1.166, -0.17, -0.17) });
  b.add('gloss', prism('y', rectPts(0.17, 0.045, 0.022), -0.019, -0.01, { bevel: 0.002, cs: 12 }), { m: M(0, 1.166, -0.155, -0.17) });
  for (const x of [-0.058, 0.058]) b.add('lamp', lathe([[0, -0.0205], [0.012, -0.0205], [0.0135, -0.018], [0, -0.018]], 32), { m: M(x, 1.166, -0.155, -0.17) });
  b.add('plastic', prism('y', [[-0.075, -0.06, 0.02], [0.075, -0.06, 0.02], [0.06, 0.06, 0.02], [-0.06, 0.06, 0.02]], -0.02, 0.02, { bevel: 0.01 }), { m: M(0, 1.135, -0.4, -0.45) });
  b.add('plastic', tube(spline([V(0, 1.12, -0.415), V(0, 1.09, -0.405), V(0, 1.066, -0.385)], 10), 0.009, 12));
  // безрамочное: тёмный клиновидный корпус и плоское стекло, повёрнутое на водителя
  const mm = M(-0.004, 1.046, -0.372, 0.065, -0.285, 0), mo = [[-0.112, -0.034, 0.013], [0.112, -0.034, 0.013], [0.124, 0.034, 0.013], [-0.124, 0.034, 0.013]];
  const mc = contour(mo, 120);
  b.add('gloss', grid(120, 5, (u, v) => { const [x, y] = mc[Math.round(u * 120) % 120], [k, z] = [[0.955, 0], [0.985, -0.0003], [0.997, -0.0016], [1, -0.004], [1, -0.007]][Math.round(v * 4)]; return V(x * k, y * k, z); }, { closeU: true, face: V(0, 0, 1) }), { m: mm });
  b.add('plastic', grid(120, 16, (u, v) => { const [x, y] = mc[Math.round(u * 120) % 120], a = (v * Math.PI) / 2, k = Math.cos(a) ** 0.55; return V(x * k, y * k + 0.006 * v, -0.007 - 0.024 * Math.sin(a)); }, { closeU: true }), { m: mm });
  b.add('mirror', flatGlass(mc, 0.957, 0.0002), { m: mm });
  // ручки над дверями
  for (const z of [0.0, 0.86]) {
    const p = spline([V(-0.004, 0.012, -0.095), V(-0.02, -0.004, -0.082), V(-0.028, -0.012, -0.04), V(-0.028, -0.012, 0.04), V(-0.02, -0.004, 0.082), V(-0.004, 0.012, 0.095)], 36).map((q) => q.add(V(railX(z) - 0.03, railY(z) - 0.012, z)));
    if (z > 0.5) b.both('headliner', sweep(p, () => oval(0.011, 0.006, 12, 3), () => V(-0.7, -0.7, 0)));
    else b.add('headliner', sweep(p, () => oval(0.011, 0.006, 12, 3), () => V(-0.7, -0.7, 0)));
  }

  // капот и наружные зеркала
  b.add('paint', grid(60, 40, (u, v) => { const s = 2 * u - 1, z = lerp(-1.33, -2.5, v); return V(s * lerp(0.78, 0.7, v), 0.775 - 0.16 * v ** 1.7 - 0.03 * s * s + 0.012 * gauss(Math.abs(s) - 0.62, 0.12), z - 0.12 * (1 - s * s) * (1 - v * 0.5)); }, { face: V(0, 1, 0) }), { edge: 0.12 });
  b.add('black', grid(40, 6, (u, v) => { const s = 2 * u - 1, c = 1 - s * s; return V(s * 0.79, 0.735 + 0.03 * c - 0.01 * v, lerp(-1.1, -1.42, v) - 0.15 * c); }, { face: V(0, 1, 0) }), { edge: 0.1 });
  // наружные зеркала: обтекаемый корпус со скошенным внешним краем, стекло утоплено и плоское
  const MO = [[0, 0, 0.028], [0.15, 0.008, 0.03], [0.2, 0.084, 0.018], [0.182, 0.112, 0.022], [0.05, 0.136, 0.03], [0.004, 0.098, 0.03]], px = 0.1, py = 0.068, NM = 140;
  for (const s of [-1, 1]) {
    // углы стекла посчитаны так, чтобы с места водителя была видна дорога сзади
    const [gy, gx, hy] = s < 0 ? [0.214, -0.062, 0.2] : [-0.424, -0.05, -0.335];
    const c = contour(MO, NM).map(([x, y]) => [s * (x - px), y - py]), at = (i) => c[i % NM], H = M(s * 0.942, 0.838, -0.77, -0.05, hy);
    const ring = [[0.93, -0.024], [0.945, -0.003], [0.955, -0.0008], [0.985, 0], [0.997, -0.0015], [1, -0.005]];
    b.add('gloss', grid(NM, 6, (u, v) => { const [x, y] = at(Math.round(u * NM)), [k, z] = ring[Math.round(v * 5)]; return V(x * k, y * k, z); }, { closeU: true, face: V(0, 0, 1) }), { m: H });
    b.add('paint', grid(NM, 24, (u, v) => { const [x, y] = at(Math.round(u * NM)), a = (v * Math.PI) / 2, k = Math.cos(a) ** 0.7; return V(x * k - s * 0.022 * v, y * k - 0.008 * v, -0.005 - 0.088 * Math.sin(a)); }, { closeU: true }), { m: H });
    b.add('black', flatGlass(c, 0.94, -0.023), { m: H });
    b.add('mirror', flatGlass(c, 0.935, -0.0115), { m: M(s * 0.942, 0.838, -0.77, gx, gy) });
    b.add('plastic', sweep(spline([V(s * 0.765, 0.735, -0.87), V(s * 0.805, 0.747, -0.868), V(s * 0.845, 0.765, -0.864), V(s * 0.88, 0.79, -0.86)], 18), (t) => oval(lerp(0.05, 0.034, t), lerp(0.018, 0.014, t), 20, 2.8), () => V(0, 1, 0)));
  }
  // борт снаружи: его видно в боковых зеркалах
  b.both('paint', grid(60, 20, (u, v) => { const z = lerp(-1.3, 2.3, u), y = lerp(belt(z) - 0.004, 0.1, v), k = smooth(1.2, 2.3, z); return V(lerp(0.8, 0.905, Math.sin(Math.min(1, v * 1.7) * Math.PI / 2)) - 0.012 * gauss(v - 0.62, 0.12) - 0.09 * k, y, z); }, { face: V(1, 0, 0) }), { edge: 0.12 });
  b.both('paint', grid(24, 12, (u, v) => { const z = lerp(1.36, 2.12, u); return V(lerp(0.8, railX(z) + 0.028, v), lerp(belt(z) - 0.006, railY(z) + 0.012, v), z); }, { face: V(1, 0, 0) }), { edge: 0.12 });
  b.both('paint', grid(70, 6, (u, v) => { const z = lerp(-1.16, 2.06, u); return V(railX(z) + lerp(0.03, -0.012, v), railY(z) + lerp(-0.014, 0.03, v), z); }, { face: V(0.8, 0.6, 0) }), { edge: 0.12 });
  b.both('gloss', grid(6, 14, (u, v) => { const z = lerp(0.41, 0.54, u); return V(lerp(0.792, railX(z) + 0.026, v), lerp(belt(z) - 0.006, railY(z), v), z); }, { face: V(1, 0, 0) }), { edge: 0.12 });
}

function speaker(b, x, y, z, r, saucer) {
  const at = M(x, y, z);
  b.add('chrome', lathe([[0, 0.001], [r * 1.18, 0.001], [r * 1.2, 0.0025], [r * 1.12, 0.004], [r * 0.7, 0.004], [0, 0.004]], 72), { m: at });
  b.add('gloss', lathe([[0, 0.003], [r * 0.62, 0.003], [r * 0.78, 0.013], [0, 0.013]], 64), { m: at });
  b.add('chrome', lathe([[0, 0.0125], [r * 0.95, 0.0125], [r * 1.005, 0.0145], [r * 0.985, 0.0165], [0, 0.0165]], 72), { m: at });
  b.add('speaker', lathe([[0, 0.0225], [r * 0.4, 0.0224], [r * 0.75, 0.021], [r * 0.93, 0.0185], [r * 0.97, 0.016], [0, 0.016]], 64, { crease: 1.2 }), { m: at });
  if (!saucer) return;
  const s = M(x, y - 0.052, z);
  b.add('satin', lathe([[0, 0], [r * 0.5, 0.0015], [r * 1.1, 0.009], [r * 1.38, 0.017], [r * 1.4, 0.0195], [r * 1.34, 0.021], [0, 0.021]], 80, { crease: 0.5 }), { m: s });
  for (let i = 0; i < 40; i++) { const a = (i / 40) * Math.PI * 2; b.add('black', prism('y', rectPts(r * 0.42, 0.0012, 0.0004, r * 1.05, 0), 0.0195, 0.0215, { bevel: 0, cs: 1 }), { m: M(x, y - 0.052, z, 0, a) }); }
  b.add('led', sweep(range(64, (t, i) => V(x + Math.cos(i / 64 * Math.PI * 2) * r * 1.02, y - 0.0275, z + Math.sin(i / 64 * Math.PI * 2) * r * 1.02)), () => oval(0.0014, 0.0014, 6), () => V(0, 1, 0), { closed: true }));
}

function dash(b) {
  const X = 0.742;
  b.add('dashTop', prism('x', [[-1.4, 0.7], [-1.4, 0.752], [-1.05, 0.795, 0.1], [-0.82, 0.822, 0.05], [-0.776, 0.812, 0.014], [-0.756, 0.655], [-1.2, 0.6]], -0.592, 0.592, { bevel: 0.006 }));
  // «крылья» с парящими динамиками
  b.both('dashTop', prism('x', [[-1.16, 0.712], [-1.16, 0.742, 0.02], [-0.86, 0.79, 0.08], [-0.69, 0.786, 0.02], [-0.672, 0.766, 0.012], [-0.7, 0.756, 0.01], [-0.84, 0.752]], 0.585, X, { bevel: 0.008, bs: 4 }));
  b.both('plastic', box(0.665, 0.7, -0.875, 0.155, 0.13, 0.05, 0.006, 'x'));
  for (const s of [-1, 1]) speaker(b, s * 0.667, 0.7885, -0.765, 0.042, true);
  speaker(b, 0, 0.822, -0.835, 0.042, false);
  // проекция HUD
  const hud = M(-0.37, 0.795, -0.975, 0.1);
  b.add('dashTop', prism('y', rectPts(0.35, 0.215, 0.03), 0, 0.044, { bevel: 0.008, bs: 4, holes: [rectPts(0.275, 0.13, 0.014, 0, -0.012)] }), { m: hud });
  b.add('black', prism('y', rectPts(0.29, 0.15, 0.01), -0.004, 0.012, { bevel: 0.001 }), { m: hud });
  // обдув стекла
  b.add('black', prism('y', rectPts(0.9, 0.022, 0.01), 0, 0.0015, { bevel: 0.0005 }), { m: M(0.0, 0.776, -1.21, 0.115) });
  for (let i = 0; i < 70; i++) b.add('plastic', prism('y', rectPts(0.0025, 0.022, 0), 0.001, 0.003, { bevel: 0 }), { m: M(lerp(-0.44, 0.44, i / 69), 0.776, -1.21, 0.115) });

  // экран 45"
  const sm = M(0, 0.747, -0.738, -0.17);
  b.add('gloss', prism('z', rectPts(1.146, 0.176, 0.007), -0.013, 0, { bevel: 0.0016, bs: 3 }), { m: sm });
  const g = new THREE.PlaneGeometry(1.134, 0.1635, 56, 8); g.userData.keepUV = true;
  b.add('screen', g, { m: sm.clone().multiply(M(0, 0, 0.0004)) });

  // мягкая полка под экраном + двойная строчка
  b.add('leather', prism('x', [[-0.8, 0.655], [-0.745, 0.6625], [-0.634, 0.6555, 0.02], [-0.624, 0.633, 0.012], [-0.652, 0.621, 0.004], [-0.8, 0.621]], -X, X, { bevel: 0.003, cs: 12 }), { edge: 0.045 });
  for (const z of [-0.6605, -0.654]) {
    const y = lerp(0.6625, 0.6555, (z + 0.745) / 0.111);
    const p = range(200, (t) => V(lerp(-X + 0.005, X - 0.005, t), y, z));
    b.add('thread', stitches(p, p.map(() => V(0, 1, 0.06)), { len: 0.0046, gap: 0.002 }));
  }
  // щелевой дефлектор
  b.add('black', box(0, 0.612, -0.74, 2 * X, 0.024, 0.08, 0.001, 'x'));
  for (let i = 0; i < 124; i++) b.add('plastic', box(lerp(-0.735, 0.735, i / 123), 0.612, -0.683, 0.0016, 0.02, 0.036, 0, 'y', { bevel: 0 }));
  b.add('chrome', box(0, 0.6135, -0.667, 2 * X, 0.0016, 0.003, 0.0005, 'x', { bevel: 0 }));

  // планка под дерево
  b.add('wood', prism('x', [[-0.76, 0.603], [-0.622, 0.5965, 0.012], [-0.602, 0.5865, 0.008], [-0.604, 0.5715, 0.006], [-0.632, 0.566, 0.006], [-0.76, 0.572]], -X, X, { bevel: 0.002, cs: 10 }), { edge: 0.045 });
  b.add('led', sweep(range(60, (t) => V(lerp(-0.725, 0.725, t), 0.5645, -0.648)), () => oval(0.0022, 0.0018, 6), () => V(0, -1, 0)));

  // нижняя часть торпедо
  b.add('plastic', prism('x', [[-1.31, 0.572], [-0.665, 0.566, 0.02], [-0.672, 0.49, 0.05], [-0.8, 0.34, 0.08], [-1.0, 0.27, 0.05], [-1.31, 0.25]], -X, X, { bevel: 0.003, cs: 10 }));
  for (const [x, w] of [[0, 0.32], [0.55, 0.2], [-0.62, 0.17]]) {
    const m = M(x, 0.527, -0.6645, 0.08);
    b.add('black', prism('z', rectPts(w, 0.02, 0.008), -0.004, 0.002, { bevel: 0.0008 }), { m });
    for (let i = 0; i < w / 0.011; i++) b.add('plastic', prism('z', rectPts(0.0022, 0.017, 0), 0, 0.0035, { bevel: 0 }), { m: m.clone().multiply(M(-w / 2 + 0.008 + i * 0.0108, 0, 0)) });
  }
  // линия перчаточного ящика
  b.add('black', prism('z', rectPts(0.44, 0.0016, 0), -0.002, 0.0012, { bevel: 0 }), { m: M(0.44, 0.492, -0.672, 0.0) });
}

function wheel(b) {
  const W = M(-0.37, 0.662, -0.385, -0.42), at = (m) => W.clone().multiply(m);
  const n = V(0, 0, 1).transformDirection(W), c = V(-0.37, 0.662, -0.385);
  // «штурвал»: две рукояти и плоская нижняя перекладина, верх открыт
  const half = [[0.1, 0.046], [0.128, 0.0535], [0.156, 0.0565], [0.1765, 0.045], [0.185, 0.018], [0.184, -0.03], [0.179, -0.08], [0.168, -0.12], [0.146, -0.145], [0.112, -0.1535], [0.06, -0.1555]];
  const NR = 230, path = spline([...half, [0, -0.156], ...half.map(([x, y]) => [-x, y]).reverse()].map(([x, y]) => V(x, y, 0)), NR);
  const nr = path.map((p, i) => { const T = path[Math.min(NR - 1, i + 1)].clone().sub(path[Math.max(0, i - 1)]).normalize(); return V(-T.y, T.x, 0); });
  const RA = 0.0158, RB = 0.0188, RP = 2.5, cut = 0.42; // полуглубина, полуширина, форма сечения, граница двух материалов
  b.add(null, sweep(path, (t) => { const k = lerp(0.5, 1, smooth(0, 0.085, Math.min(t, 1 - t))); return oval(RA * lerp(0.8, 1, k), RB * k, 40, RP); }, (t) => nr[Math.round(t * (NR - 1))], { split: (u) => (Math.sin(u * Math.PI * 2) > cut ? 'suede' : 'leather') }), { m: W });
  const so = RB * cut ** (2 / RP), sz = RA * Math.sqrt(1 - cut * cut) ** (2 / RP);
  const seam = path.map((q, i) => q.clone().addScaledVector(nr[i], so).add(V(0, 0, sz + 0.0001))).slice(24, -24);
  b.add('thread', stitches(seam, seam.map((_, i) => V(0, 0, 1).addScaledVector(nr[i + 24], 0.45).normalize()), { len: 0.0044, gap: 0.0026, r: 0.0005 }), { m: W });
  // подушка безопасности: широкая, с плоской верхней кромкой
  const air = pad({ H: 0.13, W: curve1([[0, 0.066], [0.03, 0.082], [0.075, 0.0915], [0.105, 0.09], [0.13, 0.08]]), Tf: 0.024, Tb: 0.024, n: 5, nEnd: 3.4, nT: 2.4, nf: 100, nb: 24, nh: 80, front: (x) => 0.007 * (1 - (x / 0.1) ** 2) });
  b.add('leather', air.geos.leather, { m: at(M(0, -0.062, 0.004, 0, Math.PI)) });
  for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) b.add('chromeB', prism('z', rectPts(0.0146, 0.0108, 0.0016), 0, 0.0018, { bevel: 0.0005, cs: 3 }), { m: at(M((i - 1) * 0.0157, 0.0035 + j * 0.0119, 0.0341)) });
  // боковины и гранёные блоки кнопок
  const web = [[0.06, 0.056, 0.004], [0.112, 0.0605, 0.02], [0.168, 0.0645, 0.012], [0.18, 0.03, 0.01], [0.18, -0.07, 0.004], [0.166, -0.062, 0.02], [0.136, -0.05, 0.03], [0.06, -0.056, 0.004]];
  const P = [[0.084, 0.044, 0.006], [0.128, 0.047, 0.009], [0.1535, 0.026, 0.009], [0.1555, 0.002, 0.009], [0.134, -0.036, 0.009], [0.09, -0.041, 0.006]];
  const cx = 0.12, cy = 0.004, inset = (k) => P.map(([x, y, r]) => [cx + (x - cx) * k, cy + (y - cy) * k, r * 0.85]);
  for (const s of [-1, 1]) {
    const F = (p) => (s > 0 ? p : p.map(([x, y, r]) => [-x, y, r]).reverse()), Z = (x, y, z, tilt = 0) => at(M(s * x, y, z, 0, 0, s * tilt));
    b.add('leather', prism('z', F(web), -0.02, 0.0125, { bevel: 0.006, bs: 5, cs: 12 }), { m: W });
    b.add('satin', prism('z', F(P), -0.008, 0.0195, { bevel: 0.0018, bs: 4, holes: [F(inset(0.89))], cs: 8 }), { m: W });
    b.add('gloss', prism('z', F(inset(0.915)), -0.006, 0.0148, { bevel: 0.001, cs: 8 }), { m: W });
    // клавиша из трёх секций у подушки
    for (const [k, h] of [[-1, 0.0172], [0, 0.0172], [1, 0.0172]]) b.add('satin', prism('z', rectPts(0.0135, h, k ? 0.003 : 0.0006), 0, 0.0058, { bevel: 0.0007, cs: 6 }), { m: Z(0.1035, 0.0035, 0.0142, 0.1).multiply(M(0, k * 0.0175, 0)) });
    // круглая сенсорная площадка
    const T = Z(0.1335, 0.006, 0.0148).multiply(M(0, 0, 0, Math.PI / 2));
    b.add('chrome', lathe([[0.0136, 0], [0.0143, 0.0014], [0.0137, 0.0022], [0.0129, 0.0014], [0.0136, 0]], 56), { m: T });
    b.add('gloss', lathe([[0, 0.0008], [0.0062, 0.001], [0.0072, 0.0026], [0.0116, 0.0032], [0.0128, 0.0018], [0.0128, 0], [0, 0]], 48), { m: T });
    b.add('satin', lathe([[0, 0], [0.0042, 0], [0.004, 0.0024], [0, 0.0028]], 36), { m: T });
  }
  // колонка и подрулевые рычаги
  const col = (d) => c.clone().addScaledVector(n, -d);
  b.add('plastic', sweep(range(14, (t) => col(lerp(0.03, 0.36, t))), (t) => oval(lerp(0.052, 0.082, smooth(0, 0.6, t)), lerp(0.042, 0.066, t), 24, 2.8), () => V(0, 1, 0)));
  for (const s of [-1, 1]) {
    const o = col(0.085).add(V(s * 0.082, 0.03, 0)), d = V(s, 0.12, 0.14).normalize(), p = (k) => o.clone().addScaledVector(d, k);
    b.add('plastic', sweep([p(0), p(0.05), p(0.1), p(0.112)], (t) => oval(0.0105, lerp(0.0125, 0.0105, t), 18, 2.4), () => V(0, 1, 0)));
    const prof = [[0, 0.112], [0.0125, 0.112]];
    for (let i = 0; i < 9; i++) prof.push([0.0138, 0.114 + i * 0.0022], [0.013, 0.1151 + i * 0.0022]);
    prof.push([0.0138, 0.135], [0.0132, 0.138], [0.0105, 0.1395], [0.0095, 0.1385], [0, 0.1385]);
    b.add('satin', lathe(prof, 48, { crease: 0.5 }), { m: along(d, o) });
  }
}

function consoleC(b) {
  const S = M(0, 0.468, -0.42, 0.083), at = (x, y, z, ...r) => S.clone().multiply(M(x, y, z, ...r));
  // верхняя панель «мост»
  const lid = [0.206, 0.172, 0.01, 0, -0.238], tray = [0.196, 0.158, 0.02, 0, 0.196];
  b.add('woodZ', prism('y', rectPts(0.274, 0.64, 0.012, 0, -0.02), -0.022, 0, { bevel: 0.003, bs: 4, cs: 8, holes: [rectPts(...lid), rectPts(...tray)] }), { m: S, edge: 0.045 });
  b.add('woodZ', prism('y', rectPts(0.2042, 0.1702, 0.0092, 0, -0.238), -0.02, -0.0002, { bevel: 0.0012 }), { m: S, edge: 0.045 });
  b.add('black', box(0, -0.024, -0.2, 0.25, 0.004, 0.26, 0.001), { m: S });
  for (const s of [-1, 1]) b.add('chrome', box(s * 0.1355, -0.025, -0.02, 0.0025, 0.004, 0.634, 0.0008), { m: S });
  // ниша беспроводной зарядки
  b.add('plastic', prism('y', rectPts(0.1955, 0.1575, 0.0198, 0, 0.196), -0.036, -0.0015, { bevel: 0.001, holes: [rectPts(0.188, 0.15, 0.017, 0, 0.196)] }), { m: S });
  b.add('plastic', box(0, -0.036, 0.196, 0.19, 0.006, 0.152, 0.002), { m: S });
  b.add('rubber', prism('y', rectPts(0.096, 0.13, 0.008, -0.04, 0.198), -0.034, -0.021, { bevel: 0.003 }), { m: at(0, 0, 0, 0.0) });
  b.add('gloss', box(0.052, -0.0155, 0.1235, 0.05, 0.0165, 0.004, 0.004, 'z'), { m: S });
  for (const x of [0.041, 0.063]) { b.add('chrome', prism('z', rectPts(x < 0.05 ? 0.0105 : 0.0145, 0.0062, 0.0022, x, -0.0155), 0.124, 0.1262, { bevel: 0.0004, holes: [rectPts(x < 0.05 ? 0.009 : 0.0128, 0.0045, 0.0016, x, -0.0155)] }), { m: S }); }
  // кристалл и клавиши
  const kz = -0.068;
  b.add('chrome', prism('y', rectPts(0.198, 0.0185, 0.0065, 0, kz), -0.003, 0.0022, { bevel: 0.0012, cs: 8 }), { m: S });
  b.add('gloss', prism('y', rectPts(0.1935, 0.014, 0.0045, 0, kz), -0.001, 0.0026, { bevel: 0.0004 }), { m: S });
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) b.add('gloss', prism('y', rectPts(0.0196, 0.0126, 0.0015, s * (0.044 + i * 0.0206), kz), 0, 0.0036, { bevel: 0.0007 }), { m: S });
  b.add('chromeB', lathe([[0, 0], [0.034, 0], [0.0345, 0.0025], [0.0325, 0.005], [0.029, 0.006], [0, 0.006]], 72), { m: at(0, 0, kz) });
  b.add('gloss', lathe([[0, 0.0055], [0.0265, 0.0055], [0.0265, 0.0085], [0, 0.0085]], 72), { m: at(0, 0, kz) });
  b.add('crystal', lathe([[0, 0.0088], [0.0245, 0.0088], [0.0282, 0.0125], [0.0292, 0.0165], [0.0282, 0.0215], [0.0245, 0.0262], [0, 0.0262]], 26, { crease: 0.03 }), { m: at(0, 0, kz) });
  b.add('chrome', lathe([[0.0185, 0.0086], [0.0192, 0.0092], [0.0199, 0.0086], [0.0185, 0.0086]], 60), { m: at(0, 0, kz) });

  // парящая балка и нижний ярус
  b.add('plastic', prism('x', [[-0.86, 0.475], [-0.115, 0.42], [-0.1, 0.33, 0.03], [-0.36, 0.375, 0.15], [-0.86, 0.385]], -0.13, 0.13, { bevel: 0.01, bs: 4, cs: 14 }));
  b.add('plastic', prism('x', [[-0.95, 0], [-0.9, 0.17, 0.05], [-0.3, 0.13, 0.12], [-0.1, 0.32, 0.1], [0.0, 0.42], [0.36, 0.42], [0.4, 0]], -0.118, 0.118, { bevel: 0.012, bs: 4, cs: 14 }));
  b.add('carpet', box(0, 0.15, -0.6, 0.18, 0.012, 0.42, 0.003), {});
  // подлокотник
  b.add('plastic', prism('x', [[-0.128, 0.34, 0.02], [-0.128, 0.492, 0.006], [0.43, 0.5, 0.02], [0.448, 0.4, 0.03], [0.44, 0.02], [0.1, 0.02]], -0.126, 0.126, { bevel: 0.008, bs: 4 }));
  for (const s of [-1, 1]) {
    b.add('leather', prism('z', rectPts(0.1235, 0.05, 0.012, s * 0.0627, 0.5165), -0.146, 0.268, { bevel: 0.0085, bs: 6, cs: 10 }), { edge: 0.045 });
    for (const o of [0.099, 0.1045]) { const p = range(80, (t) => V(s * o, 0.5416, lerp(-0.138, 0.262, t))); b.add('thread', stitches(p, p.map(() => V(0, 1, 0)))); }
  }
  // задняя часть: подстаканники и дефлектор
  const cup = (s) => rectPts(0.078, 0.078, 0.039, s * 0.054, 0.358);
  b.add('dashTop', prism('y', rectPts(0.25, 0.178, 0.03, 0, 0.36), 0.492, 0.5345, { bevel: 0.007, bs: 5, cs: 12, holes: [cup(-1), cup(1)] }));
  for (const s of [-1, 1]) {
    b.add('chrome', lathe([[0.0365, 0.531], [0.0368, 0.5355], [0.0385, 0.5365], [0.0402, 0.5352], [0.0402, 0.531], [0.0365, 0.531]], 60), { m: M(s * 0.054, 0, 0.358) });
    b.add('black', lathe([[0, 0.462], [0.035, 0.462], [0.0368, 0.532], [0.0385, 0.532], [0.0385, 0.455], [0, 0.455]], 48), { m: M(s * 0.054, 0, 0.358) });
  }
  const R = M(0, 0.415, 0.447, 0.1);
  b.add('satin', prism('z', rectPts(0.19, 0.092, 0.018), -0.004, 0.006, { bevel: 0.002, holes: [rectPts(0.178, 0.08, 0.013)] }), { m: R });
  b.add('black', prism('z', rectPts(0.184, 0.086, 0.015), -0.004, 0.001, { bevel: 0.0005 }), { m: R });
  for (let i = 0; i < 5; i++) b.add('plastic', prism('x', [[-0.008, 0.0], [0.004, 0.003], [0.005, 0.0015], [-0.007, -0.0015]], -0.088, 0.088, { bevel: 0 }), { m: R.clone().multiply(M(0, (i - 2) * 0.0145, 0.003)) });
  b.add('plastic', box(0, 0, 0.004, 0.004, 0.078, 0.004, 0.001, 'z'), { m: R });
}

// Струящиеся швы вставки: расходятся веером книзу, как на оригинале
const flow = (i, q) => i * 0.031 * lerp(1.25, 0.62, smooth(0, 1, q)) + 0.011 * Math.sin(q * 4.4 + i * 0.75) * (0.35 + q * (1 - q) * 2.6) * Math.sign(i || 1);
function flowRelief(x, q, mask) {
  let d = 1, k = 0;
  for (let i = -3; i <= 3; i++) { const t = Math.abs(x - flow(i, q)); if (t < d) { d = t; k = i; } }
  return mask * (-0.0034 * gauss(d, 0.0034) - 0.0042 * gauss(d, 0.011) + 0.0022);
}
const flowStitch = (b, P, m, H, q0, q1, cx = 0) => {
  for (let i = -3; i <= 3; i++) for (const o of [-0.0042, 0.0042]) {
    const a = q0 + 0.03 * Math.abs(i), e = q1 - 0.05 * Math.abs(i);
    const pts = range(70, (t) => { const q = lerp(a, e, t); return [cx + flow(i, q) + o, q * H]; });
    if (o > 0) continue;
    b.add('threadD', stitches(pts.map((p) => P.at(...p)), pts.map((p) => P.nrm(...p)), { len: 0.0038, gap: 0.0022, r: 0.00036 }), { m });
  }
};
const seamLine = (b, P, m, pts, o = {}) => b.add('thread', stitches(pts.map((p) => P.at(...p)), pts.map((p) => P.nrm(...p)), o), { m });

function frontSeat(b) {
  const B = new Builder(), X = 0.37;
  // --- спинка
  const H = 0.61, W = curve1([[0, 0.222], [0.13, 0.247], [0.29, 0.258], [0.4, 0.249], [0.48, 0.207], [0.55, 0.168], [0.61, 0.152]]);
  const ins = (x, h) => (Math.abs(x / 0.168) ** 3 + Math.abs((h - 0.2) / 0.222) ** 3) ** (1 / 3) - 1;
  const arch = (x, h) => h - (0.452 - 1.1 * x * x);
  const bol = curve1([[0, 0.012], [0.08, 0.036], [0.2, 0.05], [0.33, 0.044], [0.43, 0.016], [0.61, 0.004]]);
  const back = pad({
    H, W, Tf: 0.052, Tb: 0.06, n: 3.8, nEnd: 3.4, nT: 2.3, nf: 160, nb: 30, nh: 190, sideAt: 0.955, back: 'dashTop',
    front: (x, h) => bol(h) * smooth(0.125, 0.205, Math.abs(x)) + 0.014 * gauss(h - 0.17, 0.12) * gauss(x, 0.16),
    disp: (x, h) => {
      const d = implicitDist(ins, x, h), a = Math.abs(x);
      const e = Math.abs(a - (W(h) - 0.03));
      let r = -0.0045 * gauss(d, 0.004) - 0.004 * gauss(d, 0.014) + 0.003 * smooth(0, -0.03, d);
      r += flowRelief(x, h / 0.44, smooth(-0.012, -0.034, d));
      if (h > 0.4) r += -0.0032 * gauss(arch(x, h) - 0.012, 0.0035) * smooth(0.21, 0.19, a);
      r += -0.0035 * gauss(e, 0.0035) * smooth(0.02, 0.07, h) * smooth(0.6, 0.54, h);
      if (h > 0.46) for (const s of [0.045, 0.095]) r += -0.0022 * gauss(a - s * lerp(1, 0.72, (h - 0.46) / 0.15), 0.004) * smooth(0.47, 0.5, h) * smooth(0.6, 0.56, h);
      return r;
    },
    region: (x, h) => (ins(x, h) < 0 ? 'suede' : 'leather'),
  });
  const mB = M(X, 0.292, 0.085, 0.36);
  B.add(null, back.geos, { m: mB });
  flowStitch(B, back, mB, 0.44, 0.1, 0.86);
  const insLoop = range(320, (t) => { const a = t * Math.PI * 2, C = Math.cos(a), S = Math.sin(a), k = (Math.abs(C) ** 3 + Math.abs(S) ** 3) ** (-1 / 3); return [C * k * 0.168 * 1.036, 0.2 + S * k * 0.222 * 1.028]; }).filter((p) => p[1] > 0.012);
  // замкнутый контур начинается снизу, чтобы не было перемычки
  const cut = insLoop.reduce((m, p, i) => (p[1] < insLoop[m][1] ? i : m), 0);
  seamLine(B, back, mB, [...insLoop.slice(cut), ...insLoop.slice(0, cut)]);
  for (const s of [-1, 1]) seamLine(B, back, mB, range(200, (t) => { const h = lerp(0.03, 0.575, t); return [s * (W(h) - 0.0355), h]; }));
  // --- подголовник
  const hr = pad({
    H: 0.2, W: curve1([[0, 0.118], [0.06, 0.138], [0.14, 0.142], [0.2, 0.128]]), Tf: 0.046, Tb: 0.062, n: 3, nEnd: 2.9, nT: 2.1, nf: 90, nb: 34, nh: 80,
    front: (x) => -0.006 + 0.012 * (x / 0.13) ** 2,
    disp: (x, h) => { const e = Math.abs(Math.abs(x) - 0.104 - 0.012 * Math.sin((h / 0.2) * Math.PI)); return -0.0028 * gauss(e, 0.0034); },
  });
  const mH = mB.clone().multiply(M(0, 0.618, 0.004, -0.1));
  B.add(null, hr.geos, { m: mH });
  for (const s of [-1, 1]) seamLine(B, hr, mH, range(80, (t) => { const h = lerp(0.016, 0.186, t); return [s * (0.0995 + 0.012 * Math.sin((h / 0.2) * Math.PI)), h]; }));
  for (const s of [-1, 1]) B.add('satin', tube([V(s * 0.05, 0.57, 0.02), V(s * 0.05, 0.6, 0.02), V(s * 0.05, 0.66, 0.02)], 0.006, 14), { m: mB });
  // --- подушка
  const L = 0.525, CW = curve1([[0, 0.225], [0.1, 0.25], [0.35, 0.262], [0.47, 0.252], [0.525, 0.235]]);
  const cin = (x, h) => (Math.abs(x / 0.17) ** 5 + Math.abs((h - 0.285) / 0.262) ** 5) ** (1 / 5) - 1;
  const cb = curve1([[0, 0.008], [0.1, 0.03], [0.3, 0.034], [0.45, 0.018], [0.525, 0.004]]);
  const cush = pad({
    H: L, W: CW, Tf: 0.07, Tb: 0.05, n: 4.2, nEnd: 3.6, nT: 2.2, nf: 160, nb: 24, nh: 170, sideAt: 0.96,
    front: (x, h) => cb(h) * smooth(0.13, 0.215, Math.abs(x)) + 0.012 * smooth(0.2, 0.42, h) - 0.01 * gauss(h - 0.14, 0.1) * gauss(x, 0.14),
    disp: (x, h) => {
      const d = implicitDist(cin, x, h);
      return -0.0045 * gauss(d, 0.004) - 0.004 * gauss(d, 0.014) + 0.003 * smooth(0, -0.03, d) + flowRelief(x, 1 - h / 0.56, smooth(-0.012, -0.034, d))
        - 0.003 * gauss(Math.abs(x) - (CW(h) - 0.026), 0.0035) * smooth(0.02, 0.06, h) * smooth(0.5, 0.46, h);
    },
    region: (x, h) => (cin(x, h) < 0 ? 'suede' : 'leather'),
  });
  const mC = M(X, 0.262, 0.12, -Math.PI / 2 - 0.095);
  // лицевая сторона pad смотрит в −z: разворачиваем, чтобы сиденье смотрело вверх, а h шёл вперёд
  mC.copy(new THREE.Matrix4().makeBasis(V(-1, 0, 0), V(0, 0.095, -0.9955).normalize(), V(0, -0.9955, -0.095).normalize()).setPosition(X, 0.255, 0.12));
  B.add(null, cush.geos, { m: mC });
  for (let i = -3; i <= 3; i++) { const pts = range(90, (t) => { const h = lerp(0.07, 0.5 - 0.012 * Math.abs(i), t); return [flow(i, 1 - h / 0.56) - 0.0042, h]; }); B.add('threadD', stitches(pts.map((p) => cush.at(...p)), pts.map((p) => cush.nrm(...p)), { len: 0.0038, gap: 0.0022, r: 0.00036 }), { m: mC }); }
  for (const s of [-1, 1]) {
    seamLine(B, cush, mC, range(160, (t) => [s * 0.1755, lerp(0.03, 0.492, t)]));
    seamLine(B, cush, mC, range(160, (t) => { const h = lerp(0.03, 0.47, t); return [s * (CW(h) - 0.0315), h]; }));
  }
  // --- основание, накладки, органы управления
  B.add('plastic', prism('x', [[-0.36, 0.12, 0.04], [-0.375, 0.205, 0.05], [-0.3, 0.235, 0.05], [0.16, 0.255, 0.05], [0.22, 0.2, 0.05], [0.19, 0.1, 0.04]], X - 0.215, X + 0.215, { bevel: 0.01 }));
  for (const s of [-1, 1]) {
    B.add('plastic', prism('x', [[-0.34, 0.135, 0.05], [-0.36, 0.215, 0.05], [-0.25, 0.27, 0.07], [0.12, 0.29, 0.06], [0.2, 0.3, 0.05], [0.21, 0.17, 0.05], [0.12, 0.115, 0.04]], X + s * 0.232 - 0.016, X + s * 0.232 + 0.016, { bevel: 0.01, bs: 4, cs: 12 }));
    B.add('black', box(X + s * 0.17, 0.05, -0.05, 0.05, 0.05, 0.6, 0.006, 'x'));
  }
  B.add('chrome', prism('x', rectPts(0.075, 0.016, 0.007, -0.1, 0.212), X + 0.247, X + 0.262, { bevel: 0.004 }));
  B.add('chrome', prism('x', rectPts(0.018, 0.055, 0.007, 0.0, 0.226), X + 0.247, X + 0.262, { bevel: 0.004 }));
  B.add('chrome', lathe([[0, 0], [0.018, 0], [0.018, 0.008], [0.015, 0.011], [0, 0.0105]], 40), { m: along(V(1, 0, 0), V(X + 0.246, 0.212, -0.185)) });
  // замок ремня
  B.add('black', prism('x', rectPts(0.03, 0.12, 0.01, 0.07, 0.31), X - 0.24, X - 0.216, { bevel: 0.004 }));
  B.add('red', box(X - 0.228, 0.371, 0.07, 0.013, 0.005, 0.02, 0.002));
  // ремень
  const bp = spline([V(0.632, 1.045, 0.462), V(0.655, 0.86, 0.435), V(0.672, 0.6, 0.4), V(0.668, 0.36, 0.36), V(0.655, 0.2, 0.33)], 60);
  B.add('belt', sweep(bp, () => oval(0.0235, 0.0007, 12, 6), (t) => V(-1, 0, lerp(0.05, 0.35, t))));
  B.add('plastic', prism('z', rectPts(0.07, 0.03, 0.012), -0.012, 0.012, { bevel: 0.005 }), { m: M(0.628, 1.055, 0.462, 0, Math.PI / 2 - 0.1) });
  B.add('black', prism('z', rectPts(0.052, 0.03, 0.008), -0.005, 0.005, { bevel: 0.003 }), { m: M(0.67, 0.5, 0.383, 0, Math.PI / 2 - 0.2) });
  B.add('chrome', prism('z', rectPts(0.024, 0.035, 0.004), -0.001, 0.001, { bevel: 0.0005 }), { m: M(0.67, 0.475, 0.381, 0, Math.PI / 2 - 0.2) });
  for (const { mat, g, edge } of B.parts) b.both(mat, g, { edge });
}

function rearSeat(b) {
  const C = 0.355, u = (x) => Math.abs(x) - C;
  // подушка дивана
  const L = 0.52;
  const cin = (x, h) => (Math.abs(u(x) / 0.178) ** 5 + Math.abs((h - 0.285) / 0.27) ** 5) ** 0.2 - 1;
  const cush = pad({
    H: L, W: () => 0.69, Tf: 0.075, Tb: 0.07, n: 14, nEnd: 7, nT: 2.2, nf: 340, nb: 24, nh: 130, sideAt: 0.985,
    front: (x, h) => 0.016 * smooth(0.2, 0.42, h) - 0.012 * gauss(h - 0.15, 0.12) * gauss(u(x), 0.15) + 0.012 * gauss(x, 0.09),
    disp: (x, h) => { const d = implicitDist(cin, x, h); return -0.0045 * gauss(d, 0.004) - 0.004 * gauss(d, 0.014) + 0.003 * smooth(0, -0.03, d) + flowRelief(u(x), 1 - h / 0.56, smooth(-0.012, -0.034, d)); },
    region: (x, h) => (cin(x, h) < 0 ? 'suede' : 'leather'),
  });
  const mC = new THREE.Matrix4().makeBasis(V(-1, 0, 0), V(0, 0.13, -0.99).normalize(), V(0, -0.99, -0.13).normalize()).setPosition(0, 0.262, 1.33);
  b.add(null, cush.geos, { m: mC });
  for (const s of [-1, 1]) for (let i = -3; i <= 3; i++) { const pts = range(90, (t) => { const h = lerp(0.07, 0.49 - 0.012 * Math.abs(i), t); return [s * (C + flow(i, 1 - h / 0.56) - 0.0042), h]; }); b.add('threadD', stitches(pts.map((p) => cush.at(...p)), pts.map((p) => cush.nrm(...p)), { len: 0.0038, gap: 0.0022, r: 0.00036 }), { m: mC }); }
  b.add('plastic', box(0, 0.13, 1.1, 1.36, 0.25, 0.46, 0.02, 'x'));
  // спинка
  const H = 0.6, ins = (x, h) => (Math.abs(u(x) / 0.162) ** 3 + Math.abs((h - 0.2) / 0.215) ** 3) ** (1 / 3) - 1;
  const mid = (x, h) => Math.max(Math.abs(x) - 0.112, Math.abs(h - 0.34) - 0.2);
  const back = pad({
    H, W: () => 0.69, Tf: 0.065, Tb: 0.05, n: 14, nEnd: 7, nT: 2.4, nf: 340, nb: 24, nh: 150, sideAt: 0.985, back: 'plastic',
    front: (x, h) => 0.028 * smooth(0.13, 0.21, Math.abs(u(x))) * smooth(0.55, 0.35, h) * smooth(0, 0.08, h) + 0.012 * gauss(h - 0.17, 0.12) * gauss(u(x), 0.15),
    disp: (x, h) => {
      const d = implicitDist(ins, x, h), m = Math.abs(mid(x, h)), a = Math.abs(u(x));
      let r = -0.0045 * gauss(d, 0.004) - 0.004 * gauss(d, 0.014) + 0.003 * smooth(0, -0.03, d) + flowRelief(u(x), h / 0.44, smooth(-0.012, -0.034, d)) - 0.006 * gauss(m, 0.0035);
      if (h > 0.4) r += -0.003 * gauss(h - (0.445 - 1.1 * a * a), 0.0035) * smooth(0.2, 0.18, a);
      return r;
    },
    region: (x, h) => (ins(x, h) < 0 ? 'suede' : 'leather'),
  });
  const mB = M(0, 0.3, 1.3, 0.47);
  b.add(null, back.geos, { m: mB });
  for (const s of [-1, 1]) {
    flowStitch({ add: (k, g, o) => b.add(k, g, o) }, back, mB, 0.44, 0.1, 0.86, s * C);
    const lp = range(300, (t) => { const a = -Math.PI / 2 + t * Math.PI * 2, c = Math.cos(a), q = Math.sin(a), k = (Math.abs(c) ** 3 + Math.abs(q) ** 3) ** (-1 / 3); return [s * C + c * k * 0.168, 0.2 + q * k * 0.221]; }).filter((p) => p[1] > 0.012);
    seamLine(b, back, mB, lp);
  }
  // подголовники
  for (const [x, w, h] of [[-C, 0.128, 0.155], [0, 0.108, 0.12], [C, 0.128, 0.155]]) {
    const hr = pad({ H: h, W: () => w, Tf: 0.036, Tb: 0.05, n: 3, nEnd: 3, nT: 2.1, nf: 70, nb: 26, nh: 56, disp: (q) => -0.0026 * gauss(Math.abs(q) - w * 0.76, 0.0034) });
    const m = mB.clone().multiply(M(x, H + 0.018, 0.006, -0.14));
    b.add(null, hr.geos, { m });
    for (const s of [-1, 1]) { seamLine(b, hr, m, range(60, (t) => [s * (w * 0.76 - 0.004), lerp(0.014, h - 0.014, t)])); b.add('satin', tube([V(x + s * 0.045, H - 0.03, 0.02), V(x + s * 0.045, H, 0.02), V(x + s * 0.045, H + 0.05, 0.02)], 0.0055, 12), { m: mB }); }
  }
  // ремни
  for (const s of [-1, 1]) {
    const pts = range(50, (t) => { const h = lerp(0.592, 0.05, t), x = s * lerp(0.51, 0.585, t); return back.at(x, h).add(V(0, 0, -0.004 - 0.012 * Math.sin(Math.PI * t))).applyMatrix4(mB); });
    b.add('belt', sweep(pts, () => oval(0.0235, 0.0007, 12, 6), () => V(0, 0.45, -0.9)));
    b.add('black', prism('z', rectPts(0.054, 0.03, 0.008), -0.006, 0.004, { bevel: 0.003 }), { m: mB.clone().multiply(M(s * 0.545, 0.32, back.at(s * 0.545, 0.32).z - 0.016)) });
    b.add('black', prism('x', rectPts(0.05, 0.03, 0.006, 1.235, 0.345), s * 0.17 - 0.012, s * 0.17 + 0.012, { bevel: 0.003 }));
    b.add('red', box(s * 0.17, 0.352, 1.212, 0.014, 0.014, 0.005, 0.002, 'z'));
  }
  b.both('plastic', box(0.715, 0.45, 1.42, 0.07, 0.6, 0.4, 0.02, 'x'));
}

function door(b, o) {
  const { z0, z1, cA, cB, cC, arm, waves } = o;
  const patch = (mat, top, bot, bulge, nz, ny, disp = () => 0, pz = 14, pv = 5) => b.both(mat, grid(nz, ny, (u, v) => {
    const z = lerp(z0, z1, u), y = lerp(bot(z), top(z), v), e = Math.max(0, 1 - Math.abs(2 * v - 1) ** pv) ** 0.5 * Math.max(0, 1 - Math.abs(2 * u - 1) ** (pz * 4)) ** 0.5;
    return V(doorX(y) + 0.004 - (bulge + disp(z, y)) * e, y, z);
  }, { face: V(-1, 0, 0) }));
  // верх двери
  patch('dashTop', (z) => belt(z) - 0.004, (z) => cA(z) + 0.0015, 0.018, 110, 18);
  // стёганая вставка «Гао шань» — волны
  const wy = (i, z) => { const t = (z - z0) / (z1 - z0), f = (i + 0.75) / (waves + 0.6); return lerp(cB(z) + 0.012, cA(z), clamp(f + 0.11 * Math.sin(t * 5.2 + i * 1.15) * (0.4 + 0.6 * t) - 0.1 * t * (1 - f), 0.05, 0.95)); };
  const relief = (z, y) => { let d = 1; for (let i = 0; i < waves; i++) d = Math.min(d, Math.abs(y - wy(i, z))); return -0.0036 * gauss(d, 0.0032) - 0.005 * gauss(d, 0.011) + 0.003; };
  patch('suede', (z) => cA(z) - 0.0015, (z) => cB(z) - 0.01, 0.016, 240, 70, relief, 14, 12);
  for (let i = 0; i < waves; i++) {
    const at = (z, y) => V(doorX(y) + 0.004 - 0.016 - relief(z, y), y, z);
    const zz = range(160, (t) => lerp(z0 + 0.012, z1 - 0.012, t)).map((z) => [z, wy(i, z) + 0.0042]);
    b.both('threadD', stitches(zz.map((p) => at(...p)), zz.map(() => V(-1, 0, 0)), { len: 0.004, gap: 0.0022 }));
  }
  // подлокотник-волна
  const pr = curve1(arm.prot), za = arm.z0, zb = arm.z1;
  const ap = range(90, (t) => { const z = lerp(za, zb, t); return V(doorX(cB(z)) - 0.004, cB(z) - 0.021, z); });
  const endT = (t) => Math.sqrt(Math.max(0.001, 1 - Math.max(0, 1 - Math.min(t, 1 - t) / 0.05) ** 2));
  b.both('leather', sweep(ap, (t) => oval(0.0225 * endT(t), pr(lerp(za, zb, t)) * endT(t), 30, 3.2), () => V(-1, 0, 0)), { edge: 0.045 });
  const edge = range(110, (t) => { const z = lerp(za + 0.012, zb - 0.012, t); return V(doorX(cB(z)) - 0.004 - pr(z) * 0.93, cB(z) - 0.0365, z); });
  b.both('chrome', sweep(edge, () => oval(0.0022, 0.0022, 8), () => V(-1, 0, 0)));
  b.both('led', sweep(edge.map((p) => p.clone().add(V(0.004, -0.005, 0))), () => oval(0.0012, 0.0012, 6), () => V(-1, -1, 0)));
  // подоконник под подлокотником и низ двери
  patch('dashTop', (z) => cB(z) - 0.036, (z) => cC(z) + 0.001, 0.03, 120, 30, (z, y) => 0.012 * smooth(cC(z), cB(z), y), 10, 6);
  patch('plastic', (z) => cC(z) - 0.001, () => 0.235, 0.004, 90, 14);
  b.both('plastic', grid(90, 26, (u, v) => { // карман
    const z = lerp(z0, z1, u), a = v * Math.PI * 0.94, ez = Math.max(0, 1 - Math.abs(2 * u - 1) ** 26) ** 0.5;
    const y = v < 0.8 ? lerp(0.075, 0.262, v / 0.8) : 0.262 - 0.02 * ((v - 0.8) / 0.2) ** 2, d = v < 0.8 ? 0.02 + 0.045 * Math.sin((v / 0.8) * Math.PI * 0.62) : lerp(0.0618, 0.02, (v - 0.8) / 0.2);
    return V(doorX(y) + 0.004 - d * ez, y, z);
  }, { face: V(-1, 0, 0) }));
}

function doors(b) {
  const f = {
    z0: -0.69, z1: 0.395, waves: 6,
    cA: curve1([[-0.69, 0.694], [-0.2, 0.694], [0.1, 0.678], [0.4, 0.632]]),
    cB: curve1([[-0.69, 0.578], [-0.45, 0.588], [-0.28, 0.578], [-0.1, 0.541], [0.05, 0.522], [0.4, 0.518]]),
    cC: curve1([[-0.69, 0.4], [-0.35, 0.41], [0.4, 0.44]]),
    arm: { z0: -0.6, z1: 0.385, prot: [[-0.6, 0.012], [-0.42, 0.024], [-0.2, 0.052], [0, 0.072], [0.39, 0.076]] },
  };
  door(b, f);
  // кнопка открывания
  const p = V(doorX(0.51) - 0.037, 0.508, -0.4), a = along(V(-1, 0.05, 0.05), p);
  b.both('chrome', lathe([[0, 0], [0.0165, 0], [0.0165, 0.004], [0.014, 0.0055], [0.0125, 0.004], [0, 0.004]], 48), { m: a });
  b.both('satin', lathe([[0, 0.0035], [0.012, 0.0035], [0.0118, 0.0052], [0, 0.0046]], 40), { m: a });
  // динамик в двери
  b.both('speaker', prism('x', [[-0.655, 0.12, 0.05], [-0.655, 0.36, 0.05], [-0.5, 0.372, 0.06], [-0.43, 0.3, 0.07], [-0.43, 0.17, 0.07], [-0.5, 0.115, 0.05]], 0.672, 0.7, { bevel: 0.004, bs: 4, cs: 12 }));
  b.both('chrome', sweep(spline([V(0.674, 0.25, -0.424), V(0.672, 0.31, -0.428), V(0.672, 0.368, -0.475), V(0.672, 0.38, -0.56), V(0.674, 0.382, -0.655)], 40), () => oval(0.0018, 0.0018, 8), () => V(-1, 0, 0)));
  // блок стеклоподъёмников
  const sw = M(0.697, 0.5205, 0.1, 0, 0, 0);
  b.both('gloss', prism('y', [[-0.022, -0.1, 0.012], [0.022, -0.075, 0.012], [0.022, 0.085, 0.012], [-0.022, 0.085, 0.012]], -0.004, 0.0025, { bevel: 0.0012 }), { m: sw });
  for (const x of [-0.0105, 0.0105]) for (const z of [-0.012, 0.022]) b.both('satin', prism('y', rectPts(0.0165, 0.024, 0.003, x, z), 0.001, 0.0065, { bevel: 0.0016 }), { m: sw });
  b.both('satin', lathe([[0, 0], [0.0075, 0], [0.007, 0.006], [0, 0.0066]], 32), { m: sw.clone().multiply(M(0, 0.001, -0.05)) });
  for (const x of [-0.0105, 0.0105]) b.both('gloss', prism('y', rectPts(0.0165, 0.014, 0.003, x, 0.057), 0.001, 0.005, { bevel: 0.0014 }), { m: sw });

  door(b, {
    z0: 0.555, z1: 1.35, waves: 5,
    cA: curve1([[0.55, 0.7], [0.9, 0.694], [1.36, 0.655]]), cB: curve1([[0.55, 0.54], [1.36, 0.535]]), cC: curve1([[0.55, 0.42], [1.36, 0.44]]),
    arm: { z0: 0.62, z1: 1.32, prot: [[0.62, 0.05], [0.8, 0.068], [1.32, 0.07]] },
  });
  b.both('satin', prism('x', rectPts(0.105, 0.036, 0.017, 0.66, 0.64), 0.712, 0.7245, { bevel: 0.002, cs: 10 }));
  b.both('speaker', lathe([[0, 0], [0.014, 0], [0.0135, 0.0015], [0, 0.0022]], 32), { m: along(V(-1, 0, 0), V(0.7118, 0.64, 0.635)) });
}

function floor(b) {
  const mat = (P, y = 0.004) => { b.both('mat', prism('y', P, y, y + 0.011, { bevel: 0.004, cs: 8 })); };
  mat([[0.145, -0.86, 0.04], [0.67, -0.86, 0.04], [0.67, -0.1, 0.05], [0.145, -0.1, 0.05]]);
  mat([[0.03, 0.44, 0.03], [0.67, 0.44, 0.04], [0.67, 0.84, 0.05], [0.03, 0.84, 0.03]]);
  // педали
  const br = M(-0.33, 0.2, -0.9, -0.62);
  b.add('satin', prism('z', rectPts(0.095, 0.058, 0.012), 0, 0.008, { bevel: 0.002 }), { m: br });
  for (let i = 0; i < 4; i++) b.add('rubber', prism('z', rectPts(0.082, 0.0055, 0.002, 0, -0.019 + i * 0.0127), 0.006, 0.0115, { bevel: 0.0015 }), { m: br });
  b.add('black', sweep([V(-0.33, 0.21, -0.91), V(-0.33, 0.33, -1.0), V(-0.33, 0.45, -1.0)], () => oval(0.006, 0.014, 10, 3), () => V(0, 0, 1)));
  const ac = M(-0.215, 0.13, -0.88, -0.55);
  b.add('satin', prism('z', [[-0.026, -0.09, 0.012], [0.026, -0.09, 0.012], [0.024, 0.09, 0.012], [-0.022, 0.09, 0.012]], 0, 0.009, { bevel: 0.002 }), { m: ac });
  for (let i = 0; i < 8; i++) b.add('rubber', prism('z', rectPts(0.04, 0.0055, 0.002, 0, -0.075 + i * 0.021), 0.007, 0.0125, { bevel: 0.0015 }), { m: ac });
  b.add('plastic', prism('z', rectPts(0.085, 0.24, 0.02), 0, 0.02, { bevel: 0.006 }), { m: M(-0.62, 0.14, -0.96, -0.62) });
}

export function buildCabin() {
  const b = new Builder();
  body(b); dash(b); wheel(b); consoleC(b); frontSeat(b); rearSeat(b); doors(b); floor(b);
  return b.finish();
}
