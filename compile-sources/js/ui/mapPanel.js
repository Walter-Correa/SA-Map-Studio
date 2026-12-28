// SPDX-License-Identifier: MPL-2.0
// A small panel over the map that is dragged by its header and stays where the user left it, always inside the map (the resource use, the picture of the
// game of the AI). key: where its place is kept; home(map): its size, set by it, and its place while the user did not choose one ({ x, y })
import { $, store, watchSize } from './common.js';

export function mapPanel(panel, key, home = null) {
  function place(at = store.get(key, null)) {
    const map = panel.parentElement, first = map?.clientWidth && panel.offsetWidth ? home?.(map) : null, fit = (v, most) => Math.max(8, Math.min(v, most - 8));
    at ||= first;
    if (!at || !map?.clientWidth || !panel.offsetWidth) return null;             // (hidden by the test in the editor)
    const x = fit(at.x, map.clientWidth - panel.offsetWidth), y = fit(at.y, map.clientHeight - panel.offsetHeight);
    Object.assign(panel.style, { left: `${x}px`, top: `${y}px`, bottom: 'auto' });
    return { x, y };
  }
  function drag(e) {
    if (e.button || e.target.closest('button')) return;
    const head = e.currentTarget, from = { x: panel.offsetLeft - e.clientX, y: panel.offsetTop - e.clientY };
    let at = null;
    head.setPointerCapture(e.pointerId);
    head.onpointermove = (m) => { at = place({ x: m.clientX + from.x, y: m.clientY + from.y }); };
    head.onpointerup = head.onpointercancel = () => { head.onpointermove = head.onpointerup = head.onpointercancel = null; if (at) store.set(key, at); };
  }
  $('#viewport').append(panel);
  place();
  const sizes = watchSize(() => place(), $('#viewport'), panel);
  return { place: () => place(), held: (head) => head.addEventListener('pointerdown', drag), close() { sizes.disconnect(); panel.remove(); } };
}
