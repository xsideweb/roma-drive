// Меню, пауза, настройки и подсказки поверх кадра.
const $ = (s) => document.querySelector(s), ru = (x, n = 1) => x.toFixed(n).replace('.', ',');
const KEYS = [['W S', 'газ, тормоз и задний ход'], ['A D', 'руль'], ['Пробел', 'экстренный тормоз'], ['Q E', 'взгляд в зеркала'], ['Мышь', 'осмотреться, колесо приближает'], ['G', 'ассистент ведёт сам'], ['T', 'щётки'], ['F', 'дальний свет'], ['L', 'фары'], ['Z X', 'поворотники'], ['1 2 3', 'ECO, NORMAL, SPORT'], ['M N', 'музыка, следующий трек'], ['− +', 'громкость музыки'], ['R', 'сначала'], ['Esc', 'пауза']];
const FINGERS = [['Слева', 'руль: ведите пальцем вбок'], ['Справа', 'педали: выше палец, сильнее нажатие'], ['Стекло', 'проведите, чтобы осмотреться'], ['Ассистент', 'ведёт сам, руль меняет полосу, газ прибавляет скорость']];
const OPT = [
  ['spec', 'Версия', [['awd', 'AWD, 475 кВт'], ['rwd', 'RWD, 250 кВт']]], ['mode', 'Режим', [['eco', 'ECO'], ['normal', 'NORMAL'], ['sport', 'SPORT']]], ['rain', 'Дождь', [['auto', 'Меняется'], ['light', 'Слабый'], ['heavy', 'Сильный'], ['storm', 'Ливень'], ['off', 'Нет']]],
  ['traffic', 'Поток машин', [[0, 'Пусто'], [0.5, 'Редкий'], [1, 'Обычный'], [1.7, 'Плотный']]], ['quality', 'Качество', [['low', 'Низкое'], ['medium', 'Среднее'], ['high', 'Высокое'], ['ultra', 'Ультра']]], ['blur', 'Смаз движения', [[0, 'Нет'], [0.6, 'Слабый'], [1, 'Обычный'], [1.6, 'Сильный']]],
  ['motion', 'Движения головы', [[0, 'Нет'], [0.5, 'Слабые'], [1, 'Живые']]], ['assists', 'ESP и TC', [[true, 'Включены'], [false, 'Выключены']]], ['lka', 'Помощь в руле', [[true, 'Да'], [false, 'Нет']]], ['led', 'Подсветка', [['#8fd0ff', 'Лёд'], ['#ffb066', 'Янтарь'], ['#a98bff', 'Фиолет'], ['#ff4a3a', 'Красный'], ['#74ffc8', 'Мята']]], ['music', 'Музыка', [[0, 'Нет'], [0.3, 'Тихо'], [0.7, 'Обычно'], [1, 'Громко']]], ['volume', 'Общая громкость', [[0, 'Нет'], [0.4, 'Тихо'], [0.8, 'Обычно'], [1.2, 'Громко']]],
];

export class UI {
  constructor(app) {
    this.app = app; const help = (id, L) => { $(id).innerHTML = L.map(([k, t]) => `<div><kbd>${k}</kbd><span>${t}</span></div>`).join(''); }; help('#keys', KEYS); help('#fingers', FINGERS); const box = $('#opts');
    for (const [id, name, list] of OPT) { const r = document.createElement('div'); r.className = 'opt'; r.innerHTML = `<span>${name}</span>`; const s = document.createElement('div'); s.className = 'seg'; s.setAttribute('role', 'group'); s.setAttribute('aria-label', name); for (const [v, t] of list) { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.onclick = () => { app.set[id] = v; app.apply(); this.mark(); }; b._k = [id, v]; s.append(b); } r.append(s); box.append(r); }
    this.mark(); $('#go').onclick = () => this.act(); $('#again').onclick = () => app.restart(); $('#charge').onclick = () => { app.car.soc = 1; this.info(); };
    $('#tset').onclick = () => { document.body.classList.toggle('opts'); $('#tset').setAttribute('aria-expanded', document.body.classList.contains('opts')); }; $('#full').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()); addEventListener('keydown', (e) => { if (e.code === 'Enter' && ['menu', 'over'].includes(app.state) && e.target === document.body) this.act(); });
  }
  mark() { document.querySelectorAll('#opts button').forEach((b) => b.setAttribute('aria-pressed', this.app.set[b._k[0]] === b._k[1])); }
  act() { const s = this.app.state; s === 'pause' ? this.app.resume() : s === 'over' ? this.app.restart() : this.app.start(); }
  show(st, h, p, b) { document.body.dataset.st = st; $('#ttl').textContent = h; $('#sub').textContent = p; $('#go').textContent = b; this.info(); $('#go').focus({ preventScroll: true }); }
  info() { const c = this.app.car; $('#bat').textContent = `Батарея ${Math.round(c.soc * 100)} %, запас ${Math.round(c.range)} км`; }
  menu() { document.body.classList.add('ready'); this.show('menu', 'Везём Рому на заправку', 'Рома в стадии разработки', 'Поехали'); }
  pause() { const S = this.app.S; this.show('pause', 'Пауза', `Проехали ${ru(S.car.trip / 1000)} км, максимум ${Math.round(S.best)} км/ч`, 'Продолжить'); }
  crash(why, S) { this.app.state = 'over'; const km = S.car.trip / 1000, best = Math.max(km, +localStorage.getItem('e8-best') || 0); localStorage.setItem('e8-best', best); this.show('over', why, `Проехали ${ru(km)} км, лучший заезд ${ru(best)} км`, 'Заново'); }
  play() { document.body.dataset.st = 'drive'; document.body.classList.remove('opts'); document.activeElement?.blur(); const h = $('#hint'); h.classList.add('on'); clearTimeout(this.ht); this.ht = setTimeout(() => h.classList.remove('on'), 12000); }
  progress(p, s) { $('#bar i').style.width = `${Math.round(p * 100)}%`; if (s) $('#stage').textContent = s; }
  /** Короткое сообщение на приборке. */
  toast(t, ms = 2400) { this.app.S.msg = { t, until: performance.now() + ms }; }
}
