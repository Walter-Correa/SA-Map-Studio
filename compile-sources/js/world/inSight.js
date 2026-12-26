// SPDX-License-Identifier: MPL-2.0
// Was any point of an object seen in the last picture of the map, or was all of it behind something else (the sea behind the buildings of a street)?
// The card itself answers, one or two pictures later: it counts the points that were drawn. Used by editor/stillPicture.js: what moves out of
// sight changes nothing in the picture.
// probe: a material that draws only the points of the object that are going to change. With it the question is that one, asked with a drawing of its
// own that is not seen, right after the object was drawn (what is in front of it hides the same points of both). It costs a drawing, so it is
// only asked when the still picture wants to know, and after a yes not again for a second.
const TURNS = 4, AGAIN = 1000;                        // questions in turns, so that asking again does not wait for the last answer; ms

export function watchSight(mesh, probe = null) {
  const queries = [];
  let gl = null, turn = 0, asking = false, seen = null;       // seen: in the last picture (null: no answer yet)
  let wanted = false, yesAt = -AGAIN;
  const from = new Float64Array(32);                  // where the camera was when it was asked
  const moved = (camera) => {
    const a = camera.matrixWorld.elements, b = camera.projectionMatrix.elements;
    let yes = false;
    for (let i = 0; i < 16; i++) { if (from[i] !== a[i] || from[i + 16] !== b[i]) yes = true; from[i] = a[i]; from[i + 16] = b[i]; }
    return yes;
  };
  const begin = (renderer) => {
    gl = renderer.getContext();
    turn = (turn + 1) % TURNS; seen = null; asking = true;
    gl.beginQuery(gl.ANY_SAMPLES_PASSED, queries[turn] ||= gl.createQuery());
  };
  const end = () => { if (asking) gl.endQuery(gl.ANY_SAMPLES_PASSED); asking = false; };
  // (a photo sees the map from somewhere else)
  mesh.onBeforeRender = (renderer) => { if (!probe && !renderer.getRenderTarget()) begin(renderer); };
  mesh.onAfterRender = (renderer, scene, camera, geometry, material, group) => {
    if (!probe) { end(); return; }
    if (renderer.getRenderTarget()) return;
    if (moved(camera)) { seen = null; gl = null; yesAt = -AGAIN; }           // (the last answer was about another view)
    if (!wanted) return;
    wanted = false;
    if (performance.now() - yesAt < AGAIN) return;
    begin(renderer);
    renderer.renderBufferDirect(camera, scene, geometry, probe, mesh, group);
    end();
  };
  mesh.steady = true;                                 // (this onBeforeRender moves nothing: editor/stillPicture.js)
  // true: not one point of it was in the last picture (probe: not one that is going to change)
  return () => {
    wanted = true;
    if (seen === null && gl && gl.getQueryParameter(queries[turn], gl.QUERY_RESULT_AVAILABLE)) {
      seen = !!gl.getQueryParameter(queries[turn], gl.QUERY_RESULT);
      if (seen) yesAt = performance.now();
    }
    return seen === false;
  };
}
