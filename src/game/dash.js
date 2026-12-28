// Живой 45-дюймовый экран. Всё, что на нём показано, берётся из физики, дороги и потока машин.
import * as THREE from 'three';
import { W, H, rr, text, wallpaper, car, media, tiles } from '../screen.js';
import { TOUCH } from './device.js';
import { MODES } from './physics.js';
import { PROFILE as PR, citiesAhead, hash, kmAt } from './road.js';

const clamp = THREE.MathUtils.clamp, PART = [[0, 1290], [1290, 1040], [2330, 1766]];
const two = (x) => String(Math.floor(x)).padStart(2, '0'), ru = (x, n = 1) => x.toFixed(n).replace('.', ',');
// холст грузится в видеопамять без переворота и пересчёта цвета, иначе браузер гоняет его через процессор: на это уходила половина кадра
const QS = +(new URLSearchParams(location.search).get('qs') || (TOUCH ? 0.6 : 0.8)), WR = new URLSearchParams(location.search).has('wr'), LIN = 'vec3 lin( vec3 c ){ return mix( c / 12.92, pow( ( c + .055 ) / 1.055, vec3( 2.4 ) ), step( .04045, c ) ); }';
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.round(w * QS); c.height = Math.round(h * QS); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace; t.flipY = false; t.premultiplyAlpha = false; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return { cv: c, c: c.getContext('2d', { alpha: false, willReadFrequently: WR }), t }; };

export class Dash {
  constructor(material) {
    this.wall = document.createElement('canvas'); this.wall.width = W; this.wall.height = H; wallpaper(this.wall.getContext('2d'), true);
    this.p = PART.map(([, w]) => mk(w, H)); this.n = 0; this.o = {}; this.q = {};
    const prev = material.onBeforeCompile, U = { tA: { value: this.p[0].t }, tB: { value: this.p[1].t }, tC: { value: this.p[2].t } };
    material.onBeforeCompile = (s, r) => { prev.call(material, s, r); Object.assign(s.uniforms, U); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tA, tB, tC;\n' + LIN).replace('#include <emissivemap_fragment>', `{ float x = vEmissiveMapUv.x * ${W}., y = 1. - vEmissiveMapUv.y; vec4 a = texture2D( tA, vec2( x / ${PART[0][1]}., y ) ), b = texture2D( tB, vec2( ( x - ${PART[1][0]}. ) / ${PART[1][1]}., y ) ), c = texture2D( tC, vec2( ( x - ${PART[2][0]}. ) / ${PART[2][1]}., y ) ); totalEmissiveRadiance *= lin( ( x < ${PART[1][0]}. ? a : x < ${PART[2][0]}. ? b : c ).rgb ); }`); };
    const k = material.customProgramCacheKey(); material.customProgramCacheKey = () => k + 'dash'; material.needsUpdate = true;
  }

  /** За кадр обновляется одна часть: приборы — каждый второй кадр, остальное реже. */
  update(S) {
    const n = this.n++; if (n % 3 === 0) { this.cluster(this.p[0], S); this.p[0].t.needsUpdate = true; } else if (n % 6 === 1) { this.map(this.p[1], S); this.p[1].t.needsUpdate = true; } else if (n % 30 === 8 || (this.mu !== S.music && n % 3 === 2)) { this.mu = S.music; this.right(this.p[2], S); this.p[2].t.needsUpdate = true; }
  }
  all(S) { this.cluster(this.p[0], S); this.map(this.p[1], S); this.right(this.p[2], S); for (const p of this.p) p.t.needsUpdate = true; }

  back(p, i) { p.c.setTransform(QS, 0, 0, QS, 0, 0); p.c.globalAlpha = 1; p.c.setLineDash([]); p.c.drawImage(this.wall, PART[i][0], 0, PART[i][1], H, 0, 0, PART[i][1], H); }

  cluster(p, S) {
    this.back(p, 0); const c = p.c, k = S.car, v = Math.round(k.kmh), over = v > S.limit + 3;
    // скорость
    text(c, String(v), 300, 206, 210, { w: 300, a: 'center' }); text(c, 'км/ч', 300, 322, 34, { a: 'center', o: 0.6 });
    ['P', 'R', 'N', 'D'].forEach((g, i) => text(c, g, 210 + i * 60, 388, 40, { w: 700, a: 'center', o: g === k.gear ? 1 : 0.26, col: g === k.gear ? '#7fd1ff' : '#fff' }));
    // мощность: вправо отдача, влево рекуперация
    const kw = k.power / 1000, mx = k.spec.kw, X = 300, w = 180; c.fillStyle = 'rgba(255,255,255,.13)'; rr(c, X - w, 428, w * 2, 12, 6); c.fill();
    if (kw >= 0) { c.fillStyle = kw > mx * 0.6 ? '#ff9b6a' : '#7fd1ff'; rr(c, X, 428, Math.max(4, w * Math.sqrt(Math.min(1, kw / mx))), 12, 6); } else { c.fillStyle = '#6fe0a4'; const q = Math.max(4, w * Math.sqrt(Math.min(1, -kw / 200))); rr(c, X - q, 428, q, 12, 6); } c.fill(); c.fillStyle = '#fff'; c.fillRect(X - 1.5, 422, 3, 24);
    text(c, `${Math.round(kw)} кВт`, X + w, 462, 24, { a: 'right', w: 600, col: kw < 0 ? '#6fe0a4' : '#fff' }); text(c, MODES[k.mode].name, X - w, 462, 24, { w: 600, o: 0.75 });
    // батарея
    const low = k.soc < 0.15; c.fillStyle = 'rgba(255,255,255,.16)'; rr(c, 120, 506, 360, 9, 5); c.fill(); c.fillStyle = low ? '#ff6b57' : '#6fe0a4'; rr(c, 120, 506, Math.max(8, 360 * k.soc), 9, 5); c.fill();
    text(c, `${Math.round(k.soc * 100)}%`, 120, 544, 28, { w: 600 }); text(c, `${Math.round(k.range)} км`, 480, 544, 28, { a: 'right', o: 0.8 });
    // контрольные лампы
    const ic = (x, s, on, col) => { if (on) text(c, s, x, 40, 25, { w: 700, a: 'center', col }); };
    ic(150, S.high ? '≣D' : '≡D', S.lights, S.high ? '#5aa2ff' : '#6fe0a4'); ic(222, 'AUTO', S.wiper === 1, '#8fd0ff'); ic(222, 'ЩЁТКИ', S.wiper === 2, '#8fd0ff'); ic(318, 'TC', k.tc > 0.2 && S.blink, '#ffb84d'); ic(368, 'ABS', k.abs > 0.2, '#ffb84d'); ic(432, 'ESP', k.assists ? k.esp > 0.3 && S.blink : true, '#ffb84d');
    if (S.turn && S.blink) { c.fillStyle = '#5fe39a'; const x = 300 + S.turn * 190, d = S.turn; c.beginPath(); c.moveTo(x + d * 26, 200); c.lineTo(x, 178); c.lineTo(x, 191); c.lineTo(x - d * 20, 191); c.lineTo(x - d * 20, 209); c.lineTo(x, 209); c.lineTo(x, 222); c.fill(); }
    this.lanes(c, S);
    // сообщение: режим, ассистент, замер, громкость
    if (S.msg && performance.now() < S.msg.until) { c.font = '600 30px "Segoe UI", sans-serif'; const w = c.measureText(S.msg.t).width + 56; c.fillStyle = 'rgba(16,28,48,.94)'; rr(c, 850 - w / 2, 34, w, 58, 29); c.fill(); c.strokeStyle = 'rgba(127,209,255,.55)'; c.lineWidth = 2; c.stroke(); text(c, S.msg.t, 850, 64, 30, { w: 600, a: 'center' }); }
    // поездка
    const t = S.time, tx = 1258; text(c, `${ru(k.trip / 1000)} км`, tx, 392, 30, { a: 'right', w: 600 }); text(c, `${two(t / 3600)}:${two((t / 60) % 60)}:${two(t % 60)}`, tx, 430, 24, { a: 'right', o: 0.6 }); text(c, `${ru(k.cons)}`, tx, 492, 30, { a: 'right', w: 600 }); text(c, 'кВт·ч/100 км', tx, 526, 20, { a: 'right', o: 0.55 });
    c.lineWidth = 9; c.strokeStyle = '#ff4438'; c.fillStyle = over && S.blink ? '#ffd5cf' : '#fff'; c.beginPath(); c.arc(1206, 118, 44, 0, 7); c.fill(); c.stroke(); text(c, String(S.limit), 1206, 121, S.limit > 99 ? 36 : 42, { w: 700, a: 'center', col: '#111' });
    if (S.assist) { text(c, 'NOA', 1206, 202, 28, { w: 700, a: 'center', col: '#6fc0ff' }); text(c, `${S.setSpeed} км/ч`, 1206, 236, 22, { a: 'center', o: 0.7 }); }
  }

  /** Вид из-за машины: настоящая кривизна дороги, разметка и соседние машины. */
  lanes(c, S) {
    const { road, s, d } = S, Y0 = 104, F = 560, HC = 5.2, BK = 11.5, cx = 850, me = road.at(s, this.q), ch = Math.cos(me.h), sh = Math.sin(me.h), mx = me.x + ch * d, mz = me.z - sh * d;
    const pt = (z, q) => { const o = road.point(s + z, q, 0, this.o), dx = o.x - mx, dz = o.z - mz, X = dx * ch - dz * sh, Z = -(dx * sh + dz * ch), k = F / (Z + BK); return [cx + X * k, Y0 + HC * k, k]; };
    c.save(); c.beginPath(); c.rect(510, 66, 640, 516); c.clip(); const steps = [-2, 2, 6, 11, 17, 25, 35, 48, 64, 84, 110, 145, 190];
    const band = (a, b, col) => { c.fillStyle = col; c.beginPath(); steps.forEach((z, i) => { const [x, y] = pt(z, a); i ? c.lineTo(x, y) : c.moveTo(x, y); }); [...steps].reverse().forEach((z) => { const [x, y] = pt(z, b); c.lineTo(x, y); }); c.fill(); };
    const line = (q, col, w) => { for (let i = 0; i + 1 < steps.length; i++) { const a = pt(steps[i], q), b = pt(steps[i + 1], q); c.strokeStyle = col; c.lineWidth = Math.max(0.8, w * a[2] * 0.02); c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke(); } };
    band(PR.inner, PR.outer, 'rgba(255,255,255,.055)'); const L = clamp(Math.floor((d - PR.inner) / PR.lane), 0, 2), a = PR.inner + L * PR.lane, g = c.createLinearGradient(0, Y0, 0, 560); g.addColorStop(0, 'rgba(90,170,255,0)'); g.addColorStop(1, S.assist ? 'rgba(90,170,255,.5)' : 'rgba(150,180,215,.2)'); band(a + 0.2, a + PR.lane - 0.2, g);
    line(PR.inner, 'rgba(255,255,255,.75)', 9); line(PR.outer, 'rgba(255,255,255,.75)', 9); line(0.3, 'rgba(255,190,120,.4)', 14); line(PR.rail, 'rgba(160,190,220,.3)', 10);
    for (const q of [PR.inner + PR.lane, PR.inner + 2 * PR.lane]) for (let z = -(s % 12) - 0.01; z < 110; z += 12) { if (z < -6) continue; const A = pt(z, q), B = pt(z + 4, q); c.strokeStyle = 'rgba(255,255,255,.6)'; c.lineWidth = Math.max(0.8, A[2] * 0.15); c.beginPath(); c.moveTo(A[0], A[1]); c.lineTo(B[0], B[1]); c.stroke(); }
    const vis = S.cars.filter((o) => { const z = o.s - s; return z > -7 && z < 150 && (o.dir > 0 || z > 2); }).sort((x, y) => y.s - x.s);
    for (const o of vis) { const [x, y, k] = pt(o.s - s, o.dir > 0 ? o.d : -o.d), tr = o.type === 2, w = (tr ? 2.5 : 1.9) * k, h = (tr ? 3.6 : 1.45) * k; c.globalAlpha = clamp((150 - (o.s - s)) / 60, 0, 1) * (o.dir > 0 ? 0.95 : 0.5); const G = c.createLinearGradient(0, y - h, 0, y); G.addColorStop(0, '#c3cedd'); G.addColorStop(1, '#5d6a7e'); c.fillStyle = G; rr(c, x - w / 2, y - h, w, h * 0.92, w * (tr ? 0.06 : 0.24)); c.fill(); if (!tr) { c.fillStyle = '#141b26'; rr(c, x - w * 0.36, y - h * 0.88, w * 0.72, h * 0.34, w * 0.1); c.fill(); } c.fillStyle = o.dir > 0 ? (o.a < -0.9 ? '#ff2a1c' : '#c8362b') : '#fff'; for (const e of [-1, 1]) c.fillRect(x + e * w * 0.36 - w * 0.1, y - h * (tr ? 0.2 : 0.48), w * 0.2, Math.max(1, h * 0.07)); c.globalAlpha = 1; }
    const [x, y, k] = pt(0, d); car(c, x, y - 0.3 * k, k * 0.038, '#eef2f8'); c.restore();
  }

  map(p, S) {
    this.back(p, 1); const c = p.c, x = 10, y = 70, w = 1010, h = 424, { road, s } = S, me = road.at(s, this.q), a = me.h, K = 0.34, px = x + w * 0.5, py = y + h * 0.74;
    const D = new Date(), hh = `${two(D.getHours())}:${two(D.getMinutes())}`; text(c, hh, 30, 36, 28, { w: 600 }); text(c, `+${S.temp}°   ${D.toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'long' })}`, 130, 36, 25, { o: 0.65 }); text(c, S.raining ? 'Дождь' : 'Без осадков', w, 36, 25, { a: 'right', o: 0.65 });
    c.save(); rr(c, x, y, w, h, 30); c.clip(); c.fillStyle = '#0c1719'; c.fillRect(x, y, w, h);
    const T = (o) => { const dx = o.x - me.x, dz = o.z - me.z; return [px + (dx * Math.cos(a) - dz * Math.sin(a)) * K, py + (dx * Math.sin(a) + dz * Math.cos(a)) * K]; };
    // поля, лес и вода — по ячейкам местности
    const cell = 210, gx = Math.floor(me.x / cell), gz = Math.floor(me.z / cell); for (let i = -9; i <= 9; i++) for (let j = -9; j <= 9; j++) { const q = hash((gx + i) * 73 + (gz + j) * 1291, 3), [X, Y] = T({ x: (gx + i + 0.5) * cell, z: (gz + j + 0.5) * cell }); c.fillStyle = q < 0.09 ? '#0f2c44' : q < 0.6 ? '#0f2220' : q < 0.7 ? '#171d1b' : '#0d1a1a'; c.beginPath(); c.ellipse(X, Y, cell * K * (0.62 + q * 0.3), cell * K * (0.5 + q * 0.3), q * 9, 0, 7); c.fill(); }
    c.lineJoin = c.lineCap = 'round'; const path = (s0, s1, lw, col, off = 0) => { c.strokeStyle = col; c.lineWidth = lw; c.beginPath(); for (let q = s0, i = 0; q <= s1; q += 25, i++) { const [X, Y] = T(road.point(q, off, 0, this.o)); i ? c.lineTo(X, Y) : c.moveTo(X, Y); } c.stroke(); };
    for (let q = Math.ceil((s - 300) / 1400) * 1400; q < s + 1500; q += 1400) { const o = { ...road.at(q) }, A = o.h + 1.15 + hash(q, 1) * 0.8; c.strokeStyle = 'rgba(190,210,235,.2)'; c.lineWidth = 7; c.beginPath(); for (const e of [-900, 0, 900]) { const [X, Y] = T({ x: o.x + Math.sin(A) * e, z: o.z + Math.cos(A) * e + (e ? 60 : 0) }); e === -900 ? c.moveTo(X, Y) : c.lineTo(X, Y); } c.stroke(); }
    path(s - 450, s + 1500, 24, 'rgba(120,150,190,.28)'); path(s - 450, s + 1500, 15, '#33465f'); path(s, s + 1500, 26, 'rgba(60,150,255,.25)', 8); path(s, s + 1500, 10, '#4ea6ff', 8);
    const [ax, ay] = T(road.point(s, S.d, 0, this.o)); c.fillStyle = 'rgba(78,166,255,.22)'; c.beginPath(); c.arc(ax, ay, 44, 0, 7); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.moveTo(ax, ay - 26); c.lineTo(ax + 18, ay + 18); c.lineTo(ax, ay + 7); c.lineTo(ax - 18, ay + 18); c.fill();
    const [A, B] = citiesAhead(s), v = Math.max(60, S.car.kmh), eta = (km) => { const m = (km / v) * 60; return m < 60 ? `${Math.max(1, Math.round(m))} мин` : `${Math.floor(m / 60)} ч ${two(m % 60)} мин`; };
    c.fillStyle = 'rgba(10,16,28,.86)'; rr(c, x + 24, y + 24, 372, 122, 22); c.fill(); c.strokeStyle = '#fff'; c.lineWidth = 8; const kk = clamp(road.at(s + 180, this.o).k * -9e3, -14, 14); c.beginPath(); c.moveTo(x + 66, y + 112); c.quadraticCurveTo(x + 66, y + 80, x + 66 + kk, y + 54); c.stroke(); c.beginPath(); c.moveTo(x + 52 + kk, y + 68); c.lineTo(x + 66 + kk, y + 50); c.lineTo(x + 80 + kk, y + 68); c.stroke();
    text(c, A[1] < 1 ? `${Math.round(A[1] * 1000)} м` : `${ru(A[1], A[1] < 10 ? 1 : 0)} км`, x + 118, y + 66, 44, { w: 600 }); text(c, A[0], x + 118, y + 112, 25, { o: 0.65 });
    c.fillStyle = 'rgba(10,16,28,.86)'; rr(c, x + 24, y + h - 82, 520, 58, 18); c.fill(); text(c, eta(A[1]), x + 46, y + h - 53, 28, { w: 600, col: '#6fe0a4' }); text(c, `далее ${B[0]}, ${Math.round(B[1])} км`, x + 522, y + h - 53, 25, { a: 'right', o: 0.75 });
    c.fillStyle = 'rgba(10,16,28,.8)'; rr(c, x + w - 172, y + 24, 148, 52, 16); c.fill(); text(c, `${Math.floor(kmAt(s))} км`, x + w - 98, y + 51, 26, { a: 'center', w: 600 }); c.restore();
    ['◁  21,5°  ▷', '⌂', '▦', '♪'].forEach((q, i) => text(c, q, 200 + i * 250, 543, 31, { a: 'center', o: 0.82, w: 500 }));
  }

  right(p, S) {
    this.back(p, 2); const c = p.c, r = S.radio; media(c, 6, 70, 990, 424, r);
    const g = Math.hypot(S.car.ax, S.car.ay) / 9.81; tiles(c, 1022, 70, 690, 424, [['Климат', '21,5°', '#7fd1ff'], ['Батарея', `${ru(S.car.soc * S.car.spec.bat)} кВт·ч`, '#6fe0a4'], ['Привод', S.car.spec.name.split(' ')[0], '#c79bff'], ['Макс. скорость', `${Math.round(S.best)} км/ч`, '#ffb27a'], ['Перегрузка', `${ru(g, 2)} g`, '#ff8fa8'], ['0–100', S.t100 ? `${ru(S.t100, 2)} с` : 'нет замера', '#ffe08a']]);
    text(c, '5G   ●●●●', 1700, 36, 23, { a: 'right', o: 0.65 }); text(c, '◁  22,0°  ▷', 1366, 543, 31, { a: 'center', o: 0.82, w: 500 });
    // громкость музыки
    const mu = r?.on ? S.music : 0; text(c, '♪', 490, 543, 34, { a: 'center', w: 600 }); for (let i = 0; i < 10; i++) { c.fillStyle = i < Math.round(mu * 10) ? '#ffb27a' : 'rgba(255,255,255,.2)'; rr(c, 524 + i * 30, 534, 23, 16, 5); c.fill(); } text(c, `${Math.round(mu * 100)}%`, 850, 543, 28, { w: 600, o: 0.85 });
  }
}
