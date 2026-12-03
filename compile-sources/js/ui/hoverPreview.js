// SPDX-License-Identifier: MPL-2.0
// Hover preview: a bigger picture beside the list (next to the edge of its side menu) while the mouse is over one of its items.
// It closes when the mouse leaves the item, on click, on scroll and when the list is rebuilt.
// describe(el) -> { src, title, sub, large, size } where large() may return a Promise of a bigger picture (an object URL)
// and size() a Promise of the line with the size of the model (empty when it has none).
let pop = null, current = null, timer = 0, token = 0, ownUrl = '';

export function hideHoverPreview() {
  clearTimeout(timer);
  current = null;
  token++;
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
    pop.innerHTML = '<img alt=""><div class="thumb-pop-title"></div><div class="thumb-pop-sub"></div><div class="thumb-pop-size" hidden></div>';
    document.body.appendChild(pop);
  }
  const info = describe(el);
  if (!info) return;
  const mine = ++token;
  const img = pop.querySelector('img');
  img.src = info.src || '';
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
  if (!info.large) return;
  // The saved picture is small: the bigger one replaces it when it is ready
  Promise.resolve(info.large()).then((url) => {
    if (!url) return;
    if (mine !== token) { URL.revokeObjectURL(url); return; }
    if (ownUrl) URL.revokeObjectURL(ownUrl);
    ownUrl = url;
    img.src = url;
  }).catch(() => {});
}

export function attachHoverPreview(container, selector, describe) {
  container.addEventListener('mouseover', (e) => {
    const el = e.target.closest(selector);
    if (el === current) return;
    hideHoverPreview();
    if (!el) return;
    current = el;
    timer = setTimeout(() => { if (current === el && el.isConnected) show(el, describe); }, 180);
  });
  container.addEventListener('mouseleave', hideHoverPreview);
  container.addEventListener('mousedown', hideHoverPreview);
  container.addEventListener('click', hideHoverPreview);
  container.addEventListener('wheel', hideHoverPreview, { passive: true });
  container.addEventListener('scroll', hideHoverPreview, { passive: true });
}
