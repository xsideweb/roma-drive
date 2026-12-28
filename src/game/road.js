// Бесконечная трасса: ось дороги строится по ходу движения из плавных дуг и уклонов.
// s — путь вдоль оси, d — смещение вправо от неё. Ось проходит по разделительной полосе.

export const DS = 4, CHUNK = 80, LAMP_STEP = 40;
/** Поперечный профиль, м: полосы 3 × 3,75, обочины, ограждения. */
export const PROFILE = { median: 0.32, inner: 2.6, lane: 3.75, lanes: 3, outer: 13.85, shoulder: 16.9, rail: 17.5 };
export const laneD = (i) => PROFILE.inner + (i + 0.5) * PROFILE.lane;

export const hash = (n, k = 0) => { let h = Math.imul(n | 0, 374761393) + Math.imul(k | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const lerp = (a, b, t) => a + (b - a) * t;

export class Road {
  constructor(seed = 7) {
    this.seed = seed; this.n = 0;
    this.X = [0]; this.Y = [0]; this.Z = [0]; this.H = [0]; this.K = [0]; this.S = [0]; // H — курс, K — кривизна (+ влево), S — уклон
    this.kT = 0; this.sT = 0; this.kEnd = 90; this.sEnd = 60; this.kc = 0; this.sc = 0; this.turn = 0;
    this.grow(1500);
  }

  /** Достраивает ось до пути s. */
  grow(s) {
    while (this.X.length * DS < s + 40) {
      const i = this.X.length - 1, u = i * DS;
      if (u >= this.kEnd) {
        this.turn++; const a = hash(this.turn, this.seed), b = hash(this.turn, this.seed + 1), c = hash(this.turn, this.seed + 2);
        if (this.turn % 2) { this.kT = (a < 0.5 ? -1 : 1) / lerp(560, 2100, b * b * 0.6 + b * 0.4); this.kEnd = u + lerp(220, 620, c); } else { this.kT = 0; this.kEnd = u + lerp(160, 700, c); }
      }
      if (u >= this.sEnd) { const j = i, a = hash(j, this.seed + 5); this.sT = (a - 0.5) * 0.056; this.sEnd = u + lerp(260, 640, hash(j, this.seed + 6)); }
      // переходные кривые: кривизна и уклон меняются плавно, в два каскада
      this.kc += (this.kT - this.kc) * 0.055; this.sc += (this.sT - this.sc) * 0.05;
      const k = lerp(this.K[i], this.kc, 0.07), g = lerp(this.S[i], this.sc, 0.06), h = this.H[i] + k * DS, hm = this.H[i] + (k * DS) / 2;
      this.K.push(k); this.S.push(g); this.H.push(h);
      this.X.push(this.X[i] - Math.sin(hm) * DS); this.Z.push(this.Z[i] - Math.cos(hm) * DS); this.Y.push(this.Y[i] + g * DS);
    }
  }

  at(s, o = {}) {
    if (s < 0) { const h = 0; o.x = 0; o.z = -s; o.y = 0; o.h = h; o.k = 0; o.g = 0; return o; } // за стартом дорога прямая
    this.grow(s); const f = s / DS, i = Math.floor(f), t = f - i, g = (A) => A[i] + (A[i + 1] - A[i]) * t;
    o.x = g(this.X); o.y = g(this.Y); o.z = g(this.Z); o.h = g(this.H); o.k = g(this.K); o.g = g(this.S); return o;
  }

  /** Точка на дороге со смещением d вправо и высотой y над покрытием. */
  point(s, d, y = 0, o = {}) { this.at(s, o); const c = Math.cos(o.h), n = Math.sin(o.h); o.x += c * d; o.z -= n * d; o.y += y; return o; }

  /** Проекция точки на ось: возвращает { s, d }, начиная с приближения s0. */
  project(x, z, s0) {
    let s = s0; const o = {};
    for (let i = 0; i < 4; i++) { this.at(s, o); s += (x - o.x) * -Math.sin(o.h) + (z - o.z) * -Math.cos(o.h); }
    this.at(s, o); return { s, d: (x - o.x) * Math.cos(o.h) - (z - o.z) * Math.sin(o.h), h: o.h, k: o.k, g: o.g, y: o.y };
  }
}

/** Что стоит вдоль трассы. Всё определяется номером участка, поэтому дорога одинакова при движении туда и обратно. */
export function scenery(c) {
  const zone = Math.floor((c + 4) / 11), z = (k) => hash(zone, 100 + k), t = z(0);
  // первые километры освещены, дальше чередуются натриевые, белые и тёмные участки
  const lamps = c < 7 ? 'sodium' : t < 0.4 ? 'sodium' : t < 0.68 ? 'led' : 'none';
  const kind = c < 3 ? 'forest' : z(1) < 0.66 ? 'forest' : z(1) < 0.85 ? 'field' : 'wall';
  const o = c - zone * 11 + 4;
  return { zone, lamps, kind, bridge: c > 8 && z(2) < 0.5 && o === 3 + Math.floor(z(3) * 6), gantry: (c > 2 && c % 13 === 5), twin: z(4) < 0.62, sign: c % 9 === 4, speed: z(5) < 0.3 ? 90 : 110 };
}
/** Что впереди по дороге и на каком километре. После заправки счёт начинается заново. */
const CITY = [['Шиномонтаж', 27], ['Кафе', 114], ['Мотель', 178], ['Автомойка', 325], ['Столовая', 462], ['Кемпинг', 528], ['Заправка', 622]], KM0 = 0, SPAN = 622;
export const kmAt = (s) => KM0 + ((((s / 1000) % SPAN) + SPAN) % SPAN);
/** Ближайшая точка впереди и заправка: [[название, осталось км], …]. */
export function citiesAhead(s) { const k = kmAt(s), i = Math.max(0, CITY.findIndex((c) => c[1] > k)), f = (q) => { const c = CITY[(i + q) % CITY.length]; return [c[0], c[1] - k + (i + q >= CITY.length ? SPAN : 0)]; }; return [f(0), i === CITY.length - 1 ? f(1) : f(CITY.length - 1 - i)]; }