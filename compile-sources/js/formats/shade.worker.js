// SPDX-License-Identifier: MPL-2.0
// Shades a DFF (formats/shade.js, formats/dffLight.js) away from the window, which keeps answering; it tells how far it is now and
// then. The window stops it (terminate) to cancel.
// { dff (ArrayBuffer), options, split } -> { ok, dff (the shaded file), verts (before and after), ms }
// { dff, measure: true } -> { ok, info: null (a DFF that cannot be shaded) or { big (0 to 1: the surface in faces too big to shade
// well), verts, size (of the shaded file), cut: null (nothing to cut) or { verts, size } (the same with the big faces cut) } }
import { shadeParts, bigFaces, splitFaces } from './shade.js';
import { lightParts, dffWithLight } from './dffLight.js';

const vertsOf = (read) => read.geos.reduce((n, g) => n + g.nv, 0);
// the size of the shaded file, without working out its light (the colors take the same room whatever they are)
const sizeOf = (bytes, read) => dffWithLight(bytes, read, read.geos.map(g => ({ day: new Uint8Array(g.nv * 4), night: new Uint8Array(g.nv * 4) }))).length;

onmessage = (ev) => {
  const { dff, options, split, measure } = ev.data;
  try {
    const bytes = new Uint8Array(dff);
    if (measure) {
      const read = lightParts(bytes);
      if (!read) { postMessage({ ok: true, info: null }); return; }
      const info = { big: bigFaces(read.parts), verts: vertsOf(read), size: sizeOf(bytes, read), cut: null };
      const cut = lightParts(bytes, (m) => splitFaces(m));
      if (cut && cut.geos.some(g => g.cut)) info.cut = { verts: vertsOf(cut), size: sizeOf(bytes, cut) };
      postMessage({ ok: true, info });
      return;
    }
    const t0 = performance.now();
    const before = lightParts(bytes);
    const read = split ? lightParts(bytes, (m) => splitFaces(m)) : before;
    if (!before || !read) throw new Error('dff');
    const out = shadeParts(read.parts, read.lights, options, (done, total) => postMessage({ progress: total ? done / total : 0 }));
    const result = dffWithLight(bytes, read, out);
    const buf = result.byteOffset === 0 && result.buffer.byteLength === result.length ? result.buffer : result.slice().buffer;
    postMessage({ ok: true, dff: buf, verts: [vertsOf(before), vertsOf(read)], ms: Math.round(performance.now() - t0) }, [buf]);
  } catch (err) {
    postMessage({ ok: false, error: String((err && err.message) || err) });
  }
};
