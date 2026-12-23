// SPDX-License-Identifier: MPL-2.0
// The clock of what moves in the map (water, particles, animated and moving objects, lights that blink, pickups, people): the real one,
// or, while a video is recorded (ui/media.js), a clock that goes forward one fixed step per frame, however long the computer takes to
// draw it, so the video comes out smooth on a slow computer too.
let fixed = null;

// ms, like performance.now()
export const clockNow = () => (fixed === null ? performance.now() : fixed);
// A number fixes the clock there (ms); null gives the real clock back
export function setClock(ms) { fixed = ms === null ? null : +ms; }
