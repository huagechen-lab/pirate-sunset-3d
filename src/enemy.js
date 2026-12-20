import * as THREE from 'three';
import {
  GeoBucket, composeM, basisM, addTube, tubeGeo, addRope, sagPoints, latheGeo, addLathe,
  addSparMatrix, mulberry32, clamp, lerp, smoothstep, makeGlowTexture, makeRopeTextures, canvasTexture,
} from './utils.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const YUP = V3(0, 1, 0);

// ============================================================
//  "Cursed Raider" enemy ship — built once, instanced three times
// ============================================================
const HZ = [-11.2, -9.6, -7.6, -5.4, -3.0, 0.0, 3.0, 5.4, 7.6, 9.4, 10.8, 11.45];
const HW = [2.00, 2.55, 3.05, 3.36, 3.56, 3.66, 3.60, 3.42, 3.00, 2.30, 1.50, 0.40];
const HS = [5.62, 5.42, 5.08, 4.72, 4.34, 3.95, 3.76, 3.78, 4.02, 4.32, 4.78, 5.58];
const HK = [-0.30, -0.72, -1.02, -1.20, -1.32, -1.36, -1.32, -1.20, -1.00, -0.72, -0.32, 0.30];

function sampleH(z, vals) {
  const n = HZ.length;
  if (z <= HZ[0]) return vals[0];
  if (z >= HZ[n - 1]) return vals[n - 1];
  let i = 0; while (i < n - 2 && z > HZ[i + 1]) i++;
  const z0 = HZ[i], z1 = HZ[i + 1], dz = z1 - z0, t = (z - z0) / dz;
  const p1 = vals[i], p2 = vals[i + 1], p0 = vals[Math.max(0, i - 1)], p3 = vals[Math.min(n - 1, i + 2)];
  const m1 = i > 0 ? (p2 - p0) / (z1 - HZ[i - 1]) * dz : p2 - p1;
  const m2 = i < n - 2 ? (p3 - p1) / (HZ[i + 2] - z0) * dz : p2 - p1;
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * p1 + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * p2 + (t3 - t2) * m2;
}
const eW = z => sampleH(z, HW), eS = z => sampleH(z, HS), eK = z => sampleH(z, HK);
const eShape = v => Math.pow(Math.sin(clamp(v) * Math.PI / 2), 0.60) * (1 - 0.10 * Math.pow(clamp(v), 3));
const eHX = (z, v) => eW(z) * eShape(v);
const eHY = (z, v) => eK(z) + (eS(z) - eK(z)) * clamp(v);
const eHalfAtY = (z, y) => eHX(z, clamp((y - eK(z)) / (eS(z) - eK(z)), 0, 1));
const ePoint = (z, v, side = 1, offset = 0) => V3(side * (eHX(z, v) + offset), eHY(z, v), z);

const EMS = {
  fore: { baseZ: 4.9, baseY: 3.10, rake: 0.038, lowerTop: 10.2, topmastTop: 15.2, tgTop: 18.2, flagTop: 20.0, platformY: 9.85, platformR: 1.15, brace: 0.10 },
  main: { baseZ: -0.8, baseY: 3.10, rake: 0.045, lowerTop: 12.0, topmastTop: 18.0, tgTop: 21.8, flagTop: 24.2, platformY: 11.6, platformR: 1.42, brace: 0.14 },
};
const EMR = {
  fore: { rLow: 0.38, rTopLow: 0.25, rT0: 0.165, rT1: 0.105, rG0: 0.095, rG1: 0.050 },
  main: { rLow: 0.46, rTopLow: 0.30, rT0: 0.200, rT1: 0.125, rG0: 0.115, rG1: 0.058 },
};
function eMastPoint(m, y) { return V3(0, y, m.baseZ - (y - m.baseY) * m.rake); }

// ---------------- enemy procedural textures ----------------
function makeEnemyClothTextures(ally = false) {
  const W = 512, H = 1024;
  const rng = mulberry32(ally ? 6262 : 5151);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, W, H);
  if (ally) { g.addColorStop(0, '#e3dcc8'); g.addColorStop(0.5, '#c9c3ae'); g.addColorStop(1, '#a9a898'); }
  else { g.addColorStop(0, '#483862'); g.addColorStop(0.5, '#372b52'); g.addColorStop(1, '#241d3c'); }
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  for (let i = 0; i < 42; i++) {
    const cx = rng() * W, cy = rng() * H, r = 40 + rng() * 150;
    const gr = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    const dark = rng() > 0.42;
    gr.addColorStop(0, ally ? (dark ? 'rgba(60,72,80,0.14)' : 'rgba(255,250,235,0.2)') : (dark ? 'rgba(8,6,16,0.22)' : 'rgba(110,68,130,0.13)'));
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = gr; x.fillRect(cx - r, cy - r, r * 2, r * 2);
  }
  const panels = 4, pw = W / panels;
  for (let p = 0; p <= panels; p++) {
    const px = Math.round(p * pw);
    x.fillStyle = ally ? 'rgba(70,62,48,0.4)' : 'rgba(10,8,18,0.55)'; x.fillRect(px - 2, 0, 4, H);
    x.fillStyle = ally ? 'rgba(255,250,235,0.30)' : 'rgba(190,120,150,0.18)'; x.fillRect(px + 2, 0, 2, H);
    x.strokeStyle = ally ? 'rgba(24,120,128,0.42)' : 'rgba(200,90,110,0.34)'; x.lineWidth = 1.6; x.setLineDash([6, 6]);
    for (const off of [-8, 8]) { x.beginPath(); x.moveTo(px + off, 0); x.lineTo(px + off, H); x.stroke(); }
    x.setLineDash([]);
  }
  for (const yy of [190, 390]) {
    x.fillStyle = ally ? 'rgba(80,112,116,0.28)' : 'rgba(12,9,20,0.5)'; x.fillRect(0, yy - 10, W, 20);
    x.strokeStyle = ally ? 'rgba(22,118,128,0.5)' : 'rgba(190,80,100,0.35)'; x.lineWidth = 2;
    x.beginPath(); x.moveTo(0, yy - 10); x.lineTo(W, yy - 10); x.moveTo(0, yy + 10); x.lineTo(W, yy + 10); x.stroke();
    for (let px = 24; px < W; px += 54) {
      x.fillStyle = ally ? 'rgba(40,132,140,0.55)' : 'rgba(220,150,150,0.42)'; x.beginPath(); x.ellipse(px, yy, 3, 6, 0, 0, Math.PI * 2); x.fill();
    }
  }
  // battle-worn tears
  x.globalCompositeOperation = 'destination-out';
  const holes = ally ? [[120, 740, 34, 52, 0.3], [350, 700, 30, 48, 0.7], [250, 860, 24, 38, 0.1], [440, 840, 26, 40, 0.4]] : [[70, 760, 46, 70, 0.3], [300, 690, 38, 60, 0.7], [430, 830, 34, 55, 0.2], [160, 880, 42, 50, 0.5], [395, 880, 30, 46, 0.1], [36, 560, 28, 44, 0], [480, 640, 24, 40, 0.4], [120, 690, 20, 28, 0.8]];
  for (const [hx, hy, rx, ry, rot] of holes) {
    x.save(); x.translate(hx, hy); x.rotate(rot);
    x.beginPath(); x.moveTo(-rx, 0); x.quadraticCurveTo(-rx * 0.2, -ry, rx, -ry * 0.4); x.quadraticCurveTo(rx * 0.5, ry, -rx * 0.8, ry * 0.6); x.closePath(); x.fill();
    x.restore();
  }
  x.beginPath(); x.moveTo(0, H);
  for (let px = 0; px <= W; px += 8) {
    const cut = 30 + Math.sin(px * 0.13) * 26 + Math.sin(px * 0.41 + 1.2) * 16 + (rng() - 0.5) * 10;
    x.lineTo(px, H - Math.max(4, cut));
  }
  x.lineTo(W, H); x.closePath(); x.fill();
  x.globalCompositeOperation = 'source-over';
  x.strokeStyle = ally ? 'rgba(235,225,200,0.32)' : 'rgba(200,165,180,0.22)'; x.lineWidth = 2.5;
  x.strokeRect(6, 6, W - 12, H - 12);
  const map = canvasTexture(c, { repeat: false });
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;

  const ec = document.createElement('canvas'); ec.width = W; ec.height = H;
  const ex = ec.getContext('2d');
  ex.fillStyle = '#000'; ex.fillRect(0, 0, W, H);
  const seamCol = ally ? 'rgba(80,235,225,0.85)' : 'rgba(255,64,86,0.95)';
  const glowCol = ally ? 'rgba(80,235,225,0.25)' : 'rgba(120,10,26,0.95)';
  for (let p = 0; p <= panels; p++) {
    const px = Math.round(p * pw);
    const lg = ex.createLinearGradient(px - 8, 0, px + 8, 0);
    lg.addColorStop(0, ally ? 'rgba(20,100,110,0)' : 'rgba(120,10,26,0.0)'); lg.addColorStop(0.5, seamCol); lg.addColorStop(1, ally ? 'rgba(20,100,110,0)' : 'rgba(120,10,26,0.0)');
    ex.fillStyle = lg; ex.fillRect(px - 8, 0, 16, H);
  }
  for (const yy of [190, 390]) { ex.fillStyle = seamCol; ex.fillRect(0, yy - 2, W, 4); }
  ex.strokeStyle = ally ? 'rgba(70,210,205,0.7)' : 'rgba(255,70,90,0.8)'; ex.lineWidth = 2.5; ex.lineCap = 'round';
  for (let i = 0; i < (ally ? 5 : 9); i++) {
    let px = 40 + rng() * (W - 80), py = 430 + rng() * 500;
    ex.beginPath(); ex.moveTo(px, py);
    for (let k = 0; k < 5; k++) { px += (rng() - 0.5) * 70; py += 16 + rng() * 28; ex.lineTo(px, py); }
    ex.stroke();
  }
  const emissive = canvasTexture(ec, { repeat: false });
  emissive.wrapS = emissive.wrapT = THREE.ClampToEdgeWrapping;
  return { map, emissive };
}

function makeEnemyHullTextures() {
  const S = 512;
  const rng = mulberry32(8181);
  const c = document.createElement('canvas'); c.width = S; c.height = S;
  const x = c.getContext('2d');
  const b = document.createElement('canvas'); b.width = S; b.height = S;
  const bx = b.getContext('2d');
  const rows = 8, rh = S / rows;
  const pal = ['#3a2f46', '#443650', '#30273d', '#4b3a55', '#392d44', '#2c2438'];
  x.fillStyle = '#2b2237'; x.fillRect(0, 0, S, S);
  bx.fillStyle = '#808080'; bx.fillRect(0, 0, S, S);
  for (let r = 0; r < rows; r++) {
    const y0 = r * rh;
    x.fillStyle = pal[Math.floor(rng() * pal.length)]; x.fillRect(0, y0, S, rh);
    for (let i = 0; i < 46; i++) {
      const gx = rng() * S, gy = y0 + 6 + rng() * (rh - 12), len = 40 + rng() * 150;
      x.strokeStyle = rng() > 0.45 ? 'rgba(9,6,14,0.35)' : 'rgba(150,120,170,0.14)';
      x.lineWidth = 1 + rng() * 2; x.beginPath(); x.moveTo(gx, gy); x.lineTo(gx + len, gy + (rng() - 0.5) * 5); x.stroke();
      bx.strokeStyle = rng() > 0.5 ? '#3c3c3c' : '#c0c0c0'; bx.lineWidth = 1.5; bx.beginPath(); bx.moveTo(gx, gy); bx.lineTo(gx + len, gy); bx.stroke();
    }
    x.fillStyle = '#0e0a16'; x.fillRect(0, y0 + rh - 3, S, 4);
    x.fillStyle = 'rgba(180,140,200,0.10)'; x.fillRect(0, y0 + 1, S, 2);
    bx.fillStyle = '#181818'; bx.fillRect(0, y0 + rh - 3, S, 4);
    for (let k = 0; k < 8; k++) {
      const nx = 18 + k * (S / 8) + (rng() - 0.5) * 20;
      x.fillStyle = '#0b0812'; x.beginPath(); x.arc(nx, y0 + 11, 2.5, 0, 6.28); x.fill();
      x.beginPath(); x.arc(nx, y0 + rh - 14, 2.5, 0, 6.28); x.fill();
    }
  }
  return { map: canvasTexture(c), bump: canvasTexture(b, { srgb: false }) };
}

function makeEnemyFlagTexture(ally = false) {
  const W = 512, H = 320;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  const rng = mulberry32(ally ? 7474 : 7373);
  x.clearRect(0, 0, W, H);
  x.save();
  x.beginPath();
  x.moveTo(0, 5); x.lineTo(450, 5);
  const tat = [[486, 34], [448, 58], [500, 92], [456, 124], [492, 160], [444, 190], [484, 232], [452, 264], [478, 300], [430, 315]];
  for (const [px, py] of tat) x.lineTo(px + (rng() - 0.5) * 12, py);
  x.lineTo(0, 315); x.closePath(); x.clip();
  const g = x.createLinearGradient(0, 0, W, H);
  if (ally) { g.addColorStop(0, '#0b3744'); g.addColorStop(0.5, '#11606c'); g.addColorStop(1, '#062630'); }
  else { g.addColorStop(0, '#561324'); g.addColorStop(0.5, '#7c1a2c'); g.addColorStop(1, '#330b17'); }
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  for (let i = 0; i < 28; i++) {
    const fx = rng() * W, w = 30 + rng() * 80;
    const fg = x.createLinearGradient(fx, 0, fx + w, 0);
    fg.addColorStop(0, 'rgba(0,0,0,0)'); fg.addColorStop(0.5, rng() > 0.5 ? 'rgba(0,0,0,0.28)' : 'rgba(180,60,80,0.15)'); fg.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = fg; x.fillRect(fx, 0, w, H);
  }
  // emblem (graphic, no lettering): horned skull for raiders, gilded compass star for the ally
  if (ally) {
    x.save(); x.translate(250, 160);
    // radiant compass star
    x.fillStyle = '#f2c15d'; x.strokeStyle = '#7a4a12'; x.lineWidth = 3; x.lineJoin = 'round';
    for (let k = 0; k < 8; k++) {
      const a0 = (k / 8) * Math.PI * 2, a1 = a0 + Math.PI / 8;
      const len = k % 2 === 0 ? 112 : 62;
      x.beginPath(); x.moveTo(Math.cos(a0) * len, Math.sin(a0) * len); x.lineTo(Math.cos(a1) * 24, Math.sin(a1) * 24); x.lineTo(Math.cos(a0 + Math.PI / 4) * 24, Math.sin(a0 + Math.PI / 4) * 24); x.closePath(); x.fill(); x.stroke();
    }
    x.beginPath(); x.arc(0, 0, 26, 0, 6.29); x.fillStyle = '#fff0c0'; x.fill(); x.stroke();
    x.strokeStyle = 'rgba(255,236,190,0.85)'; x.lineWidth = 6; x.lineCap = 'round';
    for (const [yy, ww] of [[134, 86], [156, 62]]) { x.beginPath(); x.moveTo(-ww, yy); x.quadraticCurveTo(-ww / 2, yy - 18, 0, yy); x.quadraticCurveTo(ww / 2, yy + 18, ww, yy); x.stroke(); }
    x.restore();
  } else {
  // horned skull sigil (graphic, no lettering)
  x.save(); x.translate(248, 160);
  // horns
  x.fillStyle = '#e7d8c2';
  for (const s of [-1, 1]) {
    x.beginPath();
    x.moveTo(s * 62, -58); x.quadraticCurveTo(s * 140, -142, s * 112, -30); x.quadraticCurveTo(s * 138, -92, s * 166, -112);
    x.quadraticCurveTo(s * 170, -42, s * 96, 8); x.closePath(); x.fill();
  }
  // skull
  x.beginPath();
  x.moveTo(-76, 12); x.bezierCurveTo(-88, -80, -50, -116, 0, -116); x.bezierCurveTo(50, -116, 88, -80, 76, 12);
  x.bezierCurveTo(72, 50, 62, 62, 56, 80); x.bezierCurveTo(50, 106, 28, 118, 0, 118); x.bezierCurveTo(-28, 118, -50, 106, -56, 80); x.bezierCurveTo(-62, 62, -72, 50, -76, 12); x.closePath(); x.fill();
  // eye sockets glowing crimson
  x.fillStyle = '#150510';
  for (const s of [-1, 1]) {
    x.save(); x.translate(s * 32, -26); x.rotate(s * 0.30);
    x.beginPath(); x.moveTo(0, -24); x.lineTo(28, 10); x.lineTo(2, 20); x.lineTo(-24, 14); x.closePath(); x.fill();
    x.restore();
  }
  x.fillStyle = '#ff4a58';
  for (const s of [-1, 1]) { x.beginPath(); x.arc(s * 33, -22, 6.5, 0, 6.28); x.fill(); }
  // nose
  x.fillStyle = '#150510'; x.beginPath(); x.moveTo(0, 2); x.lineTo(-14, 30); x.lineTo(0, 24); x.lineTo(14, 30); x.closePath(); x.fill();
  // teeth
  x.strokeStyle = '#170711'; x.lineWidth = 5;
  for (let tx = -34; tx <= 34; tx += 17) { x.beginPath(); x.moveTo(tx, 62); x.lineTo(tx, 108); x.stroke(); }
  x.beginPath(); x.moveTo(-50, 64); x.lineTo(50, 64); x.stroke();
  x.restore();
  }

  // grime
  const eg = x.createLinearGradient(0, 0, 0, H);
  eg.addColorStop(0, 'rgba(0,0,0,0.25)'); eg.addColorStop(0.3, 'rgba(0,0,0,0)'); eg.addColorStop(0.8, 'rgba(0,0,0,0)'); eg.addColorStop(1, 'rgba(0,0,0,0.4)');
  x.fillStyle = eg; x.fillRect(0, 0, W, H);
  x.restore();
  x.globalCompositeOperation = 'destination-out';
  for (const [hx, hy, r] of [[380, 70, 12], [420, 230, 15], [455, 120, 9], [330, 285, 8]]) { x.beginPath(); x.ellipse(hx, hy, r * 1.4, r * 0.8, 0.3, 0, 6.28); x.fill(); }
  x.globalCompositeOperation = 'source-over';
  const t = canvasTexture(c, { repeat: false }); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
}

// ---------------- geometry helpers ----------------
function gridGeo(nu, nv, posFn, uvFn, flip = false) {
  const verts = [], uvs = [], idx = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const u = i / nu, v = j / nv, p = posFn(u, v); verts.push(p.x, p.y, p.z);
    const t = uvFn(u, v); uvs.push(t[0], t[1]);
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
    if (!flip) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx); g.computeVertexNormals(); return g;
}

function ribbonBand(bucket, v0, v1, offset, z0, z1, nz) {
  for (const side of [-1, 1]) {
    const verts = [], uvs = [], idx = [];
    for (let i = 0; i <= nz; i++) {
      const z = lerp(z0, z1, i / nz);
      const p0 = ePoint(z, v0, side, offset), p1 = ePoint(z, v1, side, offset);
      verts.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z); uvs.push((z - z0) * 0.2, 0, (z - z0) * 0.2, 1);
    }
    for (let i = 0; i < nz; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      if (side > 0) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx); g.computeVertexNormals(); bucket.add(g);
  }
}

function taperedTubeGeo(points, radii, radial = 8, segs = 18) {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  const frames = curve.computeFrenetFrames(segs, false);
  const verts = [], uvs = [], idx = [];
  const radAt = (t) => { const f = t * (radii.length - 1), i = Math.min(radii.length - 2, Math.floor(f)); return lerp(radii[i], radii[i + 1], f - i); };
  for (let i = 0; i <= segs; i++) {
    const t = i / segs, p = curve.getPointAt(t), N = frames.normals[i], Bn = frames.binormals[i], r = radAt(t);
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2, cx = Math.cos(a) * r, sy = Math.sin(a) * r;
      verts.push(p.x + N.x * cx + Bn.x * sy, p.y + N.y * cx + Bn.y * sy, p.z + N.z * cx + Bn.z * sy); uvs.push(j / radial, t * 4);
    }
  }
  for (let i = 0; i < segs; i++) for (let j = 0; j < radial; j++) {
    const a = i * (radial + 1) + j, b = a + 1, c = a + radial + 1, d = c + 1; idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx); g.computeVertexNormals(); return g;
}

function hullCurveAtV(v, offset, side, z0, z1, n = 28) {
  const pts = []; for (let i = 0; i <= n; i++) pts.push(ePoint(lerp(z0, z1, i / n), v, side, offset)); return pts;
}

// ---------------- template builder ----------------
function buildTemplate() {
  const B = {};
  const keys = ['hull', 'trim', 'red', 'deck', 'iron', 'mast', 'rope', 'glow', 'window'];
  for (const k of keys) B[k] = new GeoBucket();
  const sailParams = [];
  const goldGlowTex = makeGlowTexture();
  const hullTex = makeEnemyHullTextures();
  const cloth = makeEnemyClothTextures(false);
  const clothAlly = makeEnemyClothTextures(true);
  const flagTex = makeEnemyFlagTexture(false);
  const flagTexAlly = makeEnemyFlagTexture(true);
  const ropeTex = makeRopeTextures();
  const M = {};
  M.hull = new THREE.MeshStandardMaterial({ map: hullTex.map, bumpMap: hullTex.bump, bumpScale: 0.9, color: 0xc4a8b8, roughness: 0.68, metalness: 0.03, side: THREE.DoubleSide, envMapIntensity: 0.45 });
  M.trim = new THREE.MeshStandardMaterial({ map: hullTex.map, bumpMap: hullTex.bump, bumpScale: 0.4, color: 0x8f7a9c, roughness: 0.58, metalness: 0.1, envMapIntensity: 0.8 });
  M.red = new THREE.MeshPhysicalMaterial({ color: 0x7c1324, roughness: 0.44, metalness: 0.05, clearcoat: 0.35, clearcoatRoughness: 0.4, envMapIntensity: 0.9, side: THREE.DoubleSide });
  M.deck = new THREE.MeshStandardMaterial({ color: 0x5a4664, roughness: 0.8, metalness: 0.03, envMapIntensity: 0.4 });
  M.iron = new THREE.MeshStandardMaterial({ color: 0x1a1820, roughness: 0.48, metalness: 0.8, envMapIntensity: 0.8 });
  M.mast = new THREE.MeshStandardMaterial({ map: hullTex.map, color: 0xb590a6, roughness: 0.6, metalness: 0.02, envMapIntensity: 0.45 });
  M.rope = new THREE.MeshStandardMaterial({ map: ropeTex, color: 0x443650, roughness: 0.9, metalness: 0, envMapIntensity: 0.3 });
  M.glow = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(3.3, 0.62, 0.28) });
  M.window = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(2.3, 0.50, 0.24) });
  M.sail = new THREE.MeshStandardMaterial({
    map: cloth.map, alphaTest: 0.35, emissiveMap: cloth.emissive, emissive: 0xff3f5e, emissiveIntensity: 1.55,
    color: 0xffffff, roughness: 0.88, metalness: 0.0, side: THREE.DoubleSide, envMapIntensity: 0.25,
  });
  M.flag = new THREE.MeshStandardMaterial({ map: flagTex, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.9, metalness: 0, color: 0xfff0f0, emissive: 0xa2182d, emissiveIntensity: 0.8 });
  M.sailAlly = new THREE.MeshStandardMaterial({
    map: clothAlly.map, alphaTest: 0.35, emissiveMap: clothAlly.emissive, emissive: 0x6ff2e4, emissiveIntensity: 0.6,
    color: 0xffffff, roughness: 0.9, metalness: 0.0, side: THREE.DoubleSide, envMapIntensity: 0.3,
  });
  M.flagAlly = new THREE.MeshStandardMaterial({ map: flagTexAlly, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.9, metalness: 0, color: 0xfff6e2, emissive: 0x1a7a86, emissiveIntensity: 0.55 });

  // 1) hull shell + transom + keel/stem
  {
    const shell = gridGeo(26, 42, (u, v) => {
      const s = u * 2 - 1, z = lerp(-11.2, 11.45, v), sv = Math.abs(s), side = s < 0 ? -1 : 1;
      return V3(side * eHX(z, sv), eHY(z, sv), z);
    }, (u, v) => { const s = Math.abs(u * 2 - 1), z = lerp(-11.2, 11.45, v); return [(z + 11.2) * 0.19, s * 2.35]; }, true);
    // ensure outward winding
    {
      const n = shell.attributes.normal, p = shell.attributes.position, idx = shell.index;
      let fixed = false;
      for (let k = 0; k < idx.count; k += 3) {
        const ia = idx.getX(k);
        if (p.getX(ia) > 3.2 && p.getY(ia) > 1.5 && p.getY(ia) < 2.8 && Math.abs(p.getZ(ia)) < 1.5) {
          if (n.getX(ia) < 0) { const arr = idx.array; for (let q = 0; q < arr.length; q += 3) { const t = arr[q + 1]; arr[q + 1] = arr[q + 2]; arr[q + 2] = t; } shell.computeVertexNormals(); }
          fixed = true; break;
        }
      }
    }
    B.hull.add(shell);
    const stem = []; for (let i = 0; i <= 20; i++) { const z = lerp(-11.0, 11.45, i / 20); stem.push(V3(0, eK(z) - 0.1, z)); }
    stem.push(V3(0, 1.2, 11.55), V3(0, 2.4, 11.45));
    addTube(B.trim, stem, 0.18, 7, 40);
    // transom
    const tg = gridGeo(10, 18, (u, v) => V3((u * 2 - 1) * eHX(-11.2, v), eHY(-11.2, v), -11.22), (u, v) => [(u * 2 - 1) * 1.4 + 0.5, v * 1.9], false);
    {
      const n = tg.attributes.normal, idx = tg.index;
      if (n.getZ(0) > 0) { const arr = idx.array; for (let q = 0; q < arr.length; q += 3) { const t = arr[q + 1]; arr[q + 1] = arr[q + 2]; arr[q + 2] = t; } tg.computeVertexNormals(); }
    }
    B.hull.add(tg);
    const rudd = new THREE.Shape(); rudd.moveTo(-0.2, 0.1); rudd.lineTo(0.45, 0.1); rudd.lineTo(0.7, -1.4); rudd.lineTo(-0.1, -1.6); rudd.closePath();
    B.trim.add(new THREE.ExtrudeGeometry(rudd, { depth: 0.16, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2 }), composeM(-0.08, 1.1, -11.5));
  }

  // 2) hull trim, stripes, rails
  {
    ribbonBand(B.red, 0.66, 0.73, 0.045, -10.7, 9.9, 44);
    for (const side of [-1, 1]) {
      addTube(B.trim, hullCurveAtV(0.94, 0.05, side, -11.0, 10.8, 38), 0.095, 6, 76);
      addTube(B.trim, hullCurveAtV(0.56, 0.03, side, -10.8, 10.2, 38), 0.11, 6, 76);
      addTube(B.iron, hullCurveAtV(0.75, 0.065, side, -10.6, 9.8, 36), 0.03, 5, 68);
      // open rail with posts
      const zs = -10.75, ze = 10.8, n = 32;
      const hand = [], mid = [];
      for (let i = 0; i <= n; i++) {
        const z = lerp(zs, ze, i / n);
        hand.push(V3(side * (eHX(z, 1) + 0.03), eS(z) + 0.78, z));
        mid.push(V3(side * (eHX(z, 1) + 0.03), eS(z) + 0.38, z));
      }
      addTube(B.trim, hand, 0.07, 6, 74);
      addTube(B.red, mid, 0.032, 5, 66);
      for (let i = 2; i < n; i += 2) {
        const z = lerp(zs, ze, i / n), x = side * (eHX(z, 1) + 0.03), y = eS(z);
        B.trim.addM(new THREE.BoxGeometry(0.075, 0.86, 0.075), x, y + 0.43, z);
      }
      for (const pz of [-10.4, -7.2, -4.2, -0.8, 2.6, 5.8, 8.8, 10.5]) {
        const x = side * (eHX(pz, 1) + 0.03), y = eS(pz);
        addSparMatrix(B.trim, V3(x, y, pz), V3(x, y + 0.98, pz), 0.085, 0.07, 7);
        B.iron.add(new THREE.SphereGeometry(0.09, 7, 6), composeM(x, y + 1.0, pz));
      }
    }
  }

  // 3) decks
  const EDECKS = [[-4.4, 5.6, 3.10, 0.18], [5.6, 9.55, 3.65, 0.16], [-8.6, -4.4, 4.35, 0.17], [-11.02, -8.6, 5.05, 0.15]];
  for (const [z0, z1, yy, inset] of EDECKS) {
    const g = gridGeo(9, 16, (u, v) => {
      const z = lerp(z0, z1, v), hw = Math.max(0.03, eHalfAtY(z, yy) - inset), x = (u * 2 - 1) * hw;
      return V3(x, yy + 0.06 * (1 - Math.pow(x / hw, 2)), z);
    }, () => [0.5, 0.5], false);
    const n = g.attributes.normal, idx = g.index;
    if (n.getY(0) < 0) { const arr = idx.array; for (let q = 0; q < arr.length; q += 3) { const t = arr[q + 1]; arr[q + 1] = arr[q + 2]; arr[q + 2] = t; } g.computeVertexNormals(); }
    B.deck.add(g);
  }
  // simple bulkhead facade + doors
  for (const [z, y0, y1, facing] of [[5.6, 3.1, 3.65, -1], [-4.4, 3.1, 4.35, 1], [-8.6, 4.35, 5.05, 1]]) {
    const g = gridGeo(7, 4, (u, v) => {
      const y = lerp(y0, y1, v); return V3((u * 2 - 1) * (eHalfAtY(z, y) - 0.17), y, z + facing * 0.01);
    }, () => [0.4, 0.4], facing < 0);
    const n = g.attributes.normal, idx = g.index;
    if (n.getZ(0) * facing < 0) { const arr = idx.array; for (let q = 0; q < arr.length; q += 3) { const t = arr[q + 1]; arr[q + 1] = arr[q + 2]; arr[q + 2] = t; } g.computeVertexNormals(); }
    B.hull.add(g);
    B.red.addM(new THREE.BoxGeometry(0.78, (y1 - y0) * 0.82, 0.05), 0, (y0 + y1) / 2, z + facing * 0.04);
    B.iron.addM(new THREE.BoxGeometry(0.86, 0.07, 0.06), 0, y0 + (y1 - y0) * 0.82, z + facing * 0.05);
  }

  // 4) stern windows, lanterns & quarterdeck back
  {
    const zb = -11.3;
    for (const wx of [-0.92, 0, 0.92]) {
      B.window.addM(new THREE.PlaneGeometry(0.5, 0.72), wx, 5.28, zb - 0.04, 0, Math.PI, 0);
      B.iron.addM(new THREE.BoxGeometry(0.06, 0.84, 0.08), wx - 0.3, 5.28, zb - 0.06);
      B.iron.addM(new THREE.BoxGeometry(0.06, 0.84, 0.08), wx + 0.3, 5.28, zb - 0.06);
      B.iron.addM(new THREE.BoxGeometry(0.66, 0.07, 0.08), wx, 5.72, zb - 0.06);
      B.iron.addM(new THREE.BoxGeometry(0.66, 0.07, 0.08), wx, 4.84, zb - 0.06);
      B.iron.addM(new THREE.BoxGeometry(0.045, 0.78, 0.07), wx, 5.28, zb - 0.065);
    }
    B.iron.addM(new THREE.BoxGeometry(2.9, 0.10, 0.16), 0, 6.15, zb - 0.02);
    B.red.addM(new THREE.BoxGeometry(2.4, 0.34, 0.12), 0, 5.94, zb - 0.01);
    // stern lanterns
    for (const sx of [-1.72, 1.72]) {
      addTube(B.iron, [V3(sx, 5.9, -11.05), V3(sx, 6.6, -11.15), V3(sx * 0.9, 6.95, -11.3), V3(sx * 0.82, 7.28, -11.4)], 0.055, 6, 8);
      B.glow.add(latheGeo([[0, -0.34], [0.13, -0.3], [0.22, -0.12], [0.24, 0.06], [0.17, 0.24], [0.08, 0.32], [0, 0.34]], 10), composeM(sx * 0.82, 7.62, -11.4));
      B.iron.add(latheGeo([[0.0, 0.34], [0.06, 0.3], [0.24, 0.28], [0.26, 0.22], [0.0, 0.22]], 10), composeM(sx * 0.82, 7.62, -11.4));
      B.iron.add(latheGeo([[0.0, -0.4], [0.22, -0.38], [0.24, -0.3], [0.0, -0.28]], 10), composeM(sx * 0.82, 7.62, -11.4));
    }
    // red lit quarter window on each side
    for (const side of [-1, 1]) {
      B.window.addM(new THREE.PlaneGeometry(0.42, 0.5), side * (eHalfAtY(-6.4, 4.6) + 0.01), 4.72, -6.4, 0, side * Math.PI / 2, 0);
    }
  }

  // 5) gunports + iron barrels
  const CANNON = latheGeo([[0.0, -0.95], [0.08, -0.96], [0.12, -0.88], [0.19, -0.82], [0.2, -0.68], [0.18, -0.2], [0.165, 0.4], [0.195, 0.46], [0.195, 0.58], [0.165, 0.6], [0.15, 0.92], [0.19, 0.97], [0.19, 1.08], [0.128, 1.09], [0.0, 1.0]], 10).rotateZ(-Math.PI / 2);
  const enemyPorts = { 1: [], [-1]: [] };
  for (const side of [-1, 1]) {
    for (const z of [-2.8, 0.4, 3.6]) {
      const v = 0.84, P = ePoint(z, v, side, 0.03);
      const x = side * (eHalfAtY(z, 3.0) + 0.02);
      // simple black port + crimson frame + barrel aligned to side
      B.iron.addM(new THREE.BoxGeometry(0.06, 0.6, 0.9), P.x, P.y, z);
      B.red.addM(new THREE.BoxGeometry(0.09, 0.10, 1.04), P.x + side * 0.02, P.y + 0.34, z);
      B.red.addM(new THREE.BoxGeometry(0.09, 0.10, 1.04), P.x + side * 0.02, P.y - 0.34, z);
      const tilt = side > 0 ? 0.03 : -0.03;
      B.iron.add(CANNON, composeM(P.x + side * 0.5, P.y - 0.04, z, 0, side > 0 ? 0 : Math.PI, tilt, 0.82, 0.82, 0.82));
      enemyPorts[side].push(V3(side * (Math.abs(P.x) + 1.35), P.y - 0.06, z));
    }
  }

  // 6) bowsprit + horned skull prow figurehead
  {
    const b0 = V3(0, 4.78, 9.2), b1 = V3(0, 6.55, 13.4), b2 = V3(0, 7.9, 16.6);
    addSparMatrix(B.mast, b0, b1, 0.36, 0.27, 10);
    addSparMatrix(B.mast, b1, b2, 0.26, 0.10, 9);
    B.iron.add(new THREE.CylinderGeometry(0.24, 0.27, 0.34, 10), composeM(0, b1.y, b1.z, Math.PI / 2 - 0.36, 0, 0));
    // iron skull ram
    B.iron.add(new THREE.SphereGeometry(0.42, 14, 10), composeM(0, 5.42, 10.86, 0.15, 0, 0, 0.92, 1.05, 1.12));
    B.iron.add(new THREE.BoxGeometry(0.42, 0.34, 0.4), composeM(0, 5.1, 11.12));
    // horns
    for (const side of [-1, 1]) {
      const pts = [V3(side * 0.3, 5.62, 10.86), V3(side * 0.72, 6.08, 11.1), V3(side * 1.0, 6.55, 11.62), V3(side * 1.02, 6.98, 12.2)];
      B.iron.add(taperedTubeGeo(pts, [0.18, 0.165, 0.115, 0.045], 8, 16));
      B.glow.add(new THREE.SphereGeometry(0.08, 8, 6), composeM(side * 0.155, 5.52, 11.24));
    }
    // jagged crest fins on skull
    { const sh = new THREE.Shape(); sh.moveTo(-0.3, 0); sh.lineTo(-0.18, 0.42); sh.lineTo(-0.04, 0.16); sh.lineTo(0.08, 0.5); sh.lineTo(0.2, 0.18); sh.lineTo(0.34, 0.36); sh.lineTo(0.3, 0); sh.closePath();
      B.iron.add(new THREE.ExtrudeGeometry(sh, { depth: 0.1, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.025, bevelSegments: 2 }), composeM(0, 5.72, 10.95)); }
    // bobstay
    addRope(B.rope, b2.clone().add(V3(0, -0.1, -0.5)), V3(0, 1.05, 10.96), 0.055, 0.15, 5);
  }

  // 7) masts, tops, yards & rigging
  function buildMast(key, m) {
    const R = EMR[key];
    const P = y => eMastPoint(m, y);
    const dir = V3(0, 1, -m.rake).normalize();
    const qm = new THREE.Quaternion().setFromUnitVectors(YUP, dir);
    addSparMatrix(B.mast, P(m.baseY - 0.35), P(m.lowerTop), R.rLow * 1.06, R.rTopLow, 11);
    addSparMatrix(B.mast, P(m.baseY - 0.3), P(lerp(m.baseY, m.lowerTop, 0.42)), R.rLow * 1.16, R.rLow * 0.9, 11);
    addSparMatrix(B.mast, P(m.lowerTop - 1.4), P(m.topmastTop), R.rT0, R.rT1, 9);
    addSparMatrix(B.mast, P(m.topmastTop - 1.1), P(m.tgTop), R.rG0, R.rG1, 7);
    addSparMatrix(B.mast, P(m.tgTop - 0.45), P(m.flagTop), 0.05, 0.028, 6);
    B.iron.add(new THREE.SphereGeometry(0.1, 8, 6), composeM(0, P(m.flagTop).y + 0.08, P(m.flagTop).z));
    addLathe(B.trim, [[R.rLow * 1.3, 0], [R.rLow * 1.55, 0.05], [R.rLow * 1.44, 0.26], [R.rLow * 1.2, 0.34]], 0, m.baseY, m.baseZ, 0, 0, 0, 1, 1, 1, 12);
    for (const dy of [1.4, 3.3, 5.2, 7.0]) {
      const y = m.baseY + dy; if (y > m.lowerTop - 0.8) continue;
      const rr = lerp(R.rLow * 1.05, R.rTopLow, clamp((y - m.baseY) / (m.lowerTop - m.baseY), 0, 1));
      B.iron.add(new THREE.CylinderGeometry(rr + 0.028, rr + 0.028, 0.14, 10, 1, true), composeM(0, y, eMastPoint(m, y).z));
    }
    B.trim.add(new THREE.CylinderGeometry(R.rT0 + 0.085, R.rT0 + 0.085, 0.32, 10), composeM(0, m.lowerTop - 0.1, P(m.lowerTop - 0.1).z));
    B.trim.add(new THREE.CylinderGeometry(R.rG0 + 0.065, R.rG0 + 0.065, 0.26, 10), composeM(0, m.topmastTop - 0.08, P(m.topmastTop - 0.08).z));
    // top platform
    const Rr = m.platformR;
    const PM = new THREE.Matrix4().compose(P(m.platformY), qm, V3(1, 1, 1));
    B.trim.add(latheGeo([[0.0, 0.0], [Rr * 0.5, 0.0], [Rr * 0.86, 0.06], [Rr, 0.2], [Rr, 0.3], [Rr - 0.08, 0.34], [0.0, 0.34]], 18), PM);
    B.iron.add(new THREE.TorusGeometry(Rr, 0.045, 6, 28).rotateX(Math.PI / 2), PM.clone().multiply(composeM(0, 0.86, 0)));
    const RR = Rr - 0.09;
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2;
      B.iron.add(new THREE.CylinderGeometry(0.038, 0.045, 0.56, 6), PM.clone().multiply(composeM(Math.cos(a) * RR, 0.58, Math.sin(a) * RR)));
    }
    return PM;
  }
  const topM = { fore: buildMast('fore', EMS.fore), main: buildMast('main', EMS.main) };

  function yardGeo(halfLen, rC, rE) {
    const pts = [[0, -halfLen], [rE * 0.55, -halfLen], [rE * 0.95, -halfLen + 0.06]];
    for (let i = 0; i <= 16; i++) {
      const t = -halfLen + 0.24 + (2 * halfLen - 0.48) * (i / 16), f = Math.abs(t) / halfLen;
      const r = rE + (rC - rE) * Math.pow(Math.max(0, Math.cos(f * Math.PI / 2)), 1.1) + 0.03 * Math.exp(-Math.pow(t / 0.5, 2));
      pts.push([r, t]);
    }
    pts.push([rE * 0.95, halfLen - 0.06], [rE * 0.55, halfLen], [0, halfLen]);
    return new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), 8).rotateZ(-Math.PI / 2);
  }

  const YD = {
    main: [
      { key: 'mCourse', y: 7.85, half: 8.25, rC: 0.21, rE: 0.09, brace: 0.02, sail: { wTop: 14.8, wBot: 16.2, h: 4.65, bulge: 1.35, ripple: 0.21, phase: 0.4, ragged: 0.42 } },
      { key: 'mTopsail', y: 13.45, half: 6.55, rC: 0.17, rE: 0.075, brace: 0.05, sail: { wTop: 11.2, wBot: 13.9, h: 5.0, bulge: 1.25, ripple: 0.20, phase: 1.6, ragged: 0.36 } },
      { key: 'mTopgallant', y: 17.75, half: 4.35, rC: 0.13, rE: 0.058, brace: 0.08, sail: { wTop: 7.4, wBot: 10.0, h: 3.3, bulge: 0.85, ripple: 0.16, phase: 2.8, ragged: 0.3 } },
    ],
    fore: [
      { key: 'fCourse', y: 7.25, half: 6.95, rC: 0.19, rE: 0.08, brace: 0.02, sail: { wTop: 12.2, wBot: 13.4, h: 4.25, bulge: 1.2, ripple: 0.20, phase: 0.9, ragged: 0.38 } },
      { key: 'fTopsail', y: 12.25, half: 5.25, rC: 0.155, rE: 0.068, brace: 0.055, sail: { wTop: 9.6, wBot: 11.8, h: 4.2, bulge: 1.05, ripple: 0.18, phase: 2.1, ragged: 0.32 } },
    ],
  };
  const yardInfo = {};
  for (const mk of ['fore', 'main']) {
    const m = EMS[mk];
    for (const yd of YD[mk]) {
      const pivot = eMastPoint(m, yd.y); pivot.z += 0.30;
      const brace = m.brace + yd.brace;
      const Ym = new THREE.Matrix4().compose(pivot, new THREE.Quaternion().setFromEuler(new THREE.Euler(0, brace, 0)), V3(1, 1, 1));
      B.mast.add(yardGeo(yd.half, yd.rC, yd.rE), Ym);
      for (const f of [-0.8, -0.42, 0, 0.42, 0.8]) {
        const xx = f * yd.half, rr = yd.rE + (yd.rC - yd.rE) * Math.pow(Math.cos(Math.abs(f) * Math.PI / 2), 1.1) + 0.03 * Math.exp(-Math.pow(xx / 0.5, 2));
        B.iron.add(new THREE.CylinderGeometry(rr + 0.025, rr + 0.025, 0.12, 8, 1, true).rotateZ(-Math.PI / 2), Ym.clone().multiply(composeM(xx, 0, 0)));
      }
      const armL = V3(-yd.half * 0.88, 0, 0).applyMatrix4(Ym), armR = V3(yd.half * 0.88, 0, 0).applyMatrix4(Ym);
      const info = { ...yd, mastKey: mk, brace, pivot, matrix: Ym, armL, armR }; yardInfo[yd.key] = info;
      sailParams.push({ kind: 'square', key: yd.key, pivot, brace, ...yd.sail });
      // lifts
      const liftTop = eMastPoint(m, Math.min(yd.y + 1.3, m.tgTop - 0.2));
      addRope(B.rope, armL, liftTop, 0.032, 0.13, 5);
      addRope(B.rope, armR, liftTop, 0.032, 0.13, 5);
      // simple footrope
      const fp = [];
      for (let i = 0; i <= 8; i++) { const f = i / 8, xx = lerp(-yd.half * 0.86, yd.half * 0.86, f); fp.push(V3(xx, -0.15 - 0.7 * (1 - Math.pow(2 * f - 1, 2)), 0.36).applyMatrix4(Ym)); }
      addTube(B.rope, fp, 0.027, 5, 18);
    }
  }
  const sheetPairs = { mTopsail: 'mCourse', mTopgallant: 'mTopsail', fTopsail: 'fCourse' };
  for (const k of Object.keys(sheetPairs)) {
    const yd = yardInfo[k], low = yardInfo[sheetPairs[k]];
    for (const s of [-1, 1]) {
      const clew = V3(s * yd.sail.wBot * 0.5 * 0.985, -0.15 - yd.sail.h, 0.05).applyMatrix4(yd.matrix);
      const tgt = V3(s * low.half * 0.84, 0, 0).applyMatrix4(low.matrix);
      addRope(B.rope, clew, tgt, 0.036, 0.15, 5);
    }
  }
  // braces to the other mast / stern
  for (const k of ['mCourse', 'mTopsail', 'mTopgallant']) {
    const yd = yardInfo[k];
    for (const s of [-1, 1]) {
      const tgt = yardInfo.mCourse ? eMastPoint(EMS.fore, Math.max(6.2, Math.min(yd.y * 0.8, 13.2))) : V3(0, 6, 4.9);
      addRope(B.rope, s < 0 ? yd.armL : yd.armR, V3(tgt.x + s * 0.55, tgt.y, tgt.z), 0.028, 0.55, 4);
    }
  }
  for (const k of ['fCourse', 'fTopsail']) {
    const yd = yardInfo[k];
    for (const s of [-1, 1]) {
      const tgt = eMastPoint(EMS.main, clamp(yd.y * 0.95 + 1.0, 6, 15.5));
      addRope(B.rope, s < 0 ? yd.armL : yd.armR, V3(tgt.x + s * 0.6, tgt.y, tgt.z), 0.028, 0.6, 4);
    }
  }
  // stays
  addRope(B.rope, eMastPoint(EMS.fore, 9.75), V3(0, 6.15, 13.6), 0.062, 0.22, 6);
  addRope(B.rope, eMastPoint(EMS.main, 11.3), eMastPoint(EMS.fore, 5.4), 0.07, 0.3, 6);
  addRope(B.rope, eMastPoint(EMS.fore, 14.4), V3(0, 7.72, 16.3), 0.048, 0.12, 5);
  addRope(B.rope, eMastPoint(EMS.main, 17.2), eMastPoint(EMS.fore, 9.9), 0.05, 0.3, 5);
  // shrouds + ratlines
  for (const mk of ['fore', 'main']) {
    const m = EMS[mk], PM = topM[mk], RR = m.platformR - 0.1;
    for (const side of [-1, 1]) {
      const yTop = m.platformY - 0.22, pTop = eMastPoint(m, yTop), bots = [], tops = [];
      for (let i = 0; i < 3; i++) {
        const zb = m.baseZ - 1.25 + i * 0.65, yc = eS(zb) - 0.18, xb = side * (eHalfAtY(zb, yc) + 0.46);
        const b = V3(xb, yc + 0.08, zb), t = V3(side * (0.48 + i * 0.16), yTop, pTop.z - 0.42 + i * 0.42);
        bots.push(b); tops.push(t); addRope(B.rope, b, t, 0.045, 0, 5);
        B.iron.add(new THREE.CylinderGeometry(0.085, 0.085, 0.3, 8, 1, true).rotateZ(Math.PI / 2), composeM(xb, yc + 0.03, zb));
      }
      for (let l = 0; l < 9; l++) {
        const f = lerp(0.08, 0.86, l / 8);
        for (let i = 0; i < 2; i++) addRope(B.rope, new THREE.Vector3().lerpVectors(bots[i], tops[i], f), new THREE.Vector3().lerpVectors(bots[i + 1], tops[i + 1], f), 0.025, 0, 4);
      }
      const th = eMastPoint(m, m.topmastTop - 0.45), rA = V3(side * RR * 0.82, 0.95, 0.2).applyMatrix4(PM), rB = V3(side * RR * 0.82, 0.95, -0.2).applyMatrix4(PM);
      addRope(B.rope, rA, V3(side * 0.24, th.y, th.z + 0.18), 0.036, 0, 5);
      addRope(B.rope, rB, V3(side * 0.24, th.y, th.z - 0.18), 0.036, 0, 5);
      for (let l = 0; l < 4; l++) {
        const f = lerp(0.15, 0.85, l / 3);
        addRope(B.rope, new THREE.Vector3().lerpVectors(rA, V3(side * 0.24, th.y, th.z + 0.18), f), new THREE.Vector3().lerpVectors(rB, V3(side * 0.24, th.y, th.z - 0.18), f), 0.023, 0, 4);
      }
      const backT = eMastPoint(m, m.topmastTop - 0.7), zbk = m.baseZ - 2.0, ybk = eS(zbk) - 0.15;
      addRope(B.rope, V3(side * 0.3, backT.y, backT.z), V3(side * (eHalfAtY(zbk, ybk) + 0.55), ybk, zbk), 0.038, 0.02, 5);
    }
  }
  // jib stay (luff) + sheets
  const jibH = eMastPoint(EMS.fore, 12.3), jibT = V3(0, 6.28, 13.35), jibC = V3(0.28, 6.35, 8.2);
  addRope(B.rope, jibH, jibT, 0.05, 0.12, 5);
  sailParams.push({ kind: 'jib', H: jibH.clone(), T: jibT.clone(), C: jibC.clone(), bulge: 0.95, ripple: 0.18, phase: 1.0 });
  addRope(B.rope, V3(0.68, 6.55, 8.45), V3(2.7, 4.9, 7.9), 0.036, 0.25, 4);

  // 8) deck clutter: helm, hatch, barrels
  {
    B.trim.add(new THREE.BoxGeometry(0.8, 0.5, 0.5), composeM(0, 4.6, -5.25));
    B.iron.add(new THREE.TorusGeometry(0.52, 0.055, 6, 20), composeM(0, 5.42, -5.12));
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      B.iron.add(new THREE.CylinderGeometry(0.035, 0.035, 0.95, 6), composeM(Math.sin(a) * 0.24, 5.42 + Math.cos(a) * 0.24, 0, 0, 0, -a).setPosition(0, 5.42, -5.12));
    }
    // hatch grating
    B.iron.addM(new THREE.BoxGeometry(1.5, 0.05, 1.8), 0, 3.2, -2.3);
    for (let i = 0; i < 5; i++) B.trim.addM(new THREE.BoxGeometry(1.44, 0.04, 0.06), 0, 3.24, -3.0 + i * 0.36);
    for (let i = 0; i < 5; i++) B.trim.addM(new THREE.BoxGeometry(0.06, 0.04, 1.74), -0.6 + i * 0.3, 3.25, -2.3);
    // barrels
    const bp = latheGeo([[0, 0], [0.26, 0], [0.34, 0.35], [0.36, 0.55], [0.34, 0.75], [0.26, 1.05], [0, 1.05]], 10);
    for (const [bx, bz] of [[2.3, 1.8], [2.55, 0.9], [-2.4, 2.8]]) {
      B.deck.add(bp, composeM(bx, 3.1, bz, 0, bx * 1.3, 0, 0.85, 0.85, 0.85));
      for (const hy of [0.18, 0.36, 0.68, 0.87]) B.iron.add(new THREE.CylinderGeometry(0.30 + Math.sin(hy * 2.9) * 0.055, 0.30 + Math.sin(hy * 2.9) * 0.055, 0.055, 10, 1, true), composeM(bx, 3.1 + hy * 0.85, bz, 0, 0, 0, 0.85, 1, 0.85));
    }
    // bow chaser
    B.iron.add(CANNON, composeM(0.5, 3.95, 7.8, 0, -Math.PI / 2, 0, 0.55, 0.55, 0.55));
    B.iron.add(CANNON, composeM(-0.5, 3.95, 7.8, 0, -Math.PI / 2, 0, 0.55, 0.55, 0.55));
  }

  // assemble shared static geometries & materials
  const parts = [];
  let tris = 0;
  for (const k of keys) {
    if (!B[k].geoms.length) continue;
    const geo = B[k].build();
    parts.push({ geo, mat: M[k], key: k, shadow: ['hull', 'trim', 'red', 'deck', 'iron', 'mast'].includes(k) });
    tris += Math.round(B[k].tris);
  }
  return { parts, M, sailParams, yardInfo, EMS, eMastPoint, enemyPorts, glowTex: goldGlowTex, tris, flagTex };
}


// ============================================================
//  Factory
// ============================================================
export function createEnemyFactory() {
  const T = buildTemplate();
  const sharedHaloMat = new THREE.SpriteMaterial({ map: T.glowTex, color: new THREE.Color().setRGB(1.0, 0.24, 0.10), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.44 });
  const allyHaloMat = new THREE.SpriteMaterial({ map: T.glowTex, color: new THREE.Color().setRGB(0.45, 0.95, 0.95), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.46 });

  function createInstance(variant = 'enemy') {
    const ally = variant === 'ally';
    const sailMat = ally ? T.M.sailAlly : T.M.sail;
    const flagMat = ally ? T.M.flagAlly : T.M.flag;
    const haloMat = ally ? allyHaloMat : sharedHaloMat;
    const group = new THREE.Group();
    for (const p of T.parts) {
      const m = new THREE.Mesh(p.geo, p.mat);
      m.castShadow = p.shadow; m.receiveShadow = p.key !== 'glow' && p.key !== 'window';
      group.add(m);
    }
    const sails = [];
    for (const sp of T.sailParams) {
      const sx = sp.kind === 'square' ? 15 : 11, sy = sp.kind === 'square' ? 11 : 13;
      const geo = new THREE.PlaneGeometry(2, 1, sx, sy);
      const pos = geo.attributes.position, uv = geo.attributes.uv;
      const us = new Float32Array(pos.count), vs = new Float32Array(pos.count);
      for (let i = 0; i < pos.count; i++) {
        const u = sp.kind === 'square' ? pos.getX(i) : pos.getX(i) * 0.5 + 0.5;
        const v = 0.5 - pos.getY(i);
        us[i] = u; vs[i] = v;
        uv.setXY(i, sp.kind === 'square' ? u * 0.5 + 0.5 : 0.08 + u * 0.84, 1 - v);
      }
      uv.needsUpdate = true;
      const mesh = new THREE.Mesh(geo, sailMat);
      if (sp.kind === 'square') { mesh.position.copy(sp.pivot); mesh.rotation.y = sp.brace; }
      mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
      group.add(mesh);
      sails.push({ ...sp, mesh, geo, us, vs, seed: (sp.phase * 3.7) % 6.28 });
    }
    // tattered banner on the main mast
    let flag = null;
    {
      const m = T.EMS.main;
      const anchor = V3(0.02, m.flagTop - 0.15, T.eMastPoint(m, m.flagTop).z - 0.04);
      const geo = new THREE.PlaneGeometry(1, 1, 20, 11);
      const pos = geo.attributes.position, uv = geo.attributes.uv;
      const us = new Float32Array(pos.count), vs = new Float32Array(pos.count);
      for (let i = 0; i < pos.count; i++) {
        const u = pos.getX(i) + 0.5, v = 0.5 - pos.getY(i);
        us[i] = u; vs[i] = v; uv.setXY(i, u, 1 - v);
      }
      uv.needsUpdate = true;
      const mesh = new THREE.Mesh(geo, flagMat);
      mesh.position.copy(anchor); mesh.rotation.y = -Math.PI / 2; mesh.castShadow = true; mesh.frustumCulled = false;
      group.add(mesh);
      flag = { mesh, geo, us, vs, L: 4.2, H: 2.55, phase: 1.3 };
    }
    // glowing halos
    const halos = [];
    for (const sx of [-1.72, 1.72]) {
      const sp = new THREE.Sprite(haloMat);
      sp.position.set(sx * 0.82, 7.6, -11.55); sp.scale.setScalar(2.2); sp.renderOrder = 4; group.add(sp);
      halos.push(sp);
    }
    const eyeH = new THREE.Sprite(sharedHaloMat);
    eyeH.position.set(0, 5.55, 11.35); eyeH.scale.setScalar(1.5); eyeH.renderOrder = 4; group.add(eyeH); halos.push(eyeH);

    return { group, sails, flag, halos, phase: Math.random() * 6.28 };
  }

  function updateVisual(inst, t) {
    // deform dark tattered sails
    for (const s of inst.sails) {
      const pos = s.geo.attributes.position, us = s.us, vs = s.vs;
      if (s.kind === 'square') {
        const gust = 0.95 + 0.05 * Math.sin(t * 0.41 + s.seed);
        for (let i = 0; i < us.length; i++) {
          const u = us[i], v = vs[i];
          const envU = Math.pow(Math.max(0, 1 - u * u), 0.6), envV = smoothstep(0, 0.22, v) * (0.86 + 0.14 * Math.sin(v * Math.PI));
          const billow = s.bulge * envU * envV * (0.92 + 0.08 * Math.sin(t * 1.0 + s.phase)) * gust;
          const rip = s.ripple * envU * (0.16 + 0.84 * envV) * (
            0.6 * Math.sin(v * 7.4 - t * 3.0 + s.phase + u * 2.2) + 0.28 * Math.sin(v * 12.2 - t * 4.4 + u * 5.2 + s.phase * 1.7) + 0.3 * Math.sin(u * 4.6 + v * 3.0 + t * 1.6 + s.seed)
          );
          const halfW = lerp(s.wTop * 0.5, s.wBot * 0.5, Math.pow(v, 0.88));
          const x = u * halfW * (1 - 0.025 * envU * envV);
          // torn, trailing foot: uneven points at the bottom edge
          const rag = (0.28 + s.ragged * Math.pow(Math.abs(Math.sin(u * 5.4 + s.seed)), 2.4) + 0.22 * Math.pow(Math.abs(Math.sin(u * 11.0 + s.seed * 2.0)), 3.0)) * Math.pow(v, 5.0);
          const y = -0.14 - s.h * v - rag + 0.18 * (1 - u * u) * v * v;
          pos.setXYZ(i, x, y, billow + rip);
        }
      } else {
        for (let i = 0; i < us.length; i++) {
          const u = us[i], v = vs[i];
          const L = (s._L || (s._L = V3())).copy(s.H).lerp(s.T, v), R = (s._R || (s._R = V3())).copy(s.H).lerp(s.C, v), P = (s._P || (s._P = V3())).copy(L).lerp(R, u);
          const corner = 1 - smoothstep(0.82, 1, u) * smoothstep(0.8, 1, v) * 0.9;
          const amp = s.bulge * smoothstep(0, 0.22, u) * (1 - 0.1 * Math.pow(1 - u, 2)) * smoothstep(0, 0.12, v) * (1 - 0.26 * Math.pow(v, 4)) * corner * (0.93 + 0.07 * Math.sin(t * 1.1 + s.phase));
          const rip = s.ripple * Math.sin(Math.PI * u) * Math.sin(Math.PI * clamp(v, 0, 1)) * (Math.sin(v * 8 - t * 3.4 + s.phase + u * 1.5) + 0.5 * Math.sin(u * 6 + v * 5 + t * 2.1));
          const off = amp + rip;
          pos.setXYZ(i, P.x + off, P.y + off * 0.05, P.z + off * 0.13);
        }
      }
      pos.needsUpdate = true; s.geo.computeVertexNormals(); s.geo.attributes.normal.needsUpdate = true;
    }
    // flag
    {
      const f = inst.flag, pos = f.geo.attributes.position;
      for (let i = 0; i < f.us.length; i++) {
        const u = f.us[i], v = f.vs[i], x0 = u * f.L, ph = x0 * 1.15 - t * 5.1 + f.phase;
        const amp = Math.pow(u, 0.72);
        const z = 0.06 + amp * (0.58 * Math.sin(ph) + 0.2 * Math.sin(x0 * 2.3 - t * 7.8 + 1 + f.phase * 0.5));
        const x = x0 * (1 - 0.05 * u * (0.5 + 0.5 * Math.cos(ph)));
        const y = -v * f.H + u * (0.2 * Math.sin(t * 0.8 + f.phase) - 0.22 * u) + 0.1 * Math.sin(ph + 1.1) * u;
        pos.setXYZ(i, x, y, z);
      }
      pos.needsUpdate = true; f.geo.computeVertexNormals(); f.geo.attributes.normal.needsUpdate = true;
    }
    for (let i = 0; i < inst.halos.length; i++) {
      const sc = 1 + 0.08 * Math.sin(t * 5.5 + inst.phase + i * 2.1) + 0.04 * Math.sin(t * 11 + i);
      const base = i === 2 ? 1.5 : 2.2;
      inst.halos[i].scale.setScalar(base * sc);
    }
  }

  return { createInstance, createAllyInstance: () => createInstance('ally'), updateVisual, ports: T.enemyPorts, tris: T.tris };
}
