// Физика Geely Galaxy E8: четыре колеса, комбинированное скольжение шин, моторы по осям,
// перенос веса, рекуперация, ABS / TC / ESP. Без зависимостей, чтобы гонять и в браузере, и в node.
// Оси кузова: x вперёд, y влево; рыскание и руль положительны влево.

const G = 9.81, L = 2.925, R = 0.352, TRACK = 1.643, HCG = 0.52, AREA = 2.31, RHO = 1.24;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/** Паспортные данные. Передаточное число редуктора завод не публикует: подобрано по разгону 0–100. */
export const SPECS = {
  awd: { name: 'AWD Starship', kw: 475, nm: 710, mass: 2150, front: { p: 165e3, t: 270 }, rear: { p: 310e3, t: 440 }, gear: 9.95, vmax: 210 / 3.6, bat: 75, t100: 3.49, tyre: '245/40 R20' },
  rwd: { name: 'RWD', kw: 250, nm: 373, mass: 1980, front: { p: 0, t: 0 }, rear: { p: 250e3, t: 373 }, gear: 11.3, vmax: 210 / 3.6, bat: 76, t100: 5.49, tyre: '245/45 R19' },
};
/** Режимы движения: отклик педали, доля момента, замедление при отпускании педали (м/с²). */
export const MODES = { eco: { name: 'ECO', k: 0.62, gamma: 1.5, regen: 1.25 }, normal: { name: 'NORMAL', k: 0.88, gamma: 1.25, regen: 0.8 }, sport: { name: 'SPORT', k: 1, gamma: 1, regen: 1.05 } };

const C = 1.45, B = Math.tan(Math.PI / 2 / C), KP = 0.095, AP = 0.115; // пик сцепления: 9,5 % скольжения, 6,6° увода
const magic = (q) => Math.sin(C * Math.atan(B * q));

export class Car {
  constructor(spec = 'awd') {
    this.setSpec(spec);
    this.mu = 1; this.mode = 'normal'; this.assists = true; this.slope = 0; this.bank = 0; this.soc = 0.78;
    this.reset();
  }

  setSpec(id) {
    const s = SPECS[id]; this.id = id; this.spec = s; this.m = s.mass + 80; this.Iz = this.m * 1.42 ** 2;
    this.a = this.b = L / 2; // развесовка 50/50
    this.Iw = [0, 1].map((k) => 1.5 + (k ? s.rear.p : s.front.p ? s.front.p : 0) / 310e3 * 0.03 * s.gear ** 2 / 2);
  }

  reset(x = 0, z = 0, psi = 0, v = 0) {
    Object.assign(this, { x, z, psi, vx: v, vy: 0, r: 0, ax: 0, ay: 0, steer: 0, drive: 0, brake: 0, gear: 'D', power: 0, trip: 0, energy: 0, slipF: 0, slipR: 0, tc: 0, abs: 0, esp: 0, hold: false });
    this.w = new Float64Array(4).fill(v / R); this.sx = new Float64Array(4); this.sy = new Float64Array(4); this.Fz = new Float64Array(4).fill((this.m * G) / 4); this.wet = 0;
    this.pitch = this.roll = this.heave = 0; this.vp = this.vr = this.vh = 0; this.cons = 17.5;
  }

  /** ctl: { throttle 0..1, brake 0..1, steer — угол колёс, рад } */
  step(dt, ctl) {
    const n = Math.max(1, Math.ceil(dt / 0.001)), h = dt / n;
    for (let i = 0; i < n; i++) this.sub(h, ctl);
    this.body(dt);
  }

  sub(h, c) {
    const S = this.spec, M = MODES[this.mode], rev = this.gear === 'R';
    this.steer = c.steer;
    // педаль → момент; фронт нарастания как у инвертора с ограничителем рывка
    const want = this.gear === 'P' || this.gear === 'N' ? 0 : M.k * clamp(c.throttle, 0, 1) ** M.gamma;
    this.drive += clamp(want - this.drive, -9 * h, 8 * h);
    this.brake += clamp(c.brake - this.brake, -12 * h, 7 * h);
    const v = this.vx, av = Math.abs(v), dir = v >= 0 ? 1 : -1;

    // --- нагрузка на колёса
    const W = this.m * G, dx = (this.m * this.ax * HCG) / L / 2, dy = (this.m * this.ay * HCG) / TRACK, fz = this.Fz;
    fz[0] = W / 4 - dx - dy * 0.54; fz[1] = W / 4 - dx + dy * 0.54; fz[2] = W / 4 + dx - dy * 0.46; fz[3] = W / 4 + dx + dy * 0.46;

    // --- запрошенные моменты на осях
    const lim = clamp((S.vmax + 0.4 - av) / 0.8, 0, 1) * (rev ? clamp((9 - av) / 1.5, 0, 1) * 0.4 : 1) * (this.soc > 0.02 ? 1 : 0.18);
    const axle = (m) => { if (!m.p) return 0; const wm = Math.max(1, (av / R) * S.gear); return Math.min(m.t, m.p / wm) * S.gear * 0.97 * this.drive * lim * (rev ? -1 : 1); };
    let Tf = axle(S.front), Tr = axle(S.rear);
    // рекуперация: накат + первая часть хода тормоза, не больше 200 кВт
    const coast = this.gear === 'D' && this.drive < 0.02 ? M.regen * clamp((av - 1.4) / 5, 0, 1) : 0;
    const reg = Math.min(coast * this.m + Math.min(this.brake * 1.6, 0.3) * W * clamp((av - 2) / 4, 0, 1), 200e3 / Math.max(av, 3), 0.55 * W * this.mu) * (this.soc < 0.99 ? 1 : 0.1);
    const rf = S.front.p ? 0.5 : 0; Tf -= dir * reg * R * rf; Tr -= dir * reg * R * (1 - rf);
    const fr = [0.62, 0.38].map((q, i) => Math.max(0, this.brake * 1.16 * W * q - (this.brake > 0.02 ? reg * (i ? 1 - rf : rf) : 0)) * R / 2); // доводим до нужного замедления колодками

    // --- ESP: опорная скорость рыскания
    let eM = 0; this.esp *= 1 - 6 * h;
    if (this.assists && av > 6) {
      const cap = (0.88 * this.mu * G) / av, ref = clamp((v * Math.tan(this.steer)) / (L + 0.0022 * v * v), -cap, cap), e = this.r - ref;
      if (Math.abs(e) > 0.05) { eM = -(e - 0.05 * Math.sign(e)) * 62e3; eM = clamp(eM, -14e3, 14e3); this.esp = 1; const k = 1 - clamp((Math.abs(e) - 0.05) * 5, 0, 0.8); Tf *= k; Tr *= k; }
    }

    let Fx = 0, Fy = 0, Mz = 0, Pm = 0, tc = 0, abs = 0, sF = 0, sR = 0;
    const cs = Math.cos(this.steer), sn = Math.sin(this.steer);
    // двигатель делит момент поровну между колёсами оси, поэтому ограничение — по худшему колесу
    for (let ax = 0; ax < 2; ax++) {
      const i0 = ax * 2, front = ax === 0; let T = front ? Tf : Tr; const px = front ? this.a : -this.b, cap = [0, 0], F = [];
      for (let k = 0; k < 2; k++) {
        const i = i0 + k, py = k ? -TRACK / 2 : TRACK / 2, bx = v - this.r * py, by = this.vy + this.r * px;
        const wx = front ? bx * cs + by * sn : bx, wy = front ? -bx * sn + by * cs : by;
        const muI = this.mu * (1 - 0.07 * ((fz[i] * 4) / W - 1)) * this.aqua(av), N = Math.max(60, fz[i]);
        F.push({ i, py, wx, wy, N, mu: muI }); const s = Math.min(0.98, Math.abs(this.sy[i])); cap[k] = muI * N * Math.sqrt(1 - s * s) * R;
      }
      if (this.assists) { const m = 1.9 * Math.min(cap[0], cap[1]); if (Math.abs(T) > m) { if (T * dir > 0 || av < 1) tc = 1; T = clamp(T, -m, m); } }
      for (let k = 0; k < 2; k++) {
        const { i, py, wx, wy, N, mu } = F[k]; let Tb = fr[ax];
        if (eM) { const add = (Math.abs(eM) / (TRACK / 2)) * R; if (front ? (eM > 0) === (k === 0) : false) Tb += add; }
        if (this.assists && av > 1.5) { const m = Math.max(0, 0.96 * cap[k] - Math.max(0, -dir * T / 2)); if (Tb > m) { Tb = m; if (this.brake > 0.1) abs = 1; } }
        // скольжение; у нуля скорости знаменатель ограничен, чтобы не было дрожания
        const den = Math.max(Math.abs(wx), 4.5), w = this.w[i];
        const sx = (w * R - wx) / den, sy = -wy / den, qx = sx / KP, qy = sy / AP, q = Math.hypot(qx, qy), f = q > 1e-6 ? (mu * N * magic(q)) / q : mu * N * C * B;
        const fx = f * qx, fy = f * qy; this.sx[i] = qx; this.sy[i] = qy;
        // вращение колеса
        const I = this.Iw[ax]; let nw = w + ((T / 2 - fx * R) / I) * h; const bd = (Tb / I) * h; nw = Math.abs(nw) <= bd ? 0 : nw - Math.sign(nw) * bd; this.w[i] = nw;
        const X = front ? fx * cs - fy * sn : fx, Y = front ? fx * sn + fy * cs : fy;
        Fx += X; Fy += Y; Mz += X * -py + Y * px; Pm += (T / 2) * w; if (front) sF = Math.max(sF, q); else sR = Math.max(sR, q);
      }
    }
    // --- сопротивления: воздух, качение, водяная плёнка, уклон
    Fx -= 0.5 * RHO * 0.199 * AREA * v * av + (0.0095 * W + this.wet * 1.9 * av) * clamp(v / 0.3, -1, 1) + W * this.slope; Fy += W * this.bank;
    const ax = Fx / this.m, ay = Fy / this.m;
    this.vx += (ax + this.r * this.vy) * h; this.vy += (ay - this.r * this.vx) * h; this.r += (Mz / this.Iz) * h;
    // удержание на месте
    this.hold = Math.abs(this.vx) < 0.25 && this.drive < 0.01;
    if (this.hold) { this.vx *= 1 - 12 * h; this.vy *= 1 - 12 * h; this.r *= 1 - 12 * h; for (let i = 0; i < 4; i++) this.w[i] = this.vx / R; }
    this.psi += this.r * h;
    const sp = Math.sin(this.psi), cp = Math.cos(this.psi);
    this.x += (-sp * this.vx - cp * this.vy) * h; this.z += (-cp * this.vx + sp * this.vy) * h;
    const f = 1 - Math.exp(-h * 22); this.ax += (ax - this.ax) * f; this.ay += (ay - this.ay) * f;
    // --- энергия
    const aux = 1.4e3, Pb = (Pm > 0 ? Pm / 0.91 : Pm * 0.86) + aux; this.power += (Pb - this.power) * (1 - Math.exp(-h * 9));
    this.soc = clamp(this.soc - (Pb * h) / (S.bat * 3.6e6), 0, 1); this.trip += Math.abs(this.vx) * h; this.energy += Pb * h;
    this.slipF = sF; this.slipR = sR; this.tc = Math.max(tc, this.tc - 4 * h); this.abs = Math.max(abs, this.abs - 4 * h);
  }

  /** Аквапланирование: доля сцепления, остающаяся при слое воды wet (0…1) на скорости v. */
  aqua(v) { return 1 - this.wet * (0.1 + 0.62 * clamp((v - 24) / 26, 0, 1) ** 1.4); }

  /** Кузов на подвеске: клевки, крены, вертикальные колебания. bump — толчок от дороги (м/с²). */
  body(dt, bump = 0) {
    const w = 2 * Math.PI, sp = (x, v, t, f, z) => { const k = (w * f) ** 2, c = 2 * z * w * f; return v + (k * (t - x) - c * v) * dt; };
    const n = Math.max(1, Math.ceil(dt / 0.004)); dt /= n;
    for (let i = 0; i < n; i++) {
      this.vp = sp(this.pitch, this.vp, this.ax * 0.0021, 1.5, 0.36); this.pitch += this.vp * dt;
      this.vr = sp(this.roll, this.vr, this.ay * 0.0033, 1.7, 0.38); this.roll += this.vr * dt;
      this.vh = sp(this.heave, this.vh, 0, 1.35, 0.34) + bump * dt; this.heave += this.vh * dt;
    }
  }

  get kmh() { return Math.abs(this.vx) * 3.6; }
  /** Запас хода, км — по сглаженному среднему расходу. */
  get range() { return (this.soc * this.spec.bat) / (this.cons / 100); }
}
