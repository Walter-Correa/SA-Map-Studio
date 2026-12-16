// SPDX-License-Identifier: MPL-2.0
// The time fields (HH:MM): the hour and the minutes, each with arrows that go round (23 → 0, 55 → the next hour), and a bar of the day to drag.
// The field of the page stays, hidden: the code that reads and sets its value and listens to it works as before, and what it sets is shown here.
const VALUE = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
const DISABLED = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'disabled') || Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'disabled');
const MIN_STEP = 5;
const two = (n) => String(n).padStart(2, '0');
const minutesOf = (v) => { const [h, m] = String(v || '').split(':').map(n => parseInt(n, 10)); return Number.isFinite(h) ? ((h * 60 + (m || 0)) % 1440 + 1440) % 1440 : null; };

function arrows() {
  return '<span class="vec-arrows"><button type="button" class="vec-arrow-btn up" data-step="1" title="Aumentar" aria-label="Aumentar" tabindex="-1">▲</button>'
    + '<button type="button" class="vec-arrow-btn down" data-step="-1" title="Diminuir" aria-label="Diminuir" tabindex="-1">▼</button></span>';
}

export function timePicker(input) {
  if (input.dataset.timePick) return;
  input.dataset.timePick = '1';
  const box = document.createElement('span');
  box.className = 'time-pick';
  box.innerHTML = `<span class="time-pick-fields"><span class="num-step"><input type="number" class="tp-h" min="0" max="23" step="1" title="Hora" aria-label="Hora">${arrows()}</span>`
    + `<b class="tp-sep">:</b><span class="num-step"><input type="number" class="tp-m" min="0" max="59" step="${MIN_STEP}" title="Minutos" aria-label="Minutos">${arrows()}</span></span>`
    + '<input type="range" class="tp-day" min="0" max="1435" step="5" title="Hora" aria-label="Hora">';
  input.after(box);
  input.hidden = true;
  const h = box.querySelector('.tp-h'), m = box.querySelector('.tp-m'), day = box.querySelector('.tp-day');
  const paint = () => {
    const v = minutesOf(VALUE.get.call(input));
    if (v === null) return;
    if (document.activeElement !== h) h.value = two(Math.floor(v / 60));
    if (document.activeElement !== m) m.value = two(v % 60);
    day.value = v;
  };
  const set = (v) => {
    v = ((Math.round(v) % 1440) + 1440) % 1440;
    const text = `${two(Math.floor(v / 60))}:${two(v % 60)}`;
    if (text === VALUE.get.call(input)) { paint(); return; }
    VALUE.set.call(input, text);
    paint();
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const now = () => minutesOf(VALUE.get.call(input)) ?? 600;
  // (what the code sets on the field is shown; disabled goes to the parts too)
  Object.defineProperty(input, 'value', { configurable: true, get() { return VALUE.get.call(this); }, set(v) { VALUE.set.call(this, v); paint(); } });
  if (DISABLED) Object.defineProperty(input, 'disabled', { configurable: true, get() { return DISABLED.get.call(this); }, set(v) { DISABLED.set.call(this, v); for (const e of [h, m, day]) e.disabled = !!v; box.classList.toggle('off', !!v); } });
  const typed = () => {
    const hh = parseInt(h.value, 10), mm = parseInt(m.value, 10);
    if (!Number.isFinite(hh) && !Number.isFinite(mm)) return;
    set(Math.max(0, Math.min(23, Number.isFinite(hh) ? hh : 0)) * 60 + Math.max(0, Math.min(59, Number.isFinite(mm) ? mm : 0)));
  };
  h.addEventListener('change', typed); m.addEventListener('change', typed);
  for (const f of [h, m]) {
    f.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); typed(); f.select(); } });
    f.addEventListener('blur', () => paint());
    // (the wheel over the field goes round too, by the arrows)
    f.addEventListener('wheel', (e) => { if (document.activeElement !== f || f.disabled) return; e.preventDefault(); step(f, e.deltaY < 0 ? 1 : -1); }, { passive: false });
  }
  const step = (f, dir) => {
    if (f.disabled) return;
    const v = now();
    if (f === h) set(v + dir * 60);
    else set(dir > 0 ? Math.floor(v / MIN_STEP) * MIN_STEP + MIN_STEP : Math.ceil(v / MIN_STEP) * MIN_STEP - MIN_STEP);
  };
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-step]');
    if (!b) return;
    e.preventDefault();
    step(b.closest('.num-step').querySelector('input'), +b.dataset.step);
  });
  day.addEventListener('input', () => set(+day.value));
  if (input.disabled) input.disabled = true;
  paint();
}

export function setupTimePickers(root = document) {
  for (const input of root.querySelectorAll('input[type="time"]')) timePicker(input);
}
