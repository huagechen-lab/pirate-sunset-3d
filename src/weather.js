import * as THREE from 'three';
import { mulberry32 } from './utils.js';

// Rain streak system for storm weather (LineSegments, very light on the GPU).
export function createWeatherFX(scene) {
  const COUNT = 560;
  const rng = mulberry32(404);
  const pos = new Float32Array(COUNT * 2 * 3);
  const drops = [];
  const AREA = 44, HEIGHT = 36;
  for (let i = 0; i < COUNT; i++) {
    drops.push({ x: (rng() - 0.5) * AREA * 2, y: rng() * HEIGHT, z: (rng() - 0.5) * AREA * 2, len: 0.9 + rng() * 1.4, sp: 26 + rng() * 16 });
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  const mat = new THREE.LineBasicMaterial({ color: 0xb9c9f2, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  const lines = new THREE.LineSegments(geo, mat);
  lines.frustumCulled = false; lines.visible = false; lines.renderOrder = 7;
  scene.add(lines);

  function update(dt, t, cx, cz, storm, windX = 0.3, windZ = 0.2) {
    lines.visible = storm > 0.03;
    if (!lines.visible) return;
    mat.opacity = 0.34 * storm;
    const slantX = windX * 0.16, slantZ = windZ * 0.16;
    for (let i = 0; i < COUNT; i++) {
      const d = drops[i];
      d.y -= d.sp * dt;
      d.x += windX * 7 * dt; d.z += windZ * 7 * dt;
      if (d.y < 0) {
        d.y += HEIGHT + rng() * 4;
        d.x = (rng() - 0.5) * AREA * 2; d.z = (rng() - 0.5) * AREA * 2;
      }
      if (d.x > AREA) d.x -= AREA * 2; else if (d.x < -AREA) d.x += AREA * 2;
      if (d.z > AREA) d.z -= AREA * 2; else if (d.z < -AREA) d.z += AREA * 2;
      const wx = cx + d.x, wz = cz + d.z;
      const o = i * 6;
      pos[o] = wx; pos[o + 1] = d.y; pos[o + 2] = wz;
      pos[o + 3] = wx + slantX * d.len; pos[o + 4] = d.y + d.len; pos[o + 5] = wz + slantZ * d.len;
    }
    geo.attributes.position.needsUpdate = true;
  }
  return { lines, update };
}
