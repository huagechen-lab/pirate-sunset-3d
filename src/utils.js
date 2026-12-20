import * as THREE from 'three';

// ---------- deterministic RNG ----------
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const damp = (cur, target, lambda, dt) => lerp(cur, target, 1 - Math.exp(-lambda * dt));

export function composeM(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'XYZ'));
  m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz));
  return m;
}

export function basisM(px, py, pz, xAxis, yAxis, zAxis) {
  const m = new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis);
  m.setPosition(px, py, pz);
  return m;
}

// ---------- geometry bucket (merges static geometry per material) ----------
export class GeoBucket {
  constructor() { this.geoms = []; this.tris = 0; }
  add(geometry, matrix = null) {
    let g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    if (matrix) g.applyMatrix4(matrix);
    for (const k of Object.keys(g.attributes)) {
      if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    }
    const pos = g.attributes.position;
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) {
      const count = pos.count;
      const uv = new Float32Array(count * 2);
      for (let i = 0; i < count; i++) { uv[i * 2] = (pos.getX(i) + pos.getZ(i)) * 0.35; uv[i * 2 + 1] = pos.getY(i) * 0.35; }
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    }
    this.geoms.push(g);
    this.tris += pos.count / 3;
    return g;
  }
  addM(geometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    return this.add(geometry, composeM(x, y, z, rx, ry, rz, sx, sy, sz));
  }
  build() {
    let total = 0;
    for (const g of this.geoms) total += g.attributes.position.count;
    const position = new Float32Array(total * 3);
    const normal = new Float32Array(total * 3);
    const uv = new Float32Array(total * 2);
    let po = 0, uo = 0;
    for (const g of this.geoms) {
      const p = g.attributes.position.array, n = g.attributes.normal.array, u = g.attributes.uv.array;
      position.set(p, po); normal.set(n, po); uv.set(u, uo);
      po += p.length; uo += u.length;
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(position, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    out.computeBoundingSphere();
    return out;
  }
  mesh(material, opts = {}) {
    const m = new THREE.Mesh(this.build(), material);
    m.castShadow = opts.castShadow !== false;
    m.receiveShadow = opts.receiveShadow !== false;
    if (opts.name) m.name = opts.name;
    return m;
  }
}

// ---------- tube / rope helpers ----------
function pathLength(pts) {
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += pts[i].distanceTo(pts[i - 1]);
  return len;
}

export function tubeGeo(points, radius, radial = 5, segs = null, closed = false) {
  const pts = points.map(p => (p.isVector3 ? p : new THREE.Vector3(p[0], p[1], p[2])));
  let curve;
  if (pts.length === 2) curve = new THREE.LineCurve3(pts[0], pts[1]);
  else curve = new THREE.CatmullRomCurve3(pts, closed, 'centripetal');
  let n = segs;
  if (!n) {
    const len = pathLength(pts);
    n = pts.length === 2 ? 1 : clamp(Math.ceil(len / 1.1), 3, 64);
  }
  return new THREE.TubeGeometry(curve, n, radius, radial, closed);
}

export function addTube(bucket, points, radius, radial = 5, segs = null, matrix = null, closed = false) {
  return bucket.add(tubeGeo(points, radius, radial, segs, closed), matrix);
}

export function sagPoints(a, b, sag = 0.5, n = 7) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const p = new THREE.Vector3().lerpVectors(a, b, t);
    p.y -= sag * 4 * t * (1 - t);
    out.push(p);
  }
  return out;
}

export function addRope(bucket, a, b, radius = 0.045, sag = 0.0, radial = 5) {
  let pts;
  if (sag > 0.001) {
    const d = a.distanceTo(b);
    const n = clamp(Math.ceil(d / 3.0), 3, 14);
    pts = sagPoints(a, b, sag, n * 2);
  } else {
    pts = [a, b];
  }
  const len = pathLength(pts);
  const segs = pts.length === 2 ? 1 : clamp(Math.ceil(len / 1.6), 4, 28);
  return bucket.add(tubeGeo(pts, radius, radial, segs));
}

export function latheGeo(profile, segments = 14) {
  const pts = profile.map(p => p.isVector2 ? new THREE.Vector2(Math.max(0, p.x), p.y) : new THREE.Vector2(Math.max(0, p[0]), p[1]));
  return new THREE.LatheGeometry(pts, segments);
}

export function addLathe(bucket, profile, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, segments = 14) {
  return bucket.add(latheGeo(profile, segments), composeM(x, y, z, rx, ry, rz, sx, sy, sz));
}

export function addSparMatrix(bucket, a, b, r0, r1, radial = 10) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  if (len < 1e-5) return;
  const geo = new THREE.CylinderGeometry(r1, r0, len, radial, 1, false);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  const m = new THREE.Matrix4().compose(new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
  bucket.add(geo, m);
}

// ---------- textures ----------
export function canvasTexture(canvas, { srgb = true, repeat = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping; }
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function grainStroke(ctx, rng, x, y, len, amp, color, alpha) {
  ctx.strokeStyle = color;
  ctx.globalAlpha = alpha;
  ctx.lineWidth = 0.6 + rng() * 1.2;
  ctx.beginPath();
  ctx.moveTo(x, y);
  const n = 6;
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    ctx.lineTo(x + len * t, y + Math.sin(t * 7 + rng() * 5) * amp + (rng() - 0.5) * amp * 0.7);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
}

export function makeHullTextures() {
  const S = 1024;
  const rng = mulberry32(1337);
  const c = makeCanvas(S, S), x = c.getContext('2d');
  const b = makeCanvas(S, S), bx = b.getContext('2d');
  const rows = 9, rh = S / rows;
  const palette = ['#6b4632', '#78513b', '#5f3d2b', '#835a40', '#6c4833', '#583828'];
  x.fillStyle = '#4a2f21'; x.fillRect(0, 0, S, S);
  bx.fillStyle = '#808080'; bx.fillRect(0, 0, S, S);
  for (let r = 0; r < rows; r++) {
    const y0 = r * rh;
    x.fillStyle = palette[Math.floor(rng() * palette.length)];
    x.fillRect(0, y0, S, rh);
    // plank tint gradient
    const g = x.createLinearGradient(0, y0, 0, y0 + rh);
    g.addColorStop(0, 'rgba(255,190,120,0.06)');
    g.addColorStop(0.5, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.22)');
    x.fillStyle = g; x.fillRect(0, y0, S, rh);
    // grain
    for (let i = 0; i < 85; i++) {
      const gx = rng() * S, gy = y0 + 10 + rng() * (rh - 20), len = 60 + rng() * 220;
      const dark = rng() > 0.45;
      grainStroke(x, rng, gx, gy, len, 2 + rng() * 5, dark ? '#170d08' : '#8a5c3d', 0.07 + rng() * 0.12);
      grainStroke(bx, rng, gx, gy, len, 2 + rng() * 5, dark ? '#2a2a2a' : '#d8d8d8', 0.10 + rng() * 0.12);
    }
    // knots
    if (rng() > 0.35) {
      const kx = rng() * S, ky = y0 + rh * (0.3 + rng() * 0.4);
      for (let k = 0; k < 5; k++) {
        x.strokeStyle = `rgba(18,10,6,${0.25 - k * 0.03})`;
        x.lineWidth = 2;
        x.beginPath(); x.ellipse(kx, ky, 6 + k * 5, 3 + k * 2.4, 0.2, 0, Math.PI * 2); x.stroke();
      }
    }
    // caulk seam + plank bevel
    const sy = y0 + rh - 2;
    x.fillStyle = '#0f0906'; x.fillRect(0, sy, S, 4);
    x.fillStyle = 'rgba(255,205,150,0.09)'; x.fillRect(0, y0 + 1, S, 2);
    x.fillStyle = 'rgba(0,0,0,0.28)'; x.fillRect(0, sy - 6, S, 5);
    bx.fillStyle = '#161616'; bx.fillRect(0, sy, S, 4);
    bx.fillStyle = '#b0b0b0'; bx.fillRect(0, y0 + 1, S, 2);
    // nails / treenails
    for (let k = 0; k < 16; k++) {
      const nx = 20 + k * (S / 16) + (rng() - 0.5) * 26;
      for (const ny of [y0 + 13, y0 + rh - 16]) {
        x.fillStyle = '#150d09'; x.beginPath(); x.arc(nx, ny, 3.2, 0, Math.PI * 2); x.fill();
        x.fillStyle = 'rgba(200,150,100,0.28)'; x.beginPath(); x.arc(nx - 1, ny - 1, 1.3, 0, Math.PI * 2); x.fill();
        bx.fillStyle = '#2c2c2c'; bx.beginPath(); bx.arc(nx, ny, 3.2, 0, Math.PI * 2); bx.fill();
      }
    }
  }
  // stains and salt
  for (let i = 0; i < 14; i++) {
    const sx = rng() * S, sy = rng() * S, r = 60 + rng() * 180;
    const grd = x.createRadialGradient(sx, sy, 0, sx, sy, r);
    const dark = rng() > 0.4;
    grd.addColorStop(0, dark ? 'rgba(8,5,4,0.20)' : 'rgba(170,130,95,0.10)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = grd; x.fillRect(sx - r, sy - r, r * 2, r * 2);
  }
  // fine speckle
  for (let i = 0; i < 3500; i++) {
    const px = rng() * S, py = rng() * S;
    x.fillStyle = rng() > 0.5 ? 'rgba(0,0,0,0.10)' : 'rgba(220,170,120,0.06)';
    x.fillRect(px, py, 1 + rng() * 2.2, 1 + rng() * 2.2);
  }
  // vignette
  const vg = x.createLinearGradient(0, 0, 0, S);
  vg.addColorStop(0, 'rgba(0,0,0,0.10)'); vg.addColorStop(0.5, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.22)');
  x.fillStyle = vg; x.fillRect(0, 0, S, S);
  return { map: canvasTexture(c), bump: canvasTexture(b, { srgb: false }) };
}

export function makeDeckTextures() {
  const S = 1024;
  const rng = mulberry32(4242);
  const c = makeCanvas(S, S), x = c.getContext('2d');
  const b = makeCanvas(S, S), bx = b.getContext('2d');
  const cols = 9, cw = S / cols;
  const palette = ['#8a5a33', '#93623a', '#7e502c', '#9b6a3f', '#85562f', '#8f5f37'];
  x.fillStyle = '#3d291a'; x.fillRect(0, 0, S, S);
  bx.fillStyle = '#808080'; bx.fillRect(0, 0, S, S);
  for (let cidx = 0; cidx < cols; cidx++) {
    const x0 = cidx * cw;
    const joints = [-1, S * (0.22 + rng() * 0.25), S * (0.62 + rng() * 0.2), S + 1];
    for (let j = 0; j < joints.length - 1; j++) {
      const ya = joints[j], yb = joints[j + 1];
      x.fillStyle = palette[Math.floor(rng() * palette.length)];
      x.fillRect(x0, ya, cw, yb - ya);
      const g = x.createLinearGradient(x0, 0, x0 + cw, 0);
      g.addColorStop(0, 'rgba(255,220,160,0.10)'); g.addColorStop(0.45, 'rgba(255,220,160,0.0)'); g.addColorStop(1, 'rgba(0,0,0,0.20)');
      x.fillStyle = g; x.fillRect(x0, ya, cw, yb - ya);
      for (let i = 0; i < 34; i++) {
        const gx = x0 + 8 + rng() * (cw - 16), gy = ya + rng() * (yb - ya), len = 40 + rng() * 180;
        const dark = rng() > 0.45;
        x.save(); x.translate(gx, gy); x.rotate(Math.PI / 2);
        grainStroke(x, rng, 0, 0, len, 1.5 + rng() * 3.5, dark ? '#3a2413' : '#d2a472', 0.08 + rng() * 0.12);
        grainStroke(bx, rng, 0, 0, len, 1.5 + rng() * 3.5, dark ? '#3a3a3a' : '#d0d0d0', 0.10 + rng() * 0.10);
        x.restore();
      }
      // nails near butt joints
      for (const ny of [ya + 14, yb - 14]) {
        if (ny > 8 && ny < S - 8) {
          for (const nx of [x0 + cw * 0.28, x0 + cw * 0.72]) {
            x.fillStyle = 'rgba(20,14,10,0.8)'; x.beginPath(); x.arc(nx, ny, 3, 0, Math.PI * 2); x.fill();
            bx.fillStyle = '#303030'; bx.beginPath(); bx.arc(nx, ny, 3, 0, Math.PI * 2); bx.fill();
          }
        }
      }
      // butt seam
      if (ya > 0) { x.fillStyle = '#170f09'; x.fillRect(x0, ya - 2, cw, 4); bx.fillStyle = '#222'; bx.fillRect(x0, ya - 2, cw, 4); }
    }
    // long seams
    const sx = x0 + cw - 2;
    x.fillStyle = '#1a110a'; x.fillRect(sx, 0, 5, S);
    x.fillStyle = 'rgba(230,180,120,0.10)'; x.fillRect(x0 + 2, 0, 2, S);
    x.fillStyle = 'rgba(0,0,0,0.22)'; x.fillRect(sx - 6, 0, 5, S);
    bx.fillStyle = '#151515'; bx.fillRect(sx, 0, 5, S);
    bx.fillStyle = '#b4b4b4'; bx.fillRect(x0 + 2, 0, 2, S);
  }
  // weathering patches
  for (let i = 0; i < 18; i++) {
    const sx = rng() * S, sy = rng() * S, r = 50 + rng() * 180;
    const grd = x.createRadialGradient(sx, sy, 0, sx, sy, r);
    const dark = rng() > 0.45;
    grd.addColorStop(0, dark ? 'rgba(35,20,10,0.22)' : 'rgba(255,210,150,0.12)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = grd; x.fillRect(sx - r, sy - r, r * 2, r * 2);
  }
  for (let i = 0; i < 5000; i++) {
    x.fillStyle = rng() > 0.5 ? 'rgba(0,0,0,0.08)' : 'rgba(255,225,180,0.06)';
    x.fillRect(rng() * S, rng() * S, 1 + rng() * 2, 1 + rng() * 2);
  }
  return { map: canvasTexture(c), bump: canvasTexture(b, { srgb: false }) };
}

export function makeHullLetteringTexture() {
  // Painted nameplate for both broadsides of the main ship: "DeepSeek 1214"
  const W = 2048, H = 256;
  const c = makeCanvas(W, H), x = c.getContext('2d');
  const rng = mulberry32(1214);
  x.clearRect(0, 0, W, H);
  const m = 18, w = W - m * 2, h = H - m * 2, r = 64;
  // deep lacquer plaque with a soft bevelled edge
  const plaque = () => { x.beginPath(); x.moveTo(m + r, m); x.arcTo(m + w, m, m + w, m + h, r); x.arcTo(m + w, m + h, m, m + h, r); x.arcTo(m, m + h, m, m, r); x.arcTo(m, m, m + w, m, r); x.closePath(); };
  const pg = x.createLinearGradient(0, m, 0, m + h);
  pg.addColorStop(0, '#3a0b13'); pg.addColorStop(0.16, '#260910'); pg.addColorStop(0.55, '#1a060c'); pg.addColorStop(0.86, '#270910'); pg.addColorStop(1, '#120408');
  plaque(); x.fillStyle = pg; x.fill();
  x.save(); plaque(); x.clip();
  // lacquer sheen + subtle brushed grain
  const sheen = x.createLinearGradient(0, 0, W, 0);
  sheen.addColorStop(0, 'rgba(0,0,0,0.35)'); sheen.addColorStop(0.12, 'rgba(255,170,120,0.06)'); sheen.addColorStop(0.5, 'rgba(255,190,130,0.11)'); sheen.addColorStop(0.88, 'rgba(255,170,120,0.06)'); sheen.addColorStop(1, 'rgba(0,0,0,0.35)');
  x.fillStyle = sheen; x.fillRect(0, 0, W, H);
  for (let i = 0; i < 60; i++) {
    const yy = m + rng() * h; x.strokeStyle = rng() > 0.5 ? 'rgba(255,180,120,0.05)' : 'rgba(0,0,0,0.16)'; x.lineWidth = 1 + rng() * 2.5;
    x.beginPath(); x.moveTo(m, yy); x.bezierCurveTo(W * 0.3, yy + (rng() - 0.5) * 10, W * 0.7, yy + (rng() - 0.5) * 10, W - m, yy); x.stroke();
  }
  // gold double border
  const goldH = x.createLinearGradient(0, 0, W, 0);
  goldH.addColorStop(0, '#9a6320'); goldH.addColorStop(0.18, '#f3c36a'); goldH.addColorStop(0.42, '#ffe7ac'); goldH.addColorStop(0.6, '#e8ad4e'); goldH.addColorStop(0.82, '#ffdf98'); goldH.addColorStop(1, '#8f5a1c');
  x.lineJoin = 'round';
  x.strokeStyle = 'rgba(0,0,0,0.55)'; x.lineWidth = 13; x.beginPath(); x.moveTo(m + 14 + r, m + 14); x.arcTo(m + w - 14, m + 14, m + w - 14, m + h - 14, r); x.arcTo(m + w - 14, m + h - 14, m + 14, m + h - 14, r); x.arcTo(m + 14, m + h - 14, m + 14, m + 14, r); x.arcTo(m + 14, m + 14, m + w - 14, m + 14, r); x.closePath(); x.stroke();
  x.strokeStyle = goldH; x.lineWidth = 6; x.beginPath(); x.moveTo(m + 14 + r, m + 14); x.arcTo(m + w - 14, m + 14, m + w - 14, m + h - 14, r); x.arcTo(m + w - 14, m + h - 14, m + 14, m + h - 14, r); x.arcTo(m + 14, m + h - 14, m + 14, m + 14, r); x.arcTo(m + 14, m + 14, m + w - 14, m + 14, r); x.closePath(); x.stroke();
  x.strokeStyle = 'rgba(245,194,104,0.55)'; x.lineWidth = 2; x.beginPath(); x.moveTo(m + 30 + r, m + 30); x.arcTo(m + w - 30, m + 30, m + w - 30, m + h - 30, r * 0.7); x.arcTo(m + w - 30, m + h - 30, m + 30, m + h - 30, r * 0.7); x.arcTo(m + 30, m + h - 30, m + 30, m + 30, r * 0.7); x.arcTo(m + 30, m + 30, m + w - 30, m + 30, r * 0.7); x.closePath(); x.stroke();
  x.restore();

  // lettering
  const text = 'DeepSeek 1214';
  x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
  let fs = 188;
  x.font = `700 ${fs}px Georgia, "Times New Roman", "Palatino Linotype", serif`;
  let tw = x.measureText(text).width;
  const target = 1580;
  let sx = Math.min(1.32, target / tw);
  if (sx < 0.9) { fs *= 0.94; x.font = `700 ${fs}px Georgia, "Times New Roman", "Palatino Linotype", serif`; tw = x.measureText(text).width; sx = Math.min(1.32, target / tw); }
  const drawW = tw * sx;
  const cx = W / 2, cy = H / 2 + 6;
  // side ornaments: small compass diamonds + curls outside the lettering
  const orn = (ox, dir) => {
    x.save(); x.translate(ox, cy - 2); x.scale(dir, 1); x.strokeStyle = '#e2ad55'; x.fillStyle = '#f6cc72'; x.lineWidth = 4; x.lineCap = 'round';
    x.beginPath(); x.moveTo(-4, 0); x.bezierCurveTo(18, -34, 46, -26, 42, -4); x.bezierCurveTo(38, 12, 16, 8, 18, -6); x.stroke();
    x.beginPath(); x.moveTo(-4, 0); x.bezierCurveTo(18, 34, 46, 26, 42, 4); x.bezierCurveTo(38, -12, 16, -8, 18, 6); x.stroke();
    x.beginPath(); x.moveTo(-30, 0); x.lineTo(-8, -13); x.lineTo(8, 0); x.lineTo(-8, 13); x.closePath(); x.fill();
    x.fillStyle = '#fff1c4'; x.beginPath(); x.arc(18, 0, 4, 0, 6.29); x.fill();
    x.restore();
  };
  const leftEnd = cx - drawW / 2, rightEnd = cx + drawW / 2;
  orn(leftEnd - 58, 1); orn(rightEnd + 58, -1);
  x.save(); x.translate(cx, cy); x.scale(sx, 1); x.font = `700 ${fs}px Georgia, "Times New Roman", "Palatino Linotype", serif`;
  // dark carved shadow + outline
  x.shadowColor = 'rgba(0,0,0,0.85)'; x.shadowBlur = 10; x.shadowOffsetY = 6; x.shadowOffsetX = 0;
  x.strokeStyle = '#2a0b06'; x.lineWidth = 18; x.strokeText(text, 0, 0);
  x.shadowColor = 'transparent'; x.shadowBlur = 0; x.shadowOffsetY = 0;
  x.strokeStyle = '#7a4818'; x.lineWidth = 8; x.strokeText(text, 0, 0);
  // gilded fill with a crisp bright top bevel
  const tg = x.createLinearGradient(0, -fs * 0.5, 0, fs * 0.52);
  tg.addColorStop(0, '#fff7db'); tg.addColorStop(0.30, '#ffe19a'); tg.addColorStop(0.55, '#f4bb57'); tg.addColorStop(0.80, '#cf8a2b'); tg.addColorStop(1, '#ffe2a0');
  x.fillStyle = tg; x.fillText(text, 0, 0);
  x.strokeStyle = 'rgba(255,246,210,0.55)'; x.lineWidth = 2.2; x.strokeText(text, 0, -2.5);
  // tiny worn highlights & speckles on gilding
  x.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < 90; i++) {
    x.fillStyle = rng() > 0.5 ? 'rgba(255,250,225,0.16)' : 'rgba(90,45,10,0.2)';
    x.fillRect(-tw / 2 + rng() * tw, -fs * 0.45 + rng() * fs * 0.9, 2 + rng() * 9, 1.5 + rng() * 2.5);
  }
  x.restore();
  const t = canvasTexture(c, { repeat: false });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

export function makeSailTextures() {
  const W = 512, H = 1024;
  const rng = mulberry32(9001);
  const c = makeCanvas(W, H), x = c.getContext('2d');
  const b = makeCanvas(W, H), bx = b.getContext('2d');
  // warm canvas base
  const base = x.createLinearGradient(0, 0, W, H);
  base.addColorStop(0, '#ead6b0'); base.addColorStop(0.45, '#e2c99d'); base.addColorStop(1, '#d2b687');
  x.fillStyle = base; x.fillRect(0, 0, W, H);
  bx.fillStyle = '#808080'; bx.fillRect(0, 0, W, H);
  // fabric mottling
  for (let i = 0; i < 40; i++) {
    const cx = rng() * W, cy = rng() * H, r = 50 + rng() * 190;
    const grd = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    const dark = rng() > 0.42;
    grd.addColorStop(0, dark ? 'rgba(110,80,45,0.10)' : 'rgba(255,246,220,0.12)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = grd; x.fillRect(cx - r, cy - r, r * 2, r * 2);
  }
  // vertical cloth panels + seams
  const panels = 5, pw = W / panels;
  for (let p = 0; p <= panels; p++) {
    const px = Math.round(p * pw);
    x.fillStyle = 'rgba(105,80,50,0.30)'; x.fillRect(px - 2, 0, 4, H);
    x.fillStyle = 'rgba(255,248,230,0.25)'; x.fillRect(px + 2, 0, 2, H);
    bx.fillStyle = '#424242'; bx.fillRect(px - 2, 0, 4, H);
    // double stitch lines
    x.strokeStyle = 'rgba(90,64,38,0.45)'; x.lineWidth = 1.4; x.setLineDash([7, 6]);
    for (const off of [-8, 8]) { x.beginPath(); x.moveTo(px + off, 0); x.lineTo(px + off, H); x.stroke(); }
    x.setLineDash([]);
  }
  // reef bands
  for (const yy of [190, 372]) {
    x.fillStyle = 'rgba(120,92,58,0.25)'; x.fillRect(0, yy - 12, W, 24);
    x.fillStyle = 'rgba(80,58,36,0.50)'; x.fillRect(0, yy - 10, W, 2); x.fillRect(0, yy + 8, W, 2);
    bx.fillStyle = '#505050'; bx.fillRect(0, yy - 8, W, 16);
    for (let px = 26; px < W; px += 58) {
      x.fillStyle = 'rgba(70,50,30,0.55)'; x.beginPath(); x.ellipse(px, yy, 3.5, 7, 0, 0, Math.PI * 2); x.fill();
      x.fillStyle = 'rgba(240,224,190,0.55)'; x.beginPath(); x.ellipse(px - 0.7, yy - 0.7, 2, 5, 0, 0, Math.PI * 2); x.fill();
    }
  }
  // patched repairs
  function patch(px, py, pw2, ph, rot) {
    x.save(); x.translate(px, py); x.rotate(rot);
    x.fillStyle = 'rgba(198,170,126,0.72)'; x.fillRect(-pw2 / 2, -ph / 2, pw2, ph);
    x.fillStyle = 'rgba(255,240,210,0.20)'; x.fillRect(-pw2 / 2 + 5, -ph / 2 + 5, pw2 - 10, ph - 10);
    x.strokeStyle = 'rgba(78,56,34,0.65)'; x.lineWidth = 2; x.setLineDash([5, 5]);
    x.strokeRect(-pw2 / 2 + 5, -ph / 2 + 5, pw2 - 10, ph - 10);
    x.setLineDash([]);
    x.strokeStyle = 'rgba(80,58,36,0.5)'; x.lineWidth = 1.5;
    x.beginPath(); x.moveTo(-pw2 / 2, 0); x.lineTo(pw2 / 2, 0); x.stroke();
    x.restore();
  }
  patch(150, 610, 118, 96, -0.04);
  patch(360, 790, 92, 118, 0.05);
  patch(420, 260, 74, 64, -0.08);
  // hems
  x.fillStyle = 'rgba(96,72,46,0.35)'; x.fillRect(0, 0, 12, H); x.fillRect(W - 12, 0, 12, H);
  x.fillStyle = 'rgba(96,72,46,0.45)'; x.fillRect(0, H - 24, W, 24);
  x.fillStyle = 'rgba(50,36,22,0.32)'; x.fillRect(0, 0, W, 14);
  x.strokeStyle = 'rgba(86,62,38,0.55)'; x.lineWidth = 1.6; x.setLineDash([8, 6]);
  x.strokeRect(14, 14, W - 28, H - 34); x.setLineDash([]);
  // grime towards the foot
  const gr = x.createLinearGradient(0, H * 0.6, 0, H);
  gr.addColorStop(0, 'rgba(70,50,30,0)'); gr.addColorStop(1, 'rgba(70,50,30,0.28)');
  x.fillStyle = gr; x.fillRect(0, H * 0.6, W, H * 0.4);
  // fine weave noise
  for (let i = 0; i < 7000; i++) {
    const px = rng() * W, py = rng() * H;
    x.fillStyle = rng() > 0.5 ? 'rgba(70,50,30,0.06)' : 'rgba(255,248,232,0.07)';
    x.fillRect(px, py, 1 + rng() * 2, 1 + rng() * 2);
  }
  // subtle weave bump
  for (let i = 0; i < 5000; i++) {
    bx.fillStyle = rng() > 0.5 ? 'rgba(0,0,0,0.10)' : 'rgba(255,255,255,0.10)';
    bx.fillRect(rng() * W, rng() * H, 2, 2);
  }
  return { map: canvasTexture(c), bump: canvasTexture(b, { srgb: false }) };
}

export function makeFlagTexture() {
  const W = 1024, H = 640;
  const rng = mulberry32(1066);
  const c = makeCanvas(W, H), x = c.getContext('2d');
  // tattered black cloth silhouette
  x.clearRect(0, 0, W, H);
  x.save();
  x.beginPath();
  x.moveTo(0, 8);
  x.bezierCurveTo(250, 0, 620, 4, 930, 10);
  // ragged fly edge
  const tatter = [[972, 52], [934, 96], [980, 140], [926, 196], [968, 250], [922, 310], [958, 372], [920, 432], [964, 492], [918, 548], [946, 600], [900, 632]];
  for (const p of tatter) x.lineTo(p[0] + (rng() - 0.5) * 16, p[1]);
  x.bezierCurveTo(620, 636, 280, 626, 0, 634);
  x.closePath();
  x.clip();
  // cloth fill
  const g = x.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#121015'); g.addColorStop(0.45, '#0d0c11'); g.addColorStop(1, '#17131a');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  // cloth folds / weave
  for (let i = 0; i < 26; i++) {
    const fx = rng() * W, w = 40 + rng() * 110;
    const fg = x.createLinearGradient(fx, 0, fx + w, 0);
    fg.addColorStop(0, 'rgba(0,0,0,0)'); fg.addColorStop(0.5, rng() > 0.5 ? 'rgba(80,72,88,0.16)' : 'rgba(0,0,0,0.28)'); fg.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = fg; x.fillRect(fx, 0, w, H);
  }
  for (let i = 0; i < 4500; i++) {
    x.fillStyle = rng() > 0.5 ? 'rgba(120,110,125,0.05)' : 'rgba(0,0,0,0.2)';
    x.fillRect(rng() * W, rng() * H, 1 + rng() * 2, 1 + rng() * 2);
  }
  // faint large emblem ring for richness (no text)
  x.strokeStyle = 'rgba(190,170,140,0.10)'; x.lineWidth = 6;
  x.beginPath(); x.ellipse(475, 320, 372, 262, 0, 0, Math.PI * 2); x.stroke();
  x.strokeStyle = 'rgba(190,170,140,0.18)'; x.lineWidth = 2.5;
  x.beginPath(); x.ellipse(475, 320, 352, 244, 0, 0, Math.PI * 2); x.stroke();

  function bone(cx, cy, ang) {
    x.save(); x.translate(cx, cy); x.rotate(ang);
    const L = 520, r = 25;
    // shaft
    x.fillStyle = '#e8dcc3';
    x.beginPath(); x.roundRect(-L / 2, -r, L, r * 2, r); x.fill();
    // ends
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        x.beginPath(); x.arc(sx * (L / 2 - 6), sy * 24, 36, 0, Math.PI * 2); x.fill();
      }
    }
    // shading
    const sg = x.createLinearGradient(0, -60, 0, 60);
    sg.addColorStop(0, 'rgba(255,250,235,0.25)'); sg.addColorStop(0.55, 'rgba(255,255,255,0)'); sg.addColorStop(1, 'rgba(40,25,20,0.38)');
    x.globalCompositeOperation = 'source-atop';
    x.fillStyle = sg; x.fillRect(-L / 2 - 50, -70, L + 100, 140);
    x.globalCompositeOperation = 'source-over';
    x.restore();
  }
  x.save();
  // draw bones as solid shapes on a temp buffer so shading stays inside bone
  // bones are drawn directly on black cloth; colours blend with dark fill, fine
  bone(470, 325, -0.62);
  bone(470, 325, 0.62);

  // skull
  x.save();
  x.translate(470, 300);
  // jaw + cheeks shape
  x.fillStyle = '#f0e5cd';
  x.beginPath();
  x.moveTo(-128, -10);
  x.bezierCurveTo(-150, -125, -88, -208, 0, -210);
  x.bezierCurveTo(92, -208, 152, -125, 130, -10);
  x.bezierCurveTo(124, 42, 108, 58, 100, 84);
  x.bezierCurveTo(96, 108, 98, 130, 92, 152);
  x.bezierCurveTo(84, 186, 46, 198, 0, 198);
  x.bezierCurveTo(-46, 198, -84, 186, -92, 152);
  x.bezierCurveTo(-98, 130, -96, 108, -100, 84);
  x.bezierCurveTo(-108, 58, -126, 42, -128, -10);
  x.closePath();
  x.fill();
  // cheek shading
  const skg = x.createLinearGradient(0, -210, 0, 200);
  skg.addColorStop(0, 'rgba(255,252,240,0.35)'); skg.addColorStop(0.45, 'rgba(255,240,215,0.0)'); skg.addColorStop(1, 'rgba(52,36,26,0.42)');
  x.fillStyle = skg;
  x.beginPath(); x.ellipse(0, -12, 136, 205, 0, 0, Math.PI * 2); x.fill();
  // temple shading
  for (const sx of [-1, 1]) {
    const tg = x.createRadialGradient(sx * 105, 20, 10, sx * 105, 20, 80);
    tg.addColorStop(0, 'rgba(60,40,28,0.28)'); tg.addColorStop(1, 'rgba(60,40,28,0)');
    x.fillStyle = tg; x.beginPath(); x.arc(sx * 105, 20, 80, 0, Math.PI * 2); x.fill();
  }
  // eye sockets (angled, menacing)
  x.fillStyle = '#0c0b10';
  for (const sx of [-1, 1]) {
    x.save(); x.translate(sx * 54, -42); x.rotate(sx * 0.28);
    x.beginPath(); x.ellipse(0, 0, 40, 47, 0, 0, Math.PI * 2); x.fill();
    // inner angry cut
    x.beginPath(); x.moveTo(sx * 24, 14); x.lineTo(-sx * 34, 34); x.lineTo(sx * 6, 44); x.closePath(); x.fill();
    // faint ember glow deep inside
    const eg = x.createRadialGradient(-sx * 4, 8, 2, -sx * 4, 8, 26);
    eg.addColorStop(0, 'rgba(255,110,40,0.25)'); eg.addColorStop(1, 'rgba(255,110,40,0)');
    x.fillStyle = eg; x.beginPath(); x.ellipse(-sx * 4, 8, 22, 22, 0, 0, Math.PI * 2); x.fill();
    x.restore();
  }
  // brow fissures
  x.strokeStyle = 'rgba(38,26,20,0.75)'; x.lineWidth = 5; x.lineCap = 'round';
  x.beginPath(); x.moveTo(-96, -104); x.quadraticCurveTo(-42, -132, -6, -110); x.stroke();
  x.beginPath(); x.moveTo(96, -104); x.quadraticCurveTo(42, -132, 6, -110); x.stroke();
  // nose
  x.fillStyle = '#0c0b10';
  x.beginPath(); x.moveTo(0, -22); x.bezierCurveTo(-22, 10, -28, 34, -16, 42); x.bezierCurveTo(-6, 46, -2, 32, 0, 24); x.bezierCurveTo(2, 32, 6, 46, 16, 42); x.bezierCurveTo(28, 34, 22, 10, 0, -22); x.closePath(); x.fill();
  // cheekbone lines
  x.strokeStyle = 'rgba(50,32,24,0.45)'; x.lineWidth = 3.5;
  x.beginPath(); x.moveTo(-106, 58); x.quadraticCurveTo(-88, 80, -92, 104); x.stroke();
  x.beginPath(); x.moveTo(106, 58); x.quadraticCurveTo(88, 80, 92, 104); x.stroke();
  // mouth gap
  x.fillStyle = '#0c0b10';
  x.beginPath(); x.roundRect(-54, 118, 108, 26, 10); x.fill();
  // teeth
  x.strokeStyle = '#17121a'; x.lineWidth = 5;
  for (let tx = -40; tx <= 40; tx += 16) { x.beginPath(); x.moveTo(tx, 108); x.lineTo(tx, 164); x.stroke(); }
  x.fillStyle = '#0c0b10'; x.beginPath(); x.roundRect(-58, 156, 116, 14, 7); x.fill();
  // cracks
  x.strokeStyle = 'rgba(52,36,26,0.6)'; x.lineWidth = 3;
  x.beginPath(); x.moveTo(-18, -204); x.lineTo(-8, -168); x.lineTo(-24, -146); x.lineTo(-12, -126); x.stroke();
  x.beginPath(); x.moveTo(54, -192); x.lineTo(42, -164); x.lineTo(56, -148); x.stroke();
  x.beginPath(); x.moveTo(-66, 10); x.lineTo(-48, 24); x.lineTo(-58, 44); x.stroke();
  x.restore();

  // worn edge shading
  x.globalCompositeOperation = 'source-atop';
  const eg2 = x.createLinearGradient(0, 0, 0, H);
  eg2.addColorStop(0, 'rgba(80,50,35,0.28)'); eg2.addColorStop(0.2, 'rgba(0,0,0,0)'); eg2.addColorStop(0.8, 'rgba(0,0,0,0)'); eg2.addColorStop(1, 'rgba(90,58,40,0.33)');
  x.fillStyle = eg2; x.fillRect(0, 0, W, H);
  const eg3 = x.createLinearGradient(0, 0, W, 0);
  eg3.addColorStop(0, 'rgba(60,40,28,0.3)'); eg3.addColorStop(0.1, 'rgba(0,0,0,0)'); eg3.addColorStop(0.86, 'rgba(0,0,0,0)'); eg3.addColorStop(1, 'rgba(110,72,50,0.45)');
  x.fillStyle = eg3; x.fillRect(0, 0, W, H);
  x.restore();
  // holes & tears via destination-out (outside the clip)
  x.globalCompositeOperation = 'destination-out';
  const holes = [[836, 150, 20, 34, 0.4], [882, 330, 16, 42, -0.3], [812, 520, 22, 28, 0.2], [720, 70, 10, 13, 0], [620, 595, 12, 16, 0.4]];
  for (const [hx, hy, rx, ry, rot] of holes) {
    x.save(); x.translate(hx, hy); x.rotate(rot);
    x.beginPath(); x.moveTo(-rx, 0); x.quadraticCurveTo(-rx * 0.2, -ry, rx, -ry * 0.3); x.quadraticCurveTo(rx * 0.5, ry, -rx * 0.8, ry * 0.6); x.closePath(); x.fill();
    x.restore();
  }
  x.globalCompositeOperation = 'source-over';
  // reapply clip? holes already cut. bleed slight toasted edge? fine
  x.restore();
  return canvasTexture(c, { repeat: false });
}

export function makePennantTexture() {
  const W = 512, H = 128;
  const c = makeCanvas(W, H), x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#8a1a1b'); g.addColorStop(0.5, '#b22522'); g.addColorStop(1, '#6c1214');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  // golden wave stripe
  x.fillStyle = '#e0aa48'; x.beginPath();
  x.moveTo(0, 54); x.bezierCurveTo(120, 20, 260, 96, 512, 48); x.lineTo(512, 72); x.bezierCurveTo(260, 116, 120, 44, 0, 76); x.closePath(); x.fill();
  x.fillStyle = 'rgba(255,225,160,0.35)'; x.fillRect(0, 6, W, 6);
  // weave noise
  const rng = mulberry32(77);
  for (let i = 0; i < 1500; i++) {
    x.fillStyle = rng() > 0.5 ? 'rgba(0,0,0,0.10)' : 'rgba(255,200,150,0.08)';
    x.fillRect(rng() * W, rng() * H, 2, 2);
  }
  return canvasTexture(c, { repeat: false });
}

export function makeWindowTexture(seed = 1) {
  const W = 192, H = 256;
  const rng = mulberry32(seed * 3571 + 19);
  const c = makeCanvas(W, H), x = c.getContext('2d');
  // transparent base; shape UV already masks arched silhouette via alpha? Keep full rect warm with arched glow
  const g = x.createRadialGradient(W * 0.5, H * 0.58, 8, W * 0.5, H * 0.55, H * 0.72);
  g.addColorStop(0, '#fff2c8'); g.addColorStop(0.35, '#ffd07c'); g.addColorStop(0.72, '#ff9b45'); g.addColorStop(1, '#a34420');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  // curtain silhouettes at edges
  x.fillStyle = 'rgba(110,35,18,0.30)';
  x.beginPath(); x.moveTo(0, 0); x.lineTo(46, 0); x.quadraticCurveTo(22, 110, 34, 256); x.lineTo(0, 256); x.closePath(); x.fill();
  x.beginPath(); x.moveTo(W, 0); x.lineTo(W - 46, 0); x.quadraticCurveTo(W - 22, 110, W - 34, 256); x.lineTo(W, 256); x.closePath(); x.fill();
  // dark vignette bottom
  const vg = x.createLinearGradient(0, H * 0.55, 0, H);
  vg.addColorStop(0, 'rgba(40,10,5,0)'); vg.addColorStop(1, 'rgba(40,10,5,0.55)');
  x.fillStyle = vg; x.fillRect(0, 0, W, H);
  // tiny interior muzzle/warm silhouettes
  for (let i = 0; i < 5; i++) {
    const bx = 40 + rng() * 110, by = 130 + rng() * 80, r = 14 + rng() * 22;
    const bg = x.createRadialGradient(bx, by, 1, bx, by, r);
    bg.addColorStop(0, 'rgba(70,20,8,0.25)'); bg.addColorStop(1, 'rgba(70,20,8,0)');
    x.fillStyle = bg; x.fillRect(bx - r, by - r, r * 2, r * 2);
  }
  const t = canvasTexture(c, { repeat: false });
  return t;
}

export function makeGlowTexture() {
  const S = 256;
  const c = makeCanvas(S, S), x = c.getContext('2d');
  const g = x.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.12, 'rgba(255,240,210,0.85)');
  g.addColorStop(0.32, 'rgba(255,170,85,0.35)');
  g.addColorStop(0.65, 'rgba(255,110,40,0.08)');
  g.addColorStop(1, 'rgba(255,90,30,0)');
  x.fillStyle = g; x.fillRect(0, 0, S, S);
  return canvasTexture(c, { repeat: false });
}

export function makeParticleTexture() {
  const S = 64;
  const c = makeCanvas(S, S), x = c.getContext('2d');
  const rng = mulberry32(31337);
  // irregular clump of overlapping soft bubbles, clipped by a radial falloff
  for (let i = 0; i < 16; i++) {
    const a = rng() * Math.PI * 2, r = Math.pow(rng(), 0.8) * 15;
    const cx = S / 2 + Math.cos(a) * r, cy = S / 2 + Math.sin(a) * r, rad = 7 + rng() * 11;
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, rad);
    g.addColorStop(0, 'rgba(255,255,255,0.52)');
    g.addColorStop(0.55, 'rgba(250,252,255,0.25)');
    g.addColorStop(1, 'rgba(240,248,255,0)');
    x.fillStyle = g; x.beginPath(); x.arc(cx, cy, rad, 0, Math.PI * 2); x.fill();
  }
  // fade the fringe to zero
  x.globalCompositeOperation = 'destination-in';
  const mask = x.createRadialGradient(S / 2, S / 2, 6, S / 2, S / 2, S / 2);
  mask.addColorStop(0, 'rgba(0,0,0,1)'); mask.addColorStop(0.62, 'rgba(0,0,0,0.82)'); mask.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = mask; x.fillRect(0, 0, S, S);
  x.globalCompositeOperation = 'source-over';
  return canvasTexture(c, { repeat: false });
}

export function makeRopeTextures() {
  const W = 64, H = 128;
  const c = makeCanvas(W, H), x = c.getContext('2d');
  x.fillStyle = '#b59a72'; x.fillRect(0, 0, W, H);
  x.strokeStyle = 'rgba(55,38,22,0.55)'; x.lineWidth = 6;
  for (let i = -H; i < W + H; i += 16) {
    x.beginPath(); x.moveTo(i, 0); x.lineTo(i + H * 0.6, H); x.stroke();
  }
  x.strokeStyle = 'rgba(255,235,200,0.35)'; x.lineWidth = 2.5;
  for (let i = -H; i < W + H; i += 16) {
    x.beginPath(); x.moveTo(i + 8, 0); x.lineTo(i + 8 + H * 0.6, H); x.stroke();
  }
  const t = canvasTexture(c);
  t.repeat.set(1, 10);
  return t;
}

// Draw roundRect fallback for older engines
if (typeof CanvasRenderingContext2D !== 'undefined' && !CanvasRenderingContext2D.prototype.roundRect) {
  CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    this.moveTo(x + r, y); this.arcTo(x + w, y, x + w, y + h, r); this.arcTo(x + w, y + h, x, y + h, r);
    this.arcTo(x, y + h, x, y, r); this.arcTo(x, y, x + w, y, r); this.closePath(); return this;
  };
}
