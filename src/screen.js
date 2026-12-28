// 45-дюймовый экран: приборы, карта, медиа — рисуется на canvas и светится как настоящий.
import * as THREE from 'three';

export const W = 4096, H = 592;
export const F = (s, w = 400) => `${w} ${s}px "Segoe UI", "Inter", system-ui, sans-serif`;

export function rr(c, x, y, w, h, r) { c.beginPath(); c.roundRect(x, y, w, h, r); }
export function text(c, s, x, y, size, { w = 400, a = 'left', col = '#fff', o = 1 } = {}) { c.globalAlpha = o; c.font = F(size, w); c.textAlign = a; c.textBaseline = 'middle'; c.fillStyle = col; c.fillText(s, x, y); c.globalAlpha = 1; }

function rnd(seed) { let s = seed; return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646; }

export function wallpaper(c, dark) {
  const g = c.createLinearGradient(0, 0, W, 0);
  const S = dark ? ['#05070d', '#0a1226', '#131a3a', '#1b1636', '#0a0a16'] : ['#0a1220', '#14294a', '#27406f', '#4a3a68', '#1a1630'];
  S.forEach((k, i) => g.addColorStop(i / (S.length - 1), k));
  c.fillStyle = g; c.fillRect(0, 0, W, H);
  // «Млечный путь» — мягкие ленты света
  const r = rnd(77);
  c.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 46; i++) {
    const x = r() * W, y = H * (0.62 + 0.32 * Math.sin(x / 620)) + (r() - 0.5) * 220, R = 120 + r() * 320, q = c.createRadialGradient(x, y, 0, x, y, R);
    const h = 205 + 95 * (x / W) + r() * 25;
    q.addColorStop(0, `hsla(${h},75%,55%,${dark ? 0.07 : 0.11})`); q.addColorStop(1, 'transparent');
    c.fillStyle = q; c.fillRect(x - R, y - R, 2 * R, 2 * R);
  }
  for (let i = 0; i < 520; i++) { c.fillStyle = `rgba(255,255,255,${r() * 0.5})`; c.fillRect(r() * W, r() * H, 1 + r() * 1.8, 1 + r() * 1.8); }
  c.globalCompositeOperation = 'source-over';
}

export function car(c, x, y, k, light) { // вид сверху, для ассистента
  c.save(); c.translate(x, y); c.scale(k, k);
  const g = c.createLinearGradient(-22, 0, 22, 0); g.addColorStop(0, '#9aa6b8'); g.addColorStop(0.5, light); g.addColorStop(1, '#8b97a9');
  c.fillStyle = g; rr(c, -21, -48, 42, 96, 17); c.fill();
  c.fillStyle = '#10161f'; rr(c, -16, -24, 32, 20, 7); c.fill(); rr(c, -15, 2, 30, 30, 7); c.fill();
  c.fillStyle = '#ff4a3d'; c.fillRect(-18, 45, 12, 2.4); c.fillRect(6, 45, 12, 2.4);
  c.restore();
}

function cluster(c) {
  text(c, '64', 300, 236, 190, { w: 300, a: 'center' });
  text(c, 'км/ч', 300, 352, 34, { a: 'center', o: 0.6 });
  for (const [i, s] of ['P', 'R', 'N', 'D'].entries()) text(c, s, 210 + i * 60, 440, 38, { w: 600, a: 'center', o: s === 'D' ? 1 : 0.28, col: s === 'D' ? '#7fd1ff' : '#fff' });
  c.fillStyle = 'rgba(255,255,255,.16)'; rr(c, 120, 506, 360, 9, 5); c.fill();
  c.fillStyle = '#6fe0a4'; rr(c, 120, 506, 281, 9, 5); c.fill();
  text(c, '78%', 120, 544, 27, { w: 600 }); text(c, '486 км', 480, 544, 27, { a: 'right', o: 0.75 });
  // полоса движения
  c.save(); c.beginPath(); c.rect(580, 60, 620, 500); c.clip();
  const vx = 890, vy = 118, lane = (d, w, col, dash) => { c.strokeStyle = col; c.lineWidth = w; c.setLineDash(dash || []); c.beginPath(); c.moveTo(vx + d * 0.06, vy); c.lineTo(vx + d, 590); c.stroke(); };
  const g = c.createLinearGradient(0, 118, 0, 590); g.addColorStop(0, 'rgba(90,170,255,0)'); g.addColorStop(1, 'rgba(90,170,255,.34)');
  c.fillStyle = g; c.beginPath(); c.moveTo(vx - 8, vy); c.lineTo(vx + 8, vy); c.lineTo(vx + 128, 590); c.lineTo(vx - 128, 590); c.fill();
  lane(-140, 6, 'rgba(120,195,255,.9)'); lane(140, 6, 'rgba(120,195,255,.9)'); lane(-430, 4, 'rgba(255,255,255,.28)', [34, 30]); lane(430, 4, 'rgba(255,255,255,.28)', [34, 30]);
  c.setLineDash([]);
  car(c, vx, 440, 1.75, '#e9eef6'); car(c, vx + 4, 212, 0.62, '#aab4c4'); car(c, vx - 178, 292, 0.95, '#aab4c4');
  c.restore();
  c.strokeStyle = '#ff5147'; c.lineWidth = 8; c.fillStyle = '#fff'; c.beginPath(); c.arc(1130, 150, 40, 0, 7); c.fill(); c.stroke(); text(c, '80', 1130, 152, 38, { w: 700, a: 'center', col: '#111' });
}

function map(c, x, y, w, h) {
  c.save(); rr(c, x, y, w, h, 30); c.clip();
  c.fillStyle = '#0d1420'; c.fillRect(x, y, w, h);
  const r = rnd(5);
  c.save(); c.translate(x + w / 2, y + h / 2); c.rotate(-0.22); c.translate(-w * 0.75, -h * 1.1);
  for (let i = 0; i < 26; i++) for (let j = 0; j < 11; j++) { const a = r(); c.fillStyle = a < 0.1 ? '#12302a' : a < 0.16 ? '#0f2740' : `rgba(255,255,255,${0.025 + r() * 0.035})`; c.fillRect(i * 78 + 6, j * 78 + 6, 66, 66); }
  c.strokeStyle = 'rgba(190,210,240,.22)';
  for (const [i, lw] of [[3, 12], [8, 18], [14, 12], [19, 15]]) { c.lineWidth = lw; c.beginPath(); c.moveTo(i * 78, -50); c.lineTo(i * 78, 1200); c.stroke(); }
  for (const [j, lw] of [[2, 12], [5, 20], [8, 12]]) { c.lineWidth = lw; c.beginPath(); c.moveTo(-100, j * 78); c.lineTo(2200, j * 78); c.stroke(); }
  c.lineJoin = 'round'; c.lineCap = 'round';
  for (const [lw, k] of [[24, 'rgba(60,150,255,.35)'], [13, '#4ea6ff']]) { c.lineWidth = lw; c.strokeStyle = k; c.beginPath(); c.moveTo(3 * 78, 8 * 78); c.lineTo(8 * 78, 8 * 78); c.lineTo(8 * 78, 5 * 78); c.lineTo(14 * 78, 5 * 78); c.lineTo(14 * 78, 2 * 78); c.lineTo(20 * 78, 2 * 78); c.stroke(); }
  c.restore();
  const px = x + w * 0.42, py = y + h * 0.6; c.fillStyle = 'rgba(78,166,255,.25)'; c.beginPath(); c.arc(px, py, 42, 0, 7); c.fill();
  c.fillStyle = '#fff'; c.beginPath(); c.moveTo(px, py - 24); c.lineTo(px + 17, py + 18); c.lineTo(px, py + 8); c.lineTo(px - 17, py + 18); c.fill();
  c.fillStyle = 'rgba(10,16,28,.86)'; rr(c, x + 24, y + 24, 366, 118, 22); c.fill();
  c.strokeStyle = '#fff'; c.lineWidth = 8; c.lineCap = 'round'; c.beginPath(); c.moveTo(x + 66, y + 110); c.lineTo(x + 66, y + 78); c.quadraticCurveTo(x + 66, y + 62, x + 82, y + 62); c.lineTo(x + 100, y + 62); c.moveTo(x + 88, y + 48); c.lineTo(x + 102, y + 62); c.lineTo(x + 88, y + 76); c.stroke();
  text(c, '350 м', x + 134, y + 66, 44, { w: 600 }); text(c, 'направо, Невский пр.', x + 134, y + 110, 24, { o: 0.65 });
  c.fillStyle = 'rgba(10,16,28,.86)'; rr(c, x + 24, y + h - 82, 366, 58, 18); c.fill();
  text(c, '18 мин', x + 46, y + h - 53, 28, { w: 600, col: '#6fe0a4' }); text(c, '11,4 км   ·   14:32', x + 368, y + h - 53, 25, { a: 'right', o: 0.75 });
  c.restore();
}

export function media(c, x, y, w, h, m = { title: 'Ночной проспект', sub: 'Galaxy Radio  ·  Infinity', at: '1:36', end: '4:02', pos: 0.4, on: true }) {
  c.fillStyle = 'rgba(255,255,255,.07)'; rr(c, x, y, w, h, 30); c.fill();
  const s = h - 60, g = c.createLinearGradient(x, y, x + s, y + s); g.addColorStop(0, '#ff8a5c'); g.addColorStop(0.5, '#c2447f'); g.addColorStop(1, '#3a2a8c');
  c.save(); rr(c, x + 30, y + 30, s, s, 22); c.clip(); c.fillStyle = g; c.fillRect(x + 30, y + 30, s, s);
  c.fillStyle = 'rgba(255,225,180,.9)'; c.beginPath(); c.arc(x + 30 + s * 0.5, y + 30 + s * 0.46, s * 0.2, 0, 7); c.fill();
  for (let i = 0; i < 9; i++) { c.fillStyle = `rgba(30,14,70,${0.22 + i * 0.07})`; c.beginPath(); c.moveTo(x + 30, y + 30 + s); for (let k = 0; k <= 20; k++) c.lineTo(x + 30 + (s * k) / 20, y + 30 + s * (0.55 + i * 0.05) + Math.sin(k * 0.7 + i * 1.3) * 11); c.lineTo(x + 30 + s, y + 30 + s); c.fill(); }
  c.restore();
  const tx = x + s + 74;
  text(c, m.title, tx, y + 76, 42, { w: 600 }); text(c, m.sub, tx, y + 126, 27, { o: 0.6 });
  const r = rnd(12); for (let i = 0; i < 60; i++) { const q = 10 + r() * 62 * Math.sin((i / 60) * Math.PI) ** 0.5; c.fillStyle = i < m.pos * 60 ? '#fff' : 'rgba(255,255,255,.26)'; rr(c, tx + i * 9.6, y + 214 - q / 2, 4.6, q, 2.3); c.fill(); }
  text(c, m.at, tx, y + 284, 22, { o: 0.55 }); text(c, m.end, tx + 572, y + 284, 22, { o: 0.55, a: 'right' });
  c.fillStyle = '#fff'; const cy = y + h - 74, cx = tx + 286;
  c.beginPath(); c.arc(cx, cy, 40, 0, 7); c.fill(); c.fillStyle = '#1a1533'; if (m.on) { c.fillRect(cx - 13, cy - 16, 9, 32); c.fillRect(cx + 4, cy - 16, 9, 32); } else { c.beginPath(); c.moveTo(cx - 9, cy - 17); c.lineTo(cx + 17, cy); c.lineTo(cx - 9, cy + 17); c.fill(); }
  c.fillStyle = '#fff'; for (const d of [-1, 1]) { const q = cx + d * 118; c.beginPath(); c.moveTo(q - d * 15, cy - 17); c.lineTo(q + d * 11, cy); c.lineTo(q - d * 15, cy + 17); c.fill(); c.fillRect(q + d * 11 - 2.5, cy - 17, 5, 34); }
}

export function tiles(c, x, y, w, h, n) {
  n ||= [['Климат', '21,5°', '#7fd1ff'], ['Кресла', 'Массаж', '#ffb27a'], ['Кино', 'Продолжить', '#c79bff'], ['Воздух', 'Отлично', '#6fe0a4'], ['Игры', '2 геймпада', '#ff8fa8'], ['Зарядка', '100% в 07:00', '#ffe08a']];
  const cw = (w - 40) / 3, ch = (h - 20) / 2;
  n.forEach(([a, b, k], i) => {
    const X = x + (i % 3) * (cw + 20), Y = y + Math.floor(i / 3) * (ch + 20);
    c.fillStyle = 'rgba(255,255,255,.075)'; rr(c, X, Y, cw, ch, 26); c.fill();
    c.fillStyle = k; c.globalAlpha = 0.22; c.beginPath(); c.arc(X + 50, Y + 52, 27, 0, 7); c.fill(); c.globalAlpha = 1; c.strokeStyle = k; c.lineWidth = 5; c.beginPath(); c.arc(X + 50, Y + 52, 12, 0.6 + i, 5 + i); c.stroke();
    text(c, a, X + 28, Y + ch - 72, 26, { o: 0.62 }); text(c, b, X + 28, Y + ch - 36, 31, { w: 600 });
  });
}

export function drawScreen(dark) {
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  wallpaper(c, dark); cluster(c);
  map(c, 1300, 70, 1010, 424); media(c, 2336, 70, 990, 424); tiles(c, 3352, 70, 690, 424);
  text(c, '14:14', 1320, 36, 27, { w: 600 }); text(c, '+7°   Пн, 28 декабря', 1420, 36, 25, { o: 0.65 }); text(c, '5G   ●●●●', 4030, 36, 23, { a: 'right', o: 0.65 });
  // нижняя панель
  const items = ['◁  21,5°  ▷', '⌂', '▦', '♪', '◉', '⚙', '◁  22,0°  ▷'];
  items.forEach((s, i) => text(c, s, 1560 + i * 330, 543, 31, { a: 'center', o: 0.82, w: 500 }));
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

/** Средний цвет экрана (линейный) — им подсвечиваются окружающие поверхности. */
export function averageColor(t) {
  const s = document.createElement('canvas'); s.width = 64; s.height = 8; const c = s.getContext('2d'); c.drawImage(t.image, 0, 0, 64, 8);
  const d = c.getImageData(0, 0, 64, 8).data, o = new THREE.Color(0, 0, 0), k = new THREE.Color();
  for (let i = 0; i < d.length; i += 4) { k.setRGB(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255, THREE.SRGBColorSpace); o.add(k); }
  return o.multiplyScalar(4 / d.length);
}

/** Подписи клавиш: [canvas-текстура] для руля и блока у кристалла. */
export function labelTexture(kind) {
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = kind === 'keys' ? 80 : 512; const c = cv.getContext('2d');
  c.strokeStyle = c.fillStyle = '#fff'; c.lineWidth = 4; c.lineCap = 'round'; c.lineJoin = 'round';
  if (kind === 'keys') {
    const kx = (s, i) => 512 + s * (0.044 + i * 0.0206) * (1024 / 0.1935);
    const L = [['AUTO', -1, 1], ['ОБДУВ', -1, 2], ['РЕЖИМ', 1, 2]];
    for (const [t, s, i] of L) text(c, t, kx(s, i), 41, 22, { w: 600, a: 'center', col: '#cfd6de' });
    c.save(); c.translate(kx(-1, 0), 40); c.fillStyle = '#ff9a3c'; for (let i = 0; i < 4; i++) { c.rotate(Math.PI / 2); c.beginPath(); c.ellipse(8, -5, 9, 5.5, 0.6, 0, 7); c.fill(); } c.restore();
    c.save(); c.translate(kx(1, 0), 42); c.strokeStyle = '#cfd6de'; c.beginPath(); c.moveTo(-22, 6); c.lineTo(-19, -2); c.lineTo(-9, -4); c.lineTo(-2, -12); c.lineTo(9, -12); c.lineTo(17, -3); c.lineTo(22, 0); c.lineTo(22, 6); c.closePath(); c.stroke(); c.restore();
    c.save(); c.translate(kx(1, 1), 42); c.strokeStyle = '#ff9a3c'; for (const q of [-12, 0, 12]) { c.beginPath(); c.moveTo(q, 12); c.bezierCurveTo(q - 9, 4, q + 9, -4, q, -12); c.stroke(); } c.restore();
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16; return t;
}
