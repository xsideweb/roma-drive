// Сверка физики с паспортом: node tools/test-physics.mjs
import { Car, SPECS } from '../src/game/physics.js';

const run = (car, ctl, until, max = 120) => { let t = 0; while (t < max && !until(car, t)) { car.step(1 / 240, ctl(car, t)); t += 1 / 240; } return t; };
const go = () => ({ throttle: 1, brake: 0, steer: 0 }), stop = () => ({ throttle: 0, brake: 1, steer: 0 });
let bad = 0; const check = (name, v, lo, hi, u = '') => { const ok = v >= lo && v <= hi; if (!ok) bad++; console.log(ok ? '  ок ' : ' МИМО', name, v.toFixed(2) + u, `(норма ${lo}…${hi})`); };

for (const id of Object.keys(SPECS)) {
  const S = SPECS[id];
  for (const [road, mu, wet] of [['сухо', 1.05, 0], ['дождь', 0.8, 0.12]]) {
    console.log(`\n${S.name}, ${road}`);
    const mk = (v = 0) => { const c = new Car(id); c.mode = 'sport'; c.mu = mu; c.wet = wet; c.reset(0, 0, 0, v / 3.6); c.wet = wet; return c; };
    let c = mk(); const t = run(c, go, (q) => q.kmh >= 100); const dry = !wet;
    check('0–100', t, dry ? S.t100 - 0.12 : S.t100 - 0.1, dry ? S.t100 + 0.12 : S.t100 + 2, ' с');
    c = mk(); run(c, go, () => false, 60); check('макс. скорость', c.kmh, 207, 212, ' км/ч');
    c = mk(100); run(c, stop, (q) => q.kmh < 0.5, 20); check('торможение 100–0', c.trip, dry ? 33 : 42, dry ? 42 : 60, ' м');
    c = mk(110); const e0 = c.energy; run(c, (q) => ({ throttle: Math.max(0, 0.12 + (110 - q.kmh) * 0.05), brake: 0, steer: 0 }), () => false, 100);
    check('расход при 110', (c.energy - e0) / 3.6e6 / (c.trip / 1e5), 11, 22, ' кВт·ч/100 км');
    // установившийся поворот: максимум бокового ускорения
    c = mk(80); let top = 0; run(c, (q, s) => { top = Math.max(top, Math.abs(q.ay)); return { throttle: q.kmh < 80 ? 0.25 : 0, brake: 0, steer: Math.min(0.12, s * 0.02) }; }, () => false, 8);
    check('боковое', top / 9.81, mu * 0.8, mu * 1.12, ' g');
    // переставка: машина не должна уходить в занос с ESP
    c = mk(110); let yaw = 0; run(c, (q, s) => { yaw = Math.max(yaw, Math.abs(q.vy / q.vx)); return { throttle: 0.1, brake: 0, steer: s < 1 ? 0.05 : s < 2 ? -0.05 : 0 }; }, () => false, 5);
    check('угол заноса на переставке', yaw * 57.3, 0, 9, '°'); if (!Number.isFinite(c.x + c.z)) { bad++; console.log(' NaN'); }
  }
}
process.exit(bad ? 1 : 0);
