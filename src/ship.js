import * as THREE from 'three';
import {
  GeoBucket, composeM, basisM, addTube, tubeGeo, addRope, sagPoints, latheGeo, addLathe,
  addSparMatrix, makeHullTextures, makeDeckTextures, makeSailTextures, makeFlagTexture,
  makePennantTexture, makeWindowTexture, makeRopeTextures, makeGlowTexture, makeHullLetteringTexture, mulberry32, clamp, lerp, smoothstep,
} from './utils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const YUP = V3(0, 1, 0);

// ============================================================
//  Hull geometry definition (ship local: +Z bow, +X starboard)
// ============================================================
const HZ = [-13.4, -11.6, -9.2, -6.4, -3.4, 0.0, 3.0, 6.0, 8.5, 10.5, 12.0, 12.9, 13.45];
const HW = [2.55, 3.18, 3.74, 4.12, 4.38, 4.48, 4.40, 4.08, 3.55, 2.85, 1.95, 1.12, 0.46];
const HS = [6.78, 6.60, 6.18, 5.68, 5.10, 4.62, 4.42, 4.48, 4.72, 5.05, 5.55, 6.08, 6.72];
const HK = [-0.35, -0.88, -1.22, -1.42, -1.54, -1.60, -1.56, -1.44, -1.22, -0.92, -0.50, -0.02, 0.55];

function sampleH(z, vals) {
  const n = HZ.length;
  if (z <= HZ[0]) return vals[0];
  if (z >= HZ[n - 1]) return vals[n - 1];
  let i = 0;
  while (i < n - 2 && z > HZ[i + 1]) i++;
  const z0 = HZ[i], z1 = HZ[i + 1];
  const dz = z1 - z0, t = (z - z0) / dz;
  const p1 = vals[i], p2 = vals[i + 1];
  const p0 = vals[Math.max(0, i - 1)], p3 = vals[Math.min(n - 1, i + 2)];
  const m1 = i > 0 ? (p2 - p0) / (z1 - HZ[i - 1]) * dz : (p2 - p1);
  const m2 = i < n - 2 ? (p3 - p1) / (HZ[i + 2] - z0) * dz : (p2 - p1);
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * p1 + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * p2 + (t3 - t2) * m2;
}
const shipW = z => sampleH(z, HW);
const shipSheer = z => sampleH(z, HS);
const shipKeel = z => sampleH(z, HK);
const shapeX = v => Math.pow(Math.sin(clamp(v) * Math.PI / 2), 0.60) * (1 - 0.10 * Math.pow(clamp(v), 3));
const hullX = (z, v) => shipW(z) * shapeX(v);
const hullY = (z, v) => shipKeel(z) + (shipSheer(z) - shipKeel(z)) * clamp(v);
function hullPoint(z, v, side = 1, offset = 0) {
  return V3(side * (hullX(z, v) + offset), hullY(z, v), z);
}
function hullHalfAtY(z, y) {
  const v = clamp((y - shipKeel(z)) / (shipSheer(z) - shipKeel(z)), 0, 1);
  return hullX(z, v);
}

// ============================================================
//  Masts configuration
// ============================================================
const MASTS = {
  fore: { baseZ: 6.0, baseY: 3.30, rake: 0.040, lowerTop: 12.70, topmastTop: 18.60, tgTop: 22.30, flagTop: 24.85, platformY: 12.25, platformR: 1.46, brace: 0.10 },
  main: { baseZ: -0.90, baseY: 3.30, rake: 0.045, lowerTop: 14.60, topmastTop: 21.20, tgTop: 25.60, flagTop: 28.70, platformY: 14.10, platformR: 1.74, brace: 0.13 },
  mizzen: { baseZ: -7.55, baseY: 4.95, rake: 0.050, lowerTop: 11.30, topmastTop: 16.50, tgTop: 19.30, flagTop: 21.30, platformY: 10.95, platformR: 1.04, brace: 0.15 },
};
function mastPoint(m, y) {
  return V3(0, y, m.baseZ - (y - m.baseY) * m.rake);
}
const MAST_RADII = {
  fore: { rLow: 0.47, rTopLow: 0.31, rT0: 0.205, rT1: 0.13, rG0: 0.12, rG1: 0.06 },
  main: { rLow: 0.55, rTopLow: 0.36, rT0: 0.24, rT1: 0.15, rG0: 0.14, rG1: 0.068 },
  mizzen: { rLow: 0.34, rTopLow: 0.225, rT0: 0.145, rT1: 0.09, rG0: 0.082, rG1: 0.042 },
};

// ============================================================
//  Factory
// ============================================================
export function createPirateShip(sunDir, opts = {}) {
  const group = new THREE.Group();
  group.name = 'pirate-ship';
  const B = {};
  const keys = ['hull', 'trim', 'red', 'deck', 'rail', 'mast', 'gold', 'iron', 'bronze', 'ropeDark', 'ropeHemp', 'win1', 'win2', 'lantern', 'black', 'sailRoll', 'glassDark'];
  for (const k of keys) B[k] = new GeoBucket();

  // ---------- textures ----------
  const hullTex = makeHullTextures();
  const deckTex = makeDeckTextures();
  const sailTex = makeSailTextures();
  const flagTex = makeFlagTexture();
  const pennantTex = makePennantTexture();
  const winTex1 = makeWindowTexture(1);
  const winTex2 = makeWindowTexture(2);
  const ropeTex = makeRopeTextures();
  const maxAniso = opts.maxAniso || 8;
  for (const t of [hullTex.map, hullTex.bump, deckTex.map, deckTex.bump, sailTex.map, sailTex.bump, flagTex, pennantTex, winTex1, winTex2, ropeTex]) {
    t.anisotropy = maxAniso;
  }
  sailTex.map.wrapS = sailTex.map.wrapT = THREE.ClampToEdgeWrapping;
  sailTex.bump.wrapS = sailTex.bump.wrapT = THREE.ClampToEdgeWrapping;
  flagTex.wrapS = flagTex.wrapT = THREE.ClampToEdgeWrapping;
  pennantTex.wrapS = pennantTex.wrapT = THREE.ClampToEdgeWrapping;
  winTex1.wrapS = winTex1.wrapT = winTex2.wrapS = winTex2.wrapT = THREE.ClampToEdgeWrapping;

  // ---------- materials ----------
  const M = {};
  M.hull = new THREE.MeshStandardMaterial({ map: hullTex.map, bumpMap: hullTex.bump, bumpScale: 1.1, color: 0xfff0de, roughness: 0.62, metalness: 0.02, side: THREE.DoubleSide, envMapIntensity: 0.9 });
  M.trim = new THREE.MeshStandardMaterial({ map: hullTex.map, bumpMap: hullTex.bump, bumpScale: 0.5, color: 0xa17a5e, roughness: 0.56, metalness: 0.04, envMapIntensity: 1.0 });
  M.red = new THREE.MeshPhysicalMaterial({ color: 0x7d1418, roughness: 0.46, metalness: 0.04, clearcoat: 0.35, clearcoatRoughness: 0.4, envMapIntensity: 0.9, side: THREE.DoubleSide });
  M.deck = new THREE.MeshStandardMaterial({ map: deckTex.map, bumpMap: deckTex.bump, bumpScale: 0.9, color: 0xc7a789, roughness: 0.78, metalness: 0.02, envMapIntensity: 0.45 });
  M.rail = new THREE.MeshPhysicalMaterial({ color: 0x7a4a2c, roughness: 0.56, metalness: 0.04, clearcoat: 0.2, clearcoatRoughness: 0.55, envMapIntensity: 0.7 });
  M.mast = new THREE.MeshStandardMaterial({ map: hullTex.map, bumpMap: hullTex.bump, bumpScale: 0.4, color: 0xe2c3a4, roughness: 0.55, metalness: 0.02, envMapIntensity: 0.9 });
  M.gold = new THREE.MeshStandardMaterial({ color: 0xe3a63b, roughness: 0.28, metalness: 0.92, envMapIntensity: 1.5, emissive: 0x2a1402, emissiveIntensity: 0.35, side: THREE.DoubleSide });
  M.iron = new THREE.MeshStandardMaterial({ color: 0x1b1a1f, roughness: 0.42, metalness: 0.82, envMapIntensity: 0.9 });
  M.bronze = new THREE.MeshStandardMaterial({ color: 0x8a5c28, roughness: 0.33, metalness: 0.88, envMapIntensity: 1.3, emissive: 0x160a02, emissiveIntensity: 0.3 });
  M.ropeDark = new THREE.MeshStandardMaterial({ map: ropeTex, color: 0x4d4034, roughness: 0.92, metalness: 0.0, envMapIntensity: 0.35 });
  M.ropeHemp = new THREE.MeshStandardMaterial({ map: ropeTex, color: 0xc4a476, roughness: 0.9, metalness: 0.0, envMapIntensity: 0.4 });
  M.win1 = new THREE.MeshBasicMaterial({ map: winTex1, color: new THREE.Color().setRGB(1.55, 1.05, 0.58) });
  M.win2 = new THREE.MeshBasicMaterial({ map: winTex2, color: new THREE.Color().setRGB(1.38, 0.90, 0.48) });
  M.lantern = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(2.9, 1.62, 0.66) });
  M.black = new THREE.MeshBasicMaterial({ color: 0x020203 });
  M.glassDark = new THREE.MeshStandardMaterial({ color: 0x081018, roughness: 0.15, metalness: 0.4, envMapIntensity: 1.0 });
  M.sailRoll = new THREE.MeshStandardMaterial({ map: sailTex.map, bumpMap: sailTex.bump, bumpScale: 0.6, color: 0xf4e4c8, roughness: 0.9, envMapIntensity: 0.35 });

  const sailMat = new THREE.MeshStandardMaterial({
    map: sailTex.map, bumpMap: sailTex.bump, bumpScale: 0.7, color: 0xfff0d8, roughness: 0.88, metalness: 0.0,
    emissive: 0xff9a54, emissiveMap: sailTex.map, emissiveIntensity: 0.20, side: THREE.DoubleSide, envMapIntensity: 0.35,
  });
  const flagMat = new THREE.MeshStandardMaterial({ map: flagTex, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.92, metalness: 0, color: 0xfff4e2, envMapIntensity: 0.2 });
  const pennantMat = new THREE.MeshStandardMaterial({ map: pennantTex, side: THREE.DoubleSide, roughness: 0.86, metalness: 0, color: 0xffe9cf, envMapIntensity: 0.25 });

  return finishShip({ group, B, M, hullTex, deckTex, sailTex, flagTex, pennantTex, sailMat, flagMat, pennantMat, sunDir, opts });
}

// ============================================================
//  Helper geometry builders (static parts)
// ============================================================
function gridGeo(nu, nv, posFn, uvFn, flip = false) {
  // generic indexed grid, nu/nv segments -> (nu+1)*(nv+1) verts
  const verts = [], uvs = [], idx = [];
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      const u = i / nu, v = j / nv;
      const p = posFn(u, v);
      verts.push(p.x, p.y, p.z);
      const t = uvFn(u, v); uvs.push(t[0], t[1]);
    }
  }
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
      if (!flip) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function ribbonBand(bucket, v0, v1, offset, z0, z1, nz, colorUV = 1) {
  for (const side of [-1, 1]) {
    const verts = [], uvs = [], idx = [];
    for (let i = 0; i <= nz; i++) {
      const z = lerp(z0, z1, i / nz);
      const p0 = hullPoint(z, v0, side, offset), p1 = hullPoint(z, v1, side, offset);
      verts.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
      const u = (z - z0) * 0.2;
      uvs.push(u, 0, u, 1);
    }
    for (let i = 0; i < nz; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      if (side > 0) idx.push(a, b, c, b, d, c);
      else idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    bucket.add(g);
  }
}

function hullCurveAtV(v, offset, side, z0, z1, n = 36) {
  const pts = [];
  for (let i = 0; i <= n; i++) pts.push(hullPoint(lerp(z0, z1, i / n), v, side, offset));
  return pts;
}

function archShape(w, h) {
  const r = w / 2, top = h / 2 - r;
  const s = new THREE.Shape();
  s.moveTo(-r, -h / 2);
  s.lineTo(r, -h / 2);
  s.lineTo(r, top);
  s.absarc(0, top, r, 0, Math.PI, false);
  s.lineTo(-r, -h / 2);
  return s;
}

function archPanelGeo(w, h) {
  const shape = archShape(w, h);
  const g = new THREE.ShapeGeometry(shape, 10);
  const pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, clamp(pos.getX(i) / w + 0.5, 0, 1), clamp(pos.getY(i) / h + 0.5, 0, 1));
  }
  uv.needsUpdate = true;
  return g;
}

// local panel faces +Z. matrix places it.
function addArchWindow(B, matrix, w, h, kind = 1) {
  const shapeGeo = archPanelGeo(w, h);
  B[kind === 1 ? 'win1' : 'win2'].add(shapeGeo, matrix.clone().multiply(composeM(0, 0, 0.012)));
  const r = w / 2, top = h / 2 - r, R = r + 0.045;
  const L2W = (x, y, z = 0.04) => V3(x, y, z).applyMatrix4(matrix);
  const outline = [];
  outline.push(L2W(-R, -h / 2 - 0.015));
  outline.push(L2W(-R, top));
  for (let k = 1; k <= 8; k++) { const a = Math.PI - (k / 8) * Math.PI; outline.push(L2W(Math.cos(a) * R, top + Math.sin(a) * R)); }
  outline.push(L2W(R, -h / 2 - 0.015));
  addTube(B.gold, outline, 0.043, 6, 22);
  addRope(B.gold, L2W(-R - 0.07, -h / 2 - 0.04, 0.05), L2W(R + 0.07, -h / 2 - 0.04, 0.05), 0.048, 0, 6);
  const mull = [];
  mull.push([L2W(0, -h / 2 + 0.02, 0.038), L2W(0, h / 2 - 0.02, 0.038)]);
  for (const f of [0.34, 0.64]) {
    const y = -h / 2 + h * f;
    const half = Math.min(r - 0.02, Math.sqrt(Math.max(0, r * r - Math.pow(Math.max(0, y - top), 2))) - 0.02);
    if (half > 0.03) mull.push([L2W(-half, y, 0.038), L2W(half, y, 0.038)]);
  }
  mull.push([L2W(-r + 0.02, top, 0.038), L2W(r - 0.02, top, 0.038)]);
  for (const [a, b] of mull) addRope(B.iron, a, b, 0.024, 0, 5);
}

function addDoor(B, matrix, w, h, opts = {}) {
  const panelMat = opts.mat || 'red';
  B[panelMat].add(archPanelGeo(w, h), matrix.clone().multiply(composeM(0, 0, 0.025)));
  const r = w / 2, top = h / 2 - r, R = r + 0.065;
  const L2W = (x, y, z = 0.06) => V3(x, y, z).applyMatrix4(matrix);
  const outline = [];
  outline.push(L2W(-R, -h / 2 - 0.02)); outline.push(L2W(-R, top));
  for (let k = 1; k <= 8; k++) { const a = Math.PI - (k / 8) * Math.PI; outline.push(L2W(Math.cos(a) * R, top + Math.sin(a) * R)); }
  outline.push(L2W(R, -h / 2 - 0.02));
  addTube(B.gold, outline, 0.055, 6, 22);
  addRope(B.gold, L2W(-R - 0.08, -h / 2 - 0.05, 0.06), L2W(R + 0.08, -h / 2 - 0.05, 0.06), 0.055, 0, 6);
  // panel seams & iron straps
  addRope(B.iron, L2W(0, -h / 2 + 0.03, 0.06), L2W(0, top + r - 0.06, 0.06), 0.035, 0, 5);
  for (const f of [0.18, 0.62]) {
    const y = -h / 2 + h * f;
    addRope(B.iron, L2W(-r + 0.06, y, 0.08), L2W(-0.02, y, 0.08), 0.034, 0, 5);
    addRope(B.iron, L2W(0.02, y, 0.08), L2W(r - 0.06, y, 0.08), 0.034, 0, 5);
  }
  for (const sx of [-1, 1]) {
    const knob = new THREE.SphereGeometry(0.055, 10, 8);
    B.gold.add(knob, matrix.clone().multiply(composeM(sx * 0.08, -0.05, 0.11)));
  }
}

// Outward-facing frame on the hull side at (z, v). Local X=outward, Y=up along hull, Z=X×Y.
function hullFrame(z, v, side, offset = 0.03) {
  const P = hullPoint(z, v, side, offset);
  const p0 = hullPoint(z - 0.06, v, side, 0), p1 = hullPoint(z + 0.06, v, side, 0);
  const tx = (p1.x - p0.x) / 0.12;
  const out = V3(side, 0, -tx * side).normalize();
  const pD = hullPoint(z, Math.max(0, v - 0.04), side, 0), pU = hullPoint(z, Math.min(1, v + 0.04), side, 0);
  let up = pU.sub(pD).normalize();
  up.addScaledVector(out, -up.dot(out)).normalize();
  const zAxis = out.clone().cross(up).normalize();
  const yAxis = zAxis.clone().cross(out).normalize();
  return basisM(P.x, P.y, P.z, out, yAxis, zAxis);
}

function addSpar(bucket, a, b, r0, r1, radial = 10) {
  addSparMatrix(bucket, a, b, r0, r1, radial);
}

function addBand(bucket, center, dir, radius, halfH = 0.08, radial = 12) {
  const geo = new THREE.CylinderGeometry(radius, radius, halfH * 2, radial, 1, true);
  const q = new THREE.Quaternion().setFromUnitVectors(YUP, dir.clone().normalize());
  const m = new THREE.Matrix4().compose(center, q, V3(1, 1, 1));
  bucket.add(geo, m);
}

// variable-radius tube following a curve (figurehead, mermaid tail, etc.)
function taperedTubeGeo(points, radii, radial = 10, segs = 24) {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  const frames = curve.computeFrenetFrames(segs, false);
  const verts = [], uvs = [], idx = [];
  const nr = radii.length;
  const radAt = (t) => {
    const f = t * (nr - 1), i = Math.min(nr - 2, Math.floor(f)), s = f - i;
    return lerp(radii[i], radii[i + 1], s);
  };
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const p = curve.getPointAt(t);
    const N = frames.normals[i], Bn = frames.binormals[i];
    const r = radAt(t);
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const cx = Math.cos(a) * r, sy = Math.sin(a) * r;
      verts.push(p.x + N.x * cx + Bn.x * sy, p.y + N.y * cx + Bn.y * sy, p.z + N.z * cx + Bn.z * sy);
      uvs.push(j / radial, t * 6);
    }
  }
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j, b = a + 1, c = a + radial + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ============================================================
//  Finish: build meshes, rig + dynamic systems
// ============================================================
function finishShip(ctx) {
  const { group, B, M, hullTex, deckTex, sailTex, flagTex, pennantTex, sailMat, flagMat, pennantMat, sunDir, opts } = ctx;

  // ---------------- 1. HULL SHELL ----------------
  {
    const zSeg = 72, sSeg = 34;
    const shell = gridGeo(sSeg, zSeg,
      (u, v) => {
        const s = u * 2 - 1, z = lerp(-13.4, 13.45, v);
        const sv = Math.abs(s), side = s < 0 ? -1 : 1;
        return V3(side * hullX(z, sv), hullY(z, sv), z);
      },
      (u, v) => { const s = Math.abs(u * 2 - 1), z = lerp(-13.4, 13.45, v); return [(z + 13.4) * 0.19, s * 2.35]; },
      true
    );
    // verify winding: ensure normals point outward on starboard mid-side
    {
      const n = shell.attributes.normal, p = shell.attributes.position, idx = shell.index;
      let found = false;
      for (let k = 0; k < idx.count; k += 3) {
        const ia = idx.getX(k);
        const px = p.getX(ia), py = p.getY(ia), pz = p.getZ(ia);
        if (px > 4.0 && py > 1.5 && py < 3.0 && Math.abs(pz) < 1.5) {
          if (n.getX(ia) < 0) {
            // flip all triangles
            const arr = idx.array;
            for (let q = 0; q < arr.length; q += 3) { const tmp = arr[q + 1]; arr[q + 1] = arr[q + 2]; arr[q + 2] = tmp; }
            shell.computeVertexNormals();
          }
          found = true; break;
        }
      }
    }
    B.hull.add(shell);
    // keel + stem post
    const stemPts = [];
    for (let i = 0; i <= 26; i++) { const z = lerp(-13.2, 13.45, i / 26); stemPts.push(V3(0, shipKeel(z) - 0.12, z)); }
    stemPts.push(V3(0, 1.3, 13.52)); stemPts.push(V3(0, 2.7, 13.48));
    addTube(B.trim, stemPts, 0.19, 8, 50);
    // stern post + rudder
    addSpar(B.trim, V3(0, -1.4, -13.52), V3(0, 1.2, -13.6), 0.26, 0.22, 10);
    const rudderShape = new THREE.Shape();
    rudderShape.moveTo(-0.25, 0.1); rudderShape.lineTo(0.55, 0.1); rudderShape.lineTo(0.85, -1.6); rudderShape.lineTo(-0.15, -1.8); rudderShape.closePath();
    const rud = new THREE.ExtrudeGeometry(rudderShape, { depth: 0.18, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2 });
    B.trim.add(rud, basisM(-0.09, 1.35, -13.7, V3(0, 0, 1), V3(-1, 0, 0), V3(0, 1, 0)).multiply(composeM(0, 0, 0)));
    // transom closure (flat stern face)
    const tGeo = gridGeo(12, 20,
      (u, v) => { const sv = v, x = (u * 2 - 1) * hullX(-13.4, sv); return V3(x, hullY(-13.4, sv), -13.42); },
      (u, v) => [(u * 2 - 1) * 1.4 + 0.5, v * 1.9],
      false
    );
    B.hull.add(tGeo);
  }

  // ---------------- 2. HULL TRIM, WALES, BALUSTRADE ----------------
  // Gilded broadside nameplate: "DeepSeek 1214" conforming to the hull curve on both sides
  {
    const letterTex = makeHullLetteringTexture();
    letterTex.anisotropy = 8;
    const letterMat = new THREE.MeshStandardMaterial({
      map: letterTex, transparent: true, alphaTest: 0.025, roughness: 0.42, metalness: 0.32,
      emissive: 0xffc36a, emissiveMap: letterTex, emissiveIntensity: 0.58, envMapIntensity: 1.2,
      side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, depthWrite: false,
    });
    const z0 = -10.85, z1 = -0.55, v0 = 0.585, v1 = 0.782, off = 0.125;
    for (const side of [-1, 1]) {
      const nu = 34, nv = 4;
      const decal = gridGeo(nu, nv, (u, vr) => {
        // Starboard (viewed from +X): bow is on the viewer's left, so u runs bow -> stern.
        // Port (viewed from -X): stern is on the viewer's left, so u runs stern -> bow.
        const z = side > 0 ? lerp(z1, z0, u) : lerp(z0, z1, u);
        const v = lerp(v0, v1, vr);
        return hullPoint(z, v, side, off);
      }, (u, vr) => [u, vr], false);
      const mesh = new THREE.Mesh(decal, letterMat);
      mesh.name = side > 0 ? 'hull-lettering-starboard' : 'hull-lettering-port';
      mesh.castShadow = false; mesh.receiveShadow = false;
      mesh.renderOrder = 2;
      group.add(mesh);
    }
  }
  {
    // painted crimson gun stripe and gold inlay
    ribbonBand(B.red, 0.665, 0.735, 0.045, -12.9, 11.9, 60);
    ribbonBand(B.trim, 0.725, 0.752, 0.052, -12.9, 11.9, 60);
    // wales
    for (const side of [-1, 1]) {
      addTube(B.trim, hullCurveAtV(0.945, 0.055, side, -13.3, 12.9, 46), 0.105, 7, 96);
      addTube(B.trim, hullCurveAtV(0.555, 0.02, side, -13.1, 12.2, 46), 0.12, 7, 96);
      addTube(B.gold, hullCurveAtV(0.756, 0.07, side, -12.85, 11.85, 46), 0.028, 5, 96);
      addTube(B.trim, hullCurveAtV(0.995, 0.045, side, -13.35, 13.1, 46), 0.115, 8, 96);
      // thin gold sheer highlight
      addTube(B.gold, hullCurveAtV(0.978, 0.115, side, -12.7, 12.6, 40), 0.022, 5, 88);
      // lower gold line above water
      addTube(B.gold, hullCurveAtV(0.602, 0.065, side, -11.8, 7.5, 34), 0.022, 5, 70);
    }
  }
  // balustrade along the sheer
  {
    const zStart = -13.15, zEnd = 12.8;
    const latheProfile = [[0.042, 0], [0.07, 0.035], [0.055, 0.09], [0.038, 0.16], [0.062, 0.30], [0.036, 0.45], [0.05, 0.56], [0.06, 0.66], [0.075, 0.70]];
    const balGeo = latheGeo(latheProfile.map(p => [p[0], p[1] * 1.04]), 8);
    for (const side of [-1, 1]) {
      const base = [], hand = [], mid = [];
      const nSeg = 34;
      for (let i = 0; i <= nSeg; i++) {
        const z = lerp(zStart, zEnd, i / nSeg);
        const x = side * (hullX(z, 1) + 0.025), y = shipSheer(z) + 0.06;
        base.push(V3(x, y, z));
        hand.push(V3(x + side * 0.005, y + 0.80, z));
        mid.push(V3(x + side * 0.004, y + 0.40, z));
      }
      addTube(B.rail, hand, 0.078, 8, 120);
      addTube(B.rail, mid, 0.032, 5, 110);
      // balusters
      let count = 38;
      for (let i = 0; i <= count; i++) {
        const z = lerp(zStart + 0.1, zEnd - 0.1, i / count);
        const x = side * (hullX(z, 1) + 0.025), y = shipSheer(z) + 0.07;
        B.rail.add(balGeo, composeM(x, y, z));
      }
      // newel posts + gold finials
      const postZ = [-12.6, -9.6, -6.6, -3.6, -0.2, 3.2, 6.6, 9.8, 12.2];
      for (const pz of postZ) {
        const x = side * (hullX(pz, 1) + 0.025), y = shipSheer(pz);
        addSpar(B.rail, V3(x, y, pz), V3(x, y + 0.98, pz), 0.088, 0.075, 8);
        B.gold.add(new THREE.SphereGeometry(0.105, 10, 8), composeM(x, y + 1.04, pz));
        // turned collar
        B.trim.add(new THREE.CylinderGeometry(0.12, 0.12, 0.08, 10), composeM(x, y + 0.88, pz));
      }
    }
  }

  // ---------------- 3. DECKS ----------------
  const DECKS = [
    { name: 'waist', z0: -5.4, z1: 6.85, y: 3.30, inset: 0.20 },
    { name: 'fore', z0: 6.85, z1: 12.25, y: 4.12, inset: 0.17 },
    { name: 'quarter', z0: -10.3, z1: -5.4, y: 4.95, inset: 0.18 },
    { name: 'poop', z0: -13.28, z1: -10.3, y: 5.72, inset: 0.16 },
  ];
  for (const d of DECKS) {
    const g = gridGeo(16, 26,
      (u, v) => {
        const z = lerp(d.z0, d.z1, v);
        const hw = Math.max(0.03, hullHalfAtY(z, d.y) - d.inset);
        const x = (u * 2 - 1) * hw;
        const camber = 0.07 * (1 - Math.pow(x / hw, 2));
        return V3(x, d.y + camber, z);
      },
      (u, v) => {
        const z = lerp(d.z0, d.z1, v);
        const hw = Math.max(0.03, hullHalfAtY(z, d.y) - d.inset);
        const x = (u * 2 - 1) * hw;
        return [x / 3.35 + 0.37, z / 7.4 + 0.13];
      },
      false
    );
    // make sure deck normals face up
    {
      const n = g.attributes.normal;
      if (n.getY(0) < 0) {
        const idx = g.index.array;
        for (let q = 0; q < idx.length; q += 3) { const t = idx[q + 1]; idx[q + 1] = idx[q + 2]; idx[q + 2] = t; }
        g.index.needsUpdate = true; g.computeVertexNormals();
      }
    }
    B.deck.add(g);
  }

  // deck edge trim strips & waterways along inner bulwark
  for (const zPair of [[-12.9, -10.4, 5.72], [-10.2, -5.5, 4.95], [-5.3, 6.75, 3.30], [6.95, 12.0, 4.12]]) {
    const [za, zb, yy] = zPair;
    for (const side of [-1, 1]) {
      const pts = [];
      for (let i = 0; i <= 18; i++) {
        const z = lerp(za, zb, i / 18);
        const hw = Math.max(0.05, hullHalfAtY(z, yy) - 0.20);
        pts.push(V3(side * (hw - 0.02), yy + 0.045, z));
      }
      addTube(B.trim, pts, 0.06, 5, 44);
    }
  }

  // ---------------- 4. BULKHEADS, DOORS, WINDOWS, STAIRS ----------------
  function bulkhead(z, y0, y1, facing, nz = 8) {
    const cy = (y0 + y1) / 2, ch = y1 - y0;
    const g = gridGeo(10, 6,
      (u, v) => {
        const y = lerp(y0, y1, v);
        const hw = Math.max(0.1, hullHalfAtY(z, y) - 0.18);
        return V3((u * 2 - 1) * hw, y, z + facing * 0.015);
      },
      (u, v) => [(u * 2 - 1) * 1.6 + 0.5, v * 1.2 + 0.2],
      facing < 0
    );
    // fix normals toward facing
    {
      const n = g.attributes.normal;
      if (n.getZ(0) * facing < 0) {
        const idx = g.index.array;
        for (let q = 0; q < idx.length; q += 3) { const t = idx[q + 1]; idx[q + 1] = idx[q + 2]; idx[q + 2] = t; }
        g.index.needsUpdate = true; g.computeVertexNormals();
      }
    }
    B.hull.add(g);
    // gold railing / trim along bulkhead top
    const hwTop = Math.max(0.1, hullHalfAtY(z, y1) - 0.2);
    addRope(B.gold, V3(-hwTop, y1 - 0.06, z + facing * 0.08), V3(hwTop, y1 - 0.06, z + facing * 0.08), 0.055, 0, 6);
    addRope(B.trim, V3(-hwTop, y0 + 0.14, z + facing * 0.075), V3(hwTop, y0 + 0.14, z + facing * 0.075), 0.075, 0, 6);
    return cy;
  }
  // face matrix helper for bulkheads: local +Z faces along facing * Z
  const faceZ = (x, y, z, facing) => composeM(x, y, z, 0, facing > 0 ? 0 : Math.PI, 0);

  // Forecastle break wall (faces -Z toward waist/camera)
  bulkhead(6.85, 3.30, 4.12, -1);
  {
    const z = 6.85 - 0.07;
    const hw = hullHalfAtY(6.85, 3.9) - 0.35;
    addDoor(B, faceZ(0, 3.70, z, -1), 0.98, 0.80, { mat: 'red' });
    addArchWindow(B, faceZ(1.95, 3.74, z, -1), 0.48, 0.50, 2);
    addArchWindow(B, faceZ(-1.95, 3.74, z, -1), 0.48, 0.50, 1);
    // gold pilasters
    for (const px of [-1.28, 1.28]) {
      addSpar(B.gold, V3(px, 3.32, z + 0.02), V3(px, 4.03, z + 0.02), 0.065, 0.055, 8);
      B.gold.add(new THREE.SphereGeometry(0.09, 10, 8), composeM(px, 4.05, z + 0.02));
    }
  }
  // Quarterdeck break wall (faces +Z toward waist)
  bulkhead(-5.4, 3.30, 4.95, 1);
  {
    const z = -5.4 + 0.075;
    addDoor(B, faceZ(0, 4.12, z, 1), 1.55, 1.58, { mat: 'red' });
    addArchWindow(B, faceZ(2.45, 4.15, z, 1), 0.52, 0.62, 1);
    addArchWindow(B, faceZ(-2.45, 4.15, z, 1), 0.52, 0.62, 2);
    // framework panels
    for (const px of [-1.12, 1.12, 3.1, -3.1]) addSpar(B.trim, V3(px, 3.32, z + 0.01), V3(px, 4.86, z + 0.01), 0.07, 0.06, 8);
    // hanging lantern brackets
  }
  // Poop break wall (faces +Z)
  bulkhead(-10.3, 4.95, 5.72, 1);
  {
    const z = -10.3 + 0.07;
    addDoor(B, faceZ(0, 5.33, z, 1), 0.88, 0.70, { mat: 'trim' });
    addArchWindow(B, faceZ(1.75, 5.38, z, 1), 0.42, 0.42, 2);
    addArchWindow(B, faceZ(-1.75, 5.38, z, 1), 0.42, 0.42, 1);
  }

  // Stairs
  function addStairs(x, zBottom, zTop, yBottom, yTop, width, steps, outerSide) {
    const totalRun = Math.abs(zTop - zBottom), totalRise = yTop - yBottom;
    const run = totalRun / steps, rise = totalRise / steps;
    const dirZ = Math.sign(zTop - zBottom);
    for (let i = 0; i < steps; i++) {
      const zc = zBottom + dirZ * run * (i + 0.5);
      const yc = yBottom + rise * (i + 1) - 0.04;
      B.deck.addM(new THREE.BoxGeometry(width, 0.085, run + 0.04), x, yc, zc);
      // riser trim
      B.trim.addM(new THREE.BoxGeometry(width - 0.06, rise - 0.05, 0.04), x, yc - rise * 0.45, zc - dirZ * run * 0.46);
    }
    // side stringers
    const len = Math.hypot(totalRun, totalRise);
    const ang = Math.atan2(totalRise, totalRun) * (dirZ < 0 ? -1 : 1);
    for (const sx of [-1, 1]) {
      const sm = composeM(x + sx * (width / 2 + 0.02), (yBottom + yTop) / 2 - 0.14, (zBottom + zTop) / 2, ang, 0, 0);
      B.trim.add(new THREE.BoxGeometry(0.10, 0.34, len + 0.15), sm);
    }
    // newel posts + handrail on outer side
    const xo = x + outerSide * (width / 2 + 0.06);
    const zN0 = zBottom - dirZ * 0.15, zN1 = zTop + dirZ * 0.15;
    const postH = 1.02;
    for (const [pz, py] of [[zN0, yBottom], [zN1, yTop]]) {
      addLathe(B.rail, [[0.11, 0], [0.13, 0.06], [0.085, 0.18], [0.075, 0.55], [0.10, 0.82], [0.085, 0.94]], xo, py, pz, 0, 0, 0, 1, 1, 1, 8);
      B.gold.add(new THREE.SphereGeometry(0.12, 10, 8), composeM(xo, py + postH + 0.02, pz));
    }
    const top0 = V3(xo, yBottom + postH - 0.1, zN0), top1 = V3(xo, yTop + postH - 0.1, zN1);
    addRope(B.rail, top0, top1, 0.068, 0, 8);
    // balusters
    for (let i = 1; i < steps; i += 1) {
      const f = i / steps;
      const bz = lerp(zN0, zN1, f), by = lerp(yBottom, yTop, f);
      addLathe(B.rail, [[0.045, 0], [0.065, 0.05], [0.035, 0.17], [0.052, 0.34], [0.035, 0.50], [0.05, 0.62]], xo, by + rise * 0.55, bz, 0, 0, 0, 0.85, 0.85, 0.85, 6);
    }
  }
  for (const side of [-1, 1]) {
    addStairs(side * 2.78, -2.85, -5.4, 3.30, 4.95, 1.02, 8, side);
    addStairs(side * 2.58, 5.05, 6.85, 3.30, 4.12, 0.95, 4, side);
  }

  // ---------------- 5. STERN: TRANSOM GALLERY, CREST, QUARTER GALLERIES ----------------
  {
    const zBack = -13.46;
    // gold cornice lines across transom
    const yLines = [[5.42, 0.06], [6.70, 0.065], [3.98, 0.055]];
    for (const [yy, rad] of yLines) {
      const hw = Math.max(0.2, hullHalfAtY(-13.4, yy) - 0.10);
      addRope(B.gold, V3(-hw, yy, zBack), V3(hw, yy, zBack), rad, 0, 6);
    }
    // vertical gold pilasters
    for (const px of [-2.05, -1.98, 1.98, 2.05]) {
      addSpar(B.gold, V3(px, 4.05, zBack), V3(px, 6.68, zBack), 0.05, 0.05, 6);
    }
    // upper row of 5 glowing arched windows
    const wm = (x, y) => composeM(x, y, zBack - 0.02, 0, Math.PI, 0);
    for (let i = 0; i < 5; i++) {
      const x = (i - 2) * 0.79;
      addArchWindow(B, wm(x, 6.06), 0.54, 0.92, i % 2 === 0 ? 1 : 2);
    }
    // lower row of 3 larger windows
    for (let i = 0; i < 3; i++) {
      const x = (i - 1) * 1.22;
      addArchWindow(B, wm(x, 4.72), 0.66, 1.04, i % 2 === 0 ? 2 : 1);
    }
    // carved backing panels (dark wood) around windows
    for (const [px, py, pw, ph] of [[0, 5.5, 3.55, 0.16], [0, 4.12, 3.3, 0.13]]) {
      B.trim.add(new THREE.BoxGeometry(pw, ph, 0.10), composeM(px, py, zBack + 0.0, 0, 0, 0));
    }
    // large carved gold crest on taffrail
    const crest = new THREE.Shape();
    crest.moveTo(0, -0.55);
    crest.bezierCurveTo(0.28, -0.32, 0.62, -0.38, 0.85, -0.1);
    crest.bezierCurveTo(0.62, -0.06, 0.52, 0.12, 0.62, 0.36);
    crest.bezierCurveTo(0.34, 0.28, 0.2, 0.42, 0.26, 0.7);
    crest.bezierCurveTo(0.1, 0.6, 0.04, 0.72, 0, 0.95);
    crest.bezierCurveTo(-0.04, 0.72, -0.1, 0.6, -0.26, 0.7);
    crest.bezierCurveTo(-0.2, 0.42, -0.34, 0.28, -0.62, 0.36);
    crest.bezierCurveTo(-0.52, 0.12, -0.62, -0.06, -0.85, -0.1);
    crest.bezierCurveTo(-0.62, -0.38, -0.28, -0.32, 0, -0.55);
    const crestGeo = new THREE.ExtrudeGeometry(crest, { depth: 0.12, bevelEnabled: true, bevelSize: 0.035, bevelThickness: 0.035, bevelSegments: 2, curveSegments: 12 });
    B.gold.add(crestGeo, composeM(0, 7.25, -13.64, 0, Math.PI, 0, 1.05, 1.05, 1.05));
    B.gold.add(new THREE.SphereGeometry(0.17, 12, 10), composeM(0, 8.28, -13.66));

    // quarter galleries — rounded bay bodies with windows on outer & aft faces
    for (const side of [-1, 1]) {
      const gz = -11.55, gy = 5.38;
      const hx = hullHalfAtY(gz, gy);
      const cx = side * (hx + 0.18);
      const body = new THREE.SphereGeometry(1, 20, 14);
      B.red.add(body, composeM(cx, gy, gz, 0, 0, 0, 0.62, 0.84, 1.42));
      // gold ribs wrapping bay
      for (const yy of [gy + 0.56, gy - 0.58]) {
        const pts = [];
        for (let k = 0; k <= 20; k++) {
          const a = (k / 20) * Math.PI * 2;
          const zz = gz + Math.cos(a) * 1.36;
          const rx = 0.62 * Math.abs(Math.sin(a));
          pts.push(V3(side * (hx + 0.22 + 0.35 * Math.sin(Math.abs(a)) + rx * 0.42), yy, zz));
        }
        addTube(B.gold, pts, 0.052, 6, 36, null, true);
      }
      // windows on outer side
      for (const wz of [gz + 0.55, gz - 0.48]) {
        const wmat = composeM(side * (hx + 0.82), gy + 0.02, wz, 0, side > 0 ? Math.PI / 2 : -Math.PI / 2, 0);
        addArchWindow(B, wmat, 0.44, 0.68, side > 0 ? 1 : 2);
      }
      // aft-facing window
      addArchWindow(B, composeM(side * (hx - 0.28), gy + 0.02, gz - 1.44), 0.38, 0.62, side > 0 ? 2 : 1);
      // fan crest on bay front
      addLathe(B.gold, [[0.0, 0], [0.16, 0.05], [0.14, 0.14], [0.05, 0.2], [0.08, 0.3], [0.0, 0.36]], cx + side * 0.32, gy + 0.72, gz + 1.1, 0, 0, 0, 1, 1, 1, 8);
    }
  }

  // ---------------- 6. BOW DETAILS: BOWSPRIT, HEAD RAILS, ANCHORS, FIGUREHEAD ----------------
  // bowsprit line: base (0,5.35,9.55) -> tip (0,9.98,23.05)
  const bspBase = V3(0, 5.30, 9.5), bspTip = V3(0, 9.98, 23.05);
  const bspAt = (z) => { const t = (z - bspBase.z) / (bspTip.z - bspBase.z); return V3(0, bspBase.y + (bspTip.y - bspBase.y) * t, z); };
  {
    addSpar(B.mast, bspBase, V3(0, 6.0, 11.2), 0.47, 0.43, 14);
    addSpar(B.mast, V3(0, 6.0, 11.2), V3(0, 8.1, 17.6), 0.42, 0.31, 12);
    addSpar(B.mast, V3(0, 8.1, 17.6), V3(0, 9.25, 21.1), 0.30, 0.22, 12);
    addSpar(B.mast, V3(0, 9.25, 21.1), bspTip, 0.21, 0.12, 10);
    // iron bands
    for (const zz of [11.4, 13.3, 17.7, 19.6, 21.1]) {
      const dir = bspAt(zz + 0.1).sub(bspAt(zz - 0.1)).normalize();
      const p = bspAt(zz);
      const r = Math.max(0.14, 0.44 - (zz - 11.2) * 0.032);
      addBand(B.iron, p, dir, r + 0.035, 0.09);
    }
    // bees (wooden block cluster under bowsprit around z=15.3)
    for (const sx of [-1, 0, 1]) {
      const p = bspAt(15.5);
      B.trim.addM(new THREE.BoxGeometry(0.18, 0.42, 0.85), sx * 0.34, p.y - 0.36, 15.5);
    }
    addRope(B.trim, V3(-0.5, bspAt(15.2).y - 0.16, 15.2), V3(0.5, bspAt(15.2).y - 0.16, 15.2), 0.07, 0, 6);
    addRope(B.trim, V3(-0.45, bspAt(15.9).y - 0.16, 15.9), V3(0.45, bspAt(15.9).y - 0.16, 15.9), 0.07, 0, 6);
    // bowsprit cap
    const cap = bspAt(21.0);
    B.gold.add(new THREE.CylinderGeometry(0.28, 0.30, 0.42, 12), composeM(0, cap.y, cap.z, Math.PI / 2 - 0.34, 0, 0));
    // gammoning / bow wraps
    for (let k = 0; k < 5; k++) {
      const zz = 10.7 + k * 0.24;
      const p = bspAt(zz);
      B.ropeDark.add(new THREE.TorusGeometry(0.50 - k * 0.012, 0.05, 6, 18), composeM(0, p.y - 0.05, zz, 0.0, 0, 0.05));
    }
    // head rails (curved) from bow to figurehead
    for (const side of [-1, 1]) {
      for (let row = 0; row < 3; row++) {
        const y0 = 5.95 - row * 0.28, z0 = 11.3 + row * 0.1;
        const pts = [
          V3(side * (hullHalfAtY(z0, y0) + 0.02), y0, z0),
          V3(side * (0.95 - row * 0.08), 6.25 - row * 0.25, 13.0 + row * 0.25),
          V3(side * (0.34 - row * 0.04), 6.72 - row * 0.22, 14.55 + row * 0.22),
          V3(side * 0.14, 6.95 - row * 0.2, 15.15 + row * 0.18),
        ];
        addTube(B.rail, pts, 0.075 - row * 0.012, 7, 18);
      }
      // cathead
      const cx0 = hullHalfAtY(11.6, 5.15);
      addSpar(B.trim, V3(side * (cx0 - 0.5), 5.05, 11.75), V3(side * (cx0 + 0.95), 5.62, 11.95), 0.16, 0.12, 9);
      B.gold.add(new THREE.SphereGeometry(0.16, 10, 8), composeM(side * (cx0 + 0.98), 5.65, 11.96));
    }
    // anchor on starboard bow (visible from hero angle)
    {
      const aM = basisM(2.95, 5.28, 11.62, V3(0, 0, 1), V3(0, 1, 0), V3(1, 0, 0)).multiply(composeM(0, 0, 0, 0, 0, -0.16));
      const addA = (geo, m) => B.iron.add(geo, aM.clone().multiply(m));
      addA(new THREE.TorusGeometry(0.18, 0.05, 7, 16), composeM(0, 0.08, 0, 0, 0, 0));
      addA(new THREE.CylinderGeometry(0.085, 0.11, 2.45, 8), composeM(0, -1.18, 0));
      addA(new THREE.CylinderGeometry(0.075, 0.075, 1.55, 8), composeM(0, -0.35, 0, Math.PI / 2, 0, 0));
      addA(new THREE.SphereGeometry(0.12, 8, 6), composeM(0, -0.35, 0.8));
      addA(new THREE.SphereGeometry(0.12, 8, 6), composeM(0, -0.35, -0.8));
      const arms = [V3(-0.98, -1.9, 0), V3(-0.62, -2.35, 0), V3(0, -2.55, 0), V3(0.62, -2.35, 0), V3(0.98, -1.9, 0)];
      const ag = tubeGeo(arms, 0.085, 8, 24);
      addA(ag, composeM(0, 0, 0));
      for (const sx of [-1, 1]) {
        const fl = new THREE.ConeGeometry(0.27, 0.62, 4);
        addA(fl, composeM(sx * 1.02, -1.68, 0, 0, 0, sx * -0.5, 1, 1, 0.38));
      }
      // anchor cable up to cathead
      addRope(B.ropeHemp, V3(2.95, 5.36, 11.62), V3(3.35, 5.62, 11.95), 0.055, 0.0, 6);
      addRope(B.ropeHemp, V3(2.95, 5.36, 11.62), V3(1.0, 5.35, 11.2), 0.048, -0.25, 5);
    }
    // port-side anchor (mostly hidden but adds symmetry if camera orbits)
    {
      const aM = basisM(-2.95, 5.28, 11.62, V3(0, 0, 1), V3(0, 1, 0), V3(1, 0, 0)).multiply(composeM(0, 0, 0, 0, 0, -0.16));
      const addA = (geo, m) => B.iron.add(geo, aM.clone().multiply(m));
      addA(new THREE.TorusGeometry(0.18, 0.05, 7, 16), composeM(0, 0.08, 0, 0, 0, 0));
      addA(new THREE.CylinderGeometry(0.085, 0.11, 2.45, 8), composeM(0, -1.18, 0));
      addA(new THREE.CylinderGeometry(0.075, 0.075, 1.55, 8), composeM(0, -0.35, 0, Math.PI / 2, 0, 0));
      const arms = [V3(-0.98, -1.9, 0), V3(-0.62, -2.35, 0), V3(0, -2.55, 0), V3(0.62, -2.35, 0), V3(0.98, -1.9, 0)];
      addA(tubeGeo(arms, 0.085, 8, 24), composeM(0, 0, 0));
      for (const sx of [-1, 1]) addA(new THREE.ConeGeometry(0.27, 0.62, 4), composeM(sx * 1.02, -1.68, 0, 0, 0, sx * -0.5, 1, 1, 0.38));
    }
    // ---- gilded winged siren figurehead ----
    {
      // gilded stem sheath rising from bow
      addTube(B.gold, [V3(0, 4.35, 12.92), V3(0, 5.3, 13.18), V3(0, 6.25, 13.55), V3(0, 7.1, 14.05)], 0.21, 10, 26);
      // curled tail sweeping down the stem
      B.gold.add(taperedTubeGeo([V3(0, 6.45, 13.72), V3(0, 5.95, 13.55), V3(0, 5.3, 13.18), V3(0, 4.55, 12.86), V3(0, 3.75, 12.86), V3(0, 3.1, 13.15), V3(0, 2.9, 13.5)], [0.33, 0.36, 0.36, 0.30, 0.22, 0.13, 0.06], 12, 34));
      // torso (leaning forward)
      B.gold.add(taperedTubeGeo([V3(0, 6.5, 13.8), V3(0, 6.96, 14.06), V3(0, 7.45, 14.48), V3(0, 7.84, 14.96), V3(0, 8.04, 15.32)], [0.32, 0.38, 0.36, 0.31, 0.24], 12, 26));
      // head
      B.gold.add(new THREE.SphereGeometry(0.27, 16, 12), composeM(0, 8.24, 15.45, 0.25, 0, 0, 0.86, 1.08, 1.0));
      // small crown / diadem
      const crown = new THREE.ConeGeometry(0.18, 0.26, 6);
      B.gold.add(crown, composeM(0, 8.60, 15.30, -0.15, 0, 0, 1.15, 1.2, 1.15));
      // flowing hair curls
      for (const [sx, yo, len] of [[-0.16, 0.05, 1.25], [0.16, 0.06, 1.3], [0.0, 0.12, 1.42]]) {
        const pts = [V3(sx * 0.5, 8.48 + yo, 15.32), V3(sx * 1.45, 8.78 + yo, 14.88), V3(sx * 2.08, 8.72 + yo, 14.22), V3(sx * 1.78, 8.40 + yo, 13.62 + (1.42 - len) * 0.6)];
        B.gold.add(taperedTubeGeo(pts, [0.12, 0.125, 0.095, 0.035], 8, 16));
      }
      // arms reaching forward along the head rails
      for (const side of [-1, 1]) {
        B.gold.add(taperedTubeGeo([V3(side * 0.25, 7.90, 14.88), V3(side * 0.45, 7.86, 15.28), V3(side * 0.40, 7.78, 15.72), V3(side * 0.30, 7.88, 16.04)], [0.11, 0.105, 0.085, 0.065], 9, 18));
        B.gold.add(new THREE.SphereGeometry(0.085, 10, 8), composeM(side * 0.30, 7.89, 16.07));
        // carved wing sweeping back/up
        const shape = new THREE.Shape();
        shape.moveTo(0, 0.12);
        shape.bezierCurveTo(0.5, 0.82, 1.25, 1.25, 2.2, 1.12);
        shape.bezierCurveTo(2.02, 0.9, 2.12, 0.72, 2.38, 0.58);
        shape.bezierCurveTo(1.98, 0.58, 1.86, 0.4, 2.06, 0.2);
        shape.bezierCurveTo(1.66, 0.33, 1.5, 0.16, 1.62, -0.04);
        shape.bezierCurveTo(1.16, 0.08, 0.72, -0.04, 0, 0.12);
        const wingGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.11, bevelEnabled: true, bevelSize: 0.035, bevelThickness: 0.035, bevelSegments: 2, curveSegments: 10 });
        const xAxis = V3(side * 0.52, 0.24, -0.82).normalize();
        let yAxis = V3(side * 0.12, 0.94, 0.32).normalize();
        yAxis.addScaledVector(xAxis, -yAxis.dot(xAxis)).normalize();
        const zAxis = xAxis.clone().cross(yAxis).normalize();
        const wm = basisM(side * 0.18, 7.84, 14.68, xAxis, yAxis, zAxis);
        B.gold.add(wingGeo, wm);
        // feather ridge lines on wing
        for (const off of [0.26, 0.56]) {
          const pts = [V3(0.35, 0.32 + off * 0.4, 0.14), V3(0.95, 0.55 + off * 0.55, 0.14), V3(1.55, 0.68 + off * 0.5, 0.14), V3(1.95 - off * 0.25, 0.72 + off * 0.38, 0.14)];
          for (const p of pts) p.applyMatrix4(wm);
          addTube(B.trim, pts, 0.028, 5, 16);
        }
      }
      // bow scroll volutes on both sides
      for (const side of [-1, 1]) {
        const zz = 12.3, yy = 6.15;
        const hx = hullHalfAtY(zz, yy);
        const tor = new THREE.TorusGeometry(0.34, 0.085, 7, 22, 4.8);
        B.gold.add(tor, composeM(side * (hx + 0.08), yy, zz, 0, side * Math.PI / 2 + 0.2, 0.6));
        const pts = [];
        for (let i = 0; i <= 12; i++) {
          const t = i / 12;
          pts.push(hullPoint(lerp(8.9, 12.35, t), 0.93 + 0.03 * Math.sin(t * 9), side, 0.085));
        }
        addTube(B.gold, pts, 0.05, 6, 26);
      }
    }
  }

  // ---------------- 7. GUN PORTS & CANNONS ----------------
  const CANNON_PROFILE = [[0.0, -1.12], [0.075, -1.14], [0.14, -1.08], [0.105, -0.99], [0.16, -0.93], [0.25, -0.86], [0.265, -0.74], [0.24, -0.45], [0.222, 0.22], [0.21, 0.60], [0.238, 0.67], [0.238, 0.78], [0.208, 0.81], [0.202, 1.07], [0.246, 1.12], [0.246, 1.25], [0.17, 1.26], [0.112, 1.18], [0.098, 0.95], [0.0, 0.92]];
  const cannonGeo = latheGeo(CANNON_PROFILE, 12).rotateZ(-Math.PI / 2);
  {
    const portZ = [-4.55, -1.62, 1.31, 4.24, 7.17, 9.55];
    const vC = 0.842;
    for (const side of [-1, 1]) {
      for (const z of portZ) {
        if (side < 0 && z === 9.55) continue; // keep rigging-ish geometry lighter on hidden side
        const Fm = hullFrame(z, vC, side, 0.035);
        const mul = (m) => Fm.clone().multiply(m);
        // dark opening
        const opening = new THREE.PlaneGeometry(0.98, 0.62).rotateY(Math.PI / 2);
        B.black.add(opening, mul(composeM(0.035, 0, 0)));
        // frame
        B.trim.add(new THREE.BoxGeometry(0.11, 0.10, 1.18), mul(composeM(0.04, 0.36, 0)));
        B.trim.add(new THREE.BoxGeometry(0.11, 0.10, 1.18), mul(composeM(0.04, -0.36, 0)));
        B.trim.add(new THREE.BoxGeometry(0.11, 0.82, 0.10), mul(composeM(0.04, 0, 0.54)));
        B.trim.add(new THREE.BoxGeometry(0.11, 0.82, 0.10), mul(composeM(0.04, 0, -0.54)));
        // open crimson lid hinged above the port
        const hingeM = Fm.clone().multiply(composeM(0.075, 0.375, 0, 0, 0, 2.32));
        B.red.add(new THREE.BoxGeometry(0.075, 0.68, 1.10), hingeM.clone().multiply(composeM(0, -0.34, 0)));
        B.gold.add(new THREE.BoxGeometry(0.034, 0.43, 0.84), hingeM.clone().multiply(composeM(0.054, -0.34, 0)));
        B.trim.add(new THREE.BoxGeometry(0.09, 0.07, 1.10), hingeM.clone().multiply(composeM(0, -0.685, 0)));
        B.trim.add(new THREE.BoxGeometry(0.09, 0.68, 0.085), hingeM.clone().multiply(composeM(0, -0.34, 0.5)));
        B.trim.add(new THREE.BoxGeometry(0.09, 0.68, 0.085), hingeM.clone().multiply(composeM(0, -0.34, -0.5)));
        // iron hinge barrels
        const hgeo = new THREE.CylinderGeometry(0.045, 0.045, 0.19, 8).rotateX(Math.PI / 2);
        B.iron.add(hgeo, mul(composeM(0.075, 0.385, 0.34)));
        B.iron.add(hgeo, mul(composeM(0.075, 0.385, -0.34)));
        // barrel
        const barrelM = mul(composeM(0.50, -0.06, 0, 0, 0, -0.028, 0.86, 0.86, 0.86));
        B.bronze.add(cannonGeo, barrelM);
        // carriage glimpsed inside
        B.trim.add(new THREE.BoxGeometry(1.05, 0.46, 0.62), mul(composeM(-0.36, -0.38, 0)));
        // rope ring at muzzle for detail
        B.ropeDark.add(new THREE.TorusGeometry(0.125, 0.032, 5, 12), mul(composeM(0.50 + 1.26 * 0.86, -0.06 - 0.028 * 1.08, 0, 0, Math.PI / 2, -0.028)));
      }
    }
  }

  // ---------------- 8. DECK STRUCTURES & PROPS ----------------
  const PUFF = new THREE.Vector3();
  const lanterns = []; // {pos, scale, halo, phase}

  // --- barrels ---
  const barrelGeo = latheGeo([[0, 0], [0.285, 0], [0.34, 0.10], [0.405, 0.33], [0.43, 0.54], [0.405, 0.75], [0.34, 0.98], [0.285, 1.08], [0.0, 1.08]], 14);
  const barrelProf = [[0, 0.0], [0.285, 0.0], [0.34, 0.10], [0.405, 0.33], [0.43, 0.54], [0.405, 0.75], [0.34, 0.98], [0.285, 1.08], [0.0, 1.08]];
  const barrelR = (y) => { for (let i = 0; i < barrelProf.length - 1; i++) { if (y >= barrelProf[i][1] && y <= barrelProf[i + 1][1]) { const t = (y - barrelProf[i][1]) / (barrelProf[i + 1][1] - barrelProf[i][1]); return lerp(barrelProf[i][0], barrelProf[i + 1][0], t); } } return 0.3; };
  function addBarrel(x, y, z, s = 1, rot = 0, tiltX = 0, tiltZ = 0) {
    const m = composeM(x, y, z, tiltX, rot, tiltZ, s, s, s);
    B.deck.add(barrelGeo, m);
    for (const hy of [0.16, 0.38, 0.70, 0.92]) {
      const rg = new THREE.CylinderGeometry(barrelR(hy) + 0.014, barrelR(hy) + 0.014, 0.06, 14, 1, true);
      B.iron.add(rg, m.clone().multiply(composeM(0, hy, 0)));
    }
    B.trim.add(new THREE.CylinderGeometry(0.27, 0.27, 0.03, 14), m.clone().multiply(composeM(0, 1.085, 0)));
  }

  // --- crates ---
  function addCrate(x, y, z, w, h, d, ry = 0, mat = 'deck') {
    const m = composeM(x, y + h / 2, z, 0, ry, 0);
    const rb = new RoundedBoxGeometry(w, h, d, 3, 0.035);
    B[mat].add(rb, m);
    // outer slats
    const slat = (sx, sy, sz, px, py, pz) => B.trim.add(new THREE.BoxGeometry(sx, sy, sz), m.clone().multiply(composeM(px, py, pz)));
    slat(w * 1.02, 0.075, d * 1.02, 0, h / 2 - 0.04, 0);
    slat(w * 1.02, 0.075, d * 1.02, 0, -h / 2 + 0.04, 0);
    for (const sx of [-1, 1]) {
      slat(0.075, h * 1.01, d * 1.02, sx * (w / 2 - 0.03), 0, 0);
      slat(w * 1.01, h * 1.01, 0.07, 0, 0, sx * (d / 2 - 0.03));
    }
    // diagonal brace on front
    const diag = new THREE.BoxGeometry(0.07, Math.hypot(w, h) * 0.92, 0.045);
    B.trim.add(diag, m.clone().multiply(composeM(0, 0, d / 2 + 0.036, 0, 0, Math.atan2(w, h) * 0.92)));
  }

  // --- rope coil ---
  function addRopeCoil(x, y, z, r = 0.34, turns = 4, rot = 0) {
    for (let k = 0; k < turns; k++) {
      const rr = r - k * 0.035;
      B.ropeHemp.add(new THREE.TorusGeometry(rr, 0.068, 7, 20), composeM(x + (k % 2) * 0.025, y + 0.065 + k * 0.092, z + (k % 2) * 0.02, Math.PI / 2 + (k - 1.5) * 0.035, rot + k * 0.5, 0));
    }
  }

  // --- bucket ---
  function addBucket(x, y, z, s = 1) {
    const m = composeM(x, y, z, 0, 0.4, 0, s, s, s);
    B.deck.add(latheGeo([[0.0, 0], [0.24, 0], [0.29, 0.42], [0.27, 0.42], [0.22, 0.05], [0.0, 0.05]], 12), m);
    B.iron.add(new THREE.TorusGeometry(0.283, 0.026, 5, 16), m.clone().multiply(composeM(0, 0.36, 0, Math.PI / 2, 0, 0)));
    B.iron.add(new THREE.TorusGeometry(0.245, 0.024, 5, 16), m.clone().multiply(composeM(0, 0.1, 0, Math.PI / 2, 0, 0)));
    B.ropeHemp.add(new THREE.TorusGeometry(0.28, 0.022, 5, 14, Math.PI), m.clone().multiply(composeM(0, 0.42, 0)));
  }

  // --- hatches ---
  function addHatch(cx, cy, cz, w, d) {
    const co = 0.16;
    // dark opening
    B.black.add(new THREE.PlaneGeometry(w, d), composeM(cx, cy + 0.035, cz, -Math.PI / 2, 0, 0));
    // coaming
    for (const s of [-1, 1]) {
      B.trim.addM(new THREE.BoxGeometry(w + co * 2, 0.24, co), cx, cy + 0.12, cz + s * (d / 2 + co / 2));
      B.trim.addM(new THREE.BoxGeometry(co, 0.24, d), cx + s * (w / 2 + co / 2), cy + 0.12, cz);
    }
    B.gold.addM(new THREE.BoxGeometry(w + co * 2 + 0.03, 0.035, 0.045), cx, cy + 0.245, cz + (d / 2 + co / 2));
    B.gold.addM(new THREE.BoxGeometry(w + co * 2 + 0.03, 0.035, 0.045), cx, cy + 0.245, cz - (d / 2 + co / 2));
    // grating
    const nx = Math.max(4, Math.round(w / 0.22)), nz = Math.max(4, Math.round(d / 0.22));
    for (let i = 1; i < nx; i++) B.trim.addM(new THREE.BoxGeometry(0.055, 0.055, d), cx - w / 2 + (w * i) / nx, cy + 0.14, cz);
    for (let i = 1; i < nz; i++) B.trim.addM(new THREE.BoxGeometry(w, 0.05, 0.055), cx, cy + 0.185, cz - d / 2 + (d * i) / nz);
    // inner cross beams
    for (const zz of [-d * 0.25, d * 0.25]) B.trim.addM(new THREE.BoxGeometry(w, 0.05, 0.08), cx, cy + 0.085, cz + zz);
  }

  // --- longboat lashed over the main hatch ---
  function addLongboat(cx, baseY, cz) {
    const L = 4.35, Bm = 0.68, D = 0.82;
    const hw = (z) => Math.max(0.03, Bm * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(z) / (L / 2 + 0.08), 2.15)), 0.58));
    const yAt = (u, v) => baseY + D * Math.pow(v, 1.12) * (0.75 + 0.25 * Math.cos(u * Math.PI / 2) ** 0.4);
    const shell = gridGeo(16, 26,
      (u, v) => {
        const s = u * 2 - 1, z = lerp(-L / 2, L / 2, v), sv = Math.abs(s), side = s < 0 ? -1 : 1;
        const x = side * hw(z) * Math.pow(Math.sin(sv * Math.PI / 2), 0.68);
        const yy = baseY + D * Math.pow(sv, 1.25) + 0.06 * (hw(z) / Bm) * sv;
        return V3(cx + x, yy, cz + z);
      },
      (u, v) => [u * 2, v * 2], true);
    B.red.add(shell);
    // inner floor & ribs visible
    B.deck.add(new THREE.BoxGeometry(0.86, 0.06, L * 0.72), composeM(cx, baseY + 0.24, cz));
    // gunwales
    for (const side of [-1, 1]) {
      const pts = [];
      for (let k = 0; k <= 16; k++) { const z = lerp(-L / 2, L / 2, k / 16); pts.push(V3(cx + side * hw(z), baseY + D + 0.06 * (hw(z) / Bm), cz + z)); }
      addTube(B.trim, pts, 0.062, 7, 36);
      // gold sheer stripe
      const pts2 = pts.map(p => V3(cx + (p.x - cx) * 1.0, baseY + D * 0.78, p.z));
      addTube(B.gold, pts2, 0.028, 5, 34);
    }
    // keel & stems
    addRope(B.trim, V3(cx, baseY - 0.04, cz - L / 2), V3(cx, baseY - 0.04, cz + L / 2), 0.06, 0, 6);
    addRope(B.trim, V3(cx, baseY + 0.05, cz + L / 2), V3(cx, baseY + D + 0.32, cz + L / 2 + 0.24), 0.075, 0, 7);
    addRope(B.trim, V3(cx, baseY + 0.08, cz - L / 2), V3(cx, baseY + D + 0.12, cz - L / 2 - 0.05), 0.07, 0, 7);
    // thwarts
    for (const zz of [-1.25, -0.15, 1.05]) {
      B.deck.addM(new THREE.BoxGeometry(hw(zz) * 1.75, 0.065, 0.34), cx, baseY + D * 0.78, cz + zz);
      B.trim.addM(new THREE.BoxGeometry(hw(zz) * 1.6, 0.05, 0.10), cx, baseY + D * 0.78 - 0.055, cz + zz);
    }
    // oars resting across the boat
    for (const k of [-0.19, 0.2]) {
      const oar = composeM(cx + k, baseY + D + 0.115, cz + 0.15, 0.06, 0.22 + k * 0.5, 0.03);
      B.deck.add(new THREE.CylinderGeometry(0.036, 0.044, 3.5, 8).rotateX(Math.PI / 2), oar);
      B.deck.add(new THREE.BoxGeometry(0.04, 0.20, 0.68), oar.clone().multiply(composeM(0, 0, 1.95, 0, 0, 0)));
      B.ropeHemp.add(new THREE.TorusGeometry(0.30, 0.045, 6, 14), composeM(cx + (k > 0 ? 0.95 : -0.95), baseY + D * 0.86, cz + (k > 0 ? -0.45 : 0.62), 0, 0.2, 0));
    }
    // mast step + small bundled lug sail at bow
    B.trim.addM(new THREE.BoxGeometry(0.16, 0.5, 0.16), cx, baseY + 0.58, cz + 1.1);
    B.sailRoll.add(latheGeo([[0.0, -0.95], [0.09, -0.9], [0.13, -0.6], [0.14, 0.0], [0.13, 0.6], [0.09, 0.9], [0.0, 0.95]], 9), composeM(cx - 0.26, baseY + 0.44, cz - 1.2, 0.15, 0.12, 1.42));
    // chocks on hatch
    for (const zz of [-1.15, 1.15]) {
      B.trim.addM(new THREE.BoxGeometry(1.45, 0.24, 0.2), cx, baseY - 0.12 + 0.24, cz + zz);
    }
  }

  // --- place hatch, longboat, props on waist ---
  addHatch(0, 3.3, -2.35, 1.75, 2.75);
  addHatch(0, 3.3, 3.35, 1.72, 2.9);
  addLongboat(0, 3.86, 3.35);
  // barrels, crates, coils around the deck
  addBarrel(3.05, 3.30, 2.25, 0.92, 0.2);
  addBarrel(3.22, 3.30, 1.32, 0.86, 1.1);
  addBarrel(2.55, 3.30, 2.62, 0.78, 2.2);
  addBarrel(2.92, 3.30 + 0.84, 2.0, 0.72, 0.7, 0.08, -0.1);
  addBarrel(-3.05, 3.30, 4.25, 0.9, 0.6);
  addBarrel(-3.18, 3.30, 3.35, 0.82, 1.9);
  addCrate(2.85, 3.30, 5.52, 0.86, 0.7, 0.8, 0.15);
  addCrate(2.2, 3.30, 5.72, 0.62, 0.52, 0.6, -0.25);
  addCrate(2.82, 3.30 + 0.70, 5.5, 0.6, 0.46, 0.62, 0.45);
  addCrate(-2.72, 3.30, 4.95, 0.78, 0.62, 0.7, -0.2);
  addCrate(-2.05, 3.30, 5.62, 0.6, 0.5, 0.55, 0.3);
  addRopeCoil(1.65, 3.30, 1.15, 0.36, 4, 0.3);
  addRopeCoil(-1.9, 3.30, 0.25, 0.30, 3, 1.2);
  addRopeCoil(-2.15, 3.30, 6.2, 0.3, 3, 0.5);
  addBucket(1.85, 3.30, 5.15, 0.8);
  addBucket(-2.9, 3.30, 2.2, 0.75);
  // forecastle props
  addBarrel(-2.25, 4.12, 8.15, 0.82, 0.4);
  addBarrel(2.35, 4.12, 7.6, 0.72, 1.3);
  addCrate(2.25, 4.12, 10.55, 0.66, 0.52, 0.6, 0.2);
  addRopeCoil(-1.95, 4.12, 10.9, 0.28, 3, 0.7);
  // quarterdeck / poop props
  addBarrel(-2.65, 4.95, -9.55, 0.76, 0.4);
  addBarrel(2.7, 4.95, -9.65, 0.7, 1.2);
  addCrate(2.45, 4.95, -5.95, 0.72, 0.55, 0.6, -0.1);
  addCrate(-2.45, 4.95, -10.0, 0.6, 0.5, 0.55, 0.4);
  addRopeCoil(-1.65, 4.95, -9.55, 0.3, 3, 0.2);
  addRopeCoil(1.15, 4.95, -9.75, 0.25, 3, 1.1);
  // capstan
  {
    const cx = 0, cy = 3.30, cz = 0.55;
    addLathe(B.rail, [[0.0, 0], [0.86, 0], [0.86, 0.12], [0.62, 0.22], [0.46, 0.36], [0.40, 0.58], [0.42, 0.82], [0.56, 0.94], [0.72, 1.02], [0.72, 1.15], [0.5, 1.22], [0.0, 1.22]], cx, cy, cz, 0, 0, 0, 1, 1, 1, 16);
    for (const hy of [0.28, 0.64, 0.88]) {
      B.iron.add(new THREE.CylinderGeometry(0.46, 0.46, 0.065, 16, 1, true), composeM(cx, cy + hy, cz));
    }
    B.gold.add(new THREE.TorusGeometry(0.53, 0.04, 6, 20), composeM(cx, cy + 1.0, cz, Math.PI / 2, 0, 0));
    // capstan bars
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2 + 0.2;
      const dir = V3(Math.cos(a), 0, Math.sin(a));
      addSpar(B.rail, V3(cx, cy + 1.06, cz).addScaledVector(dir, -0.1), V3(cx, cy + 1.06, cz).addScaledVector(dir, 1.25), 0.07, 0.055, 7);
      B.rail.add(new THREE.SphereGeometry(0.08, 8, 6), composeM(cx + dir.x * 1.28, cy + 1.06, cz + dir.z * 1.28));
    }
    // rope wound around drum
    for (let k = 0; k < 4; k++) {
      B.ropeHemp.add(new THREE.TorusGeometry(0.46 + (k % 2) * 0.015, 0.055, 7, 22), composeM(cx + (k % 2) * 0.03, cy + 0.38 + k * 0.085, cz, Math.PI / 2 + 0.04, 0.2 * k, 0.03));
    }
    // trailing rope along deck
    addRope(B.ropeHemp, V3(cx + 0.46, cy + 0.44, cz + 0.1), V3(1.2, cy + 0.08, cz + 1.05), 0.06, 0.0, 7);
  }

  // --- ship's wheel & binnacle on the quarterdeck ---
  let wheelGroup = null;
  {
    const wx = 0, wy = 5.98, wz = -6.22;
    // pedestal
    B.trim.add(new RoundedBoxGeometry(1.05, 0.64, 0.62, 3, 0.08), composeM(0, 5.27, -6.42));
    B.gold.add(new THREE.BoxGeometry(1.08, 0.045, 0.65), composeM(0, 5.60, -6.42));
    B.red.add(new THREE.BoxGeometry(0.72, 0.42, 0.03), composeM(0, 5.26, -6.115));
    addSpar(B.trim, V3(-0.28, 5.58, wz - 0.18), V3(-0.12, wy, wz - 0.06), 0.075, 0.06, 8);
    addSpar(B.trim, V3(0.28, 5.58, wz - 0.18), V3(0.12, wy, wz - 0.06), 0.075, 0.06, 8);
    // binnacle in front of wheel
    B.trim.add(new RoundedBoxGeometry(0.68, 0.86, 0.56, 3, 0.07), composeM(0, 5.40, -5.72));
    B.gold.add(new THREE.CylinderGeometry(0.21, 0.25, 0.22, 14), composeM(0, 5.93, -5.72));
    B.glassDark.add(new THREE.SphereGeometry(0.19, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), composeM(0, 6.03, -5.72));
    B.gold.add(new THREE.TorusGeometry(0.2, 0.028, 6, 16), composeM(0, 6.04, -5.72, Math.PI / 2, 0, 0));
    // double wheel, built local and animated
    const wbWood = new GeoBucket(), wbGold = new GeoBucket();
    for (const zw of [-0.10, 0.10]) {
      wbWood.add(new THREE.TorusGeometry(0.86, 0.07, 9, 38), composeM(0, 0, zw));
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * Math.PI * 2;
        wbWood.add(new THREE.CylinderGeometry(0.042, 0.052, 0.86, 7), composeM(Math.sin(a) * 0.43, Math.cos(a) * 0.43, zw, 0, 0, -a));
        wbWood.add(new THREE.CylinderGeometry(0.066, 0.066, 0.12, 8), composeM(Math.sin(a) * 1.0, Math.cos(a) * 1.0, zw, 0, 0, -a));
      }
    }
    // handles extending outside the front rim
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      const hm = composeM(0, 0, 0.12, 0, 0, -a).multiply(composeM(0, 0.98, 0));
      wbWood.add(latheGeo([[0.062, 0], [0.08, 0.05], [0.058, 0.14], [0.068, 0.22], [0.075, 0.27], [0.0, 0.3]], 8), hm);
      wbGold.add(new THREE.TorusGeometry(0.075, 0.025, 5, 10), composeM(Math.sin(a) * 0.86, Math.cos(a) * 0.86, 0.14, 0, 0, 0));
    }
    wbWood.add(new THREE.CylinderGeometry(0.17, 0.17, 0.38, 14).rotateX(Math.PI / 2), composeM(0, 0, 0));
    wbGold.add(new THREE.CylinderGeometry(0.10, 0.10, 0.44, 12).rotateX(Math.PI / 2), composeM(0, 0, 0));
    wbGold.add(new THREE.SphereGeometry(0.11, 10, 8), composeM(0, 0, 0.24));
    wheelGroup = new THREE.Group();
    wheelGroup.position.set(wx, wy, wz);
    const wheelMeshA = wbWood.mesh(M.rail, { castShadow: true });
    const wheelMeshB = wbGold.mesh(M.gold, { castShadow: true });
    wheelGroup.add(wheelMeshA, wheelMeshB);
    group.add(wheelGroup);
  }

  // --- ship's bell on the forecastle break ---
  {
    const bx = 0, bz = 7.12;
    for (const sx of [-1, 1]) {
      addLathe(B.rail, [[0.075, 0], [0.10, 0.08], [0.06, 0.3], [0.07, 0.68], [0.095, 0.82], [0.06, 0.9]], bx + sx * 0.54, 4.12, bz, 0, 0, 0, 1, 1, 1, 8);
      B.gold.add(new THREE.SphereGeometry(0.095, 10, 8), composeM(bx + sx * 0.54, 5.06, bz));
    }
    addTube(B.rail, [V3(-0.62, 4.95, bz), V3(-0.35, 5.28, bz), V3(0, 5.38, bz), V3(0.35, 5.28, bz), V3(0.62, 4.95, bz)], 0.07, 7, 18);
    B.gold.add(latheGeo([[0.0, 0.62], [0.10, 0.60], [0.18, 0.50], [0.24, 0.28], [0.31, 0.06], [0.38, 0.0], [0.355, 0.05], [0.275, 0.26], [0.21, 0.48], [0.12, 0.57], [0.0, 0.6]], 14), composeM(bx, 4.92, bz));
    B.gold.add(new THREE.TorusGeometry(0.075, 0.032, 6, 12), composeM(bx, 5.34, bz));
    B.iron.add(new THREE.SphereGeometry(0.06, 8, 6), composeM(bx, 4.45, bz));
    addRope(B.ropeHemp, V3(bx, 4.46, bz), V3(0.95, 4.12, bz + 0.45), 0.028, 0.2, 5);
  }

  // --- full-sized carved deck cannons (bow chasers) ---
  const cheekShape = new THREE.Shape();
  cheekShape.moveTo(-0.52, -0.56); cheekShape.lineTo(0.46, -0.56); cheekShape.lineTo(0.36, -0.08); cheekShape.lineTo(0.06, -0.08); cheekShape.lineTo(-0.04, -0.22); cheekShape.lineTo(-0.42, -0.22); cheekShape.closePath();
  const cheekGeo = new THREE.ExtrudeGeometry(cheekShape, { depth: 0.11, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2 });
  function addDeckCannon(baseM, s, matKey = 'bronze') {
    const add = (bk, geo, m) => B[bk].add(geo, baseM.clone().multiply(m));
    // barrel
    add(matKey, cannonGeo, composeM(0, 0.1, 0, 0, 0, 0, s, s, s));
    // cheeks
    for (const sz of [-0.25, 0.25]) add('rail', cheekGeo, composeM(0, 0, sz));
    // axles & wheels
    for (const ax of [-0.31, 0.3]) {
      add('trim', new THREE.CylinderGeometry(0.065, 0.065, 0.86, 8).rotateX(Math.PI / 2), composeM(ax, -0.52, 0));
      for (const sz of [-0.4, 0.4]) {
        add('rail', new THREE.CylinderGeometry(0.29, 0.29, 0.11, 16).rotateX(Math.PI / 2), composeM(ax, -0.52, sz));
        add('iron', new THREE.TorusGeometry(0.285, 0.035, 6, 18), composeM(ax, -0.52, sz + 0.056));
        add('gold', new THREE.CylinderGeometry(0.07, 0.07, 0.13, 8).rotateX(Math.PI / 2), composeM(ax, -0.52, sz));
      }
    }
    // cap squares over trunnions
    add('iron', new THREE.BoxGeometry(0.26, 0.06, 0.56), composeM(0.12, 0.34, 0));
    for (const sz of [-0.31, 0.31]) add('iron', new THREE.BoxGeometry(0.06, 0.26, 0.06), composeM(0.12, 0.22, sz));
    // breeching rope
    add('ropeHemp', tubeGeo([V3(-0.55, -0.2, -0.2), V3(-0.95, -0.25, 0), V3(-0.55, -0.2, 0.2)], 0.055, 7, 14), composeM(0, 0, 0));
  }
  // bow chasers aimed forward
  addDeckCannon(composeM(0.92, 4.12 + 0.74 * 0.96, 8.85, 0, -Math.PI / 2 + 0.07, 0, 0.96, 0.96, 0.96), 0.96, 'bronze');
  addDeckCannon(composeM(-0.92, 4.12 + 0.74 * 0.96, 8.85, 0, -Math.PI / 2 - 0.07, 0, 0.96, 0.96, 0.96), 0.96, 'bronze');
  // cannonball pyramids on small trays
  function addBallPyramid(x, y, z, r = 0.11, rot = 0) {
    B.trim.add(new THREE.BoxGeometry(0.95, 0.07, 0.62), composeM(x, y + 0.035, z, 0, rot, 0));
    const rows = [[-0.3, 0.0, 0.30], [-0.15, 0.0, 0.15], [0.15, 0.0, 0.15], [0.3, 0.0, 0.30]];
    // simple 3-2-1 stack
    const offs = [[-0.23, r], [0, r], [0.23, r], [0.23, r], [-0.115, r * 1.87], [0.115, r * 1.87], [0, r * 2.66]];
    const rotM = composeM(x, y + 0.06, z, 0, rot, 0);
    for (const [ox, oy] of offs) B.iron.add(new THREE.SphereGeometry(r, 12, 9), rotM.clone().multiply(composeM(ox, oy, 0)));
  }
  addBallPyramid(2.15, 4.12, 9.0, 0.10, 0.25);
  addBallPyramid(-2.1, 3.30, 2.15, 0.105, -0.2);

  // swivel guns on the quarterdeck rail
  function addSwivelGun(z, side) {
    const sx = side * (hullX(z, 1) + 0.025), sy = shipSheer(z) + 0.87;
    const yaw = side > 0 ? 0.0 : Math.PI;
    const M0 = composeM(sx, sy + 0.2, z, 0, yaw, 0);
    // yoke
    addTube(B.iron, [V3(sx, sy - 0.1, z), V3(sx + side * 0.02, sy + 0.17, z - 0.12), V3(sx + side * 0.04, sy + 0.23, z - 0.19)], 0.035, 6, 8);
    addTube(B.iron, [V3(sx, sy - 0.1, z), V3(sx + side * 0.02, sy + 0.17, z + 0.12), V3(sx + side * 0.04, sy + 0.23, z + 0.19)], 0.035, 6, 8);
    B.bronze.add(cannonGeo, M0.clone().multiply(composeM(0.05, 0.25, 0, 0, 0, 0.13, 0.42, 0.42, 0.42)));
    B.iron.add(new THREE.CylinderGeometry(0.045, 0.045, 0.46, 8).rotateX(Math.PI / 2), M0.clone().multiply(composeM(0.08, 0.25, 0)));
  }
  for (const side of [-1, 1]) { addSwivelGun(-8.55, side); addSwivelGun(-11.25, side); }

  // pin rails with belaying pins along the inner bulwarks
  {
    for (const side of [-1, 1]) {
      for (const [z0, z1, yy] of [[-2.4, 0.0, 3.30 + 0.86], [3.3, 5.2, 3.30 + 0.86], [7.6, 9.4, 4.12 + 0.6]]) {
        const pts = [];
        for (let i = 0; i <= 8; i++) {
          const z = lerp(z0, z1, i / 8);
          const hw = hullHalfAtY(z, yy) - 0.28;
          pts.push(V3(side * hw, yy, z));
        }
        addTube(B.trim, pts, 0.055, 6, 20);
        for (let i = 0; i < 9; i++) {
          const z = lerp(z0 + 0.1, z1 - 0.1, i / 8);
          const hw = hullHalfAtY(z, yy) - 0.27;
          addLathe(B.rail, [[0.035, 0], [0.055, 0.05], [0.035, 0.18], [0.05, 0.26], [0.028, 0.31]], side * hw, yy - 0.16, z, 0, 0, 0, 1, 1, 1, 6);
        }
      }
    }
  }

  // --- lantern builder & instancing on decks/stern ---
  const lanternGlassProfile = [[0.0, -0.46], [0.13, -0.44], [0.23, -0.33], [0.30, -0.12], [0.31, 0.06], [0.26, 0.23], [0.17, 0.36], [0.11, 0.44], [0.0, 0.46]];
  const lanternGlassGeo = latheGeo(lanternGlassProfile, 14);
  const lanternTopGeo = latheGeo([[0.0, 0.86], [0.04, 0.82], [0.06, 0.72], [0.12, 0.58], [0.24, 0.49], [0.34, 0.44], [0.34, 0.40], [0.0, 0.40]], 14);
  const lanternBotGeo = latheGeo([[0.0, -0.70], [0.035, -0.66], [0.09, -0.57], [0.20, -0.50], [0.33, -0.44], [0.33, -0.39], [0.0, -0.39]], 14);
  const lanternRibGeos = [];
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI, c = Math.cos(a), s = Math.sin(a);
    const pts = lanternGlassProfile.map(p => V3(p[0] * 1.05 * c, p[1], p[0] * 1.05 * s));
    lanternRibGeos.push(tubeGeo(pts, 0.026, 5, 20));
  }
  function addLanternMesh(x, y, z, s = 1, rot = 0, withHalo = true, haloScale = 3.4) {
    const m = composeM(x, y, z, 0, rot, 0, s, s, s);
    B.lantern.add(lanternGlassGeo, m);
    B.gold.add(lanternTopGeo, m.clone().multiply(composeM(0, 0, 0)));
    B.gold.add(lanternBotGeo, m.clone().multiply(composeM(0, 0, 0)));
    B.gold.add(new THREE.TorusGeometry(0.075, 0.028, 6, 12), m.clone().multiply(composeM(0, 0.92, 0)));
    B.gold.add(new THREE.TorusGeometry(0.33, 0.035, 6, 18), m.clone().multiply(composeM(0, 0.42, 0, Math.PI / 2, 0, 0)));
    B.gold.add(new THREE.TorusGeometry(0.33, 0.03, 6, 18), m.clone().multiply(composeM(0, -0.42, 0, Math.PI / 2, 0, 0)));
    B.gold.add(new THREE.TorusGeometry(0.31, 0.026, 6, 18), m.clone().multiply(composeM(0, -0.02, 0, Math.PI / 2, 0, 0)));
    for (const rgb of lanternRibGeos) B.gold.add(rgb, m);
    if (withHalo) lanterns.push({ pos: V3(x, y, z), scale: haloScale * s, phase: (x * 3.1 + z * 1.7) });
  }
  // Forecastle wall lanterns (facing the camera side)
  for (const sx of [-1, 1]) {
    const lx = sx * 1.44, lz = 6.66;
    addTube(B.iron, [V3(lx, 3.98, 6.78), V3(lx, 4.06, 6.66), V3(lx, 4.00, 6.46), V3(lx, 4.20, 6.42)], 0.035, 6, 10);
    addLanternMesh(lx, 3.88, 6.46, 0.40, 0.3, true, 2.3);
  }
  // Quarterdeck wall lanterns
  for (const sx of [-1, 1]) {
    const lx = sx * 1.85, lz = -5.2;
    addTube(B.iron, [V3(lx, 4.72, -5.33), V3(lx, 4.80, -5.2), V3(lx, 4.74, -5.01), V3(lx, 4.92, -4.97)], 0.035, 6, 10);
    addLanternMesh(lx, 4.62, -5.01, 0.42, 0.3, true, 2.4);
  }
  // Poop wall lanterns
  for (const sx of [-1, 1]) {
    const lx = sx * 1.05, lz = -10.05;
    addTube(B.iron, [V3(lx, 5.52, -10.22), V3(lx, 5.60, -10.05), V3(lx, 5.54, -9.88), V3(lx, 5.72, -9.84)], 0.032, 6, 10);
    addLanternMesh(lx, 5.42, -9.88, 0.38, 0.3, true, 2.3);
  }
  // Stern lanterns on carved gold posts
  const sternLanterns = [
    { x: -2.15, y: 8.05, z: -13.66, s: 0.98, postTop: 7.32 },
    { x: 2.15, y: 8.05, z: -13.66, s: 0.98, postTop: 7.32 },
    { x: 0.0, y: 8.88, z: -13.82, s: 1.28, postTop: 7.75 },
  ];
  for (const L of sternLanterns) {
    // carved bracket / post rising from taffrail
    const baseY = 6.80, baseZ = -13.56;
    addLathe(B.gold, [[0.12, 0], [0.16, 0.07], [0.09, 0.22], [0.10, 0.5], [0.15, 0.72], [0.09, 0.86], [0.12, 0.96]], L.x, baseY, baseZ, 0, 0, 0, 1, (L.postTop - baseY) / 0.96, 1, 10);
    addTube(B.gold, [V3(L.x, baseY + 0.2, baseZ), V3(L.x * 1.16, baseY + 0.02, baseZ - 0.05), V3(L.x * 1.32, baseY - 0.08, baseZ - 0.08)], 0.075, 7, 10);
    addTube(B.gold, [V3(L.x, baseY + 0.2, baseZ), V3(L.x * 0.84, baseY + 0.02, baseZ - 0.05), V3(L.x * 0.68, baseY - 0.08, baseZ - 0.08)], 0.075, 7, 10);
    addTube(B.gold, [V3(L.x, 7.55, baseZ), V3(L.x, 7.78, baseZ - 0.1), V3(L.x, 7.86, L.z + 0.05), V3(L.x, 7.98, L.z)], 0.065, 7, 10);
    addLanternMesh(L.x, L.y, L.z, L.s, 0.35, true, 3.6);
  }

  // ---------------- 9. MASTS, TOPS, YARDS & SAILS ----------------
  const sails = []; // dynamic cloth
  const yards = [];

  function buildMast(key, m) {
    const R = MAST_RADII[key];
    const dir = V3(0, 1, -m.rake).normalize();
    const P = (y) => mastPoint(m, y);
    const qm = new THREE.Quaternion().setFromUnitVectors(YUP, dir);

    // lower mast (with heavier lower step), topmast, topgallant, flagstaff
    addSpar(B.mast, P(m.baseY - 0.45), P(m.lowerTop), R.rLow * 1.05, R.rTopLow, 14);
    addSpar(B.mast, P(m.baseY - 0.35), P(lerp(m.baseY, m.lowerTop, 0.42)), R.rLow * 1.17, R.rLow * 0.90, 14);
    addSpar(B.mast, P(m.lowerTop - 1.7), P(m.topmastTop), R.rT0, R.rT1, 12);
    addSpar(B.mast, P(m.topmastTop - 1.35), P(m.tgTop), R.rG0, R.rG1, 10);
    addSpar(B.mast, P(m.tgTop - 0.5), P(m.flagTop), 0.055, 0.03, 6);
    const truck = P(m.flagTop);
    B.gold.add(new THREE.SphereGeometry(key === 'main' ? 0.13 : 0.10, 12, 9), composeM(truck.x, truck.y + 0.09, truck.z));
    // deck partner / wedges
    addLathe(B.trim, [[R.rLow * 1.35, 0], [R.rLow * 1.62, 0.05], [R.rLow * 1.5, 0.30], [R.rLow * 1.22, 0.38]], 0, m.baseY, m.baseZ, 0, 0, 0, 1, 1, 1, 16);
    B.gold.add(new THREE.TorusGeometry(R.rLow * 1.36, 0.045, 6, 20), composeM(0, m.baseY + 0.31, m.baseZ, Math.PI / 2, 0, 0));
    // iron hoops along lower mast
    const lerpR = (y, y0, y1, r0, r1) => lerp(r0, r1, clamp((y - y0) / (y1 - y0)));
    for (const yy of [1.35, 3.2, 5.0, 6.8, 8.6, 10.4]) {
      if (m.baseY + yy > m.lowerTop - 0.9) continue;
      const y = m.baseY + yy;
      const rr = lerpR(y, m.baseY, m.lowerTop, R.rLow * 1.05, R.rTopLow);
      addBand(B.iron, P(y), dir, rr + 0.03, 0.075, 12);
    }
    // woolding / mast caps at the joins
    addBand(B.trim, P(m.lowerTop - 0.15), dir, R.rT0 + 0.09, 0.19, 12);
    addBand(B.gold, P(m.lowerTop - 0.36), dir, R.rT0 + 0.055, 0.045, 12);
    addBand(B.trim, P(m.topmastTop - 0.1), dir, R.rG0 + 0.07, 0.15, 12);
    addBand(B.gold, P(m.topmastTop - 0.27), dir, R.rG0 + 0.045, 0.04, 12);
    addBand(B.trim, P(m.tgTop - 0.15), dir, 0.095, 0.11, 10);
    // topmast hoops
    for (const fy of [0.28, 0.55, 0.8]) {
      const y = lerp(m.lowerTop, m.topmastTop, fy);
      addBand(B.iron, P(y), dir, lerpR(y, m.lowerTop, m.topmastTop, R.rT0, R.rT1) + 0.026, 0.065, 10);
    }

    // fighting top (crow's nest platform)
    const Rr = m.platformR;
    const PM = new THREE.Matrix4().compose(P(m.platformY), qm, V3(1, 1, 1));
    const prof = [[0.0, 0.0], [Rr * 0.45, 0.0], [Rr * 0.78, 0.04], [Rr * 0.97, 0.16], [Rr, 0.31], [Rr - 0.10, 0.38], [0.0, 0.38]];
    B.rail.add(latheGeo(prof, 26), PM);
    B.gold.add(new THREE.TorusGeometry(Rr * 0.99, 0.038, 6, 40).rotateX(Math.PI / 2), PM.clone().multiply(composeM(0, 0.2, 0)));
    B.trim.add(new THREE.TorusGeometry(Rr * 0.80, 0.085, 7, 34).rotateX(Math.PI / 2), PM.clone().multiply(composeM(0, -0.08, 0)));
    const RR = Rr - 0.12;
    B.rail.add(new THREE.TorusGeometry(RR, 0.055, 7, 40).rotateX(Math.PI / 2), PM.clone().multiply(composeM(0, 1.0, 0)));
    B.rail.add(new THREE.TorusGeometry(RR, 0.036, 6, 40).rotateX(Math.PI / 2), PM.clone().multiply(composeM(0, 0.68, 0)));
    const nPosts = key === 'mizzen' ? 9 : 14;
    for (let k = 0; k < nPosts; k++) {
      const a = (k / nPosts) * Math.PI * 2;
      B.rail.add(new THREE.CylinderGeometry(0.045, 0.055, 0.64, 7), PM.clone().multiply(composeM(Math.cos(a) * RR, 0.70, Math.sin(a) * RR)));
      if (k % 3 === 0) B.gold.add(new THREE.SphereGeometry(0.075, 8, 6), PM.clone().multiply(composeM(Math.cos(a) * RR, 1.07, Math.sin(a) * RR)));
    }
    // support brackets under the top
    for (const a of [0.4, 2.2, 4.0, 5.4]) {
      const b0 = P(m.platformY - 1.25);
      const b1 = V3(Math.cos(a) * Rr * 0.72, m.platformY - 0.12, P(m.platformY).z + Math.sin(a) * Rr * 0.72);
      b0.x += Math.cos(a) * 0.3; b0.z += Math.sin(a) * 0.3;
      addTube(B.trim, [b0, V3((b0.x + b1.x) / 2, (b0.y + b1.y) / 2 - 0.05, (b0.z + b1.z) / 2), b1], 0.07, 6, 6);
    }
    return PM;
  }
  const topMatrices = {};
  for (const key of ['fore', 'main', 'mizzen']) topMatrices[key] = buildMast(key, MASTS[key]);

  // ---- yard geometry ----
  function yardGeo(halfLen, rC, rE) {
    const pts = [];
    pts.push(new THREE.Vector2(0.0, -halfLen));
    pts.push(new THREE.Vector2(rE * 0.55, -halfLen));
    pts.push(new THREE.Vector2(rE * 0.95, -halfLen + 0.07));
    const n = 22;
    for (let i = 0; i <= n; i++) {
      const t = -halfLen + 0.28 + (2 * halfLen - 0.56) * (i / n);
      const f = Math.abs(t) / halfLen;
      const r = rE + (rC - rE) * Math.pow(Math.max(0, Math.cos(f * Math.PI / 2)), 1.1) + 0.022 * Math.exp(-Math.pow((Math.abs(t) - halfLen * 0.43) / 0.24, 2)) + 0.03 * Math.exp(-Math.pow(t / 0.55, 2));
      pts.push(new THREE.Vector2(r, t));
    }
    pts.push(new THREE.Vector2(rE * 0.95, halfLen - 0.07));
    pts.push(new THREE.Vector2(rE * 0.55, halfLen));
    pts.push(new THREE.Vector2(0.0, halfLen));
    return new THREE.LatheGeometry(pts, 10).rotateZ(-Math.PI / 2);
  }

  function createSquareSail(pivot, brace, P, name) {
    const sx = 22, sy = 18;
    const geo = new THREE.PlaneGeometry(2, 1, sx, sy);
    const pos = geo.attributes.position, uv = geo.attributes.uv;
    const us = new Float32Array(pos.count), vs = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const u = pos.getX(i); const v = 0.5 - pos.getY(i);
      us[i] = u; vs[i] = v;
      uv.setXY(i, u * 0.5 + 0.5, 1 - v);
    }
    uv.needsUpdate = true;
    const mesh = new THREE.Mesh(geo, sailMat);
    mesh.position.copy(pivot); mesh.rotation.y = brace;
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
    group.add(mesh);
    sails.push({ type: 'square', name, mesh, geo, us, vs, P });
    return mesh;
  }

  const YARD_DEFS = {
    main: [
      { key: 'mainCourse', y: 9.50, half: 10.45, rC: 0.27, rE: 0.115, brace: 0.000, sail: { wTop: 19.2, wBot: 20.4, h: 5.50, bulge: 1.78, ripple: 0.24, phase: 0.3 } },
      { key: 'mainTopsail', y: 16.80, half: 8.20, rC: 0.215, rE: 0.090, brace: 0.030, sail: { wTop: 14.8, wBot: 18.6, h: 6.30, bulge: 1.55, ripple: 0.22, phase: 1.4 } },
      { key: 'mainTopgallant', y: 22.10, half: 5.90, rC: 0.160, rE: 0.070, brace: 0.060, sail: { wTop: 10.2, wBot: 13.8, h: 4.10, bulge: 1.10, ripple: 0.18, phase: 2.6 } },
    ],
    fore: [
      { key: 'foreCourse', y: 8.90, half: 8.55, rC: 0.24, rE: 0.100, brace: 0.000, sail: { wTop: 15.4, wBot: 16.6, h: 5.05, bulge: 1.48, ripple: 0.22, phase: 0.8 } },
      { key: 'foreTopsail', y: 15.10, half: 7.05, rC: 0.190, rE: 0.080, brace: 0.030, sail: { wTop: 12.4, wBot: 15.2, h: 5.50, bulge: 1.32, ripple: 0.20, phase: 2.0 } },
      { key: 'foreTopgallant', y: 19.85, half: 5.00, rC: 0.140, rE: 0.062, brace: 0.060, sail: { wTop: 8.4, wBot: 11.6, h: 3.55, bulge: 0.95, ripple: 0.17, phase: 3.1 } },
    ],
    mizzen: [
      { key: 'mizzenCourse', y: 8.55, half: 4.70, rC: 0.170, rE: 0.075, brace: 0.000, sail: { wTop: 7.8, wBot: 9.0, h: 2.85, bulge: 0.85, ripple: 0.15, phase: 1.1 } },
      { key: 'mizzenTopsail', y: 13.95, half: 4.50, rC: 0.140, rE: 0.060, brace: 0.040, sail: { wTop: 7.2, wBot: 10.0, h: 4.15, bulge: 1.00, ripple: 0.16, phase: 2.8 } },
    ],
  };

  for (const mkey of ['fore', 'main', 'mizzen']) {
    const m = MASTS[mkey];
    for (const yd of YARD_DEFS[mkey]) {
      const pivot = mastPoint(m, yd.y); pivot.z += 0.36;
      const brace = m.brace + yd.brace;
      const Ym = new THREE.Matrix4().compose(pivot, new THREE.Quaternion().setFromEuler(new THREE.Euler(0, brace, 0)), V3(1, 1, 1));
      const yInfo = { ...yd, mastKey: mkey, brace, pivot, matrix: Ym, arm: [] };
      // yard spar
      B.mast.add(yardGeo(yd.half, yd.rC, yd.rE), Ym);
      for (const f of [-0.84, -0.46, 0.0, 0.46, 0.84]) {
        const xx = f * yd.half;
        const rr = yd.rE + (yd.rC - yd.rE) * Math.pow(Math.cos(Math.abs(f) * Math.PI / 2), 1.1) + 0.03 * Math.exp(-Math.pow(xx / 0.55, 2));
        const bg = new THREE.CylinderGeometry(rr + 0.026, rr + 0.026, 0.13, 10, 1, true).rotateZ(-Math.PI / 2);
        B.iron.add(bg, Ym.clone().multiply(composeM(xx, 0, 0)));
      }
      // yard truss rope around mast
      B.ropeDark.add(new THREE.TorusGeometry(yd.rC + 0.16, 0.042, 6, 16), Ym.clone().multiply(composeM(0, 0, -0.28, 0, 0, 0)));
      // lift eyes / footrope stirrups
      const armR = V3(yd.half * 0.90, 0, 0).applyMatrix4(Ym);
      const armL = V3(-yd.half * 0.90, 0, 0).applyMatrix4(Ym);
      yInfo.arm = [armL, armR];
      // square sail
      createSquareSail(pivot, brace, yd.sail, yd.key);
      yards.push(yInfo);
    }
  }

  // ---- jibs (triangular staysails) ----
  function createTriSail(name, H, T, C, bulgeDir, bulge, ripple, phase) {
    const sx = 18, sy = 20;
    const geo = new THREE.PlaneGeometry(2, 1, sx, sy);
    const pos = geo.attributes.position, uv = geo.attributes.uv;
    const us = new Float32Array(pos.count), vs = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const u = pos.getX(i) * 0.5 + 0.5; const v = 0.5 - pos.getY(i);
      us[i] = u; vs[i] = v;
      uv.setXY(i, 0.06 + u * 0.88, 1 - v);
    }
    uv.needsUpdate = true;
    const mesh = new THREE.Mesh(geo, sailMat);
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
    group.add(mesh);
    const n = bulgeDir.clone().normalize();
    sails.push({ type: 'tri', name, mesh, geo, us, vs, H: H.clone(), T: T.clone(), C: C.clone(), n, bulge, ripple, phase });
  }
  const F = MASTS.fore;
  const jib1H = mastPoint(F, 14.2), jib1T = bspAt(20.15), jib1C = V3(0.32, 8.72, 12.65);
  const jib2H = mastPoint(F, 18.0), jib2T = bspAt(23.0), jib2C = V3(0.42, 10.5, 14.05);
  createTriSail('innerJib', jib1H, jib1T, jib1C, V3(1.0, 0.04, 0.16), 1.28, 0.22, 0.9);
  createTriSail('outerJib', jib2H, jib2T, jib2C, V3(1.0, 0.02, 0.13), 1.58, 0.25, 2.2);

  // ---- spanker (gaff sail) behind mizzen ----
  const Mz = MASTS.mizzen;
  const spA = V3(0, 12.1, -8.00), spB = V3(0, 15.62, -14.15), spC = V3(0, 7.86, -14.5), spD = V3(0, 7.74, -7.72);
  let spanker;
  {
    const a = mastPoint(Mz, 11.85), b = V3(0, 15.78, -14.28), c = V3(0, 7.55, -14.62), d = mastPoint(Mz, 7.5);
    addSpar(B.mast, a, b, 0.16, 0.09, 10);
    addSpar(B.mast, d, c, 0.17, 0.105, 10);
    B.iron.add(new THREE.TorusGeometry(0.28, 0.05, 6, 14), composeM(a.x, a.y, a.z, 0, 0, 0));
    B.iron.add(new THREE.TorusGeometry(0.34, 0.055, 6, 14), composeM(d.x, d.y, d.z + 0.05, 0, 0, 0));
    // gaff peak halyard & mast hoops
    addRope(B.ropeDark, V3(0, 15.35, -13.6), mastPoint(Mz, Mz.topmastTop - 0.4), 0.05, 0.25, 6);
    addRope(B.ropeDark, V3(0, 14.0, -10.9), mastPoint(Mz, Mz.topmastTop - 0.7), 0.045, 0.3, 6);
    addRope(B.ropeHemp, V3(0, 15.5, -14.0), V3(2.3, 7.35, -13.6), 0.04, 0.35, 5);
    addRope(B.ropeHemp, V3(0, 15.5, -14.0), V3(-2.3, 7.35, -13.6), 0.04, 0.35, 5);
    addRope(B.ropeHemp, spC, V3(2.2, 7.3, -12.9), 0.045, 0.3, 5);
    const sx = 20, sy = 20;
    const geo = new THREE.PlaneGeometry(2, 1, sx, sy);
    const pos = geo.attributes.position, uv = geo.attributes.uv;
    const us = new Float32Array(pos.count), vs = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const u = pos.getX(i) * 0.5 + 0.5; const v = 0.5 - pos.getY(i);
      us[i] = u; vs[i] = v;
      uv.setXY(i, u, 1 - v);
    }
    uv.needsUpdate = true;
    const mesh = new THREE.Mesh(geo, sailMat);
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
    group.add(mesh);
    spanker = { type: 'spanker', name: 'spanker', mesh, geo, us, vs, A: spA, B: spB, C: spC, D: spD, bulge: 2.15, ripple: 0.3, phase: 0.5 };
    sails.push(spanker);
  }

  // ---------------- 10. STANDING & RUNNING RIGGING ----------------
  function addChannel(side, zc, halfLen) {
    const z0 = zc - halfLen, z1 = zc + halfLen, n = 14;
    const verts = [], uvs = [], idx = [];
    const pushQuadStrip = (fn, flip) => {
      const start = verts.length / 3;
      for (let i = 0; i <= n; i++) {
        const z = lerp(z0, z1, i / n);
        const a = fn(z, 0), b = fn(z, 1);
        verts.push(a.x, a.y, a.z, b.x, b.y, b.z);
        uvs.push(i / n * 2, 0, i / n * 2, 1);
      }
      for (let i = 0; i < n; i++) {
        const a = start + i * 2, b = a + 1, c = a + 2, d = a + 3;
        if (!flip) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
      }
    };
    // top surface (inner -> outer)
    pushQuadStrip((z, f) => {
      const yc = shipSheer(z) - 0.22;
      const hb = hullHalfAtY(z, yc);
      return V3(side * (hb - 0.03 + f * 0.86), yc + 0.02 * Math.sin(f * Math.PI) - f * 0.02, z);
    }, side < 0);
    // outer edge face
    pushQuadStrip((z, f) => {
      const yc = shipSheer(z) - 0.22;
      const hb = hullHalfAtY(z, yc);
      return V3(side * (hb + 0.83), yc - 0.13 * f, z);
    }, side > 0);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx); g.computeVertexNormals();
    B.trim.add(g);
  }

  function addShroudFan(mkey, m) {
    const PM = topMatrices[mkey];
    const RR = m.platformR - 0.12;
    for (const side of [-1, 1]) {
      const zc = m.baseZ - 0.35;
      addChannel(side, zc, 1.75);
      const yTop = m.platformY - 0.3;
      const pTop = mastPoint(m, yTop);
      const nSh = 4;
      const bots = [], tops = [];
      for (let i = 0; i < nSh; i++) {
        const zb = m.baseZ - 1.65 + i * 0.82;
        const yc = shipSheer(zb) - 0.20;
        const hb = hullHalfAtY(zb, yc);
        const xb = side * (hb + 0.66);
        const yb = yc + 0.36;
        const bot = V3(xb, yb, zb);
        const top = V3(side * (0.55 + i * 0.15), yTop, pTop.z - 0.55 + i * 0.37);
        bots.push(bot); tops.push(top);
        addRope(B.ropeDark, bot, top, 0.05, 0, 6);
        // deadeyes & lanyard
        for (const dy of [-0.28, 0.0]) {
          B.trim.add(new THREE.CylinderGeometry(0.105, 0.105, 0.075, 10).rotateZ(Math.PI / 2), composeM(xb, yc + 0.15 + dy, zb));
        }
        addRope(B.ropeDark, V3(xb, yc + 0.11, zb), V3(xb, yb, zb), 0.032, 0, 5);
        // chainplate / iron strap down the hull
        addRope(B.iron, V3(xb - side * 0.28, yc - 0.02, zb), V3(hb * side + side * 0.05, yc - 0.75, zb + 0.02), 0.036, 0, 5);
      }
      // ratlines
      const levels = clamp(Math.round((yTop - (shipSheer(m.baseZ) + 0.4)) / 0.43), 9, 16);
      for (let l = 0; l < levels; l++) {
        const f = lerp(0.075, 0.88, l / (levels - 1));
        for (let i = 0; i < nSh - 1; i++) {
          const a = new THREE.Vector3().lerpVectors(bots[i], tops[i], f);
          const b = new THREE.Vector3().lerpVectors(bots[i + 1], tops[i + 1], f);
          addRope(B.ropeDark, a, b, 0.026, 0, 4);
        }
      }
      // topmast shrouds (from topmast head down to the platform rim)
      const topHead = mastPoint(m, m.topmastTop - 0.5);
      const rimA = V3(side * RR * 0.82, 1.0, 0.26).applyMatrix4(PM);
      const rimB = V3(side * RR * 0.82, 1.0, -0.26).applyMatrix4(PM);
      const tA = V3(side * 0.26, topHead.y, topHead.z + 0.20), tB = V3(side * 0.26, topHead.y, topHead.z - 0.20);
      addRope(B.ropeDark, rimA, tA, 0.04, 0, 5);
      addRope(B.ropeDark, rimB, tB, 0.04, 0, 5);
      for (let l = 0; l < 5; l++) {
        const f = lerp(0.14, 0.86, l / 4);
        addRope(B.ropeDark, new THREE.Vector3().lerpVectors(rimA, tA, f), new THREE.Vector3().lerpVectors(rimB, tB, f), 0.025, 0, 4);
      }
      // topgallant backstay
      const tgHead = mastPoint(m, m.tgTop - 0.55);
      addRope(B.ropeDark, V3(side * 0.26, tgHead.y, tgHead.z + 0.1), V3(side * RR * 0.86, 1.06, 0.12).applyMatrix4(PM), 0.032, 0, 5);
      // long backstays to the channels
      for (const [dy, dz, off] of [[0.6, -2.25, 0.0], [2.3, -2.6, 0.05]]) {
        const zb = m.baseZ + dz;
        const yb = shipSheer(zb) - 0.18;
        const xb = side * (hullHalfAtY(zb, yb) + 0.72);
        const top = mastPoint(m, m.topmastTop - dy);
        addRope(B.ropeDark, V3(side * 0.34, top.y, top.z), V3(xb, yb, zb), 0.042, 0.02, 5);
      }
    }
  }
  addShroudFan('fore', MASTS.fore);
  addShroudFan('main', MASTS.main);
  addShroudFan('mizzen', MASTS.mizzen);

  // ---- stays, bobstays and bowsprit rigging ----
  const Mn = MASTS.main;
  const stayDark = (a, b, r, sag = 0.25) => addRope(B.ropeDark, a, b, r, sag, 6);
  stayDark(mastPoint(F, 11.95), bspAt(19.25), 0.078, 0.26);
  stayDark(mastPoint(F, 14.2), bspAt(20.15), 0.062, 0.16);   // inner jib luff
  stayDark(mastPoint(F, 18.0), bspAt(23.0), 0.060, 0.14);    // outer jib luff
  stayDark(mastPoint(F, 21.75), bspAt(22.95), 0.04, 0.05);
  stayDark(mastPoint(Mn, 13.65), V3(0, 4.65, F.baseZ + 0.22), 0.092, 0.42);
  stayDark(mastPoint(Mn, 20.35), mastPoint(F, 12.62), 0.056, 0.38);
  stayDark(mastPoint(Mn, 24.95), mastPoint(F, 18.0), 0.04, 0.22);
  stayDark(mastPoint(Mz, 10.82), V3(0, 5.02, Mn.baseZ + 0.25), 0.062, 0.3);
  stayDark(mastPoint(Mz, 15.98), mastPoint(Mn, 14.55), 0.046, 0.34);
  stayDark(bspAt(22.45), V3(0, 1.55, 13.32), 0.075, 0.18);
  stayDark(bspAt(20.1), V3(0, 2.62, 13.25), 0.06, 0.12);
  stayDark(bspAt(22.1), V3(0, 5.2, 11.35), 0.038, 0.18);
  for (const side of [-1, 1]) {
    stayDark(bspAt(21.7), V3(side * (hullHalfAtY(11.15, 5.4) + 0.06), 5.6, 11.15), 0.043, 0.1);
    stayDark(bspAt(19.1), V3(side * (hullHalfAtY(10.5, 5.05) + 0.06), 5.18, 10.5), 0.04, 0.08);
    // bowsprit shrouds to the bow
    stayDark(bspAt(17.2), V3(side * (hullHalfAtY(10.0, 5.0) + 0.04), 5.1, 10.0), 0.036, 0.06);
  }

  // ---- yards: lifts, braces, footropes, stirrups, halyards ----
  const yardByKey = Object.fromEntries(yards.map(y => [y.key, y]));
  const sheetPairs = { mainTopsail: 'mainCourse', mainTopgallant: 'mainTopsail', foreTopsail: 'foreCourse', foreTopgallant: 'foreTopsail', mizzenTopsail: 'mizzenCourse' };
  for (const yd of yards) {
    const m = MASTS[yd.mastKey];
    const [armL, armR] = yd.arm;
    // lifts
    const liftY = Math.min(yd.y + 1.55, m.tgTop - 0.25);
    const liftTop = mastPoint(m, liftY);
    addRope(B.ropeDark, armL, liftTop, 0.033, 0.14, 5);
    addRope(B.ropeDark, armR, liftTop, 0.033, 0.14, 5);
    // braces
    let tgtFor = (side) => {
      if (yd.mastKey === 'fore') {
        const tm = MASTS.main; const yy = clamp(yd.y + 0.9, 5.8, tm.tgTop - 1.0); const pp = mastPoint(tm, yy); return V3(side * 0.72, yy, pp.z + 0.15);
      } else if (yd.mastKey === 'main') {
        const tm = MASTS.mizzen; const yy = clamp(yd.y + 0.8, 6.8, tm.tgTop - 0.7); const pp = mastPoint(tm, yy); return V3(side * 0.58, yy, pp.z + 0.1);
      }
      return V3(side * 2.08, 7.45, -13.55);
    };
    addRope(B.ropeHemp, armL, tgtFor(-1), 0.031, 0.75, 5);
    addRope(B.ropeHemp, armR, tgtFor(1), 0.031, 0.75, 5);
    // footrope + stirrups
    const fpts = [], fH = yd.half * 0.88;
    for (let i = 0; i <= 10; i++) {
      const xx = lerp(-fH, fH, i / 10);
      const yy = -0.10 - 0.84 * (1 - Math.pow(xx / fH, 2));
      fpts.push(V3(xx, yy, 0.46).applyMatrix4(yd.matrix));
    }
    addTube(B.ropeDark, fpts, 0.028, 5, 22);
    for (const f of [-0.64, -0.27, 0.27, 0.64]) {
      const xx = f * fH, yy = -0.10 - 0.84 * (1 - f * f);
      const a = V3(xx, -0.24, 0.08).applyMatrix4(yd.matrix), b = V3(xx, yy, 0.46).applyMatrix4(yd.matrix);
      addRope(B.ropeDark, a, b, 0.024, 0, 4);
    }
    // halyard up to mast + downhaul block
    const halTop = mastPoint(m, Math.min(yd.y + 2.2, m.topmastTop - 0.5));
    const yc = yd.pivot;
    addRope(B.ropeHemp, V3(yc.x, yc.y + yd.rC + 0.02, yc.z), halTop, 0.032, 0, 5);
    // sheets for topsails & t'gallants (clew to the yard below)
    if (sheetPairs[yd.key]) {
      const low = yardByKey[sheetPairs[yd.key]];
      for (const s of [-1, 1]) {
        const clew = V3(s * yd.sail.wBot * 0.5 * 0.985, -0.15 - yd.sail.h, 0.06).applyMatrix4(yd.matrix);
        const tgt = V3(s * low.half * 0.86, 0, 0.02).applyMatrix4(low.matrix);
        addRope(B.ropeHemp, clew, tgt, 0.038, 0.16, 5);
      }
    }
    // extra clewline from lower yards' arms up to the yard center above
    if (yd.key === 'mainCourse' || yd.key === 'foreCourse') {
      for (const s of [-1, 1]) {
        const clew = V3(s * yd.sail.wBot * 0.5 * 0.97, -0.15 - yd.sail.h + 0.12, 0.5).applyMatrix4(yd.matrix);
        const tgt = V3(s * yd.half * 0.25, yd.rC + 0.15, 0.35).applyMatrix4(yd.matrix);
        addRope(B.ropeHemp, clew, tgt, 0.028, 0.25, 5);
      }
    }
  }
  // course sheets to the rails
  {
    const mc = yardByKey.mainCourse;
    for (const s of [-1, 1]) {
      const clew = V3(s * mc.sail.wBot * 0.5 * 0.985, -0.15 - mc.sail.h + 0.02, 0.04).applyMatrix4(mc.matrix);
      addRope(B.ropeHemp, clew, V3(s * 3.92, 4.22, -2.8), 0.05, 0.36, 5);
      // tack line forward
      addRope(B.ropeHemp, clew, V3(s * 3.86, 4.18, 2.55), 0.048, -0.25, 5);
    }
    const fc = yardByKey.foreCourse;
    for (const s of [-1, 1]) {
      const clew = V3(s * fc.sail.wBot * 0.5 * 0.985, -0.15 - fc.sail.h + 0.02, 0.04).applyMatrix4(fc.matrix);
      addRope(B.ropeHemp, clew, V3(s * 3.86, 4.18, 3.45), 0.05, 0.36, 5);
    }
    const mzc = yardByKey.mizzenCourse;
    for (const s of [-1, 1]) {
      const clew = V3(s * mzc.sail.wBot * 0.5 * 0.985, -0.15 - mzc.sail.h + 0.02, 0.04).applyMatrix4(mzc.matrix);
      addRope(B.ropeHemp, clew, V3(s * 3.55, 6.38, -8.1), 0.04, 0.26, 5);
    }
  }
  // jib sheets
  {
    const n1 = V3(1, 0.04, 0.16).normalize(), n2 = V3(1, 0.02, 0.13).normalize();
    addRope(B.ropeHemp, jib1C.clone().addScaledVector(n1, 0.85), V3(2.9, 5.62, 11.5), 0.047, 0.4, 5);
    addRope(B.ropeHemp, jib2C.clone().addScaledVector(n2, 1.12), V3(2.7, 5.95, 12.6), 0.047, 0.42, 5);
    // tack lanyards
    addRope(B.ropeHemp, jib1T, V3(0.9, 5.65, 19.8), 0.04, 0.2, 5);
    addRope(B.ropeHemp, jib2T, bspAt(22.8), 0.036, 0.02, 5);
  }
  // spanker gear extras
  addRope(B.ropeHemp, V3(1.05, 7.9, -14.2), V3(2.35, 7.42, -13.35), 0.04, 0.2, 5);
  addRope(B.ropeHemp, V3(0.95, 7.95, -14.15), V3(2.25, 7.25, -12.6), 0.036, 0.3, 5);
  // braces from mizzen topsail yard to taffrail sides
  addRope(B.ropeHemp, V3(0, 15.2, -14.1), V3(-2.15, 7.42, -13.55), 0.03, 0.3, 5);

  // ---------------- 11. PIRATE FLAG & PENNANTS ----------------
  const flags = [];
  function createFlag(name, mat, anchor, L, H, phase) {
    const sx = 30, sy = 18;
    const geo = new THREE.PlaneGeometry(1, 1, sx, sy);
    const pos = geo.attributes.position, uv = geo.attributes.uv;
    const us = new Float32Array(pos.count), vs = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const u = pos.getX(i) + 0.5; const v = 0.5 - pos.getY(i);
      us[i] = u; vs[i] = v;
      uv.setXY(i, u, 1 - v);
    }
    uv.needsUpdate = true;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(anchor);
    mesh.rotation.y = -Math.PI / 2; // local +X streams toward the bow (+Z)
    mesh.castShadow = true; mesh.receiveShadow = false; mesh.frustumCulled = false;
    group.add(mesh);
    const f = { name, mesh, geo, us, vs, L, H, phase };
    flags.push(f);
    return f;
  }
  function createPennant(name, anchor, L, H, phase) {
    const sx = 28, sy = 4;
    const geo = new THREE.PlaneGeometry(1, 1, sx, sy);
    const pos = geo.attributes.position, uv = geo.attributes.uv;
    const us = new Float32Array(pos.count), vs = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const u = pos.getX(i) + 0.5; const v = 0.5 - pos.getY(i);
      us[i] = u; vs[i] = v;
      uv.setXY(i, u, 1 - v);
    }
    uv.needsUpdate = true;
    const mesh = new THREE.Mesh(geo, pennantMat);
    mesh.position.copy(anchor);
    mesh.rotation.y = -Math.PI / 2;
    mesh.castShadow = true; mesh.receiveShadow = false; mesh.frustumCulled = false;
    group.add(mesh);
    const f = { name, mesh, geo, us, vs, L, H, phase, pennant: true };
    flags.push(f);
    return f;
  }
  createFlag('jollyRoger', flagMat, V3(0.02, Mn.flagTop - 0.18, mastPoint(Mn, Mn.flagTop).z - 0.05), 5.35, 3.30, 0.6);
  createPennant('forePennant', V3(0.02, F.flagTop - 0.14, mastPoint(F, F.flagTop).z - 0.04), 6.4, 0.64, 1.7);
  createPennant('mizzenPennant', V3(0.02, Mz.flagTop - 0.14, mastPoint(Mz, Mz.flagTop).z - 0.04), 4.8, 0.56, 3.4);

  // ---------------- 12. LANTERN HALOS & WARM POINT LIGHTS ----------------
  const glowTex = makeGlowTexture();
  const halos = [];
  for (const L of lanterns) {
    const mat = new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color().setRGB(1.15, 0.72, 0.38), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.62 });
    const sp = new THREE.Sprite(mat);
    sp.position.copy(L.pos);
    sp.scale.setScalar(L.scale);
    sp.renderOrder = 4;
    group.add(sp);
    halos.push({ sprite: sp, base: L.scale, phase: L.phase });
  }
  const pointLights = [];
  function addWarmLight(x, y, z, intensity, distance, color = 0xff9b52) {
    const pl = new THREE.PointLight(color, intensity, distance, 2.0);
    pl.position.set(x, y, z);
    group.add(pl);
    pointLights.push({ light: pl, base: intensity, phase: x * 1.3 + z * 0.7 });
  }
  addWarmLight(0, 8.55, -14.3, 82, 28);
  addWarmLight(-2.3, 8.0, -13.5, 34, 19);
  addWarmLight(2.3, 8.0, -13.5, 34, 19);
  addWarmLight(0, 4.25, 7.35, 28, 15);
  addWarmLight(0, 5.2, -5.2, 18, 11);

  // ---------------- 13. MERGE STATIC BUCKETS INTO MESHES ----------------
  const castKeys = new Set(['hull', 'trim', 'red', 'deck', 'rail', 'mast', 'gold', 'iron', 'bronze', 'sailRoll', 'glassDark']);
  const noReceive = new Set(['win1', 'win2', 'lantern', 'black', 'ropeDark', 'ropeHemp']);
  let totalTris = 0;
  const stats = {};
  const keys = Object.keys(B);
  for (const key of keys) {
    if (B[key].geoms.length === 0) continue;
    const mesh = B[key].mesh(M[key], { castShadow: castKeys.has(key), receiveShadow: !noReceive.has(key), name: 'ship-' + key });
    group.add(mesh);
    totalTris += B[key].tris;
    stats[key] = Math.round(B[key].tris);
  }

  // ---------------- 14. CLOTH DEFORMATION & ANIMATION ----------------
  function deformSails(t) {
    const gust = 0.94 + 0.06 * Math.sin(t * 0.37 + 0.8) + 0.035 * Math.sin(t * 0.83 + 2.1);
    for (const s of sails) {
      const pos = s.geo.attributes.position, us = s.us, vs = s.vs;
      if (s.type === 'square') {
        const P = s.P;
        for (let i = 0; i < us.length; i++) {
          const u = us[i], v = vs[i];
          const envU = Math.pow(Math.max(0, 1 - u * u), 0.62);
          const envV = smoothstep(0.0, 0.22, v) * (0.86 + 0.14 * Math.sin(v * Math.PI));
          const billow = P.bulge * envU * envV * (0.93 + 0.07 * Math.sin(t * 1.02 + P.phase)) * gust;
          const rip = P.ripple * envU * (0.16 + 0.84 * envV) * gust * (
            0.62 * Math.sin(v * 7.6 - t * 3.1 + P.phase + u * 2.1) +
            0.26 * Math.sin(v * 12.6 - t * 4.5 + u * 5.0 + P.phase * 1.7) +
            0.30 * Math.sin(u * 4.5 + v * 3.1 + t * 1.65 + P.phase * 0.6)
          );
          const halfW = lerp(P.wTop * 0.5, P.wBot * 0.5, Math.pow(v, 0.88));
          const x = u * halfW * (1 - 0.024 * envU * envV);
          const y = -0.14 - P.h * v + 0.20 * (1 - u * u) * v * v + 0.055 * Math.sin(t * 0.8 + P.phase) * v * v;
          pos.setXYZ(i, x, y, billow + rip);
        }
      } else if (s.type === 'tri') {
        const inv = s.inv || (s.inv = s.n.clone().negate());
        for (let i = 0; i < us.length; i++) {
          const u = us[i], v = vs[i];
          s._L = (s._L || V3()).copy(s.H).lerp(s.T, v);
          s._R = (s._R || V3()).copy(s.H).lerp(s.C, v);
          s._P = (s._P || V3()).copy(s._L).lerp(s._R, u);
          const envU = smoothstep(0.0, 0.22, u) * (1.0 - 0.10 * Math.pow(1 - u, 2.0));
          const envV = smoothstep(0.0, 0.12, v) * (1.0 - 0.26 * Math.pow(v, 4.0));
          const cornerFix = 1.0 - smoothstep(0.82, 1.0, u) * smoothstep(0.80, 1.0, v) * 0.92;
          const amp = s.bulge * envU * envV * cornerFix * (0.93 + 0.07 * Math.sin(t * 1.15 + s.phase)) * gust;
          const rip = s.ripple * Math.sin(Math.PI * u) * Math.sin(Math.PI * clamp(v, 0, 1)) * (Math.sin(v * 8.5 - t * 3.6 + s.phase + u * 1.5) + 0.45 * Math.sin(u * 6.5 + v * 5.0 + t * 2.2 + s.phase * 1.3)) * gust;
          const off = amp + rip;
          pos.setXYZ(i, s._P.x + s.n.x * off, s._P.y + s.n.y * off, s._P.z + s.n.z * off);
        }
      } else if (s.type === 'spanker') {
        for (let i = 0; i < us.length; i++) {
          const u = us[i], v = vs[i];
          s._L = (s._L || V3()).copy(s.D).lerp(s.A, v);
          s._R = (s._R || V3()).copy(s.C).lerp(s.B, v);
          s._P = (s._P || V3()).copy(s._L).lerp(s._R, u);
          const envU = Math.pow(Math.sin(Math.PI * clamp(u * 0.94 + 0.03, 0, 1)), 0.62) * (1.0 - 0.16 * Math.pow(1 - u, 2.0));
          const envV = Math.pow(Math.sin(Math.PI * clamp(v, 0, 1)), 0.58);
          const amp = s.bulge * envU * envV * (0.93 + 0.07 * Math.sin(t * 1.0 + s.phase)) * gust;
          const rip = s.ripple * Math.sin(Math.PI * clamp(u * 0.96, 0, 1)) * Math.sin(Math.PI * clamp(v, 0, 1)) * (Math.sin(v * 7.5 - t * 3.4 + u * 2.2 + s.phase) + 0.5 * Math.sin(u * 5.8 + v * 4.2 + t * 1.9)) * gust;
          pos.setXYZ(i, s._P.x + amp + rip, s._P.y + 0.10 * Math.sin(u * 5.0 + v * 6.0 - t * 1.5) * envU * envV, s._P.z + 0.10 * amp * Math.sin(v * Math.PI));
        }
      } else continue;
      pos.needsUpdate = true;
      s.geo.computeVertexNormals();
      s.geo.attributes.normal.needsUpdate = true;
    }
  }

  function deformFlags(t) {
    for (const f of flags) {
      const pos = f.geo.attributes.position, us = f.us, vs = f.vs;
      if (!f.pennant) {
        for (let i = 0; i < us.length; i++) {
          const u = us[i], v = vs[i];
          const x0 = u * f.L;
          const amp = Math.pow(u, 0.72);
          const ph = x0 * 1.12 - t * 5.3 + f.phase;
          const w1 = Math.sin(ph), w2 = Math.sin(x0 * 2.35 - t * 8.1 + 1.0 + f.phase * 0.5);
          const z = 0.08 + (0.66 * w1 + 0.22 * w2) * amp * (0.86 + 0.14 * (1 - v)) + 0.12 * Math.sin(v * Math.PI) * u * Math.sin(t * 2.1 + f.phase + x0 * 0.5);
          const x = x0 * (1.0 - 0.055 * u * (0.5 + 0.5 * Math.cos(ph)));
          const y = -v * f.H + u * (0.26 * Math.sin(t * 0.8 + f.phase) - 0.24 * u) + 0.11 * Math.sin(ph + 1.1) * u * (1 - 0.3 * v);
          pos.setXYZ(i, x, y, z);
        }
      } else {
        for (let i = 0; i < us.length; i++) {
          const u = us[i], v = vs[i];
          const x0 = u * f.L;
          const halfH = 0.5 * f.H * Math.pow(Math.max(0, 1 - u), 0.72) + 0.018;
          const amp = Math.pow(u, 0.78);
          const ph = x0 * 1.45 - t * 6.3 + f.phase;
          const z = 0.04 + amp * (0.44 * Math.sin(ph) + 0.16 * Math.sin(x0 * 3.0 - t * 9.2 + 1.2 + f.phase));
          const x = x0 * (1.0 - 0.035 * u * (0.5 + 0.5 * Math.cos(ph)));
          const y = -halfH + v * 2 * halfH + amp * (0.16 * Math.sin(ph + 0.7) - 0.12 * u * 0.4);
          pos.setXYZ(i, x, y, z);
        }
      }
      pos.needsUpdate = true;
      f.geo.computeVertexNormals();
      f.geo.attributes.normal.needsUpdate = true;
    }
  }

  deformSails(0);
  deformFlags(0);

  // ---------------- 15. PUBLIC UPDATE ----------------
  function update(t, dt) {
    deformSails(t);
    deformFlags(t);
    if (wheelGroup) wheelGroup.rotation.z = Math.sin(t * 0.62) * 0.24 + Math.sin(t * 1.31 + 0.7) * 0.06;
    for (let i = 0; i < halos.length; i++) {
      const h = halos[i];
      const fl = 1 + 0.045 * Math.sin(t * 7.3 + h.phase) + 0.025 * Math.sin(t * 13.1 + h.phase * 2.0);
      h.sprite.scale.setScalar(h.base * fl);
      h.sprite.material.opacity = 0.56 + 0.07 * Math.sin(t * 6.1 + h.phase);
    }
    for (const p of pointLights) {
      p.light.intensity = p.base * (1 + 0.05 * Math.sin(t * 8.1 + p.phase) + 0.03 * Math.sin(t * 14.3 + p.phase * 2.3));
    }
  }

  ctx.stats = stats;
  ctx.totalTris = Math.round(totalTris);
  return { group, update, stats, totalTris: Math.round(totalTris), sails, flags, pointLights, resetDeform: () => { deformSails(0); deformFlags(0); } };
}
