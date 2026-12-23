// SPDX-License-Identifier: MPL-2.0
// The shadow of the people in "Test in editor": the body as the sun sees it is drawn in a small picture, and that picture is thrown on the ground, as the game does it.
// (The shadows of the map and of the vehicles are made in another way: world/castShadows.js)
import * as THREE from 'three';
import { Decal } from '../world/groundDecal.js';
import { shadowDir } from '../world/castShadows.js';

const SIZE = 128, WIDE = 1.25;          // points of the picture; m from its middle to its side
const MOST = 5, SEEN = 40;              // people with a shadow at the same time; m
const DARK = 0.42;                      // of the strength of the hour
const DROP = 4;                         // m: how far above the ground there is still a shadow
const V = new THREE.Vector3(), D = new THREE.Vector3(), SIDE = new THREE.Vector3();

export class WalkShadow {
  // floor: world/groundDecal.js FloorTris; people(): [{ node (what is drawn), x, y, z }], the one of the player first
  constructor({ vp, floor, people }) {
    Object.assign(this, { vp, floor, people });
    this.black = new THREE.MeshBasicMaterial({ color: 0, side: THREE.DoubleSide, fog: false });
    this.cam = new THREE.OrthographicCamera(-WIDE, WIDE, WIDE, -WIDE, 0.1, 12);
    this.slots = []; this.swap = [];
  }
  slot(i) {
    let s = this.slots[i];
    if (!s) {
      const target = new THREE.WebGLRenderTarget(SIZE, SIZE, { depthBuffer: false, generateMipmaps: false });
      const mat = new THREE.ShaderMaterial({
        uniforms: { pic: { value: target.texture }, sun: { value: new THREE.Matrix4() }, strong: { value: 0 }, feet: { value: 0 } },
        vertexShader: 'uniform mat4 sun; uniform float feet; varying vec2 vAt; varying float vK; void main() { vec4 w = modelMatrix * vec4( position, 1.0 ); vAt = ( sun * w ).xy * 0.5 + 0.5; vK = clamp( 1.0 - ( feet - w.z - 0.3 ) / ' + DROP.toFixed(1) + ', 0.0, 1.0 ); gl_Position = projectionMatrix * viewMatrix * w; }',
        // (soft edges: nine points around)
        fragmentShader: `uniform sampler2D pic; uniform float strong; varying vec2 vAt; varying float vK;
          void main() {
            if ( vAt.x < 0.02 || vAt.x > 0.98 || vAt.y < 0.02 || vAt.y > 0.98 ) discard;
            float a = 0.0;
            for ( int i = -1; i <= 1; i ++ ) for ( int j = -1; j <= 1; j ++ ) a += texture2D( pic, vAt + vec2( float( i ), float( j ) ) * ${(1.1 / SIZE).toFixed(5)} ).a;
            gl_FragColor = vec4( 0.0, 0.0, 0.0, a / 9.0 * strong * vK );
          }`,
        transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
      });
      this.slots[i] = s = { target, mat, decal: new Decal(this.vp.scene, null, { material: mat, order: 1, max: 600 }), tris: null, x: 0, y: 0, z: 0 };
    }
    return s;
  }
  tick() {
    const { vp } = this, light = vp.gameLight, strong = light?.colors ? light.colors.shadow / 255 * DARK : 0;
    let n = 0;
    if (strong > 0) {
      vp.camera.getWorldPosition(V);
      const list = this.people().filter(p => p.node && Math.hypot(p.x - V.x, p.y - V.y, p.z - V.z) < SEEN).slice(0, MOST), r = vp.renderer, was = r.getRenderTarget(), clear = r.getClearColor(COLOR), alpha = r.getClearAlpha();
      if (list.length) {
        shadowDir(light.time, D);
        r.setClearColor(0, 0);
        for (const p of list) this.one(this.slot(n++), p, strong * Math.min(1, (SEEN - Math.hypot(p.x - V.x, p.y - V.y, p.z - V.z)) / 10));
        r.setRenderTarget(was);
        r.setClearColor(clear, alpha);
      }
    }
    for (let i = n; i < this.slots.length; i++) this.slots[i].decal.hide();
  }
  one(s, p, strong) {
    const mid = p.z + 0.95, { cam } = this, r = this.vp.renderer;
    // the ground first: with none under him there is nothing to draw
    if (!s.tris || Math.hypot(p.x - s.x, p.y - s.y) > 1.5 || Math.abs(p.z - s.z) > 0.8) { const t = this.floor.around(p.x, p.y, p.z - DROP - 0.5, p.z + 1, 4.5); if (t || !s.tris) Object.assign(s, { tris: t || [], x: p.x, y: p.y, z: p.z }); }
    if (!s.tris.length) { s.decal.hide(); return; }
    cam.up.set(0, 0, 1);
    cam.position.set(p.x - D.x * 6, p.y - D.y * 6, mid - D.z * 6);
    cam.lookAt(p.x, p.y, mid);
    cam.updateMatrixWorld(true);
    p.node.traverse((o) => { if (o.isMesh && o.visible && o.material) { this.swap.push(o, o.material); o.material = this.black; } });
    r.setRenderTarget(s.target);
    try { r.render(p.node, cam); } finally { for (let i = 0; i < this.swap.length; i += 2) this.swap[i].material = this.swap[i + 1]; this.swap.length = 0; }
    s.mat.uniforms.sun.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    s.mat.uniforms.strong.value = strong; s.mat.uniforms.feet.value = p.z;
    // (the part of the ground the picture falls on: from the feet away from the sun)
    const l = Math.hypot(D.x, D.y) || 1, fx = D.x / l, fy = D.y / l, tilt = -D.z, go = 0.95 * l / tilt, long = WIDE / tilt + 0.1;
    SIDE.set(fy, -fx, 0);
    s.decal.put(s.tris, { x: p.x + fx * go, y: p.y + fy * go, ax: SIDE.x * WIDE, ay: SIDE.y * WIDE, bx: fx * long, by: fy * long }, strong);
  }
  dispose() { for (const s of this.slots) { s.decal.dispose(); s.target.dispose(); } this.black.dispose(); }
}
const COLOR = new THREE.Color();
