// Geely Galaxy E8: ночная трасса. Сборка всех систем и главный цикл.
import * as THREE from 'three';
import { Car, SPECS } from './physics.js';
import { Road, PROFILE as PR, laneD, hash } from './road.js';
import { World, LAMP_COL } from './world.js';
import { Traffic } from './traffic.js';
import { Pipeline } from './pipeline.js';
import { createCockpit, nightEnv } from './cockpit.js';
import { Dash } from './dash.js';
import { Driver } from './driver.js';
import { Sound } from './audio.js';
import { UI } from './ui.js';
import { Touch } from './touch.js';
import { TOUCH } from './device.js';
import { NL, U } from './glsl.js';
import './game.css';

const { clamp, lerp, smoothstep } = THREE.MathUtils, V3 = THREE.Vector3, damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const Q = new URLSearchParams(location.search), $ = (s) => document.querySelector(s);
const HEIGHT = 0.24, WB = 2.925; // пол салона над дорогой; база

const renderer = new THREE.WebGLRenderer({ canvas: $('#view'), powerPreference: 'high-performance', antialias: false });
renderer.toneMapping = THREE.AgXToneMapping; renderer.toneMappingExposure = 1.35; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false; renderer.info.autoReset = false;
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(56, 1, 0.03, 12), wcam = new THREE.PerspectiveCamera(56, 1, 0.35, 1400); camera.layers.set(0); wcam.layers.set(1); wcam.layers.enable(2);
const pipe = new Pipeline(renderer, TOUCH ? 2 : 4), pmrem = new THREE.PMREMGenerator(renderer), driver = new Driver(camera, renderer.domElement), sound = new Sound(), road = new Road(+Q.get('seed') || 7), car = new Car('awd');

/** Поза кузова: матрица «мир → автомобиль» относительно плавающего начала. */
const pose = { y: 0, pitch: 0, roll: 0, m: new THREE.Matrix4(), q: new THREE.Quaternion(), e: new THREE.Euler(0, 0, 0, 'YXZ'), matrix(a) { this.e.set(this.pitch, car.psi, this.roll); return this.m.compose(new V3(car.x - a.x, this.y - a.y, car.z - a.z), this.q.setFromEuler(this.e), new V3(1, 1, 1)).invert(); } };

const S = { // состояние, которое видят приборы и интерфейс
  car, road, s: 0, d: laneD(1), time: 0, limit: 110, lights: true, high: false, wiper: 1, turn: 0, blink: false, assist: false, setSpeed: 110, lane: 1, cars: [], raining: true, temp: 7, best: 0, t100: 0, radio: null, rain: 0.8, crashed: false, score: 0,
};
const set = Object.assign({ rain: 'auto', traffic: 1, quality: TOUCH ? 'low' : 'high', motion: 1, blur: 1, volume: 0.8, assists: true, spec: 'awd', mode: 'normal', led: '#8fd0ff', lka: true, music: 0.7 }, JSON.parse(localStorage.getItem('e8-drive') || '{}'));
const app = { S, set, car, road, driver, sound, pipe, renderer, scene, camera, wcam, ready: false, res: 1, up: 0, state: 'load', U, step, start, restart, apply, resume, pause }; window.__game = app;
const keys = new Set(), input = { throttle: 0, brake: 0, steer: 0 };
let touch, world, traffic, cock, dash, ui, steer = 0, frame = 0, revHold = 0, t0 = null, scrape = 0, stand = 1, lastCross = new Map(), haze = new THREE.Color(0.02, 0.02, 0.024), amb = new THREE.Color(0.03, 0.03, 0.035), lampE = new THREE.Color(), bump = 0, wipeWas = false, blinkWas = false, zone = null;

// ---------- качество и размер
const QUAL = { low: { dpr: 0.7, fog: 0.35, rain: 3500, shadow: false, mir: 4 }, medium: { dpr: 0.85, fog: 0.4, rain: 6000, shadow: true, mir: 3 }, high: { dpr: 1, fog: 0.5, rain: 9000, shadow: true, mir: 3 }, ultra: { dpr: 1.5, fog: 0.5, rain: 9000, shadow: true, mir: 2 } };
let dirty = false; // смена размера очищает холст: до показа его обязательно нужно перерисовать
function resize() {
  dirty = true;
  const q = QUAL[set.quality], w = innerWidth, h = innerHeight; pipe.q.fog = q.fog; pipe.nMax = q.rain; renderer.setPixelRatio(+Q.get('dpr') || Math.min(devicePixelRatio, 1.25) * q.dpr * app.res); renderer.setSize(w, h, false); camera.aspect = wcam.aspect = w / h;
  const s = renderer.getDrawingBufferSize(new THREE.Vector2()); pipe.setSize(s.x, s.y); if (cock) for (const k in cock.glasses) cock.glasses[k].mat.uniforms.uRes.value.copy(s);
}
function apply() {
  localStorage.setItem('e8-drive', JSON.stringify(set)); car.assists = set.assists; car.mode = set.mode; if (car.id !== set.spec) { const v = car.soc; car.setSpec(set.spec); car.soc = v; } driver.motion = set.motion; pipe.q.blur = set.blur; sound.vol = set.volume; sound.music = S.music = set.music; if (app.state === 'drive') sound.mute(false);
  if (traffic && traffic.density !== set.traffic) { traffic.density = set.traffic; traffic.reset(S.s); } if (cock) { const c = new THREE.Color(set.led); cock.M.led.emissive.copy(c); cock.M.led.emissiveIntensity = 2.6; cock.uniforms.uLed.value.copy(c).multiplyScalar(7); for (const l of cock.lights) l.castShadow = QUAL[set.quality].shadow; } resize();
}

// ---------- управление
const KEY = { KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', Space: 'hand', KeyQ: 'gl', KeyE: 'gr' };
addEventListener('keydown', (e) => {
  if (e.target.matches?.('input')) return; const a = KEY[e.code]; if (a) { keys.add(a); if (app.state === 'drive') e.preventDefault(); } const mv = /^(Minus|NumpadSubtract)$/.test(e.code) ? -0.1 : /^(Equal|NumpadAdd)$/.test(e.code) ? 0.1 : 0; if (mv && app.state === 'drive') { music(set.music + mv); return; } if (e.repeat) return;
  if (e.code === 'Escape' || e.code === 'KeyP') { app.state === 'drive' ? pause() : app.state === 'pause' && resume(); return; } if (app.state !== 'drive') return;
  const say = (t) => ui.toast(t);
  if (e.code === 'KeyT') { S.wiper = (S.wiper + 1) % 3; say(['Щётки выключены', 'Щётки: авто', 'Щётки: быстро'][S.wiper]); } else if (e.code === 'KeyF') { S.high = !S.high; } else if (e.code === 'KeyL') { S.lights = !S.lights; } else if (e.code === 'KeyG') toggleAssist(); else if (e.code === 'KeyM') { sound.radio = !sound.radio; say(sound.radio ? 'Музыка включена' : 'Музыка выключена'); } else if (e.code === 'KeyN') { sound.skip(1); sound.radio = true; } else if (e.code === 'KeyR') restart(); else if (e.code === 'KeyZ') S.turn = S.turn === -1 ? 0 : -1; else if (e.code === 'KeyX') S.turn = S.turn === 1 ? 0 : 1;
  else if (/^Digit[123]$/.test(e.code)) { set.mode = ['eco', 'normal', 'sport'][+e.code[5] - 1]; apply(); say(`Режим ${set.mode.toUpperCase()}`); } else if (S.assist && a === 'left') laneShift(-1); else if (S.assist && a === 'right') laneShift(1); else if (S.assist && a === 'up') { S.setSpeed = Math.min(200, S.setSpeed + 10); } else if (S.assist && a === 'down') toggleAssist(false);
});
addEventListener('keyup', (e) => keys.delete(KEY[e.code])); addEventListener('blur', () => { keys.clear(); if (app.state === 'drive' && !Q.has('auto')) pause(); });
function toggleAssist(v = !S.assist) { S.assist = v; if (v) { S.lane = clamp(Math.round((S.d - PR.inner) / PR.lane - 0.5), 0, 2); S.setSpeed = clamp(Math.round(car.kmh / 10) * 10 || S.limit, 60, 160); if (car.kmh < 55) S.setSpeed = S.limit; car.gear = 'D'; } touch.mark(); ui.toast(v ? `Ассистент ведёт машину, ${S.setSpeed} км/ч` : 'Управление у водителя'); }
function music(v) { set.music = sound.music = S.music = clamp(Math.round(v * 10) / 10, 0, 1); sound.radio = true; localStorage.setItem('e8-drive', JSON.stringify(set)); ui.mark(); ui.toast(`Музыка ${Math.round(set.music * 100)} %`); }
function laneShift(k) { S.lane = clamp(S.lane + k, 0, 2); S.turn = k; }

function controls(dt, P) {
  const pad = navigator.getGamepads?.()[0], dead = (x) => (Math.abs(x) < 0.09 ? 0 : (x - Math.sign(x) * 0.09) / 0.91); let up = keys.has('up') ? 1 : 0, dn = keys.has('down') ? 1 : 0, st = (keys.has('left') ? 1 : 0) - (keys.has('right') ? 1 : 0), analog = false;
  if (pad?.connected) { up = Math.max(up, pad.buttons[7]?.value || 0); dn = Math.max(dn, pad.buttons[6]?.value || 0); const a = dead(pad.axes[0] || 0); if (Math.abs(a) > Math.abs(st)) { st = -Math.sign(a) * Math.abs(a) ** 1.5; analog = true; } }
  up = Math.max(up, touch.up); dn = Math.max(dn, touch.down); if (touch.active) { st = touch.steer; analog = true; }
  const v = Math.max(Math.abs(car.vx), 0.1), herr = Math.atan2(Math.sin(car.psi - P.h), Math.cos(car.psi - P.h)), ff = Math.atan(WB * road.at(Math.max(0, S.s + v * 0.35), {}).k) * (1 + 0.00075 * v * v);
  if (S.assist) { // ассистент: ПД-регулятор по полосе и дистанция до машины впереди
    const e = clamp(S.d - laneD(S.lane), -1.1, 1.1), w = 0.72, vv = Math.max(v, 9), ed = -vv * herr; const tgt = clamp(ff + (WB / (vv * vv)) * (w * w * e + 1.9 * w * ed) * (1 + 0.00075 * vv * vv), -0.35, 0.35); steer = damp(steer, tgt, 7, dt); let gap = 1e4, dv = 0; for (const c of traffic.cars) if (c.dir > 0 && Math.abs(c.d - S.d) < 2) { const g = c.s - S.s - 5 - (c.type === 2 ? 6 : 0); if (g > -3 && g < gap) { gap = g; dv = v - c.v; } }
    const v0 = S.setSpeed / 3.6, sx = 4 + Math.max(0, v * 1.5 + (v * dv) / 5), a = 1.7 * (1 - (v / v0) ** 4 - (sx / Math.max(gap, 0.5)) ** 2), F = clamp(a, -7, 1.8) + 0.12 + 0.279 * v * v / car.m; const mx = Math.min(car.spec.nm * car.spec.gear / 0.352, (car.spec.kw * 1000) / v) / car.m; input.throttle = F > 0 ? clamp((F / mx) ** (1 / 1.25) * 1.1, 0, 1) : 0; input.brake = F < -0.5 ? clamp(-F / 10.5, 0, 1) : 0; input.steer = steer; if (Math.abs(S.d - laneD(S.lane)) < 0.35) S.turn = 0; if (dn > 0.5) toggleAssist(false); return;
  }
  // угол руля ограничен тем, что шины могут реализовать на этой скорости
  const top = Math.min(0.56, Math.atan((WB * 6.4) / (v * v)) + 0.028), goal = clamp(st * top + (set.lka ? ff * clamp(v / 12, 0, 1) - (st ? 0 : herr * clamp(v / 20, 0, 1) * (0.9 / (1 + v * 0.05))) : 0), -0.58, 0.58), rate = analog ? 12 : st ? 3.6 : 5.5; steer = damp(steer, goal, rate, dt);
  // S на месте включает R, W возвращает D
  const mv = car.vx * 3.6; if (car.gear === 'D' && dn > 0.1 && Math.abs(mv) < 1.2) { revHold += dt; if (revHold > 0.45) { car.gear = 'R'; revHold = 0; } } else if (car.gear === 'R' && up > 0.1 && mv > -1.2) { car.gear = 'D'; revHold = 0; } else revHold = 0;
  const rev = car.gear === 'R'; input.throttle = rev ? dn : up; input.brake = rev ? up : car.gear === 'D' && Math.abs(mv) < 1.2 && dn ? 0.4 : dn; if (keys.has('hand')) { input.brake = 1; input.throttle = 0; } input.steer = steer;
}

// ---------- столкновения
function bounce(P, lim, side) { // отбойник: гасим поперечную скорость, трём по ходу
  const D = car.psi - P.h, vs = car.vx * Math.cos(D) - car.vy * Math.sin(D), vl = car.vx * Math.sin(D) + car.vy * Math.cos(D), into = side * -vl; const p = road.point(P.s, lim, 0, {}); car.x = p.x; car.z = p.z; if (into <= 0) { scrape = Math.min(1, Math.abs(vs) / 10); return; }
  const nl = -vl * 0.22, ns = vs - Math.sign(vs) * Math.min(Math.abs(vs), into * 0.55 + 0.05); car.vx = ns * Math.cos(D) + nl * Math.sin(D); car.vy = -ns * Math.sin(D) + nl * Math.cos(D); car.r = car.r * 0.4 - D * 2.6; scrape = 1; if (into > 0.7) { sound.hit(clamp(into / 7, 0.15, 1)); driver.shake = Math.max(driver.shake, clamp(into / 5, 0.2, 1)); driver.v.x += side * into * 0.05; } if (into > 8.5) crash('Удар в ограждение', into);
}
function crash(why, k) { if (S.crashed) return; S.crashed = true; touch.release(); driver.shake = 1.4; driver.v.z -= clamp(k * 0.09, 0.4, 1.6); sound.hit(1); app.state = 'crash'; setTimeout(() => { if (app.state === 'crash') { sound.mute(true); ui.crash(why, S); } }, 1500); }

// ---------- шаг мира
function step(dt) {
  S.time += dt; const auto = Q.has('auto'); let P = road.project(car.x, car.z, S.s); if (app.state !== 'drive') { input.throttle = 0; input.brake = 0.7; input.steer = steer; } else controls(dt, P);
  const cover = world.cover(S.s), base = { auto: 0.62 + 0.36 * Math.sin(S.s * 0.00061 + 1.1) * Math.sin(S.s * 0.00023 + S.time * 0.004 + 1.4), light: 0.35, heavy: 0.8, storm: 1.05, off: 0 }[set.rain]; S.rain = damp(S.rain, base, 0.5, dt); S.raining = S.rain > 0.05;
  const wet = set.rain === 'off' ? 0.35 : 0.72 + 0.28 * S.rain; car.mu = 1.02 - 0.24 * wet; car.wet = Math.max(0, S.rain * 0.24 + 0.16 * S.rain * Math.max(0, Math.sin(S.s * 0.017) * Math.sin(S.s * 0.0041 + 2)));
  car.slope = P.g; const v = Math.abs(car.vx); bump = damp(bump, (Math.random() - 0.5) * 2.2 * Math.sqrt(v / 25) + (cover && !step.was ? 2.2 : 0), 26, dt); step.was = cover; car.step(dt, input); car.body(0.0001, bump * 60 * 0.4);
  P = road.project(car.x, car.z, P.s); const lo = PR.median + 0.98, hi = PR.rail - 1.0; scrape = Math.max(0, scrape - dt * 5); if (P.d < lo) { bounce(P, lo, -1); P.d = lo; } else if (P.d > hi) { bounce(P, hi, 1); P.d = hi; } if (P.s < -40) { const p = road.point(-40, P.d, 0, {}); car.x = p.x; car.z = p.z; car.vx = Math.max(0, car.vx); }
  S.s = P.s; S.d = P.d; pose.y = P.y + HEIGHT + car.heave; pose.pitch = Math.atan(P.g) * Math.cos(car.psi - P.h) + car.pitch; pose.roll = -car.roll + Math.atan(P.g) * Math.sin(car.psi - P.h) * -1;
  // поток машин
  const me = { s: S.s, d: S.d, v: car.vx }; traffic.update(dt, me, S.time); S.cars = traffic.cars; const h = traffic.hit(me);
  if (h && app.state === 'drive') { const c = h.c, rv = car.vx - c.dir * c.v; if (h.y < h.x) { car.vy += Math.sign(h.dd) * 0.9; const p = road.point(S.s, S.d - Math.sign(h.dd) * h.y, 0, {}); car.x = p.x; car.z = p.z; scrape = 1; if (Math.abs(rv) > 14) crash('Боковое столкновение', 9); else if (scrape < 0.9) sound.hit(0.4); } else { const m2 = c.type === 2 ? 18000 : 1700, J = (1.12 * rv * m2) / (car.m + m2), im = Math.abs(J); car.vx -= J; c.v = Math.max(0, c.v + (J * car.m / m2) * c.dir); const p = road.point(S.s - Math.sign(h.ds) * (h.x + 0.05), S.d, 0, {}); car.x = p.x; car.z = p.z; sound.hit(clamp(im / 8, 0.2, 1)); driver.shake = Math.max(driver.shake, clamp(im / 6, 0.2, 1.2)); driver.v.z -= J * 0.06; if (im > 7) crash(c.type === 2 ? 'Столкновение с фурой' : 'Столкновение', im); } }
  for (const c of traffic.cars) { const z = c.s - S.s, w = lastCross.get(c); if (w !== undefined && w * z < 0 && Math.abs(z) < 30) { const rv = Math.abs(car.vx - c.dir * c.v); if (rv > 8) sound.pass(c.dir < 0 || c.d < S.d ? -0.7 : 0.7, clamp(rv / 55, 0.15, 1) * (c.type === 2 ? 1.5 : 1)); } lastCross.set(c, z); }
  // замеры и расход
  S.best = Math.max(S.best, car.kmh); stand = car.kmh < 0.6 ? stand + dt : car.kmh < 1 ? stand : 0; if (stand > 0.25) t0 = null; else if (car.kmh < 1 && t0 === null) t0 = -1; if (t0 === null && car.kmh >= 1 && input.throttle > 0.5) t0 = S.time - 0.05; if (t0 !== null && t0 >= 0) { if (car.kmh >= 100) { const t = S.time - t0; if (t < 12) { S.t100 = t; ui?.toast(`0–100 за ${t.toFixed(2).replace('.', ',')} с`); } t0 = -1; } else if (input.throttle < 0.3) t0 = -1; }
  if (v > 5) { const now = clamp(car.power / 1000 / (v * 3.6) * 100, -40, 90); car.cons = clamp(damp(car.cons, now, 0.012, dt), 9, 60); }
  S.blink = S.time * 1.5 % 1 < 0.52; S.tick = S.turn && S.blink !== blinkWas ? (S.blink ? 1 : -1) : 0; blinkWas = S.blink; if (S.turn && !S.assist && Math.abs(steer) > 0.02 && Math.sign(-steer) !== S.turn && v > 5) S.turn = 0;
  driver.glance = keys.has('gl') ? 1 : keys.has('gr') ? -1 : 0; driver.update(dt, { car, kAhead: road.at(Math.max(0, S.s + 30 + v * 0.9), {}).k, steer01: steer / 0.4, bump: bump * 9 });
  return cover;
}

// ---------- свет и кадр
function light(dt, cover) {
  U.uTime.value += dt; U.uFlow.value = (U.uFlow.value + car.vx * dt) % 4000; U.uRain.value = S.rain * (1 - 0 * cover); U.uWet.value = set.rain === 'off' ? 0.3 : 0.7 + 0.25 * S.rain; U.uSig.value = 0.0026 + 0.0026 * S.rain; U.uHead.value.w = S.lights ? 1 : 0; U.uHigh.value = damp(U.uHigh.value, S.high && S.lights ? 1 : 0, 9, dt);
  const sc = world.update(S.s, pose); S.limit = sc.speed; zone = sc; traffic.render(pose, world.anchor, { s: S.s, v: car.vx }, pipe, S.time);
  for (const l of world.heads) { const p = l.c; if (p.z < 60 && p.z > -760) pipe.addGlare(p, LAMP_COL[l.kind], 1500, 1); }
  // дымка светится цветом ближайших фонарей
  let sum = 0; lampE.setRGB(0, 0, 0); for (let i = 0; i < NL; i++) { const w = U.uLamp.value[i].w * Math.exp(-Math.abs(U.uLamp.value[i].z) / 90), c = U.uLampC.value[i]; lampE.r += c.x * w; lampE.g += c.y * w; lampE.b += c.z * w; sum += w; } lampE.multiplyScalar(1 / 9000);
  const k = 1 - Math.exp(-dt * 2.2); haze.lerp(new THREE.Color(0.0085 + lampE.r * 0.034, 0.0098 + lampE.g * 0.034, 0.0135 + lampE.b * 0.034), k); amb.lerp(new THREE.Color(0.032 + lampE.r * 0.09, 0.037 + lampE.g * 0.09, 0.048 + lampE.b * 0.09), k); U.uHaze.value.copy(haze); U.uAmb.value.copy(amb);
  // салон: рассеянный свет снаружи + два ближайших фонаря с тенями
  const u = cock.uniforms, inK = 1 - cover * 0.6; u.uGI.value.set(amb.r + 0.004, amb.g + 0.005, amb.b + 0.008).multiplyScalar(20 * inK); u.uSat.value = 0.25; u.uOutK.value = clamp((haze.r + haze.g + haze.b) * 9, 0.15, 3);
  const L = world.heads.filter((l) => l.c.y > 2).sort((a, b) => Math.abs(a.c.z) - Math.abs(b.c.z)); let n = 0, zz = 1e9; for (const l of L) { if (n > 1) break; if (Math.abs(l.c.z - zz) < 4) continue; zz = l.c.z; const D = cock.lights[n++], p = l.c, r2 = p.lengthSq(), w = clamp(1 - Math.abs(p.z) / l.gap, 0, 1), c = LAMP_COL[l.kind], cs = p.y / Math.sqrt(r2); D.color.setRGB(c.x, c.y, c.z); D.intensity = (1250 / r2) * smoothstep(cs, 0.08, 0.45) * Math.min(1, w * 2.2) * (l.kind === 'led' ? 2.4 : 4.2) * (1 - cover); D.position.copy(p).normalize().multiplyScalar(4.6).add(D.target.position); D.updateMatrixWorld(); D.target.updateMatrixWorld(); } while (n < 2) cock.lights[n++].intensity = 0;
}

function render(dt, cover) {
  const inr = { heavy: smoothstep(S.rain, 0.5, 0.8) * (1 - cover), rain: S.rain * (1 - cover), speed: Math.abs(car.vx), ax: car.ax, ay: car.ay }, G = cock.glasses; G.front.rg.update(dt, { ...inr, mode: S.wiper }); if (frame % 2) G.left.rg.update(dt * 2, { ...inr, rain: inr.rain * 0.8, ay: 0 }); else G.right.rg.update(dt * 2, { ...inr, rain: inr.rain * 0.8, ay: 0 });
  const w = G.front.rg; cock.poseBlades(w.ang); S.wipe = w.busy && !wipeWas; wipeWas = w.busy;
  cock.wheel.rotation.z = clamp(steer * 4.6, -2.5, 2.5); cock.pedals[0].rotation.x = -car.brake * 0.16; cock.pedals[1].rotation.x = -car.drive * 0.13;
  const tint = amb.r + amb.g + amb.b; for (const g in G) G[g].mat.uniforms.uIn.value.setRGB(0.006 + tint * 0.02, 0.008 + tint * 0.022, 0.012 + tint * 0.024);
  dash.update(S); pipe.glare.geometry.instanceCount = pipe.gn; pipe.gP.needsUpdate = pipe.gC.needsUpdate = true; pipe.rain.geometry.instanceCount = Math.min(pipe.nMax, Math.round(pipe.nMax * clamp(S.rain, 0, 1)));
  const R = pipe.rain.material.uniforms, wind = 1.2 * Math.sin(S.time * 0.21), rel = R.uRel.value.set(car.vy + wind, -8.6 - S.rain * 1.6, car.vx); R.uOff.value.addScaledVector(rel, dt); R.uOff.value.x %= 34; R.uOff.value.y %= 15; R.uOff.value.z %= 62; if (cover) pipe.rain.geometry.instanceCount = Math.round(pipe.rain.geometry.instanceCount * 0.5);
  wcam.fov = camera.fov; wcam.position.copy(camera.position); wcam.quaternion.copy(camera.quaternion); wcam.updateProjectionMatrix(); wcam.updateMatrixWorld();
  const q = QUAL[set.quality], which = [1, 0, 2, 1][frame % q.mir] ?? 1; U.uFwd.value = 1; renderer.setClearColor(new THREE.Color().copy(haze), 1);
  cock.mirrors.update(renderer, scene, camera, { near: 0.3, far: 420, layers: [6, 2 | 8, 6], only: q.mir === 2 ? (frame % 2 ? [0] : [1, 2]) : [which], after: (c) => { renderer.autoClear = false; renderer.render(pipe.glare, c); renderer.autoClear = true; } }); U.uFwd.value = 0;
  renderer.shadowMap.needsUpdate = false; pipe.beforeCabin = () => { cock.showBehind(Math.abs(driver.yaw + driver.my) + Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect) > 1.5); renderer.shadowMap.needsUpdate = q.shadow && (frame % 2 === 0 || app.fps < 45) && cock.lights[0].intensity + cock.lights[1].intensity > 0.02; };
  pipe.frame({ scene, camera, wcam, vel: new V3(car.vy, 0, car.vx), yaw: car.r, tau: 0.0125 }); renderer.info.reset(); frame++;
}

// ---------- состояния
const PARK = 15.4; // стоим на обочине
function place() { const p = road.point(12, PARK, 0, {}); const soc = car.soc; car.reset(p.x, p.z, p.h, 0); car.soc = soc; Object.assign(S, { s: 12, d: PARK, time: 0, best: 0, t100: 0, crashed: false, turn: 0, assist: false, high: false }); steer = 0; t0 = null; stand = 1; keys.clear(); traffic.reset(12); lastCross.clear(); driver.shake = 0; driver.p.set(0, 0, 0); driver.v.set(0, 0, 0); }
function start() { touch.release(); touch.enter(); touch.mark(); sound.start(); sound.mute(false); app.state = 'drive'; ui.play(); }
function restart() { place(); start(); }
function pause() { touch.release(); app.state = 'pause'; sound.mute(true); ui.pause(); }
function resume() { touch.enter(); app.state = 'drive'; sound.mute(false); keys.clear(); ui.play(); }

// разрешение подстраивается под видеокарту: сначала плавность, потом чёткость
// после неудачной попытки поднять чёткость следующая делается вдвое позже, чтобы разрешение не качалось туда-сюда
let last = performance.now(), hold = 3, need = 8, raised = false; app.fps = 60;
function adapt(dt) { hold -= dt; if (hold > 0 || Q.has('dpr') || document.hidden) return; hold = 1.2; if (app.fps < 50 && app.res > 0.55) { app.res = Math.max(0.55, app.res * clamp(Math.sqrt(app.fps / 57), 0.78, 0.94)); app.up = 0; if (raised) need = Math.min(need * 2, 128); raised = false; resize(); } else if (app.fps > 58 && app.res < 1 && ++app.up > need) { app.res = Math.min(1, app.res * 1.06); app.up = 0; raised = true; resize(); } }
function tick(now) {
  requestAnimationFrame(tick); const raw = (now - last) / 1000, dt = Math.min(0.05, raw); last = now; if (!app.ready || app.hold) return; app.fps += (1 / Math.max(raw, 0.001) - app.fps) * 0.05;
  const st = app.state; if (st === 'pause' || st === 'over') { if (dirty) { const c = world.cover(S.s); light(1e-4, c); render(1e-4, c); dirty = false; } return; }
  adapt(raw); const cover = step(dt); light(dt, cover); render(dt, cover); dirty = false; S.radio = sound.card(); sound.update(dt, { car, rain: S.rain, cover, wipe: S.wipe, tick: S.tick, scrape: scrape > 0.3 });
}
app.advance = (sec, dt = 1 / 60, draw = false) => { for (let t = 0; t < sec; t += dt) { const c = step(dt); light(dt, c); if (draw) render(dt, c); else pipe.gn = 0; } }; app.jump = (s, kmh = 105, lane = 2) => { const p = road.point(s, laneD(lane), 0, {}); car.reset(p.x, p.z, p.h, kmh / 3.6); S.s = s; S.d = laneD(lane); S.lane = lane; S.setSpeed = kmh; S.assist = true; steer = 0; traffic.reset(s); for (let i = 0; i < 25; i++) light(0.1, 0); }; app.keys = keys; app.input = input; app.toggleAssist = toggleAssist; app.place = place; app.draw = () => { light(0.0001, world.cover(S.s)); render(1 / 60, world.cover(S.s)); }; app.world = () => world; app.traffic = () => traffic; app.cock = () => cock;

(async () => {
  try {
    ui = app.ui = new UI(app); const say = (t) => ui.toast(t);
    touch = app.touch = new Touch(app, { pause, assist: () => toggleAssist(), lane: laneShift, faster() { S.setSpeed = Math.min(200, S.setSpeed + 10); say(`Ассистент: ${S.setSpeed} км/ч`); }, high() { S.high = !S.high; }, wiper() { S.wiper = (S.wiper + 1) % 3; say(['Щётки выключены', 'Щётки: авто', 'Щётки: быстро'][S.wiper]); }, music() { sound.radio = !sound.radio; say(sound.radio ? 'Музыка включена' : 'Музыка выключена'); } });
    document.addEventListener('visibilitychange', () => { if (document.hidden && app.state === 'drive' && !Q.has('auto')) pause(); }); ui.progress(0.02, 'Загрузка салона');
    const TL = new THREE.TextureLoader(), tx = (n, srgb, rep = true) => TL.loadAsync(`assets/tex/${n}`).then((t) => { if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 16; if (srgb) t.colorSpace = THREE.NoColorSpace; return t; });
    const [asphaltC, asphaltN, asphaltH, grassC, treesC, treesN, trees] = await Promise.all([tx('asphalt_c.jpg'), tx('asphalt_n.jpg'), tx('asphalt_h.jpg'), tx('grass_c.jpg'), tx('trees_c.webp', 0, false), tx('trees_n.webp', 0, false), fetch('assets/tex/trees.json').then((r) => r.json())]);
    cock = await createCockpit(renderer, pipe.comp.texture, (p) => ui.progress(0.05 + p * 0.7, 'Загрузка салона')); scene.add(cock.root); if (TOUCH) for (const m of cock.mirrors.list) { const { rt } = m.userData; rt.samples = 2; rt.setSize(rt.width >> 1, rt.height >> 1); } ui.progress(0.8, 'Строим трассу');
    world = new World(road, { asphaltC, asphaltN, asphaltH, grassC, treesC, treesN, trees }); scene.add(world.group); world.setLayer = (o) => o.traverse((x) => x.layers.set(1)); world.setLayer(world.group); traffic = new Traffic(scene, road, set.traffic); dash = app.dash = new Dash(cock.M.screen);
    // материалы салона под ночь
    const { M } = cock; M.screen.emissiveIntensity = 0.6; cock.uniforms.uScr.value.setRGB(0.05, 0.075, 0.12).multiplyScalar(4); M.keys.emissiveIntensity = 0.35; M.lamp.emissiveIntensity = 0; M.crystal.transmission = 0; M.crystal.transparent = true; M.crystal.opacity = 0.4;
    const env = nightEnv(pmrem); scene.environment = env; cock.uniforms.uOuter.value = env; cock.uniforms.uOutLod.value = 5; place(); apply(); await new Promise((r) => { THREE.DefaultLoadingManager.onLoad = r; setTimeout(r, 4000); }); ui.progress(0.92, 'Свет и отражения');
    S.radio = sound.card(); dash.all(S); light(0.5, 0);
    // зонд отражений: салон при свете экрана и подсветки
    const rt = new THREE.WebGLCubeRenderTarget(512, { type: THREE.HalfFloatType }), cube = new THREE.CubeCamera(0.03, 60, rt); cube.position.copy(cock.uniforms.uProbe.value); cube.children.forEach((c) => c.layers.set(0)); scene.add(cube); const tm = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping; const bg = scene.background; scene.background = env; for (const g of Object.values(cock.glasses)) g.mesh.visible = false; cock.mirrors.live(false); let old = null; for (let i = 0; i < 2; i++) { cube.update(renderer, scene); const t = pmrem.fromCubemap(rt.texture); scene.environment = t.texture; old?.dispose(); old = t; } cock.mirrors.live(true); for (const g of Object.values(cock.glasses)) g.mesh.visible = true; scene.background = bg; renderer.toneMapping = tm; scene.remove(cube); rt.dispose();
    // стекло уже мокрое к началу поездки
    for (const g of Object.values(cock.glasses)) for (let i = 0; i < 130; i++) g.rg.update(0.05, { rain: 0.8, speed: 4, mode: 0 });
    addEventListener('resize', resize); app.ready = true; app.state = 'menu'; ui.menu(); if (Q.has('auto')) { start(); toggleAssist(true); }
  } catch (e) { console.error(e); ui?.progress(1, 'Не удалось запустить: ' + e.message); }
})();
requestAnimationFrame(tick);
