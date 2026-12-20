import * as THREE from 'three';
import { makeParticleTexture, makeGlowTexture, mulberry32, clamp, lerp } from './utils.js';
import { waveHeight } from './ocean.js';

const PARTICLE_VERT = /* glsl */`
attribute float aSize;
attribute float aAlpha;
attribute vec3 aColor;
uniform float uScale;
varying float vAlpha;
varying vec3 vColor;
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(aSize * uScale / max(1.0, -mv.z), 1.0, 220.0);
  gl_Position = projectionMatrix * mv;
  vAlpha = aAlpha;
  vColor = aColor;
}`;
const PARTICLE_FRAG = /* glsl */`
uniform sampler2D uMap;
varying float vAlpha;
varying vec3 vColor;
void main(){
  vec4 t = texture2D(uMap, gl_PointCoord);
  float a = t.a * vAlpha;
  if(a < 0.004) discard;
  gl_FragColor = vec4(vColor * (0.86 + 0.28 * t.r), a);
}`;

function makeParticlePool(scene, max, map, blending, tex) {
  const pos = new Float32Array(max * 3), size = new Float32Array(max), alpha = new Float32Array(max), color = new Float32Array(max * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
  geo.setAttribute('aColor', new THREE.BufferAttribute(color, 3));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  const mat = new THREE.ShaderMaterial({
    vertexShader: PARTICLE_VERT, fragmentShader: PARTICLE_FRAG,
    uniforms: { uMap: { value: map }, uScale: { value: 2400 } },
    transparent: true, depthWrite: false, blending,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false; points.renderOrder = 8;
  scene.add(points);
  const data = [];
  for (let i = 0; i < max; i++) data.push({ active: false });
  return { max, data, pos, size, alpha, color, geo, mat, cursor: 0, points };
}

function updatePool(pool, dt, alphaCurve = 0) {
  const { data, max, pos, size, alpha, color } = pool;
  for (let i = 0; i < max; i++) {
    const p = data[i];
    if (!p.active) { if (alpha[i] !== 0) alpha[i] = 0; continue; }
    p.life -= dt;
    if (p.life <= 0) { p.active = false; alpha[i] = 0; continue; }
    const k = 1 - p.life / p.maxLife;
    const drag = Math.exp(-p.drag * dt);
    p.vx *= drag; p.vz *= drag; p.vy = p.vy * drag + p.grav * dt;
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    const o = i * 3;
    pos[o] = p.x; pos[o + 1] = p.y; pos[o + 2] = p.z;
    size[i] = lerp(p.s0, p.s1, Math.pow(k, 0.75));
    let a;
    if (alphaCurve === 1) a = Math.sin(Math.PI * clamp(k * 1.05, 0, 1)) * p.a0;
    else if (alphaCurve === 2) a = Math.pow(1 - k, 0.8) * p.a0;
    else a = Math.pow(1 - k, 1.2) * p.a0;
    alpha[i] = a;
    color[o] = p.r; color[o + 1] = p.g; color[o + 2] = p.b;
  }
  pool.geo.attributes.position.needsUpdate = true;
  pool.geo.attributes.aSize.needsUpdate = true;
  pool.geo.attributes.aAlpha.needsUpdate = true;
  pool.geo.attributes.aColor.needsUpdate = true;
}

function emitTo(pool, p) {
  const max = pool.max;
  for (let n = 0; n < 12; n++) {
    const i = pool.cursor; pool.cursor = (pool.cursor + 1) % max;
    const d = pool.data[i];
    if (!d.active) {
      d.active = true;
      d.x = p.x; d.y = p.y; d.z = p.z;
      d.vx = p.vx; d.vy = p.vy; d.vz = p.vz;
      d.life = p.life; d.maxLife = p.life;
      d.s0 = p.s0; d.s1 = p.s1; d.a0 = p.a0;
      d.drag = p.drag ?? 0.8; d.grav = p.grav ?? 0;
      d.r = p.r; d.g = p.g; d.b = p.b;
      return;
    }
  }
}

export function createCombatFX(scene) {
  const rng = mulberry32(2024);
  const softTex = makeParticleTexture();
  const glowTex = makeGlowTexture();
  // Normal-blended smoke / mist / spray (sinusoidal alpha envelope is not ideal for smoke; use linear pool with different curve per call)
  const smoke = makeParticlePool(scene, 620, softTex, THREE.NormalBlending);
  const add = makeParticlePool(scene, 560, glowTex, THREE.AdditiveBlending);
  // We use alphaCurve 0 (fast fade) for additive, and encode a flag per-point? Keep separate update curves:
  // For smoke pool use curve 0 (pow); for additive use curve 0 as well but with short lives.
  // (Removed dependence on particle system for readability.)

  const emitSmoke = (x, y, z, vx, vy, vz, s0, s1, life, a0, r, g, b, drag = 1.2, grav = 0.1) =>
    emitTo(smoke, { x, y, z, vx, vy, vz, s0, s1, life, a0, r, g, b, drag, grav });
  const emitAdd = (x, y, z, vx, vy, vz, s0, s1, life, a0, r, g, b, drag = 1.5, grav = 0) =>
    emitTo(add, { x, y, z, vx, vy, vz, s0, s1, life, a0, r, g, b, drag, grav });

  // ---------------- cannonballs ----------------
  const MAX_BALLS = 96;
  const balls = [];
  for (let i = 0; i < MAX_BALLS; i++) balls.push({ active: false, owner: 0, x: 0, y: -100, z: 0, vx: 0, vy: 0, vz: 0, life: 0, damage: 10, radius: 0.24, trail: 0 });
  const ballGeo = new THREE.SphereGeometry(0.25, 8, 6);
  const ballMat = new THREE.MeshStandardMaterial({ color: 0x16131a, roughness: 0.35, metalness: 0.85, emissive: 0x2a0a06, emissiveIntensity: 0.4 });
  const ballMesh = new THREE.InstancedMesh(ballGeo, ballMat, MAX_BALLS);
  ballMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  ballMesh.frustumCulled = false;
  ballMesh.castShadow = false; ballMesh.receiveShadow = false;
  scene.add(ballMesh);
  const _mat = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _scale = new THREE.Vector3();
  const _pos = new THREE.Vector3();
  // hide all instances initially
  _mat.compose(_pos.set(0, -500, 0), _q, _scale.set(0.001, 0.001, 0.001));
  for (let i = 0; i < MAX_BALLS; i++) ballMesh.setMatrixAt(i, _mat);
  ballMesh.instanceMatrix.needsUpdate = true;
  const GRAV_BALL = 9.6;

  function spawnBall(o) {
    for (let i = 0; i < MAX_BALLS; i++) {
      const b = balls[i];
      if (b.active) continue;
      b.active = true; b.owner = o.owner; b.x = o.x; b.y = o.y; b.z = o.z;
      b.vx = o.vx; b.vy = o.vy; b.vz = o.vz; b.life = o.life ?? 4.2; b.damage = o.damage ?? 12;
      b.radius = o.radius ?? (o.owner === 1 ? 0.21 : 0.25); b.trail = 0; b.index = i; b.kind = o.kind || 'normal';
      return b;
    }
    return null;
  }
  function killBall(b) {
    b.active = false;
    if (b.index !== undefined) { _mat.compose(_pos.set(0, -500, 0), _q, _scale.set(0.001, 0.001, 0.001)); ballMesh.setMatrixAt(b.index, _mat); ballMesh.instanceMatrix.needsUpdate = true; }
  }

  function clear() {
    for (const b of balls) b.active = false;
    for (const p of smoke.data) p.active = false;
    for (const p of add.data) p.active = false;
    for (let i = 0; i < MAX_BALLS; i++) { _mat.compose(_pos.set(0, -500, 0), _q, _scale.set(0.001, 0.001, 0.001)); ballMesh.setMatrixAt(i, _mat); }
    ballMesh.instanceMatrix.needsUpdate = true;
  }

  // ---------------- effects ----------------
  function burstMuzzle(pos, dir, enemy = false) {
    const hot = enemy ? [2.9, 0.48, 0.20] : [3.8, 1.75, 0.55];
    const warm = enemy ? [2.5, 0.30, 0.14] : [3.0, 1.1, 0.28];
    // flash core
    for (let i = 0; i < 5; i++) {
      emitAdd(pos.x + dir.x * (0.3 + i * 0.35), pos.y + (rng() - 0.5) * 0.25, pos.z + dir.z * (0.3 + i * 0.35),
        dir.x * (4 + rng() * 6), (rng() - 0.3) * 1.6, dir.z * (4 + rng() * 6),
        0.7 + rng() * 1.3, 2.6 + rng() * 2.2, 0.09 + rng() * 0.08, 0.95, hot[0], hot[1], hot[2], 2.5, 0);
    }
    // sparks
    for (let i = 0; i < 12; i++) {
      emitAdd(pos.x, pos.y, pos.z, dir.x * (7 + rng() * 13) + (rng() - 0.5) * 5, 0.8 + rng() * 4.2, dir.z * (7 + rng() * 13) + (rng() - 0.5) * 5,
        0.16 + rng() * 0.16, 0.04, 0.3 + rng() * 0.5, 0.9, warm[0], warm[1], warm[2], 0.9, -6.5);
    }
    // smoke billow
    const n = 11;
    for (let i = 0; i < n; i++) {
      const sp = 1.5 + rng() * 3.8;
      emitSmoke(pos.x + dir.x * (0.2 + rng() * 2.0), pos.y + (rng() - 0.5) * 0.5, pos.z + dir.z * (0.2 + rng() * 2.0),
        dir.x * sp + (rng() - 0.5) * 1.6, 0.45 + rng() * 1.1, dir.z * sp + (rng() - 0.5) * 1.6,
        1.0 + rng() * 0.9, 4.0 + rng() * 3.2, 1.15 + rng() * 1.15, 0.20 + rng() * 0.09,
        enemy ? 0.20 : 0.25, enemy ? 0.14 : 0.22, enemy ? 0.18 : 0.28, 1.35, 0.42);
    }
  }

  function burstSplash(pos, scale = 1) {
    for (let i = 0; i < 9; i++) {
      const a = rng() * 6.28, sp = (1.2 + rng() * 3.2) * scale;
      emitSmoke(pos.x, pos.y + 0.2, pos.z, Math.cos(a) * sp, (2.4 + rng() * 3.6) * Math.sqrt(scale), Math.sin(a) * sp,
        0.28 * scale, 0.12 * scale, 0.55 + rng() * 0.55, 0.75, 0.78, 0.88, 0.96, 0.5, -8.5);
    }
    for (let i = 0; i < 5; i++) {
      const a = rng() * 6.28, sp = 0.4 + rng() * 1.1;
      emitSmoke(pos.x, pos.y + 0.3, pos.z, Math.cos(a) * sp, 0.9 + rng() * 1.5, Math.sin(a) * sp,
        0.8 * scale, 2.4 * scale, 0.9 + rng() * 0.7, 0.24, 0.68, 0.80, 0.90, 1.5, 0.3);
    }
    for (let i = 0; i < 4; i++) {
      emitAdd(pos.x, pos.y + 0.3, pos.z, (rng() - 0.5) * 4, 2.2 + rng() * 3, (rng() - 0.5) * 4, 0.3, 0.05, 0.35, 0.6, 1.4, 1.2, 0.85, 1.2, -7);
    }
  }

  function burstHit(pos, enemy = true) {
    for (let i = 0; i < 16; i++) {
      const a = rng() * 6.28, sp = 3 + rng() * 8;
      emitAdd(pos.x, pos.y, pos.z, Math.cos(a) * sp, 2 + rng() * 6, Math.sin(a) * sp, 0.2 + rng() * 0.28, 0.04, 0.28 + rng() * 0.4, 0.95,
        3.4, 1.35 + rng() * 0.5, 0.35, 0.8, -6);
    }
    for (let i = 0; i < 5; i++) {
      emitAdd(pos.x, pos.y, pos.z, (rng() - 0.5) * 2, (rng() - 0.2) * 2, (rng() - 0.5) * 2, 1.2, 3.4, 0.12, 0.9, 3.4, 1.5, 0.45, 2, 0);
    }
    for (let i = 0; i < 6; i++) {
      emitSmoke(pos.x + (rng() - 0.5), pos.y + (rng() - 0.5), pos.z + (rng() - 0.5), (rng() - 0.5) * 2.2, 0.7 + rng() * 1.4, (rng() - 0.5) * 2.2,
        0.8, 2.8 + rng() * 1.8, 0.9 + rng() * 1.0, 0.35, 0.22, 0.16, 0.20, 1.2, 0.4);
    }
  }

  function burstExplosion(pos) {
    for (let i = 0; i < 36; i++) {
      const a = rng() * 6.28, el = rng() * 1.2, sp = 3 + rng() * 11;
      emitAdd(pos.x, pos.y + 2 + rng() * 3, pos.z, Math.cos(a) * Math.cos(el) * sp, 2 + rng() * 8, Math.sin(a) * Math.cos(el) * sp,
        1.0 + rng() * 1.8, 0.15, 0.35 + rng() * 0.65, 0.95, 3.6, 1.0 + rng() * 0.7, 0.25, 0.9, -2.8);
    }
    for (let i = 0; i < 24; i++) {
      const a = rng() * 6.28, sp = 1.5 + rng() * 5.5;
      emitSmoke(pos.x + (rng() - 0.5) * 4, pos.y + 2 + rng() * 5, pos.z + (rng() - 0.5) * 4, Math.cos(a) * sp, 2 + rng() * 5, Math.sin(a) * sp,
        2.0 + rng() * 2.2, 5.5 + rng() * 4.0, 1.5 + rng() * 1.8, 0.55, 0.18, 0.14, 0.20, 0.9, 0.55);
    }
    for (let i = 0; i < 26; i++) {
      const a = rng() * 6.28, sp = 5 + rng() * 14;
      emitAdd(pos.x, pos.y + 3 + rng() * 4, pos.z, Math.cos(a) * sp, 3 + rng() * 10, Math.sin(a) * sp,
        0.24 + rng() * 0.24, 0.04, 0.5 + rng() * 0.8, 0.95, 3.4, 1.3, 0.35, 0.55, -5.5);
    }
  }

  function burstPickup(pos) {
    for (let i = 0; i < 26; i++) {
      const a = rng() * 6.28, sp = 1.2 + rng() * 5.0;
      emitAdd(pos.x, pos.y + 1.5, pos.z, Math.cos(a) * sp, 1.5 + rng() * 5.5, Math.sin(a) * sp,
        0.25 + rng() * 0.45, 0.05, 0.5 + rng() * 0.7, 0.95, 3.2, 2.1 + rng() * 0.6, 0.55 + rng() * 0.4, 1.3, -2.4);
    }
    for (let i = 0; i < 6; i++) {
      emitAdd(pos.x, pos.y + 2, pos.z, (rng() - 0.5) * 2.2, 1 + rng() * 2, (rng() - 0.5) * 2.2, 1.8, 4.2, 0.35 + rng() * 0.2, 0.55, 3.0, 1.6, 0.4, 2.4, 0);
    }
  }

  function burstPlayerHit(pos, dir) {
    for (let i = 0; i < 14; i++) {
      const sp = 2 + rng() * 7;
      emitAdd(pos.x, pos.y + 2, pos.z, dir.x * sp + (rng() - 0.5) * 4, 2 + rng() * 6, dir.z * sp + (rng() - 0.5) * 4,
        0.25 + rng() * 0.35, 0.05, 0.35 + rng() * 0.5, 0.95, 3.2, 1.1, 0.35, 0.8, -6);
    }
    if (dir) for (let i = 0; i < 8; i++) {
      emitAdd(pos.x + dir.x * 1.2, pos.y + 0.6, pos.z + dir.z * 1.2, dir.x * (2 + rng() * 5) + (rng() - 0.5) * 3, 1 + rng() * 3.5, dir.z * (2 + rng() * 5) + (rng() - 0.5) * 3,
        0.5 + rng() * 0.6, 1.6 + rng() * 1.4, 0.12 + rng() * 0.14, 0.9, 3.6, 1.4, 0.4, 2, 0);
    }
    for (let i = 0; i < 7; i++) {
      emitSmoke(pos.x + (rng() - 0.5) * 2, pos.y + 2 + rng() * 1.5, pos.z + (rng() - 0.5) * 2, (rng() - 0.5) * 2.2, 1 + rng() * 1.6, (rng() - 0.5) * 2.2,
        0.9, 3.2 + rng() * 1.6, 0.9 + rng() * 1.0, 0.4, 0.28, 0.24, 0.32, 1.2, 0.35);
    }
  }

  function burstFirework(pos, gold = true) {
    const cols = gold
      ? [[3.4, 2.2, 0.75], [3.0, 1.35, 0.38], [3.5, 2.5, 1.1]]
      : [[3.2, 0.9, 0.45], [2.8, 0.45, 0.35], [2.2, 0.75, 1.4]];
    const col = cols[Math.floor(rng() * cols.length)];
    for (let i = 0; i < 42; i++) {
      const a = rng() * 6.28, el = (rng() - 0.35) * 1.9, sp = 6 + rng() * 12;
      emitAdd(pos.x, pos.y, pos.z, Math.cos(a) * Math.cos(el) * sp, Math.sin(el) * sp, Math.sin(a) * Math.cos(el) * sp,
        0.34 + rng() * 0.3, 0.05, 0.7 + rng() * 0.8, 0.95, col[0], col[1], col[2], 0.55, -3.2);
    }
    emitAdd(pos.x, pos.y, pos.z, 0, 0, 0, 3.0, 9.0, 0.22, 0.85, col[0], col[1], col[2], 2, 0);
  }

  // ---------------- per-frame ----------------
  function update(dt, t, pointScale) {
    // particles
    for (const pool of [smoke, add]) {
      const { data, pos, size, alpha, color } = pool;
      for (let i = 0; i < pool.max; i++) {
        const p = data[i];
        if (!p.active) { if (alpha[i] !== 0) alpha[i] = 0; continue; }
        p.life -= dt;
        if (p.life <= 0) { p.active = false; alpha[i] = 0; continue; }
        const k = 1 - p.life / p.maxLife;
        const drag = Math.exp(-(p.drag || 0.8) * dt);
        p.vx *= drag; p.vz *= drag; p.vy = p.vy * drag + (p.grav || 0) * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        const o = i * 3;
        pos[o] = p.x; pos[o + 1] = p.y; pos[o + 2] = p.z;
        size[i] = lerp(p.s0, p.s1, Math.pow(k, 0.72));
        const fade = pool === add ? Math.pow(1 - k, 1.35) : Math.min(1, k * 6) * Math.pow(1 - k, 1.05);
        alpha[i] = fade * p.a0;
        color[o] = p.r; color[o + 1] = p.g; color[o + 2] = p.b;
      }
      pool.geo.attributes.position.needsUpdate = true;
      pool.geo.attributes.aSize.needsUpdate = true;
      pool.geo.attributes.aAlpha.needsUpdate = true;
      pool.geo.attributes.aColor.needsUpdate = true;
      pool.mat.uniforms.uScale.value = pointScale;
    }

    // balls
    let mdirty = false;
    for (let i = 0; i < MAX_BALLS; i++) {
      const b = balls[i];
      if (!b.active) continue;
      b.life -= dt;
      b.vy -= GRAV_BALL * dt;
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      const wh = waveHeight(b.x, b.z, t);
      if (b.y <= wh + 0.12) {
        burstSplash({ x: b.x, y: wh, z: b.z }, 0.8);
        b.active = false;
      } else if (b.life <= 0) {
        b.active = false;
      }
      if (b.active) {
        // trail particles
        b.trail -= dt;
        if (b.trail <= 0) {
          b.trail = b.owner === 1 ? 0.035 : 0.055;
          if (b.owner === 1) {
            emitAdd(b.x, b.y, b.z, (rng() - 0.5) * 0.4, (rng() - 0.5) * 0.4, (rng() - 0.5) * 0.4, 0.5, 0.12, 0.28, 0.62, 2.6, 0.5, 0.26, 1.2, 0.5);
          } else {
            emitSmoke(b.x, b.y, b.z, (rng() - 0.5) * 0.3, 0.1, (rng() - 0.5) * 0.3, 0.22, 0.55, 0.32, 0.22, 0.66, 0.64, 0.68, 1.2, 0.2);
          }
        }
        _mat.compose(_pos.set(b.x, b.y, b.z), _q, _scale.setScalar(b.radius / 0.25));
      } else {
        _mat.compose(_pos.set(0, -500, 0), _q, _scale.set(0.001, 0.001, 0.001));
      }
      ballMesh.setMatrixAt(i, _mat);
      mdirty = true;
    }
    if (mdirty) ballMesh.instanceMatrix.needsUpdate = true;
  }

  return {
    balls, spawnBall, killBall, clear, update,
    burstMuzzle, burstSplash, burstHit, burstExplosion, burstPickup, burstPlayerHit, burstFirework,
    GRAV_BALL,
  };
}
