// SPDX-License-Identifier: MPL-2.0
// The bars over the map: the race being made, an entrance being adjusted, a camera preview, what is being placed... They all go in one box at the top of
// the map (#mapBars), one under the other, so none is ever under the top bar (whatever its height), over a side menu or over another bar.
// A new bar is put there with addMapBar() or straight in index.html, and has no position of its own in the CSS.
import { $ } from './common.js';

const CORNER = 1320;                              // in a narrower map the widest bar reaches the panels of the corners, which then go below the bars (px)

export function addMapBar(el) { $('#mapBars').append(el); return el; }

export function setupMapBars() {
  const map = $('#viewport'), bars = $('#mapBars');
  const measure = () => {
    const high = bars.offsetHeight;
    map.style.setProperty('--bars-h', `${high && map.clientWidth < CORNER ? high + 8 : 0}px`);
  };
  const size = new ResizeObserver(measure);
  size.observe(map);
  size.observe(bars);
  // where the map starts, for the windows that stay beside it (the docked Export)
  const bar = $('.topbar');
  new ResizeObserver(() => document.documentElement.style.setProperty('--topbar-h', `${bar.offsetHeight}px`)).observe(bar);
}
