// Голова водителя: пружинная посадка, взгляд в поворот, осмотр мышью, быстрый взгляд в зеркала.
import * as THREE from 'three';

const clamp = THREE.MathUtils.clamp, damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));

export class Driver {
  constructor(camera, el) {
    this.c = camera; this.base = new THREE.Vector3(-0.365, 1.03, 0.06); this.p = new THREE.Vector3(); this.v = new THREE.Vector3(); this.yaw = this.pitch = this.roll = 0; this.my = this.mp = 0; this.idle = 9; this.fov = 61; this.zoom = 1; this.glance = 0; this.t = 0; this.shake = 0; this.motion = 1;
    this.e = new THREE.Euler(0, 0, 0, 'YXZ'); let on = false, x = 0, y = 0, id = -1;
    el.addEventListener('pointerdown', (e) => { if (on) return; on = true; id = e.pointerId; x = e.clientX; y = e.clientY; el.setPointerCapture(e.pointerId); });
    el.addEventListener('pointermove', (e) => { if (!on || e.pointerId !== id) return; this.my = clamp(this.my + (e.clientX - x) * 0.0028, -2.4, 2.4); this.mp = clamp(this.mp + (e.clientY - y) * 0.0024, -0.8, 0.7); x = e.clientX; y = e.clientY; this.idle = 0; });
    const up = (e) => { if (e.pointerId === id) on = false; }; el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); this.held = () => on;
    el.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom = clamp(this.zoom * Math.exp(e.deltaY * 0.0007), 0.55, 1.25); }, { passive: false });
  }

  /** s: { car, kAhead — кривизна впереди, steer01, bump } */
  update(dt, s) {
    const { car } = s, m = this.motion, v = Math.abs(car.vx); this.t += dt; const g = 9.81;
    // инерция тела: разгон вжимает в кресло, торможение подаёт вперёд, поворот кладёт набок
    const tx = clamp(car.ay / g, -1.2, 1.2) * 0.062, tz = clamp(car.ax / g, -1.2, 1.2) * (car.ax > 0 ? 0.05 : 0.085), ty = -Math.abs(tx) * 0.12 - Math.max(0, -tz) * 0.16;
    const n = Math.max(1, Math.ceil(dt / 0.005)), h = dt / n; for (let i = 0; i < n; i++) for (const [k, t, w, z] of [['x', tx, 8.5, 0.62], ['y', ty, 15, 0.42], ['z', tz, 8, 0.7]]) { this.v[k] += ((t * m - this.p[k]) * w * w - 2 * z * w * this.v[k] + (k === 'y' ? s.bump * 0.34 * m : 0)) * h; this.p[k] += this.v[k] * h; }
    this.shake = Math.max(0, this.shake - dt * 1.7); const q = this.shake ** 2, r = (a) => Math.sin(this.t * a) * Math.sin(this.t * a * 1.37 + 2);
    // взгляд: в поворот — по кривизне дороги впереди и повороту руля
    this.idle += this.held() ? 0 : dt; if (this.idle > 1.6 && v > 2) { this.my = damp(this.my, 0, 2.6, dt); this.mp = damp(this.mp, 0, 2.6, dt); }
    const look = clamp(s.kAhead * 26, -0.13, 0.13) * clamp(v / 14, 0, 1) + s.steer01 * 0.1 * (1 - clamp(v / 40, 0, 0.8)), G = this.glance; this.yaw = damp(this.yaw, look * m + (G ? G * (G > 0 ? 0.62 : 0.72) : 0), G ? 9 : 3.4, dt); this.pitch = damp(this.pitch, (car.ax / g) * 0.022 * m + (G ? -0.06 : 0), 5, dt); this.roll = damp(this.roll, clamp(car.ay / g, -1, 1) * -0.034 * m, 4, dt);
    const br = Math.sin(this.t * 1.15) * 0.0011, c = this.c; c.position.set(this.base.x + this.p.x + r(31) * 0.012 * q, this.base.y + this.p.y + br + r(37) * 0.014 * q, this.base.z + this.p.z - 0.018 * clamp(v / 45, 0, 1));
    this.e.set(-0.1 + this.pitch - car.pitch * 0.45 - this.mp + r(27) * 0.02 * q, -0.012 + this.yaw + this.my, this.roll + car.roll * 0.45 + r(23) * 0.03 * q); c.quaternion.setFromEuler(this.e);
    const f = (this.fov + 5 * clamp(v / 50, 0, 1) * m + clamp(car.ax / g, 0, 1) * 2 * m) * this.zoom, wide = c.aspect < 1.6 ? 1.6 / c.aspect : 1; c.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(f / 2)) * Math.min(1.7, wide))); c.updateProjectionMatrix(); c.updateMatrixWorld();
  }
}
