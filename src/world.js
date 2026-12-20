import * as THREE from 'three';
import { makeParticleTexture, makeGlowTexture, mulberry32, clamp, lerp, smoothstep } from './utils.js';
import { waveHeight } from './ocean.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
export const ARENA_R = 300;

// ------------------------------------------------------------
//  Volcanic sea stacks / islands
// ------------------------------------------------------------
function spireGeometry(radius, height, seed, sides = 10, rings = 10, leanX = 0, leanZ = 0) {
  const verts = [], uvs = [], idx = [];
  const p1 = seed * 1.713, p2 = seed * 2.917, p3 = seed * 0.731;
  for (let j = 0; j <= rings; j++) {
    const t = j / rings;
    const y = -0.08 * height + t * height * 1.08;
    const base = Math.pow(1 - t, 0.58);
    const ledges = 1.0 + 0.13 * Math.sin(t * 11.0 + p1) * (1 - t * 0.5) + 0.07 * Math.sin(t * 23.0 + p2);
    const taper = Math.pow(base, 1.0) * ledges;
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2 + t * 0.4 * Math.sin(p3) + 0.2 * Math.sin(t * 7.0 + p1);
      const ridge = 1.0 + 0.30 * Math.sin(a * 3 + p1 + t * 2.2) + 0.17 * Math.sin(a * 5 + p2 - t * 3.0) + 0.10 * Math.sin(a * 9 + p3 + t * 5.0) + 0.06 * Math.sin(a * 14 + p2 * 2.0);
      const rad = Math.max(0.01, radius * taper * ridge * (1.0 + 0.18 * Math.sin(p3 + a)));
      const lean = Math.pow(t, 1.45);
      verts.push(Math.cos(a) * rad + leanX * lean + Math.sin(t * 5.0 + p2) * radius * 0.06, y, Math.sin(a) * rad + leanZ * lean + Math.cos(t * 4.0 + p1) * radius * 0.06);
      uvs.push(i / sides, t);
    }
  }
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < sides; i++) {
      const a = j * sides + i, b = j * sides + ((i + 1) % sides), c = a + sides, d = b + sides;
      idx.push(a, c, b, b, c, d);
    }
  }
  const topIndex = verts.length / 3;
  verts.push(leanX, height, leanZ); uvs.push(0.5, 1);
  const topRing = rings * sides;
  for (let i = 0; i < sides; i++) idx.push(topRing + i, topIndex, topRing + ((i + 1) % sides));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function createIslandCluster(specs, material, rng, ox = 0, oz = 0, scale = 1) {
  const g = new THREE.Group();
  for (const s of specs) {
    const [x, z, radius, height, leanX, leanZ, seed] = s;
    const geo = spireGeometry(radius * scale, height * scale, seed || (rng() * 50 + 1), s[7] || 10, s[8] || 10, leanX || 0, leanZ || 0);
    const m = new THREE.Mesh(geo, material);
    m.position.set(ox + x * scale, -1.5, oz + z * scale);
    g.add(m);
    if (rng() > 0.3) {
      const sg = spireGeometry(radius * 0.55 * scale, height * 0.28 * scale, rng() * 40 + 2, 8, 6, (rng() - 0.5) * radius * 0.4, (rng() - 0.5) * radius * 0.3);
      const sm = new THREE.Mesh(sg, material);
      sm.position.set(ox + x * scale + (rng() - 0.5) * radius * 1.6 * scale, -0.8, oz + z * scale + (rng() - 0.5) * radius * 0.9 * scale);
      g.add(sm);
    }
  }
  return g;
}

// ------------------------------------------------------------
//  Gulls
// ------------------------------------------------------------
function wingPartGeometry(span, chordRoot, chordTip, sweepBack = 0, tipLift = 0) {
  const x0 = 0, x1 = span;
  const zR = chordRoot * 0.5, zT = chordTip * 0.5;
  const v = [
    x0, 0, -zR, x0, 0, zR,
    x1, tipLift, -sweepBack - zT, x1, tipLift, -sweepBack + zT * 0.7,
    x0 + span * 0.5, tipLift * 0.35 + 0.02, -lerp(zR, zT, 0.5) * 1.05 - sweepBack * 0.3, x0 + span * 0.5, tipLift * 0.35 + 0.02, lerp(zR, zT, 0.55) - sweepBack * 0.3,
  ];
  const idx = [0, 2, 4, 0, 4, 1, 1, 4, 5, 1, 5, 3, 4, 2, 3, 4, 3, 5];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function createGull(mats) {
  const gull = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.14, 9, 7), mats.body);
  body.scale.set(0.85, 0.8, 2.25);
  gull.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.095, 8, 6), mats.body);
  head.position.set(0, 0.05, 0.39); gull.add(head);
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.16, 5), mats.beak);
  beak.rotation.x = Math.PI / 2; beak.position.set(0, 0.045, 0.53); gull.add(beak);
  const tail = new THREE.Mesh(wingPartGeometry(0.34, 0.22, 0.08, -0.02, 0), mats.body);
  tail.rotation.y = -Math.PI / 2; tail.position.set(0, 0, -0.28); tail.scale.set(1, 1, 1.2); gull.add(tail);
  const wings = [];
  for (const side of [1, -1]) {
    const inner = new THREE.Group();
    inner.position.set(side * 0.08, 0.055, 0.02);
    inner.add(new THREE.Mesh(wingPartGeometry(0.56, 0.34, 0.27, 0.02, 0.05), mats.wing));
    const outer = new THREE.Group();
    outer.position.set(0.56, 0.05, -0.02);
    outer.add(new THREE.Mesh(wingPartGeometry(0.66, 0.27, 0.10, 0.16, 0.07), mats.wing));
    inner.add(outer);
    if (side < 0) inner.scale.x = -1;
    gull.add(inner);
    wings.push({ side, inner, outer });
  }
  return { group: gull, wings };
}

// ------------------------------------------------------------
//  Particles
// ------------------------------------------------------------
const POINT_VERT = /* glsl */`
attribute float aSize;
attribute float aAlpha;
uniform float uScale;
varying float vAlpha;
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(aSize * uScale / max(0.6, -mv.z), 1.0, 150.0);
  gl_Position = projectionMatrix * mv;
  vAlpha = aAlpha;
}`;
const POINT_FRAG = /* glsl */`
uniform sampler2D uMap;
uniform vec3 uColor;
varying float vAlpha;
void main(){
  vec4 t = texture2D(uMap, gl_PointCoord);
  float a = t.a * vAlpha;
  if(a < 0.004) discard;
  gl_FragColor = vec4(uColor * (0.85 + 0.3 * t.r), a);
}`;

function rotateLocal2D(lx, lz, heading) {
  const c = Math.cos(heading), s = Math.sin(heading);
  return [lx * c + lz * s, -lx * s + lz * c];
}

export function createWorld({ scene, shipGroup, sunDir, shipSpeed = 8.0 }) {
  const rng = mulberry32(777);
  const world = new THREE.Group(); // static arena scenery
  scene.add(world);

  // -------- islands around the arena --------
  const matCool = new THREE.MeshStandardMaterial({ color: 0x111126, roughness: 0.98, metalness: 0.0, flatShading: true, envMapIntensity: 0.18 });
  const matWarm = new THREE.MeshStandardMaterial({ color: 0x191226, roughness: 0.98, metalness: 0.0, flatShading: true, envMapIntensity: 0.18 });
  const colliders = [];
  const mapIslands = [];

  function addCluster(specs, mat, ox, oz, scale, colliderR) {
    const c = createIslandCluster(specs, mat, rng, ox, oz, scale);
    world.add(c);
    let maxH = 0; for (const sp of specs) maxH = Math.max(maxH, sp[3] * scale);
    if (colliderR) colliders.push({ x: ox, z: oz, r: colliderR, h: maxH + 3 });
    mapIslands.push({ x: ox, z: oz, r: colliderR || 24 * scale });
  }

  // Hero cluster ahead-left near the sunset (scaled to arena)
  addCluster([
    [0, 0, 24, 88, 12, -6, 3.1, 12, 12],
    [42, 34, 20, 64, 9, 4, 7.4, 11, 11],
    [-32, 36, 23, 58, -8, 2, 5.2, 11, 10],
    [-66, -4, 32, 36, -7, 0, 8.8, 12, 9],
    [-96, 26, 17, 23, 0, 0, 4.9, 9, 7],
    [22, -34, 44, 18, 0, 0, 4.4, 14, 6],
    [-58, 78, 17, 27, 2, 0, 17.3, 9, 8],
    [74, 88, 18, 33, 5, 0, 16.1, 10, 8],
    [-22, 24, 13, 72, 9, 2, 27.1, 10, 11],
    [-84, -12, 12, 29, -4, 0, 28.3, 9, 8],
    [60, 22, 11, 36, 4, 0, 29.7, 9, 8],
  ], matWarm, -100, 262, 0.34, 30);
  // Low reef to the right of the ship (screen-right in the opening view)
  addCluster([
    [0, 0, 34, 26, -2, 2, 31.2, 10, 8],
    [36, 12, 26, 20, 3, -2, 32.4, 10, 7],
    [-26, 8, 24, 14, 0, 0, 33.6, 9, 6],
    [12, -20, 46, 9, 0, 0, 34.1, 12, 5],
  ], matCool, -208, 196, 0.75, 25);
  // Mid-arena sea stacks (obstacles with cover)
  addCluster([
    [0, 0, 24, 38, 6, -3, 41.2, 11, 10],
    [30, 22, 18, 28, 4, 2, 42.4, 10, 9],
    [-28, 8, 26, 22, -5, 0, 43.6, 11, 8],
    [10, -26, 32, 13, 0, 0, 44.1, 12, 6],
    [-12, 6, 12, 44, 5, 0, 45.7, 9, 10],
  ], matWarm, 126, 132, 0.78, 27);
  addCluster([
    [0, 0, 26, 32, -5, 2, 51.2, 11, 10],
    [-32, 20, 22, 22, -4, 0, 52.4, 10, 8],
    [26, -6, 24, 17, 3, 0, 53.6, 10, 7],
    [8, -28, 34, 11, 0, 0, 54.1, 12, 5],
  ], matCool, -146, 24, 0.78, 25);
  addCluster([
    [0, 0, 26, 42, 7, -2, 61.2, 11, 11],
    [30, 24, 22, 30, 5, 2, 62.4, 10, 9],
    [-28, 14, 22, 24, -4, 0, 63.6, 10, 8],
    [4, -30, 36, 14, 0, 0, 64.1, 12, 6],
    [2, 2, 12, 48, 4, -2, 65.7, 9, 11],
  ], matWarm, 30, -154, 0.76, 30);
  addCluster([
    [0, 0, 28, 28, -4, 3, 71.2, 11, 9],
    [-34, 6, 22, 20, -4, 0, 72.4, 10, 8],
    [28, 16, 24, 15, 2, 0, 73.6, 10, 7],
    [4, -24, 32, 10, 0, 0, 74.1, 12, 5],
  ], matCool, 152, -76, 0.8, 25);

  // Ring of sea stacks framing the arena boundary
  const ringAngles = [-118, -94, -72, -48, -26, -4, 20, 46, 72, 98, 126, 154, 182, 212, 240];
  for (let k = 0; k < ringAngles.length; k++) {
    const deg = ringAngles[k];
    const a = (deg * Math.PI) / 180;
    const R = 418 + ((k * 37) % 27);
    const ox = Math.sin(a) * R, oz = Math.cos(a) * R;
    const flat = Math.cos(a), fll = Math.sin(a); // radial, tangential
    const specs = [];
    const n = 3 + (k % 2);
    for (let i = 0; i < n; i++) {
      const tang = (i - (n - 1) / 2) * 29 + ((k * 13) % 11) - 5;
      const rad = ((k * 7 + i * 5) % 17) - 8;
      const rr = 22 + ((k + i * 3) % 9) * 2.2;
      const hh = 26 + ((k * 11 + i * 17) % 27);
      specs.push([flat * rad + Math.cos(a) * tang, fll * rad - Math.sin(a) * tang, rr, hh, ((i % 3) - 1) * 5, ((k % 3) - 1) * 3, k * 3.7 + i * 5.1 + 2, 11, 10]);
    }
    specs.push([6, 0, 42, 11, 0, 0, k * 1.3 + 8, 13, 6]);
    const c = createIslandCluster(specs, (k % 2) ? matWarm : matCool, rng, ox, oz, 0.86);
    world.add(c);
    mapIslands.push({ x: ox, z: oz, r: 28, ring: true });
  }
  // faint far headlands
  const far = createIslandCluster([
    [0, 0, 95, 40, -10, 0, 21.5, 13, 7],
    [110, 18, 62, 28, 5, 0, 22.8, 11, 7],
    [-140, -25, 72, 30, 8, 0, 24.2, 12, 7],
    [52, -36, 52, 24, -5, 0, 25.5, 11, 6],
  ], matCool, rng, 380, 760, 1.0);
  world.add(far);
  const far2 = createIslandCluster([
    [0, 0, 90, 36, 8, 0, 26.5, 12, 7],
    [-90, 20, 58, 26, -5, 0, 27.8, 11, 6],
    [70, -20, 64, 23, 3, 0, 28.4, 11, 6],
  ], matCool, rng, -640, -620, 1.0);
  world.add(far2);

  // -------- seagulls --------
  const gullMats = {
    body: new THREE.MeshStandardMaterial({ color: 0x3c3347, roughness: 0.92, metalness: 0, emissive: 0x0c0714, emissiveIntensity: 0.25 }),
    wing: new THREE.MeshStandardMaterial({ color: 0x201a2c, roughness: 0.94, metalness: 0, side: THREE.DoubleSide, emissive: 0x080510, emissiveIntensity: 0.25 }),
    beak: new THREE.MeshStandardMaterial({ color: 0x9a642e, roughness: 0.7, metalness: 0 }),
  };
  const gulls = [];
  const gullDefs = [
    { cx: -10, cz: 10, rx: 10, rz: 9, y: 21.5, w: 0.50, ph: 3.6, flap: 3.8, scale: 1.55 },
    { cx: -12, cz: 4, rx: 12, rz: 10, y: 17.5, w: -0.42, ph: 1.1, flap: 4.1, scale: 1.45 },
    { cx: 8, cz: 0, rx: 14, rz: 15, y: 27.0, w: 0.35, ph: 4.2, flap: 3.7, scale: 1.40 },
    { cx: -22, cz: 8, rx: 16, rz: 14, y: 10.5, w: 0.36, ph: 0.8, flap: 3.9, scale: 1.35 },
    { cx: -10, cz: 26, rx: 26, rz: 20, y: 25.0, w: 0.22, ph: 5.2, flap: 3.5, scale: 1.25 },
    { cx: 15, cz: 18, rx: 30, rz: 24, y: 31.0, w: -0.18, ph: 3.3, flap: 3.6, scale: 1.2 },
    { cx: -24, cz: -22, rx: 28, rz: 22, y: 19.5, w: 0.26, ph: 0.9, flap: 3.8, scale: 1.2 },
    { cx: 12, cz: -14, rx: 22, rz: 18, y: 13.5, w: -0.30, ph: 2.0, flap: 3.9, scale: 1.3 },
  ];
  for (const def of gullDefs) {
    const g = createGull(gullMats);
    g.group.scale.setScalar(def.scale);
    world.add(g.group);
    gulls.push({ ...g, def });
  }

  // -------- bow spray (world space) --------
  const particleTex = makeParticleTexture();
  const MAX_SPRAY = 900;
  const sprayPos = new Float32Array(MAX_SPRAY * 3);
  const spraySize = new Float32Array(MAX_SPRAY);
  const sprayAlpha = new Float32Array(MAX_SPRAY);
  const sprayData = [];
  for (let i = 0; i < MAX_SPRAY; i++) sprayData.push({ life: 0, maxLife: 1, vx: 0, vy: 0, vz: 0, size: 0.4, alpha0: 0.8, x: 0, y: -100, z: 0 });
  const sprayGeo = new THREE.BufferGeometry();
  sprayGeo.setAttribute('position', new THREE.BufferAttribute(sprayPos, 3));
  sprayGeo.setAttribute('aSize', new THREE.BufferAttribute(spraySize, 1));
  sprayGeo.setAttribute('aAlpha', new THREE.BufferAttribute(sprayAlpha, 1));
  sprayGeo.boundingSphere = new THREE.Sphere(V3(0, 0, 0), 360);
  const sprayMat = new THREE.ShaderMaterial({
    vertexShader: POINT_VERT, fragmentShader: POINT_FRAG,
    uniforms: { uMap: { value: particleTex }, uScale: { value: 600 }, uColor: { value: new THREE.Color().setRGB(1.05, 0.92, 0.76) } },
    transparent: true, depthWrite: false, blending: THREE.NormalBlending,
  });
  const sprayPoints = new THREE.Points(sprayGeo, sprayMat);
  sprayPoints.frustumCulled = false;
  sprayPoints.renderOrder = 6;
  scene.add(sprayPoints);
  let sprayCursor = 0, sprayAcc = 0;

  function spawnSpray(shipPos, t, heading, spd) {
    const d = sprayData[sprayCursor];
    const r = rng();
    let lx, ly, lz, vx, vy, vz, size, life, alpha0, baseP = 0.56;
    const intensity = clamp(spd / 7.0, 0.35, 1.25);
    if (r < 0.64) {
      const side = rng() > 0.5 ? 1 : -1;
      lz = 9.2 + rng() * 3.4;
      const hw = 4.35 * Math.pow(Math.max(0.02, 1 - Math.pow(Math.abs(lz) / 13.6, 2.2)), 0.52);
      lx = side * (hw * 0.80 + 0.2 + rng() * 1.1);
      ly = 0.22 + rng() * 0.35;
      vx = side * (0.8 + rng() * 2.0);
      vy = 1.7 + rng() * 3.2;
      vz = spd * 0.32 + rng() * 2.1;
      size = 0.12 + rng() * rng() * 0.38;
      life = 0.8 + rng() * 1.3;
      alpha0 = 0.72;
    } else {
      const side = rng() > 0.5 ? 1 : -1;
      lz = 4.2 + rng() * 6.4;
      const hw = 4.4 * Math.pow(Math.max(0.02, 1 - Math.pow(Math.abs(lz) / 13.6, 2.2)), 0.52);
      lx = side * (hw * 0.94 + rng() * 0.4);
      ly = 0.14 + rng() * 0.25;
      vx = side * (0.5 + rng() * 1.3);
      vy = 0.9 + rng() * 2.0;
      vz = spd * 0.28 + rng() * 1.5;
      size = 0.08 + rng() * rng() * 0.26;
      life = 0.6 + rng() * 0.9;
      alpha0 = 0.62;
    }
    const [wx, wz] = rotateLocal2D(lx, lz, heading);
    const [vwx, vwz] = rotateLocal2D(vx, vz, heading);
    d.x = shipPos.x + wx; d.y = ly + waveHeight(d.x, d.z, t) * 0.35; d.z = shipPos.z + wz;
    d.vx = vwx; d.vy = vy * intensity; d.vz = vwz;
    d.size = size * (0.8 + 0.3 * intensity); d.life = life; d.maxLife = life; d.alpha0 = alpha0 * clamp(intensity + 0.25, 0.35, 1.05);
    baseP = 0.56;
    sprayCursor = (sprayCursor + 1) % MAX_SPRAY;
    return baseP;
  }

  // -------- embers & golden dust motes (ship local) --------
  function makeLocalPoints(count, opts) {
    const pos = new Float32Array(count * 3), size = new Float32Array(count), alpha = new Float32Array(count);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
    geo.boundingSphere = new THREE.Sphere(V3(0, 12, 0), 60);
    const mat = new THREE.ShaderMaterial({
      vertexShader: POINT_VERT, fragmentShader: POINT_FRAG,
      uniforms: { uMap: { value: opts.map }, uScale: { value: 600 }, uColor: { value: opts.color } },
      transparent: true, depthWrite: false, blending: opts.blending,
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    points.renderOrder = 7;
    const data = [];
    for (let i = 0; i < count; i++) data.push({ ...opts.spawn(i, rng) });
    return { points, geo, pos, size, alpha, mat, data };
  }
  const emberOrigins = [
    [-2.15, 8.0, -13.7], [2.15, 8.0, -13.7], [0, 8.8, -13.9],
    [-1.44, 3.86, 6.46], [1.44, 3.86, 6.46], [1.85, 4.62, -5.0], [-1.85, 4.62, -5.0],
  ];
  const embers = makeLocalPoints(80, {
    map: makeGlowTexture(), color: new THREE.Color().setRGB(2.4, 1.1, 0.42), blending: THREE.AdditiveBlending,
    spawn(i, r) {
      const o = emberOrigins[Math.floor(r() * emberOrigins.length)];
      return { ox: o[0] + (r() - 0.5) * 0.5, oy: o[1] + 0.2, oz: o[2] + (r() - 0.5) * 0.5, rise: 0.35 + r() * 0.7, life: r(), speed: 0.16 + r() * 0.22, phase: r() * 6.28, drift: 0.25 + r() * 0.5, size: 0.06 + r() * 0.11 };
    },
  });
  shipGroup.add(embers.points);
  const motes = makeLocalPoints(100, {
    map: particleTex, color: new THREE.Color().setRGB(1.05, 0.72, 0.40), blending: THREE.AdditiveBlending,
    spawn(i, r) {
      return { x: (r() - 0.5) * 34, y: 2 + r() * 24, z: (r() - 0.5) * 40, ph: r() * 6.28, sp: 0.05 + r() * 0.12, size: 0.055 + r() * 0.095, amp: 0.4 + r() * 1.4 };
    },
  });
  shipGroup.add(motes.points);

  function update(t, dt, shipPos, camera, pointScale, speed = shipSpeed, heading = 0) {
    // gulls escort the player's ship
    for (const g of gulls) {
      const d = g.def;
      const a = t * d.w + d.ph;
      const px = d.cx + Math.cos(a) * d.rx;
      const pz = d.cz + Math.sin(a) * d.rz;
      const py = d.y + Math.sin(t * 0.6 + d.ph) * 1.3 + Math.sin(a * 2.0) * 0.6;
      const vx = -Math.sin(a) * d.rx * d.w;
      const vz = Math.cos(a) * d.rz * d.w;
      g.group.position.set(shipPos.x + px, py + shipPos.y * 0.2, shipPos.z + pz);
      g.group.rotation.set(0, Math.atan2(vx, vz), 0);
      g.group.rotateZ(-Math.sign(d.w) * (0.32 + 0.08 * Math.sin(t * 0.5 + d.ph)));
      const glide = 0.52 + 0.48 * Math.sin(t * 0.31 + d.ph * 1.7);
      const flap = Math.sin(t * d.flap + d.ph) * (0.20 + 0.52 * glide);
      for (const w of g.wings) {
        w.inner.rotation.z = w.side * flap;
        w.outer.rotation.z = w.side * (Math.sin(t * d.flap + d.ph - 0.65) * (0.15 + 0.38 * glide));
      }
    }

    // spray
    sprayAcc += dt * 190 * clamp(speed / 6.0, 0.30, 1.35);
    let guard = 0;
    while (sprayAcc >= 1 && guard++ < 16) { spawnSpray(shipPos, t, heading, speed); sprayAcc -= 1; }
    for (let i = 0; i < MAX_SPRAY; i++) {
      const p = sprayData[i];
      if (p.life > 0) {
        p.life -= dt;
        p.vy -= 7.0 * dt;
        const drag = Math.exp(-0.45 * dt);
        p.vx *= drag; p.vz *= drag;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        const k = clamp(p.life / p.maxLife, 0, 1);
        const o = i * 3;
        sprayPos[o] = p.x; sprayPos[o + 1] = p.y; sprayPos[o + 2] = p.z;
        spraySize[i] = p.size * (1.25 - 0.45 * k);
        sprayAlpha[i] = Math.pow(k, 0.55) * p.alpha0;
      } else {
        sprayAlpha[i] = 0;
      }
    }
    sprayGeo.attributes.position.needsUpdate = true;
    sprayGeo.attributes.aSize.needsUpdate = true;
    sprayGeo.attributes.aAlpha.needsUpdate = true;
    sprayMat.uniforms.uScale.value = pointScale;
    motes.mat.uniforms.uScale.value = pointScale;
    embers.mat.uniforms.uScale.value = pointScale;

    for (let i = 0; i < embers.data.length; i++) {
      const e = embers.data[i];
      e.life += dt * e.speed;
      if (e.life > 1) e.life = 0;
      const l = e.life;
      const o = i * 3;
      const sway = Math.sin(t * 1.6 + e.phase + l * 5.0) * e.drift * l;
      embers.pos[o] = e.ox + sway * 0.7 - l * 0.35;
      embers.pos[o + 1] = e.oy + l * 2.4 * e.rise + Math.sin(l * 9.0 + e.phase) * 0.12;
      embers.pos[o + 2] = e.oz - l * 0.5 + sway;
      embers.size[i] = e.size;
      embers.alpha[i] = Math.sin(Math.PI * l) * (0.55 + 0.45 * Math.sin(t * 6.0 + e.phase));
    }
    embers.geo.attributes.position.needsUpdate = true;
    embers.geo.attributes.aSize.needsUpdate = true;
    embers.geo.attributes.aAlpha.needsUpdate = true;
    for (let i = 0; i < motes.data.length; i++) {
      const m = motes.data[i];
      const o = i * 3;
      motes.pos[o] = m.x + Math.sin(t * m.sp + m.ph) * m.amp;
      motes.pos[o + 1] = m.y + Math.sin(t * m.sp * 0.7 + m.ph * 1.7) * 0.6;
      motes.pos[o + 2] = m.z + Math.cos(t * m.sp * 0.8 + m.ph) * m.amp;
      motes.size[i] = m.size;
      motes.alpha[i] = 0.25 + 0.40 * Math.pow(0.5 + 0.5 * Math.sin(t * 1.3 + m.ph * 3.1), 2.0);
    }
    motes.geo.attributes.position.needsUpdate = true;
    motes.geo.attributes.aSize.needsUpdate = true;
    motes.geo.attributes.aAlpha.needsUpdate = true;
  }

  return { world, gulls, sprayPoints, colliders, mapIslands, hiddenInReflection: [sprayPoints, embers.points, motes.points], update };
}
