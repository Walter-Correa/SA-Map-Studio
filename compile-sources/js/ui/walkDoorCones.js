// SPDX-License-Identifier: MPL-2.0
// The yellow cone of the game over each side of an entrance of the project in "Test in editor" (Singleplayer: ui/walkDoors.js): the marker the game itself
// puts over an enex, with its own model. It goes up and down, gets smaller as he comes near, and is there only up to 40 m and in the hours the door is open.
import * as THREE from 'three';
import { app } from './common.js';

const MODEL = 'diamond_3.dff';
const FAR = 40, NEAR = 1.6;             // m from the camera: where it is drawn
const HIGH = 2, WAVE = 0.3, TURN = 250; // m over the feet, m up and down, degrees of that wave in a second
const SIZE = 2;

export class DoorCones {
  // hooks: sides(), open(door), at(): the player { x, y }
  constructor(hooks) {
    this.hooks = hooks; this.t = 0;
    this.group = new THREE.Group();
    this.group.userData.inGame = this.group.userData.noPick = true;
    app.vp.scene.add(this.group);
    // (the light of the markers is their own: the same by day and at night)
    this.mat = new THREE.ShaderMaterial({
      vertexShader: 'varying float vL; void main() { vec3 n = normalize( mat3( modelMatrix ) * normal ); vL = 0.84 + 0.16 * max( 0.0, dot( n, normalize( vec3( 0.4, 0.5, 0.75 ) ) ) ); gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
      fragmentShader: 'varying float vL; void main() { gl_FragColor = vec4( vL, vL, 0.0, 1.0 ); }',
    });
    const entry = app.gd.entry(MODEL);
    if (entry) app.editor.models.pool.run('dff', entry).then((dff) => {
      const g = dff.geometries.find(q => q?.positions && q.index);
      if (!g || this.gone) return;
      const geo = this.geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(g.positions, 3));
      geo.setIndex(new THREE.BufferAttribute(g.index, 1));
      if (g.normals) geo.setAttribute('normal', new THREE.BufferAttribute(g.normals, 3)); else geo.computeVertexNormals();
    }).catch(() => { });
  }
  tick(dt) {
    this.t += dt;
    if (!this.geo) return;
    const { group } = this, cam = app.vp.camera.position, me = this.hooks.at(), list = this.hooks.sides();
    while (group.children.length > list.length) group.remove(group.children[group.children.length - 1]);
    list.forEach(({ d, s, p }, i) => {
      let m = group.children[i];
      if (!m) { m = new THREE.Mesh(this.geo, this.mat); m.raycast = () => { }; m.userData.noPick = true; group.add(m); }
      const far = Math.hypot(p.x - cam.x, p.y - cam.y, p.z + HIGH - cam.z);
      m.visible = far < FAR && far > NEAR && this.hooks.open(d, s);
      if (!m.visible) return;
      const near = Math.max(5, Math.min(25, Math.hypot(p.x - me.x, p.y - me.y)));
      m.position.set(p.x, p.y, p.z + HIGH + Math.sin(this.t * TURN * Math.PI / 180) * WAVE);
      m.scale.setScalar(SIZE * (1 - 0.3 * (25 - near) / 20));
    });
  }
  dispose() { this.gone = true; this.group.removeFromParent(); this.geo?.dispose(); this.mat.dispose(); }
}
