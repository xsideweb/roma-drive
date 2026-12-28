// Управление пальцами: слева руль-ползунок, справа педали с плавным нажатием, сверху кнопки.
import { TOUCH } from './device.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const ICON = {
  pause: '<path d="M9 6v12M15 6v12"/>',
  noa: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.2"/><path d="M3.8 10.5 9.8 12M20.2 10.5 14.2 12M12 14.2v6.2"/>',
  high: '<path d="M13 5.5c4.6 0 7.5 2.700 7.500 6.500s-2.900 6.500-7.500 6.500c-1.500-4-1.500-9 0-13zM3.500 7h6M3.500 10.300h5.300M3.500 13.700h5.300M3.500 17h6"/>',
  wipe: '<path d="M3.500 9c5-4.600 12-4.600 17 0l-3 9.500h-11zM12 18.500 7.500 9.500"/>',
  music: '<path d="M9 17.500V6l10-2v11.500"/><circle cx="6.500" cy="17.500" r="2.500"/><circle cx="16.500" cy="15.500" r="2.500"/>',
};

export class Touch {
  /** act: { pause, assist, high, wiper, music, lane(k), faster } */
  constructor(app, act) {
    this.app = app; this.steer = 0; this.up = 0; this.down = 0; this.active = false; const el = (this.el = document.createElement('div')); el.id = 'touch';
    const btn = (id, name) => `<button type="button" data-b="${id}" aria-label="${name}"><svg viewBox="0 0 24 24" aria-hidden="true">${ICON[id]}</svg></button>`;
    el.innerHTML = `<div id="tbar">${btn('pause', 'Пауза и настройки')}${btn('noa', 'Ассистент')}${btn('high', 'Дальний свет')}${btn('wipe', 'Щётки')}${btn('music', 'Музыка')}</div>
      <div id="tsteer" aria-label="Руль"><i></i><b></b></div><div id="tped"><div id="tbrake"><i></i><span>Тормоз</span></div><div id="tgas"><i></i><span>Газ</span></div></div>`;
    document.body.append(el); const $ = (s) => el.querySelector(s);
    const map = { pause: act.pause, noa: act.assist, high: act.high, wipe: act.wiper, music: act.music }; for (const b of el.querySelectorAll('button')) b.onclick = () => { map[b.dataset.b](); this.mark(); };
    // руль: отсчёт от точки касания, поэтому палец можно ставить куда удобно
    const st = $('#tsteer'), knob = $('#tsteer b'); let x0 = 0, moved = false;
    this.drag(st, (e, first) => {
      if (first) { x0 = e.clientX; moved = false; this.active = true; } const w = st.clientWidth * 0.36, k = clamp((e.clientX - x0) / w, -1, 1); knob.style.transform = `translateX(${k * w}px)`;
      if (app.S.assist) { this.steer = 0; if (Math.abs(k) > 0.5 && !moved) { moved = true; act.lane(Math.sign(k)); } else if (Math.abs(k) < 0.2) moved = false; } else this.steer = -Math.sign(k) * Math.abs(k) ** 1.4;
    }, () => { this.steer = 0; this.active = false; knob.style.transform = ''; });
    // педали: чем выше палец, тем сильнее нажатие
    for (const [id, key] of [['#tgas', 'up'], ['#tbrake', 'down']]) { const p = $(id), bar = p.querySelector('i'); this.drag(p, (e, first) => {
      const r = p.getBoundingClientRect(), v = clamp(1.15 - (e.clientY - r.top) / r.height, 0.2, 1); bar.style.transform = `scaleY(${v})`; if (key === 'up' && app.S.assist) { if (first) act.faster(); return; } this[key] = v;
    }, () => { this[key] = 0; bar.style.transform = ''; }); }
    // ноутбук с сенсорным экраном: управление появляется после первого касания
    if (TOUCH) document.body.classList.add('touch'); else addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') document.body.classList.add('touch'); }, true);
    addEventListener('contextmenu', (e) => { if (document.body.classList.contains('touch')) e.preventDefault(); });
  }

  drag(el, move, end) {
    let id = null; el.addEventListener('pointerdown', (e) => { if (id !== null) return; id = e.pointerId; try { el.setPointerCapture(id); } catch {} el.classList.add('on'); move(e, true); e.preventDefault(); });
    el.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e, false); }); const up = (e) => { if (e.pointerId !== id) return; id = null; el.classList.remove('on'); end(); };
    for (const k of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(k, up); (this.ends ||= []).push(() => { if (id !== null) { id = null; el.classList.remove('on'); end(); } });
  }

  /** Отпустить всё: пауза, авария, рестарт. */
  release() { for (const f of this.ends) f(); }

  mark() { const { S, sound } = this.app, on = { noa: S.assist, high: S.high, wipe: S.wiper > 0, music: sound.radio }; for (const k in on) this.el.querySelector(`[data-b=${k}]`).setAttribute('aria-pressed', !!on[k]); }

  /** Полный экран и альбомная ориентация там, где браузер это умеет. */
  async enter() { if (!document.body.classList.contains('touch')) return; try { if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }); await screen.orientation?.lock?.('landscape'); } catch {} }
}
