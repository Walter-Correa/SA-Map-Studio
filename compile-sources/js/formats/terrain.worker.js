// SPDX-License-Identifier: MPL-2.0
// Makes the models of a sculpted terrain (editor/terrainBuild.js) away from the window, which keeps answering; it tells how far it is now
// and then. The window stops it (terminate) to cancel.
// { t: { nx, ny, cell, paint }, heights (Float32Array: with the edge fitted), opts } -> { ok, chunks: [{ ci, cj, i0, i1, j0, j1, cx, cy, zc,
// dff, col, lod: { dff, col } | undefined, verts, faces, used }], K, ms }
// With light: true, only the light of its points, for the preview: { ok, day, night } (RGBA)
import { buildTerrain, terrainLight } from '../editor/terrainBuild.js';

onmessage = (ev) => {
  const { t, heights, opts } = ev.data;
  try {
    if (ev.data.light) {
      const l = terrainLight(t, heights, opts.shade);
      postMessage({ ok: true, day: l.day, night: l.night }, [l.day.buffer, l.night.buffer]);
      return;
    }
    const t0 = performance.now();
    let next = 0;
    const r = buildTerrain(t, heights, opts, (f) => { if (f >= next) { postMessage({ progress: f }); next = f + 0.01; } });
    const keep = [];
    for (const c of r.chunks) { keep.push(c.dff.buffer, c.col.buffer); if (c.lod) keep.push(c.lod.dff.buffer, c.lod.col.buffer); }
    postMessage({ ok: true, chunks: r.chunks, K: r.K, ms: Math.round(performance.now() - t0) }, [...new Set(keep)]);
  } catch (err) {
    postMessage({ ok: false, error: String((err && err.message) || err) });
  }
};
