// SPDX-License-Identifier: MPL-2.0
// Hover preview: a bigger picture beside the list (next to the edge of its side menu) while the mouse is over one of its items.
// It closes when the mouse leaves the item, on click, on scroll and when the list is rebuilt; once a scroll stops, the item
// under the mouse shows its own.
// describe(el) -> { src, title, sub, large, size, spin } where large() may return a Promise of a bigger picture (an object URL),
// size() a Promise of the line with the size of the model (empty when it has none) and spin(canvas, px) may start a turning
// picture on the canvas: it returns { ready, stop }, ready resolving true when its first picture is there (false: the
// bigger still picture is asked instead).
let pop = null, current = null, timer = 0, token = 0, ownUrl = '', spinning = null;

export function hideHoverPreview() {
  clearTimeout(timer);
  current = null;
  token++;
  if (spinning) { spinning.stop(); spinning = null; }
  if (pop) pop.hidden = true;
  if (ownUrl) { URL.revokeObjectURL(ownUrl); ownUrl = ''; }
}

// Beside the side menu the item is in, at the height of the item, without leaving the screen (again when the text under the picture changes its height)
function place() {
  if (!current?.isConnected || pop.hidden) return;
  const row = current.getBoundingClientRect(), menu = (current.closest('.sidebar') || current).getBoundingClientRect();
  const w = pop.offsetWidth, h = pop.offsetHeight, gap = 12;
  const left = menu.right + gap + w <= innerWidth ? menu.right + gap : menu.left - gap - w;
  pop.style.left = `${Math.max(gap, Math.min(innerWidth - w - gap, left))}px`;
  pop.style.top = `${Math.max(gap, Math.min(innerHeight - h - gap, row.top + row.height / 2 - h / 2))}px`;
}

function show(el, describe) {
  if (!pop) {
    pop = document.createElement('div');
    pop.className = 'thumb-pop';
    pop.hidden = true;
    pop.innerHTML = '<img alt=""><canvas class="thumb-pop-3d" hidden></canvas><div class="thumb-pop-title"></div><div class="thumb-pop-sub"></div><div class="thumb-pop-size" hidden></div>';
    document.body.appendChild(pop);
  }
  const info = describe(el);
  if (!info) return;
  const mine = ++token;
  const img = pop.querySelector('img'), canvas = pop.querySelector('canvas');
  img.src = info.src || '';
  img.hidden = false;
  canvas.hidden = true;
  pop.querySelector('.thumb-pop-title').textContent = info.title || '';
  pop.querySelector('.thumb-pop-sub').textContent = info.sub || '';
  const size = pop.querySelector('.thumb-pop-size');
  size.hidden = true;
  size.textContent = '';
  if (info.size) {
    Promise.resolve(info.size()).then((text) => {
      if (mine !== token || !text) return;
      size.textContent = text;
      size.hidden = false;
      place();
    }).catch(() => {});
  }
  pop.hidden = false;
  place();
  // The saved picture shows while the model loads; then it turns (or a bigger still picture replaces it)
  if (info.spin) {
    const spin = info.spin(canvas, img.clientWidth);
    spinning = spin;
    spin.ready.then((ok) => {
      if (mine !== token) return;
      if (ok) { img.hidden = true; canvas.hidden = false; return; }
      if (spinning === spin) spinning = null;
      bigger(info, img, mine);
    });
    return;
  }
  bigger(info, img, mine);
}

// The saved picture is small: the bigger one replaces it when it is ready
function bigger(info, img, mine) {
  if (!info.large) return;
  Promise.resolve(info.large()).then((url) => {
    if (!url) return;
    if (mine !== token) { URL.revokeObjectURL(url); return; }
    if (ownUrl) URL.revokeObjectURL(ownUrl);
    ownUrl = url;
    img.src = url;
  }).catch(() => {});
}

export function attachHoverPreview(container, selector, describe) {
  let at = null, settle = 0;
  const hover = (el, wait) => {
    if (el === current) return;
    hideHoverPreview();
    if (!el) return;
    current = el;
    timer = setTimeout(() => { if (current === el && el.isConnected) show(el, describe); }, wait);
  };
  container.addEventListener('mouseover', (e) => hover(e.target.closest(selector), 180));
  container.addEventListener('mousemove', (e) => { at = [e.clientX, e.clientY]; }, { passive: true });
  container.addEventListener('mouseleave', () => { at = null; clearTimeout(settle); hideHoverPreview(); });
  container.addEventListener('mousedown', hideHoverPreview);
  container.addEventListener('click', hideHoverPreview);
  // The list rolling under a still mouse: the picture closes while it rolls and, once it stops for a moment, the item
  // that is now under the mouse shows its own (the wheel at the end of the list keeps the one that is there)
  const rolled = () => {
    clearTimeout(settle);
    settle = setTimeout(() => {
      if (!at) return;
      const el = document.elementFromPoint(at[0], at[1])?.closest(selector);
      if (el && container.contains(el)) hover(el, 0);
    }, 150);
  };
  container.addEventListener('wheel', rolled, { passive: true });
  container.addEventListener('scroll', () => { hideHoverPreview(); rolled(); }, { passive: true });
}
