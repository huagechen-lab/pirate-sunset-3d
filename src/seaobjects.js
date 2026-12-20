import * as THREE from 'three';
import { GeoBucket, composeM, latheGeo, addTube, addSparMatrix, makeGlowTexture, makeParticleTexture, canvasTexture, mulberry32, clamp, lerp } from './utils.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

function canvasTex(w, h, draw, opts = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'); draw(x, w, h);
  const t = canvasTexture(c, { repeat: opts.repeat !== false, ...opts });
  if (opts.clamp) t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

// ---------------- whirlpool swirl texture ----------------
export function makeWhirlTexture() {
  return canvasTex(512, 512, (x, W, H) => {
    x.clearRect(0, 0, W, H);
    const cx = W / 2, cy = H / 2;
    // dark funnel core
    const core = x.createRadialGradient(cx, cy, 2, cx, cy, W * 0.5);
    core.addColorStop(0, 'rgba(2,8,18,0.95)'); core.addColorStop(0.22, 'rgba(4,16,30,0.82)'); core.addColorStop(0.5, 'rgba(6,24,42,0.35)'); core.addColorStop(1, 'rgba(6,24,42,0)');
    x.fillStyle = core; x.beginPath(); x.arc(cx, cy, W / 2, 0, 6.29); x.fill();
    // spiral foam arms
    const rng = mulberry32(191);
    for (let arm = 0; arm < 9; arm++) {
      const base = (arm / 9) * Math.PI * 2;
      x.beginPath();
      for (let i = 0; i <= 46; i++) {
        const t = i / 46, r = lerp(18, W * 0.47, Math.pow(t, 0.85)), a = base + t * 4.4;
        const px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r;
        if (i === 0) x.moveTo(px, py); else x.lineTo(px, py);
      }
      x.strokeStyle = `rgba(205,240,248,${0.12 + rng() * 0.16})`; x.lineWidth = 2 + rng() * 8; x.lineCap = 'round';
      x.shadowColor = 'rgba(190,235,245,0.5)'; x.shadowBlur = 8; x.stroke();
    }
    for (let k = 0; k < 240; k++) {
      const a = rng() * 6.28, r = 16 + Math.pow(rng(), 0.8) * W * 0.45;
      x.fillStyle = `rgba(225,248,255,${0.12 + rng() * 0.4})`;
      x.beginPath(); x.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 0.6 + rng() * 2.2, 0, 6.29); x.fill();
    }
  }, { clamp: true });
}

export function createWhirlpool(scene, x, z, opts = {}) {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  const size = opts.size || 52;
  const tex = makeWhirlTexture();
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.92, color: new THREE.Color().setRGB(0.72, 0.92, 1.02), side: THREE.DoubleSide });
  const disc = new THREE.Mesh(new THREE.PlaneGeometry(size, size, 1, 1).rotateX(-Math.PI / 2), mat);
  disc.position.y = 0.18; disc.renderOrder = 3;
  group.add(disc);
  // bright inner ring
  const ringMat = new THREE.MeshBasicMaterial({ map: makeGlowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: new THREE.Color().setRGB(0.4, 0.75, 0.95), opacity: 0.5 });
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(size * 0.55, size * 0.55).rotateX(-Math.PI / 2), ringMat);
  glow.position.y = 0.24; group.add(glow);
  // orbiting foam particles
  const N = 80, rng = mulberry32(opts.seed || 77);
  const pos = new Float32Array(N * 3), data = [];
  for (let i = 0; i < N; i++) data.push({ a: rng() * 6.28, r: 3 + rng() * (size * 0.42), sp: 0.9 + rng() * 1.2, y: 0.3 + rng() * 0.4, size: 0.5 + rng() * 1.0, ph: rng() * 6.28 });
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pmat = new THREE.PointsMaterial({ map: makeParticleTexture(), size: 1.2, sizeAttenuation: true, transparent: true, opacity: 0.72, depthWrite: false, blending: THREE.AdditiveBlending, color: new THREE.Color().setRGB(0.7, 0.88, 1.0) });
  const points = new THREE.Points(geo, pmat); points.frustumCulled = false; points.renderOrder = 4; group.add(points);
  scene.add(group);
  const R = opts.radius || 32;
  return {
    group, disc, glow, points, x, z, radius: R, core: 6.5, alive: true, seed: opts.seed || 77,
    update(t, wy) {
      data.forEach((p, i) => {
        const swirl = p.a + t * p.sp * (0.7 + 6 / (p.r + 6));
        const rr = p.r * (0.82 + 0.18 * Math.sin(t * 0.5 + p.ph));
        pos[i * 3] = Math.cos(swirl) * rr; pos[i * 3 + 1] = p.y + Math.sin(t * 2.2 + p.ph) * 0.22; pos[i * 3 + 2] = Math.sin(swirl) * rr;
      });
      geo.attributes.position.needsUpdate = true;
      disc.rotation.y = t * 0.55;
      glow.rotation.y = -t * 0.32;
      group.position.y = wy * 0.45 - 0.1;
      pmat.opacity = 0.6 + 0.15 * Math.sin(t * 2.1);
      mat.opacity = 0.84 + 0.08 * Math.sin(t * 1.3);
    },
    dispose() { scene.remove(group); disc.geometry.dispose(); mat.dispose(); ringMat.dispose(); geo.dispose(); pmat.dispose(); tex.dispose(); },
  };
}

// ---------------- floating loot props ----------------
export function createPickupFactory(scene) {
  const glowTex = makeGlowTexture();
  const partTex = makeParticleTexture();
  const M = {
    wood: new THREE.MeshStandardMaterial({ color: 0x7c4a26, roughness: 0.6, metalness: 0.05, emissive: 0x2a1404, emissiveIntensity: 0.4 }),
    woodDark: new THREE.MeshStandardMaterial({ color: 0x3a2418, roughness: 0.7, metalness: 0.05 }),
    iron: new THREE.MeshStandardMaterial({ color: 0x1c1a20, roughness: 0.4, metalness: 0.85 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xf0b446, roughness: 0.3, metalness: 0.9, emissive: 0x5a3008, emissiveIntensity: 0.55 }),
    tealGlow: new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(0.6, 2.0, 1.8) }),
    redGlow: new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(3.2, 0.42, 0.25) }),
    cloth: new THREE.MeshStandardMaterial({ color: 0xf2e2c2, roughness: 0.9, side: THREE.DoubleSide, emissive: 0x3a2a12, emissiveIntensity: 0.3 }),
  };
  const barrelGeo = latheGeo([[0, 0], [0.28, 0], [0.34, 0.12], [0.4, 0.34], [0.42, 0.55], [0.4, 0.76], [0.34, 0.98], [0.28, 1.1], [0, 1.1]], 14);
  const hoopGeo = new THREE.TorusGeometry(0.39, 0.032, 5, 16);
  const mineGeo = new THREE.SphereGeometry(0.95, 14, 10);
  const spikeGeo = new THREE.ConeGeometry(0.16, 0.7, 6);
  const raftGeo = new THREE.BoxGeometry(2.3, 0.16, 1.2);
  const glowMatTeal = new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color().setRGB(0.35, 1.25, 1.1), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.55 });
  const glowMatGreen = new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color().setRGB(0.45, 1.35, 0.7), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.52 });
  const glowMatRed = new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color().setRGB(1.6, 0.3, 0.16), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.65 });

  function barrel() {
    const g = new THREE.Group();
    const b = new THREE.Mesh(barrelGeo, M.wood); b.position.y = -0.3; b.castShadow = false; g.add(b);
    for (const hy of [0.06, 0.36, 0.78]) { const h = new THREE.Mesh(hoopGeo, M.iron); h.rotation.x = Math.PI / 2; h.position.y = hy; g.add(h); }
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.05, 6, 18), M.gold); band.rotation.x = Math.PI / 2; band.position.y = 0.25; g.add(band);
    const sp = new THREE.Sprite(glowMatGreen); sp.position.y = 0.9; sp.scale.setScalar(4.2); g.add(sp);
    // floating white-green cross / leaf ring icon geometry: simple upward glow ring
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.045, 5, 20), M.tealGlow); ring.rotation.x = Math.PI / 2; ring.position.y = 1.55; g.add(ring);
    scene.add(g); return g;
  }
  function mine() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(mineGeo, M.iron); body.position.y = 0.35; g.add(body);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2, e = i % 2 ? 0.5 : -0.25;
      const sp = new THREE.Mesh(spikeGeo, M.iron);
      sp.position.set(Math.cos(a) * 1.15, 0.35 + e * 0.7, Math.sin(a) * 1.15);
      sp.quaternion.setFromUnitVectors(V3(0, 1, 0), V3(Math.cos(a), e, Math.sin(a)).normalize());
      g.add(sp);
    }
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.36, 0.36, 10), M.redGlow); cap.position.y = 1.42; g.add(cap);
    const sp = new THREE.Sprite(glowMatRed); sp.position.y = 1.6; sp.scale.setScalar(3.2); g.add(sp);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.04, 5, 26), M.iron); ring.rotation.x = Math.PI / 2; ring.position.y = 0.35; g.add(ring);
    scene.add(g); return g;
  }
  function castaway() {
    const g = new THREE.Group();
    const raft = new THREE.Group(); raft.position.y = 0.1; g.add(raft);
    for (let i = -2; i <= 2; i++) {
      const pl = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.14, 2.1), i % 2 ? M.wood : M.woodDark); pl.position.set(i * 0.42, 0, 0); raft.add(pl);
    }
    for (const z of [-0.7, 0.7]) { const bar = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.1, 0.16), M.woodDark); bar.position.set(0, 0.12, z); raft.add(bar); }
    // little survivor waving a scrap of cloth
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.55, 4, 8), M.cloth); torso.position.set(0, 0.58, 0.1); raft.add(torso);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.23, 10, 8), M.wood); head.position.set(0, 1.16, 0.1); raft.add(head);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.06, 0.75, 6), M.cloth); arm.geometry.translate(0, 0.37, 0); arm.position.set(0.24, 0.8, 0.1); arm.rotation.z = -2.3; raft.add(arm);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.55, 4, 2), M.cloth); flag.position.set(0.55, 1.42, 0.1); raft.add(flag);
    const sp = new THREE.Sprite(glowMatTeal); sp.position.y = 1.6; sp.scale.setScalar(5.6); g.add(sp);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.055, 5, 26), M.tealGlow); ring.rotation.x = Math.PI / 2; ring.position.y = 0.22; g.add(ring);
    scene.add(g);
    return { group: g, raft, flag, sprite: sp };
  }
  return { barrel, mine, castaway };
}

// ---------------- Skull Fortress boss ----------------
function rockGeo(radius, height, seed, sides = 9, rings = 8) {
  const verts = [], uvs = [], idx = [];
  const p1 = seed * 1.7, p2 = seed * 2.9;
  for (let j = 0; j <= rings; j++) {
    const t = j / rings, y = -0.08 * height + t * 1.08 * height, tp = Math.pow(1 - t, 0.62) * (1 + 0.12 * Math.sin(t * 11 + p1));
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2 + t * 0.4 * Math.sin(p1);
      const ridge = 1 + 0.24 * Math.sin(a * 3 + p1 + t * 2) + 0.14 * Math.sin(a * 5 + p2 - t * 3) + 0.07 * Math.sin(a * 8 + p1);
      const r = Math.max(0.02, radius * tp * ridge);
      verts.push(Math.cos(a) * r, y, Math.sin(a) * r); uvs.push(i / sides, t);
    }
  }
  for (let j = 0; j < rings; j++) for (let i = 0; i < sides; i++) { const a = j * sides + i, b = j * sides + ((i + 1) % sides), c = a + sides, d = b + sides; idx.push(a, c, b, b, c, d); }
  const ti = verts.length / 3; verts.push(0, height, 0); uvs.push(0.5, 1);
  for (let i = 0; i < sides; i++) idx.push(rings * sides + i, ti, rings * sides + ((i + 1) % sides));
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

export function createSkullFort(scene) {
  const glowTex = makeGlowTexture();
  const group = new THREE.Group();
  const B = { rock: new GeoBucket(), wood: new GeoBucket(), iron: new GeoBucket(), red: new GeoBucket(), bone: new GeoBucket(), glow: new GeoBucket() };
  const rng = mulberry32(666);
  // jagged basalt crown around the fortress
  const rocks = [[0, -10, 17, 13, 2], [-11, -5, 13, 17, 4], [11, -4, 12, 15, 6], [-9, 7, 11, 9, 8], [10, 8, 12, 10, 3], [0, 11, 10, 7, 9], [-15, 3, 9, 12, 5], [15, 2, 8, 11, 7]];
  for (const [x, z, r, h, seed] of rocks) B.rock.add(rockGeo(r, h, seed), composeM(x, 0, z));
  // stone/wood gun platform
  B.wood.add(latheGeo([[0, 0], [13.5, 0], [13.5, 1.6], [11.5, 3.2], [7.2, 3.9], [0, 3.9]], 16), composeM(0, 0, 0));
  B.red.add(new THREE.TorusGeometry(13.2, 0.24, 6, 34).rotateX(Math.PI / 2), composeM(0, 1.75, 0));
  B.iron.add(new THREE.TorusGeometry(11.2, 0.22, 6, 32).rotateX(Math.PI / 2), composeM(0, 3.15, 0));
  // central keep drum
  B.wood.add(latheGeo([[0, 3.4], [5.6, 3.4], [5.9, 4.2], [5.3, 8.5], [6.3, 9.6], [6.7, 10.4], [0, 10.4]], 18), composeM(0, 0, 0));
  B.red.add(new THREE.TorusGeometry(5.65, 0.26, 6, 28).rotateX(Math.PI / 2), composeM(0, 6.2, 0));
  B.red.add(new THREE.TorusGeometry(6.25, 0.3, 6, 28).rotateX(Math.PI / 2), composeM(0, 9.5, 0));
  B.iron.add(new THREE.TorusGeometry(6.75, 0.22, 6, 30).rotateX(Math.PI / 2), composeM(0, 10.4, 0));
  // palisade spikes around platform rim
  for (let k = 0; k < 26; k++) {
    const a = (k / 26) * Math.PI * 2, rr = 13.6, h = 2.4 + (k % 3) * 0.8;
    B.iron.add(new THREE.ConeGeometry(0.34, h, 6), composeM(Math.cos(a) * rr, 2.2 + h * 0.3, Math.sin(a) * rr, 0, -a, 0));
  }
  // glowing arrow slits around keep
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + 0.2, rr = 5.75;
    B.glow.addM(new THREE.BoxGeometry(0.28, 1.5, 0.14), Math.cos(a) * rr, 7.3, Math.sin(a) * rr, 0, -a + Math.PI / 2, 0);
    if (k % 2 === 0) B.glow.addM(new THREE.BoxGeometry(0.24, 1.0, 0.14), Math.cos(a) * rr, 4.9, Math.sin(a) * rr, 0, -a + Math.PI / 2, 0);
  }
  // giant horned iron skull & jaw on the keep (faces local +Z)
  B.iron.add(new THREE.SphereGeometry(3.1, 20, 14), composeM(0, 16.4, 1.6, 0.12, 0, 0, 1.0, 1.06, 0.92));
  B.iron.add(new THREE.BoxGeometry(3.6, 2.0, 2.6), composeM(0, 13.3, 2.0));
  // skull horns
  for (const sd of [-1, 1]) {
    const pts = [V3(sd * 2.2, 17.0, 1.8), V3(sd * 4.6, 19.4, 2.4), V3(sd * 6.8, 22.0, 3.4), V3(sd * 7.0, 24.5, 4.4)];
    B.iron.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.62, 8, false), composeM(0, 0, 0));
    B.iron.add(new THREE.SphereGeometry(0.7, 10, 8), composeM(sd * 2.2, 17.0, 1.8));
    B.glow.add(new THREE.SphereGeometry(0.62, 12, 10), composeM(sd * 1.35, 16.9, 4.3, 0, 0, 0, 1, 0.72, 0.5));
  }
  // crown of jagged black spires behind the skull
  for (let k = -2; k <= 2; k++) B.iron.add(new THREE.ConeGeometry(0.62, 4.8, 6), composeM(k * 1.75, 20.4 - Math.abs(k) * 0.5, -0.8, -0.1, 0, k * 0.15));
  // teeth (bone) in jaw
  for (let k = -3; k <= 3; k++) { B.bone.add(new THREE.ConeGeometry(0.32, 1.25, 5), composeM(k * 0.52, 12.7, 3.35, Math.PI, 0, 0)); B.bone.add(new THREE.ConeGeometry(0.29, 1.05, 5), composeM(k * 0.52, 14.25, 3.35, 0, 0, 0)); }
  // two flanking turrets
  for (const sd of [-1, 1]) {
    const tx = sd * 8.4, tz = 4.8;
    B.wood.add(latheGeo([[0, 3.6], [2.6, 3.6], [2.8, 4.4], [2.3, 8.4], [2.9, 9.2], [0, 9.2]], 12), composeM(tx, 0, tz));
    B.red.add(new THREE.TorusGeometry(2.55, 0.18, 6, 20).rotateX(Math.PI / 2), composeM(tx, 8.6, tz));
    B.iron.add(latheGeo([[0.0, 4.6], [0.95, 4.6], [0.9, 5.5], [0.72, 7.0], [0.9, 7.3], [0.9, 7.8], [0.55, 7.85], [0, 7.4]], 10), composeM(tx + sd * 0.3, 5.2, tz + 1.7, 1.25, sd * -0.35, 0, 1.25, 1.25, 1.25));
    B.glow.add(new THREE.SphereGeometry(0.55, 10, 8), composeM(tx, 8.1, tz + 2.6, 0, 0, 0, 1, 0.7, 0.5));
  }
  // four heavy cannons around the gun deck
  const CAN = latheGeo([[0.0, -1.1], [0.095, -1.13], [0.16, -1.05], [0.26, -0.92], [0.265, -0.7], [0.22, 0.2], [0.205, 0.9], [0.255, 1.0], [0.255, 1.16], [0.17, 1.17], [0.0, 1.08]], 10).rotateZ(-Math.PI / 2);
  const tAngle = [[0.38, 12.8, 4.5, 1.25], [-0.38, 12.8, 4.5, 1.25], [1.25, 12.4, 3.9, 2.2], [-1.25, 12.4, 3.9, 2.2]];
  for (const [yaw, rr, yy, sc] of tAngle) {
    const x = Math.sin(yaw) * rr, z = Math.cos(yaw) * rr;
    B.iron.add(CAN, composeM(x, yy, z, 0, yaw, 0.06, sc, sc, sc));
    B.iron.add(new THREE.CylinderGeometry(0.36, 0.42, 0.6, 8), composeM(x * 0.94, 3.55, z * 0.94));
  }
  // banner mast at rear
  B.wood.add(new THREE.CylinderGeometry(0.22, 0.3, 15, 8), composeM(0, 13.5, -5.5));
  B.wood.addM(new THREE.BoxGeometry(5.2, 0.22, 0.22), 0, 19.4, -5.5);
  B.glow.add(new THREE.SphereGeometry(0.35, 10, 8), composeM(0, 21.2, -5.5));

  const matRock = new THREE.MeshStandardMaterial({ color: 0x141329, roughness: 0.97, flatShading: true, envMapIntensity: 0.18 });
  const matWood = new THREE.MeshStandardMaterial({ color: 0x3a3348, roughness: 0.7, metalness: 0.12, envMapIntensity: 0.5 });
  const matIron = new THREE.MeshStandardMaterial({ color: 0x1d1b24, roughness: 0.42, metalness: 0.82, envMapIntensity: 0.85 });
  const matRed = new THREE.MeshPhysicalMaterial({ color: 0x7d1626, roughness: 0.45, metalness: 0.08, clearcoat: 0.35, envMapIntensity: 0.8 });
  const matBone = new THREE.MeshStandardMaterial({ color: 0xd8c8b4, roughness: 0.72, metalness: 0.04 });
  const matGlow = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(3.4, 0.62, 0.26) });
  const mats = { rock: matRock, wood: matWood, iron: matIron, red: matRed, bone: matBone, glow: matGlow };
  for (const k of Object.keys(B)) {
    if (!B[k].geoms.length) continue;
    const m = new THREE.Mesh(B[k].build(), mats[k]);
    m.castShadow = ['wood', 'iron', 'red', 'bone'].includes(k); m.receiveShadow = k !== 'glow';
    group.add(m);
  }
  // tattered crimson sky banner
  const bannerGeo = new THREE.PlaneGeometry(5.0, 3.1, 14, 6);
  const bpos = bannerGeo.attributes.position;
  for (let i = 0; i < bpos.count; i++) {
    const v = bpos.getY(i) / 3.1 + 0.5;
    bpos.setZ(i, Math.sin(bpos.getX(i) * 1.6) * 0.4 + Math.sin(bpos.getX(i) * 3.7) * 0.15);
    if (v < 0.1) bpos.setY(i, bpos.getY(i) + Math.sin(bpos.getX(i) * 4.4) * 0.35);
  }
  const bannerMat = new THREE.MeshStandardMaterial({ color: 0x8e1524, emissive: 0x5a0c16, emissiveIntensity: 0.5, roughness: 0.9, side: THREE.DoubleSide });
  const banner = new THREE.Mesh(bannerGeo, bannerMat); banner.position.set(2.55, 17.8, -5.5); banner.rotation.y = Math.PI / 2 * 0.12; group.add(banner);
  // glowing halos
  const haloMat = new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color().setRGB(1.05, 0.24, 0.10), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.48 });
  const halos = [];
  for (const [hx, hy, hz, hs] of [[-1.35, 16.9, 4.6, 2.4], [1.35, 16.9, 4.6, 2.4], [0, 21.3, -5.5, 3.0], [-8.4, 8.2, 7.5, 2.0], [8.4, 8.2, 7.5, 2.0], [0, 10.0, 6.4, 4.0]]) {
    const sp = new THREE.Sprite(haloMat); sp.position.set(hx, hy, hz); sp.scale.setScalar(hs); sp.renderOrder = 4; group.add(sp); halos.push({ sp, base: hs, ph: rng() * 6.28 });
  }
  group.visible = false;
  scene.add(group);
  const muzzlePoints = [V3(-8.2, 5.2, 8.6), V3(8.2, 5.2, 8.6), V3(-11.4, 4.8, 4.0), V3(11.4, 4.8, 4.0), V3(0, 6.7, 13.2)];
  return {
    group, x: 0, z: 0, radius: 14.5,
    update(t) {
      banner.rotation.y = 0.18 + Math.sin(t * 5.6) * 0.16;
      for (const h of halos) { const s = 1 + 0.09 * Math.sin(t * 6.2 + h.ph); h.sp.scale.setScalar(h.base * s); }
      for (let i = 0; i < bpos.count; i++) {
        const x = bpos.getX(i), y = bpos.getY(i);
        bpos.setZ(i, Math.sin(x * 1.6 - t * 4.2) * 0.42 + Math.sin(x * 3.7 - t * 7.4) * 0.16);
      }
      bpos.needsUpdate = true; bannerGeo.computeVertexNormals();
    },
    muzzlePoints,
  };
}
