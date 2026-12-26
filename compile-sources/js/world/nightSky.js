// SPDX-License-Identifier: MPL-2.0
// The moon and the stars of the game over the 3D map: the moon goes up in the south from midnight to 7:20 and shines the most at 3:40, and the stars are
// there from 22:00 to 6:00, each one shining more and less. None of them behind the clouds. One draw, and only by night.
import * as THREE from 'three';

const COVERED = new Set([4, 7, 8, 9, 12, 15, 16, 19]);           // cloudy, rainy, foggy and sandstorm
const MOON = [0, -100, 15], MOON_SIZE = 10, MOON_TOP = 220;     // (from the camera; the minute it shines the most, and how many it takes to go out)
// The stars of the game: how far each one is to the south and up, and its size (the first two are seen to the west too)
const STARS = [[0, 0, 1], [0.05, 0.45, 1.4], [0.13, 0.9, 0.9], [0.4, 1, 1], [0.7, 0.85, 0.6], [0.6, 0.52, 1.5], [0.27, 0.48, 1.3], [0.55, 0.35, 1], [0.75, 0.2, 0.8]];
const BIG = [100, -90, 10, 5];

// gain: the filter of the picture, in the light of the map (world/gameLight.js)
export function startNightSky(vp, models, gain) {
  const quads = [[...MOON, MOON_SIZE, 1, 0]];
  STARS.forEach(([y, z, s], i) => { for (const x of i < 2 ? [100, -100] : [100]) quads.push([x, -y * 90, 10 + z * 80, s * 0.8, 0, i * 1.7 + (x < 0 ? 3 : 0)]); });
  quads.push([...BIG, 2, 9]);
  const n = quads.length, at = new Float32Array(n * 12), kind = new Float32Array(n * 12), corner = new Float32Array(n * 8), index = [];
  quads.forEach((q, i) => {
    for (let k = 0; k < 4; k++) { at.set(q.slice(0, 3), (i * 4 + k) * 3); kind.set(q.slice(3), (i * 4 + k) * 3); corner.set([k & 1 ? 1 : -1, k & 2 ? 1 : -1], (i * 4 + k) * 2); }
    index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(at, 3)); geo.setAttribute('kind', new THREE.BufferAttribute(kind, 3)); geo.setAttribute('corner', new THREE.BufferAttribute(corner, 2));
  geo.setIndex(index);
  const mat = new THREE.ShaderMaterial({
    uniforms: { moon: { value: null }, star: { value: null }, light: { value: new THREE.Vector2() }, gain: { value: gain }, time: { value: 0 } },
    vertexShader: /* glsl */`
      attribute vec3 kind; attribute vec2 corner;
      uniform vec2 light; uniform float time;
      varying vec2 vAt; varying float vMoon; varying vec3 vTint;
      void main() {                                     // (always as far from the camera, wherever it is)
        vAt = corner * 0.5 + 0.5; vMoon = kind.y == 1.0 ? 1.0 : 0.0;
        float shine = kind.y == 2.0 ? 0.4 + 0.1 * sin( time * 7.0 ) : 0.77 + 0.23 * sin( time * 9.0 + kind.z * 2.4 ) * sin( time * 5.3 + kind.z );
        vTint = vMoon > 0.5 ? vec3( light.x, light.x, light.x * 0.85 ) : vec3( light.y * shine );
        vec3 p = mat3( viewMatrix ) * position;
        p.xy += corner * kind.x;
        gl_Position = projectionMatrix * vec4( p, 1.0 );
        gl_Position.z = 0.0;
      }`,
    fragmentShader: 'uniform sampler2D moon, star; uniform vec4 gain; varying vec2 vAt; varying float vMoon; varying vec3 vTint; void main() { gl_FragColor = vec4( ( vMoon > 0.5 ? texture2D( moon, vAt ).rgb : texture2D( star, vAt ).rgb ) * vTint * gain.rgb, 1.0 ); }',
    transparent: false, depthTest: false, depthWrite: false, fog: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  });
  const mesh = new THREE.Mesh(geo, mat);
  Object.assign(mesh, { name: 'lua', frustumCulled: false, renderOrder: -999, visible: false, raycast() { } });
  mesh.userData.noPick = mesh.userData.inGame = true;
  vp.scene.add(mesh);
  vp.nightSky = mesh;                                     // (a poster is not drawn with it: editor/viewport.js)
  models.pool.run('txd', { img: 'models/particle.txd', offset: 0, size: 0 }).then((list) => {
    for (const [key, name] of [['moon', 'coronamoon'], ['star', 'coronastar']]) {
      const pic = list.find(x => x.name.toLowerCase() === name);
      if (pic) mat.uniforms[key].value = models.makeTexture(pic).texture;
    }
  }).catch(() => { });
  mesh.onBeforeRender = () => { mat.uniforms.time.value = performance.now() / 1000 % 1000; };
  // (editor/stillPicture.js) only the stars change, and only with one of them in front of the camera
  const ball = new THREE.Sphere();
  mesh.unseen = (frustum) => !mat.uniforms.light.value.y || !quads.some((q) => q[4] !== 1 && frustum.intersectsSphere(ball.set(ball.center.set(q[0], q[1], q[2]).add(vp.camera.position), q[3] * 1.5)));
  // How much of each one there is at an hour (0 to 24) of a weather
  return (time, weather, inside) => {
    const clear = !inside && !COVERED.has(weather % 23), min = time * 60, away = Math.abs(min - MOON_TOP);
    const moon = clear && away < MOON_TOP ? (MOON_TOP - away) / 255 : 0, star = !clear ? 0 : time >= 22 ? Math.min(1, time - 22) : time < 5 ? 1 : time < 6 ? 6 - time : 0;
    mat.uniforms.light.value.set(moon, star);
    mesh.visible = (moon > 0 || star > 0) && !!mat.uniforms.moon.value && !!mat.uniforms.star.value;
  };
}
