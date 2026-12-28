// Камера: осмотр с места (look) или облёт детали (orbit), плавные переходы между ракурсами.
import * as THREE from 'three';

export const VIEWS = {
  driver: { name: 'Водитель', eye: [-0.37, 1.0, 0.2], at: [-0.16, 0.71, -0.8], fov: 62 },
  center: { name: 'Общий вид', eye: [0, 1.0, 0.5], at: [0, 0.66, -0.8], fov: 62 },
  passenger: { name: 'Пассажир', eye: [0.42, 1.0, 0.22], at: [-0.1, 0.66, -0.75], fov: 62 },
  rear: { name: 'Задний ряд', eye: [0.24, 1.03, 1.32], at: [-0.06, 0.7, -0.6], fov: 66 },
  sofa: { name: 'Диван', eye: [0, 1.04, 0.1], at: [0, 0.62, 1.5], fov: 68 },
  wheel: { name: 'Руль', eye: [-0.27, 0.86, 0.06], at: [-0.355, 0.67, -0.4], fov: 46, orbit: true, r: [0.25, 0.6] },
  screen: { name: 'Экран', eye: [0.12, 0.88, -0.06], at: [0.02, 0.735, -0.74], fov: 56, orbit: true, r: [0.25, 0.8] },
  console: { name: 'Консоль', eye: [0.16, 0.84, -0.03], at: [0, 0.47, -0.4], fov: 46, orbit: true, r: [0.22, 0.62] },
  door: { name: 'Дверь', eye: [0.12, 0.84, 0.02], at: [0.74, 0.6, -0.22], fov: 60, orbit: true, r: [0.35, 0.72] },
  speaker: { name: 'Динамик', eye: [0.36, 0.93, -0.42], at: [0.655, 0.765, -0.76], fov: 40, orbit: true, r: [0.25, 0.6] },
};

const ease = (t) => t * t * t * (t * (6 * t - 15) + 10);
const BOX = new THREE.Box3(new THREE.Vector3(-0.62, 0.5, -0.62), new THREE.Vector3(0.62, 1.12, 1.45));

export class Rig {
  constructor(camera, el, onMove) {
    Object.assign(this, { camera, el, onMove, eye: new THREE.Vector3(), at: new THREE.Vector3(), yaw: 0, pitch: 0, dist: 1, fov: 60, vy: 0, vp: 0, moving: false });
    const pts = new Map(); let pinch = 0;
    el.addEventListener('pointerdown', (e) => { el.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); this.anim = null; });
    const up = (e) => { pts.delete(e.pointerId); pinch = 0; };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('pointermove', (e) => {
      const p = pts.get(e.pointerId); if (!p) return;
      const dx = e.clientX - p[0], dy = e.clientY - p[1]; p[0] = e.clientX; p[1] = e.clientY;
      if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) this.zoom(pinch / d); pinch = d; return; }
      const k = (this.view.orbit ? 0.0042 : (this.fov * Math.PI) / 180 / el.clientHeight);
      this.vy += dx * k * (this.view.orbit ? -1 : 1) * 0.35; this.vp += dy * k * (this.view.orbit ? -1 : 1) * 0.35;
    });
    el.addEventListener('wheel', (e) => { e.preventDefault(); this.anim = null; this.zoom(Math.exp(e.deltaY * 0.0009)); }, { passive: false });
  }

  zoom(k) {
    if (this.view.orbit) this.dist = THREE.MathUtils.clamp(this.dist * k, ...this.view.r);
    else this.fov = THREE.MathUtils.clamp(this.fov * k, 22, 80);
    this.moving = true;
  }

  /** Углы направления взгляда из пары точек. */
  static angles(eye, at) { const d = at.clone().sub(eye), l = d.length(); return { yaw: Math.atan2(-d.x, -d.z), pitch: Math.asin(d.y / l), dist: l }; }

  go(id, instant) {
    const v = VIEWS[id]; this.view = v; this.id = id; this.vy = this.vp = 0;
    const eye = new THREE.Vector3(...v.eye), at = new THREE.Vector3(...v.at), a = Rig.angles(eye, at);
    // на узких экранах расширяем угол, чтобы сохранить охват по горизонтали
    const asp = this.camera.aspect, fov = asp < 1.5 ? Math.min(84, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(v.fov / 2)) * Math.min(1.6, 1.5 / asp)))) : v.fov;
    const from = { eye: this.camera.position.clone(), yaw: this.yaw, pitch: this.pitch, fov: this.fov };
    let dy = a.yaw - from.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.at.copy(at); this.dist = a.dist;
    if (instant) { this.eye.copy(eye); this.yaw = a.yaw; this.pitch = a.pitch; this.fov = fov; this.anim = null; this.moving = true; return; }
    this.anim = { t: 0, from, eye, yaw: from.yaw + dy, pitch: a.pitch, fov };
  }

  update(dt) {
    let moved = this.moving; this.moving = false;
    const A = this.anim;
    if (A) {
      A.t = Math.min(1, A.t + dt / 1.5); const k = ease(A.t);
      this.eye.lerpVectors(A.from.eye, A.eye, k); this.yaw = THREE.MathUtils.lerp(A.from.yaw, A.yaw, k); this.pitch = THREE.MathUtils.lerp(A.from.pitch, A.pitch, k); this.fov = THREE.MathUtils.lerp(A.from.fov, A.fov, k);
      if (A.t >= 1) this.anim = null; moved = true;
    } else if (Math.abs(this.vy) + Math.abs(this.vp) > 2e-5) {
      this.yaw += this.vy; this.pitch = THREE.MathUtils.clamp(this.pitch + this.vp, this.view.orbit ? -1.45 : -1.35, this.view.orbit ? 0.05 : 1.3);
      const f = Math.exp(-dt * 24); this.vy *= f; this.vp *= f; moved = true;
    }
    if (!moved) return false;
    const c = this.camera, cp = Math.cos(this.pitch), dir = new THREE.Vector3(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
    if (this.view.orbit && !this.anim && !A) { this.eye.copy(this.at).addScaledVector(dir, -this.dist); BOX.clampPoint(this.eye, this.eye); dir.copy(this.at).sub(this.eye); }
    c.position.copy(this.eye); c.up.set(0, 1, 0); c.lookAt(this.eye.clone().add(dir)); c.fov = this.fov; c.updateProjectionMatrix(); c.updateMatrixWorld();
    return true;
  }
}
