// Весь звук синтезируется: моторы, шины по воде, ветер, дождь по крыше, щётки, проезжающие машины и радио.
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export const TRACKS = [
  { title: 'Ночной проспект', sub: 'Ночное радио  ·  синтвейв', bpm: 84, len: 184, root: 45, ch: [[0, 3, 7, 10], [-4, 0, 3, 7], [3, 7, 10, 14], [-2, 2, 5, 10]], arp: [0, 7, 12, 15, 19, 15, 12, 7] },
  { title: 'Мокрый асфальт', sub: 'Ночное радио  ·  эмбиент', bpm: 66, len: 212, root: 43, ch: [[0, 7, 10, 14], [-5, 2, 7, 10], [-2, 5, 8, 12], [-4, 3, 7, 10]], arp: [0, 14, 7, 19, 12, 7, 14, 24] },
  { title: 'Триста десятый километр', sub: 'Ночное радио  ·  электро', bpm: 104, len: 168, root: 40, ch: [[0, 7, 12, 15], [-2, 5, 10, 14], [-4, 3, 8, 12], [-5, 2, 7, 11]], arp: [0, 12, 7, 12, 15, 12, 7, 19] },
];

export class Sound {
  constructor() { this.on = false; this.vol = 0.8; this.track = 0; this.radio = true; this.music = 0.7; this.pos = 0; }

  start() {
    if (this.ac) { this.ac.resume(); return; }
    const ac = (this.ac = new AudioContext()), out = (this.out = ac.createGain()), comp = ac.createDynamicsCompressor(); out.gain.value = 0; out.connect(comp).connect(ac.destination);
    // обшивка и двойные стёкла съедают верх: два каскада среза и лёгкий низкий гул салона. Музыка идёт мимо
    const bus = (this.bus = ac.createGain()), c1 = ac.createBiquadFilter(), c2 = ac.createBiquadFilter(), body = ac.createBiquadFilter(); this.cab = ac.createGain(); c1.type = c2.type = 'lowpass'; c1.frequency.value = 430; c1.Q.value = 0.55; c2.frequency.value = 560; c2.Q.value = 0.6; body.type = 'peaking'; body.frequency.value = 115; body.Q.value = 0.8; body.gain.value = 3; this.cab.gain.value = 1.1; bus.connect(c1).connect(c2).connect(body).connect(this.cab).connect(out);
    const buf = (sec, f) => { const b = ac.createBuffer(2, ac.sampleRate * sec, ac.sampleRate); for (let c = 0; c < 2; c++) f(b.getChannelData(c), c); return b; };
    const white = buf(3, (d) => { for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; });
    // удары капель о стекло: каждый слышен отдельно, глухой и короткий, со своим местом слева или справа
    const drops = (sec, perSec) => {
      const sr = ac.sampleRate, b = ac.createBuffer(2, sr * sec, sr), L = b.getChannelData(0), Rt = b.getChannelData(1), N = L.length, len = Math.round(sr * 0.09);
      for (let k = 0; k < sec * perSec; k++) {
        const p = (Math.random() * N) | 0, a = 0.25 + 0.75 * Math.random() ** 2.5, f = 95 + Math.random() * 150, tau = (0.007 + Math.random() * 0.011) * sr, pan = 0.2 + Math.random() * 0.6; let ph = 0, lp = 0;
        for (let i = 0; i < len; i++) { const env = (1 - Math.exp(-i / (0.0012 * sr))) * Math.exp(-i / tau); ph += (6.2832 * f * (1 + 0.6 * Math.exp(-i / (0.004 * sr)))) / sr; lp += ((Math.random() * 2 - 1) - lp) * 0.07; const x = a * env * (Math.sin(ph) + lp * 1.1), q = (p + i) % N; L[q] += x * Math.sqrt(1 - pan); Rt[q] += x * Math.sqrt(pan); }
      }
      return b;
    };
    const loop = (b, rate = 1) => { const s = ac.createBufferSource(); s.buffer = b; s.loop = true; s.playbackRate.value = rate; s.start(0, Math.random() * 2); return s; };
    const chain = (src, type, f, q = 0.7) => { const F = ac.createBiquadFilter(), g = ac.createGain(); F.type = type; F.frequency.value = f; F.Q.value = q; g.gain.value = 0; src.connect(F).connect(g).connect(bus); return { F, g }; };
    this.n = { drop: chain(loop(drops(11, 6)), 'lowpass', 620), drop2: chain(loop(drops(7, 13)), 'lowpass', 520), tyre: chain(loop(white, 0.7), 'lowpass', 300), hiss: chain(loop(white, 0.8), 'bandpass', 900, 0.4), wind: chain(loop(white, 0.8), 'bandpass', 420, 0.5), fx: chain(loop(white), 'bandpass', 900, 0.8) };
    this.white = white; const m = (this.m = ac.createGain()); m.gain.value = 0; const lp = (this.mf = ac.createBiquadFilter()); lp.type = 'lowpass'; lp.frequency.value = 1800; m.connect(lp).connect(bus);
    this.osc = [['triangle', 1, 0.5], ['sine', 2.02, 0.3], ['sawtooth', 0.5, 0.1], ['sine', 5.98, 0.14]].map(([t, k, a]) => { const o = ac.createOscillator(), g = ac.createGain(); o.type = t; g.gain.value = a; o.connect(g).connect(m); o.start(); return { o, k }; });
    // радио: приглушённый салонный тракт с отзвуком
    const r = (this.rg = ac.createGain()), rf = ac.createBiquadFilter(), dl = ac.createDelay(1), fb = ac.createGain(), wt = ac.createGain(); rf.type = 'lowpass'; rf.frequency.value = 5200; dl.delayTime.value = 0.36; fb.gain.value = 0.42; wt.gain.value = 0.3; r.connect(rf).connect(out); r.connect(dl); dl.connect(fb).connect(dl); dl.connect(wt).connect(rf); r.gain.value = 0;
    this.next = ac.currentTime + 0.2; this.step = 0; this.on = true;
  }

  mute(v) { if (this.ac) this.out.gain.setTargetAtTime(v ? 0 : this.vol, this.ac.currentTime, 0.12); }
  set(p, v, t = 0.06) { p.setTargetAtTime(v, this.ac.currentTime, t); }

  update(dt, S) {
    if (!this.on) return; const { car, rain, cover, wipe } = S, v = Math.abs(car.vx), k = v / 40, n = this.n, w = (v / 0.352) * car.spec.gear, load = clamp(Math.abs(car.power) / 220e3, 0, 1);
    const f = Math.max(28, (w / 6.283) * 1.0); this.osc.forEach(({ o, k: q }) => this.set(o.frequency, Math.min(9000, f * q * 1.6), 0.03)); this.set(this.m.gain, v < 0.2 ? 0 : 0.014 + 0.075 * load ** 0.7 * (1 - 0.4 * clamp(k - 1, 0, 1))); this.set(this.mf.frequency, 900 + 2600 * load + v * 30);
    const wet = rain * (1 - cover); this.set(n.drop.g.gain, 0.1 * Math.min(1, wet * 1.6), 0.1); this.set(n.drop2.g.gain, 0.085 * clamp(wet * (0.5 + k * 0.6) - 0.2, 0, 1), 0.2); this.set(n.tyre.g.gain, 0.17 * (1 - Math.exp(-k * 2.2))); this.set(n.tyre.F.frequency, 150 + Math.min(v, 34) * 5);
    this.set(n.hiss.g.gain, 0.014 * clamp(k * 1.3, 0, 1) * (0.35 + rain * 0.65)); this.set(n.wind.g.gain, 0.045 * (1 - Math.exp(-k * k))); this.set(n.wind.F.frequency, 260 + Math.min(v, 40) * 4); const sl = clamp(Math.max(car.slipF, car.slipR) - 0.85, 0, 1); this.set(n.fx.g.gain, S.scrape ? 0.32 : 0.1 * sl * clamp(v / 6, 0, 1), 0.03); this.set(n.fx.F.frequency, S.scrape ? 1500 : 850);
    if (wipe) this.swish(); if (S.tick) this.click(S.tick > 0 ? 620 : 480);
    this.set(this.rg.gain, this.radio ? 0.85 * this.music ** 1.5 : 0, 0.1); if (this.radio) { this.pos += dt; const T = TRACKS[this.track]; if (this.pos > T.len) this.skip(1); while (this.next < this.ac.currentTime + 0.18) this.seq(); } else this.next = this.ac.currentTime + 0.1;
  }

  skip(d) { this.track = (this.track + d + TRACKS.length) % TRACKS.length; this.pos = 0; this.step = 0; }
  card() { const T = TRACKS[this.track], f = (x) => `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, '0')}`; return { title: T.title, sub: T.sub, at: f(this.pos), end: f(T.len), pos: this.pos / T.len, on: this.radio && this.on }; }

  note(type, f, t, a, d, vol, cut) { const ac = this.ac, o = ac.createOscillator(), g = ac.createGain(), F = ac.createBiquadFilter(); o.type = type; o.frequency.value = f; F.type = 'lowpass'; F.frequency.setValueAtTime(cut, t); F.frequency.exponentialRampToValueAtTime(Math.max(80, cut * 0.35), t + d); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + d); o.connect(F).connect(g).connect(this.rg); o.start(t); o.stop(t + d + 0.05); return o; }
  seq() {
    const T = TRACKS[this.track], s = this.step++, t = this.next, q = 60 / T.bpm / 2, bar = Math.floor(s / 16), c = T.ch[bar % 4], hz = (n) => 440 * 2 ** ((T.root + n - 69) / 12); this.next += q;
    if (s % 16 === 0) c.forEach((n, i) => { this.note('sawtooth', hz(n + 12) * 1.003, t, 1.1, q * 17, 0.1, 900 + i * 160); this.note('sawtooth', hz(n + 12) * 0.997, t, 1.3, q * 17, 0.1, 800); });
    if (s % 8 === 0 || s % 16 === 11) this.note('triangle', hz(c[0] - 12), t, 0.02, q * 5, 0.5, 420);
    if (bar > 1) this.note('square', hz(c[0] + 24 + T.arp[s % 8] - (s % 8 > 3 ? 12 : 0)), t, 0.01, q * 1.7, 0.055, 1700 + 900 * Math.sin(s * 0.05));
    if (bar > 3) { if (s % 4 === 0) { const o = this.note('sine', 120, t, 0.004, 0.24, 0.75, 900); o.frequency.exponentialRampToValueAtTime(42, t + 0.12); } if (s % 8 === 4) this.burst(t, 0.16, 1900, 0.16, this.rg); if (s % 2) this.burst(t, 0.035, 8000, 0.05, this.rg); }
  }
  burst(t, d, f, vol, dst = this.bus, pan = 0, type = 'bandpass') { const ac = this.ac, s = ac.createBufferSource(), F = ac.createBiquadFilter(), g = ac.createGain(), p = ac.createStereoPanner(); s.buffer = this.white; F.type = type; F.frequency.value = f; F.Q.value = 0.7; p.pan.value = pan; g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + Math.min(0.12, d * 0.3)); g.gain.exponentialRampToValueAtTime(0.0001, t + d); s.connect(F).connect(g).connect(p).connect(dst); s.start(t, Math.random() * 2); s.stop(t + d + 0.02); }
  swish() { this.burst(this.ac.currentTime, 0.42, 420, 0.05); }
  click(f) { this.burst(this.ac.currentTime, 0.03, f, 0.34); }
  pass(pan, k) { if (this.on) this.burst(this.ac.currentTime, 0.75, 520, 0.3 * k, this.bus, pan); }
  hit(k) { if (!this.on) return; const t = this.ac.currentTime; this.burst(t, 0.5, 260, 0.9 * k, this.bus, 0, 'lowpass'); this.burst(t, 0.25, 2600, 0.35 * k); const o = this.ac.createOscillator(), g = this.ac.createGain(); o.frequency.setValueAtTime(95, t); o.frequency.exponentialRampToValueAtTime(30, t + 0.3); g.gain.setValueAtTime(0.9 * k, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.4); o.connect(g).connect(this.bus); o.start(t); o.stop(t + 0.45); }
}
