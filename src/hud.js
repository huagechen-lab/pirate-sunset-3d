import * as THREE from 'three';
import { clamp, lerp, smoothstep } from './utils.js';

// Pure iconographic HUD — every glyph is vector geometry drawn on a 2D canvas (no text, no numerals).
const C = {
  gold: '#f3b955', goldHi: '#ffe8b0', goldDk: '#9c5f1c',
  cream: '#fff2dc', red: '#f2574a', redHi: '#ff9a82', redDk: '#8f2029',
  teal: '#7ee0d6', ink: 'rgba(13,8,24,0.62)', inkSoft: 'rgba(22,12,36,0.44)', line: 'rgba(255,224,170,0.36)',
};

const _v = new THREE.Vector3();
function makeProj(camera, W, H, s, lw, lh) {
  return function proj(wx, wy, wz) {
    _v.set(wx, wy, wz).applyMatrix4(camera.matrixWorldInverse);
    const vx = _v.x, vy = _v.y, vz = _v.z;
    _v.applyMatrix4(camera.projectionMatrix);
    const front = vz < -0.2;
    const x = (_v.x * 0.5 + 0.5) * lw, y = (-_v.y * 0.5 + 0.5) * lh;
    return { x, y, front, inside: front && x > 16 && x < lw - 16 && y > 16 && y < lh - 16, vx, vy };
  };
}

function edgePoint(p, lw, lh, marginX = 58, marginTop = 122, marginBottom = 132) {
  const cx = lw * 0.5, cy = lh * 0.5;
  let dx, dy;
  if (p.front) { dx = p.x - cx; dy = p.y - cy; }
  else { dx = p.vx; dy = -p.vy; }
  const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
  const bx0 = marginX, bx1 = lw - marginX, by0 = marginTop, by1 = lh - marginBottom;
  let t = 1e9;
  if (dx > 1e-4) t = Math.min(t, (bx1 - cx) / dx); else if (dx < -1e-4) t = Math.min(t, (bx0 - cx) / dx);
  if (dy > 1e-4) t = Math.min(t, (by1 - cy) / dy); else if (dy < -1e-4) t = Math.min(t, (by0 - cy) / dy);
  return { x: cx + dx * t, y: cy + dy * t, ang: Math.atan2(dy, dx) };
}

function rr(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
}
function poly(ctx, pts, close = true) { ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]); if (close) ctx.closePath(); }
function heartPath(ctx, x, y, r) {
  ctx.beginPath(); ctx.moveTo(x, y + r * 0.92);
  ctx.bezierCurveTo(x - r * 1.45, y + r * 0.05, x - r * 1.05, y - r * 1.0, x, y - r * 0.32);
  ctx.bezierCurveTo(x + r * 1.05, y - r * 1.0, x + r * 1.45, y + r * 0.05, x, y + r * 0.92); ctx.closePath();
}
function chestIcon(ctx, x, y, s, filled, lwScale = 1) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  // lid
  ctx.beginPath(); ctx.moveTo(-11, -3); ctx.quadraticCurveTo(-11, -11, 0, -11); ctx.quadraticCurveTo(11, -11, 11, -3); ctx.closePath();
  rr(ctx, -12, -3, 24, 13, 2.5);
  if (filled) {
    const g = ctx.createLinearGradient(0, -11, 0, 11); g.addColorStop(0, '#ffe6a4'); g.addColorStop(0.5, '#f2b24a'); g.addColorStop(1, '#b06c20');
    ctx.fillStyle = g; ctx.fill();
  } else { ctx.fillStyle = 'rgba(15,10,26,0.55)'; ctx.fill(); }
  ctx.lineWidth = 1.8; ctx.strokeStyle = filled ? '#6b3d12' : 'rgba(255,224,170,0.45)'; ctx.stroke();
  // bands
  ctx.strokeStyle = filled ? 'rgba(92,50,12,0.85)' : 'rgba(255,224,170,0.3)'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(-5.5, -9.4); ctx.lineTo(-5.5, 9.4); ctx.moveTo(5.5, -9.4); ctx.lineTo(5.5, 9.4); ctx.stroke();
  // lock
  rr(ctx, -3.2, -3.4, 6.4, 7, 1.5); ctx.fillStyle = filled ? '#5d3210' : 'rgba(255,224,170,0.35)'; ctx.fill();
  if (filled) { ctx.fillStyle = '#ffe8b0'; ctx.beginPath(); ctx.arc(0, 0.2, 1.25, 0, 6.29); ctx.fill(); }
  ctx.restore();
}
function cannonIcon(ctx, x, y, s, color = C.cream) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineCap = 'round';
  for (const dir of [-1, 1]) {
    ctx.save(); ctx.rotate(dir * -0.62);
    rr(ctx, -13, -2.8, 25, 5.6, 2.6); ctx.fill();
    ctx.beginPath(); ctx.arc(-8, 5.5, 3.6, 0, 6.29); ctx.stroke(); ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.arc(-8, 5.5, 0.9, 0, 6.29); ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}
function wheelIcon(ctx, x, y, r, angle, color = C.gold, alpha = 1) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(angle); ctx.globalAlpha = alpha; ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineCap = 'round';
  ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, r * 0.72, 0, 6.29); ctx.stroke();
  ctx.lineWidth = 2.2; ctx.beginPath(); ctx.arc(0, 0, r * 0.30, 0, 6.29); ctx.stroke();
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    ctx.save(); ctx.rotate(a);
    ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(0, r * 0.30); ctx.lineTo(0, r * 0.90); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, r * 0.86); ctx.lineTo(0, r * 1.13); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, r * 1.16, r * 0.085, 0, 6.29); ctx.fill();
    ctx.restore();
  }
  ctx.beginPath(); ctx.arc(0, 0, r * 0.14, 0, 6.29); ctx.fill();
  ctx.restore();
}
function sailIcon(ctx, x, y, s, alpha = 1, lit = C.goldHi) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.globalAlpha = alpha; ctx.lineCap = 'round';
  ctx.strokeStyle = C.gold; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(-6, -18); ctx.lineTo(-6, 18); ctx.stroke();
  ctx.fillStyle = lit; ctx.beginPath(); ctx.moveTo(-3, -16); ctx.quadraticCurveTo(16, -10, 14, 2); ctx.quadraticCurveTo(7, 0, -3, 4); ctx.closePath(); ctx.fill();
  ctx.fillStyle = C.gold; ctx.beginPath(); ctx.moveTo(-3, 5); ctx.quadraticCurveTo(11, 5, 12, 14); ctx.quadraticCurveTo(4, 11, -3, 15); ctx.closePath(); ctx.fill();
  ctx.restore();
}
function crownIcon(ctx, x, y, s) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  ctx.fillStyle = C.gold; ctx.strokeStyle = '#6b3d12'; ctx.lineWidth = 2; ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(-26, 12); ctx.lineTo(-30, -12); ctx.lineTo(-13, 1); ctx.lineTo(0, -18); ctx.lineTo(13, 1); ctx.lineTo(30, -12); ctx.lineTo(26, 12); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = C.red; for (const [px, py] of [[-30, -12], [0, -18], [30, -12]]) { ctx.beginPath(); ctx.arc(px, py, 4.2, 0, 6.29); ctx.fill(); ctx.strokeStyle = '#6b3d12'; ctx.lineWidth = 1.6; ctx.stroke(); }
  rr(ctx, -26, 12, 52, 7, 3); ctx.fillStyle = C.goldHi; ctx.fill(); ctx.strokeStyle = '#6b3d12'; ctx.lineWidth = 1.6; ctx.stroke();
  ctx.restore();
}
function replayIcon(ctx, x, y, r, t) {
  ctx.save(); ctx.translate(x, y);
  const pulse = 1 + 0.035 * Math.sin(t * 3.2);
  ctx.scale(pulse, pulse);
  ctx.beginPath(); ctx.arc(0, 0, r, 0, 6.29); ctx.fillStyle = 'rgba(16,10,28,0.76)'; ctx.fill();
  ctx.lineWidth = 2.6; ctx.strokeStyle = C.gold; ctx.stroke();
  ctx.lineWidth = 4.2; ctx.strokeStyle = C.cream; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(0, 0, r * 0.52, -0.35, Math.PI * 1.45); ctx.stroke();
  const a = Math.PI * 1.45; const ax = Math.cos(a) * r * 0.52, ay = Math.sin(a) * r * 0.52;
  ctx.fillStyle = C.cream; ctx.beginPath();
  ctx.moveTo(ax + 8.5, ay + 1.5); ctx.lineTo(ax - 5.2, ay - 7.8); ctx.lineTo(ax - 3.2, ay + 7.2); ctx.closePath(); ctx.fill();
  ctx.restore();
}
function diamond(ctx, x, y, r, fill, stroke = null, lw = 2) {
  ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.lineWidth = lw; ctx.strokeStyle = stroke; ctx.stroke(); }
}

export function createHud(canvas) {
  const ctx = canvas.getContext('2d');
  let W = 1, H = 1, DPR = 1, s = 1, lw = 1440, lh = 900;

  function resize(w, h, dpr) {
    W = w; H = h; DPR = dpr;
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
  }

  function draw(d) {
    const t = d.t;
    s = clamp(Math.min(W / 1440, H / 900), 0.62, 1.15);
    lw = W / s; lh = H / s;
    ctx.setTransform(DPR * s, 0, 0, DPR * s, 0, 0);
    ctx.clearRect(0, 0, lw, lh);
    const proj = makeProj(d.camera, W, H, s, lw, lh);
    const P = d.player;
    const narrowTop = lw < 1000;
    const edge = (pr) => edgePoint(pr, lw, lh, narrowTop ? 34 : 58, narrowTop ? 168 : 122, 132);

    // ---------- damage / pickup edge vignettes (always under HUD) ----------
    {
      const low = d.state === 'playing' ? (1 - clamp(P.health / P.maxHealth)) * smoothstep(0.35, 0.8, 1 - P.health / P.maxHealth) : 0;
      const pulse = 0.5 + 0.5 * Math.sin(t * 5.2);
      const a = d.state === 'playing' ? clamp(d.damageFlash * 0.60 + low * (0.30 + 0.22 * pulse), 0, 0.82) : 0;
      if (a > 0.004) {
        const g = ctx.createRadialGradient(lw * 0.5, lh * 0.5, Math.min(lw, lh) * 0.34, lw * 0.5, lh * 0.5, Math.max(lw, lh) * 0.66);
        g.addColorStop(0, 'rgba(255,60,50,0)'); g.addColorStop(0.72, `rgba(255,60,50,${(a * 0.55).toFixed(3)})`); g.addColorStop(1, `rgba(180,20,30,${a.toFixed(3)})`);
        ctx.fillStyle = g; ctx.fillRect(0, 0, lw, lh);
      }
      if (d.pickupFlash > 0.01) {
        const g2 = ctx.createRadialGradient(lw * 0.5, lh * 0.5, Math.min(lw, lh) * 0.38, lw * 0.5, lh * 0.5, Math.max(lw, lh) * 0.64);
        g2.addColorStop(0, 'rgba(255,200,90,0)'); g2.addColorStop(1, `rgba(255,198,86,${(d.pickupFlash * 0.26).toFixed(3)})`);
        ctx.fillStyle = g2; ctx.fillRect(0, 0, lw, lh);
      }
      // incoming hit direction arc
      if (d.damageDir && d.damageFlash > 0.02) {
        const camPos = d.camera.position;
        _v.copy(d.camera.position); // placeholder to keep vector use clean
        const fwd = d.camFwd, right = d.camRight;
        const dx = d.damageDir.x - camPos.x, dz = d.damageDir.z - camPos.z;
        const fx = dx * fwd.x + dz * fwd.z, sx = dx * right.x + dz * right.z;
        const ang = Math.atan2(sx, fx) - Math.PI / 2;
        const R = Math.min(lw, lh) * 0.41;
        const grd = ctx.createRadialGradient(lw / 2, lh / 2, R * 0.82, lw / 2, lh / 2, R * 1.14);
        grd.addColorStop(0, 'rgba(255,80,60,0)'); grd.addColorStop(0.75, `rgba(255,84,64,${(d.damageFlash * 0.78).toFixed(3)})`); grd.addColorStop(1, 'rgba(255,80,60,0)');
        ctx.save(); ctx.translate(lw / 2, lh / 2); ctx.rotate(ang);
        ctx.strokeStyle = grd; ctx.lineWidth = 26; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(0, 0, R, -0.34, 0.34); ctx.stroke();
        ctx.restore();
      }
    }

    // ================= world markers =================
    const target = d.targetIdx >= 0 ? d.enemies[d.targetIdx] : null;
    // chest markers
    for (const ch of d.chests) {
      if (!ch.active) continue;
      const pr = proj(ch.x, ch.y + 3.4, ch.z);
      const pulse = 0.5 + 0.5 * Math.sin(t * 3.4 + ch.seed);
      if (pr.inside) {
        const my = pr.y - 26 - pulse * 4;
        ctx.save(); ctx.globalAlpha = 0.92;
        diamond(ctx, pr.x, my, 7.2, 'rgba(255,196,86,0.24)', C.goldHi, 2.2);
        diamond(ctx, pr.x, my, 2.8, C.goldHi);
        ctx.restore();
      } else {
        const ep = edge(pr);
        ctx.save(); ctx.translate(ep.x, ep.y); ctx.rotate(ep.ang + Math.PI / 2);
        ctx.globalAlpha = 0.85;
        diamond(ctx, 0, 0, 8.5, 'rgba(38,22,8,0.6)', C.gold, 2.2);
        diamond(ctx, 0, 0, 3.2, C.goldHi);
        ctx.restore();
      }
    }
    // enemy markers
    for (let i = 0; i < d.enemies.length; i++) {
      const e = d.enemies[i];
      if (!e.alive || e.sinking) continue;
      const pr = proj(e.x, e.y + 12.5, e.z);
      const dist = Math.hypot(e.x - P.x, e.z - P.z);
      const isT = i === d.targetIdx;
      const pulse = 0.5 + 0.5 * Math.sin(t * 4.5 + i);
      if (pr.inside) {
        // health bar + crest
        const bw = isT ? 64 : 46, bh = 6.5;
        const bx = clamp(pr.x, 40, lw - 40), by = Math.max(78, pr.y - 10 - (isT ? 10 : 0));
        ctx.save();
        rr(ctx, bx - bw / 2, by, bw, bh, 3); ctx.fillStyle = 'rgba(12,6,18,0.72)'; ctx.fill();
        const frac = clamp(e.health / e.maxHealth, 0, 1);
        if (frac > 0) {
          rr(ctx, bx - bw / 2 + 1, by + 1, Math.max(2, (bw - 2) * frac), bh - 2, 2.2);
          const g = ctx.createLinearGradient(bx - bw / 2, 0, bx + bw / 2, 0); g.addColorStop(0, '#ff8a6a'); g.addColorStop(1, '#d9333d');
          ctx.fillStyle = g; ctx.fill();
        }
        ctx.lineWidth = 1.2; ctx.strokeStyle = 'rgba(255,200,170,0.55)'; rr(ctx, bx - bw / 2, by, bw, bh, 3); ctx.stroke();
        // hostile diamond crest above bar
        const cy = by - 13 - pulse * 2;
        diamond(ctx, bx, cy, isT ? 8.5 : 6.5, 'rgba(50,10,18,0.75)', isT ? C.redHi : C.red, 2.2);
        diamond(ctx, bx, cy, 2.8, C.redHi);
        // target brackets around hull
        if (isT) {
          const c = proj(e.x, e.y + 5.5, e.z);
          const sz = clamp(1500 / Math.max(18, dist) * 0.55, 24, 56);
          const col = P.cooldown <= 0.001 ? C.goldHi : 'rgba(255,150,120,0.78)';
          ctx.strokeStyle = col; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
          const cxx = c.x, cyy = clamp(c.y, 30, lh - 150), k = sz, len = k * 0.42;
          for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
            ctx.beginPath(); ctx.moveTo(cxx + sx * k, cyy + sy * (k - len)); ctx.lineTo(cxx + sx * k, cyy + sy * k); ctx.lineTo(cxx + sx * (k - len), cyy + sy * k); ctx.stroke();
          }
        }
        ctx.restore();
      } else {
        const ep = edge(pr);
        ctx.save(); ctx.translate(ep.x, ep.y); ctx.rotate(ep.ang + Math.PI / 2);
        diamond(ctx, 0, 0, isT ? 10 : 8, 'rgba(50,10,18,0.75)', isT ? C.redHi : C.red, 2.2);
        diamond(ctx, 0, 0, 3, C.redHi);
        ctx.restore();
      }
    }
    // hit marker on target
    if (d.hitFlash > 0.02 && target) {
      const c = proj(target.x, target.y + 6.5, target.z);
      if (c.inside) {
        const k = 12 + (1 - d.hitFlash) * 12;
        ctx.save(); ctx.translate(c.x, clamp(c.y, 30, lh - 140)); ctx.rotate(Math.PI / 4);
        ctx.globalAlpha = clamp(d.hitFlash, 0, 1);
        ctx.strokeStyle = C.goldHi; ctx.lineWidth = 3; ctx.lineCap = 'round';
        for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { ctx.beginPath(); ctx.moveTo(sx * k, sy * k); ctx.lineTo(sx * (k + 8), sy * (k + 8)); ctx.stroke(); }
        ctx.restore();
      }
    }

    // ================= top: treasure pips =================
    {
      const n = d.goal, gap = narrowTop ? 26 : 33, cx = lw * 0.5, y = narrowTop ? 98 : 36;
      const pillW = (n - 1) * gap + (narrowTop ? 38 : 54);
      rr(ctx, cx - pillW / 2, y - 18, pillW, 38, 19); ctx.fillStyle = 'rgba(13,8,24,0.36)'; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(255,220,160,0.18)'; ctx.stroke();
      for (let i = 0; i < n; i++) {
        const x = cx + (i - (n - 1) / 2) * gap;
        const filled = i < d.treasure;
        const isNew = filled && i === d.treasure - 1 && d.pickupFlash > 0.02;
        const sc = (narrowTop ? 0.76 : 0.88) * (1 + (isNew ? d.pickupFlash * 0.35 : 0));
        if (filled) { ctx.save(); ctx.shadowColor = 'rgba(255,180,70,0.85)'; ctx.shadowBlur = 12; chestIcon(ctx, x, y, sc, true); ctx.restore(); }
        else chestIcon(ctx, x, y, sc, false);
      }
    }

    // ================= top-left: hull health =================
    {
      const x = 24, y = 24, w = 244, h = 46;
      rr(ctx, x, y, w, h, 22); ctx.fillStyle = C.ink; ctx.fill(); ctx.lineWidth = 1.4; ctx.strokeStyle = C.line; ctx.stroke();
      const frac = clamp(P.health / P.maxHealth, 0, 1);
      const beat = 1 + (frac < 0.34 ? 0.08 * Math.pow(Math.max(0, Math.sin(t * 6.2)), 6) : 0.03 * Math.pow(Math.max(0, Math.sin(t * 2.2)), 8));
      ctx.save(); ctx.translate(x + 26, y + h / 2); ctx.scale(beat, beat);
      heartPath(ctx, 0, 0.5, 12.5); ctx.fillStyle = frac < 0.34 ? '#ff6c5c' : '#e94a44'; ctx.fill(); ctx.lineWidth = 2.2; ctx.strokeStyle = C.goldHi; ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.28)'; ctx.beginPath(); ctx.ellipse(-4.5, -4.5, 3.4, 2.2, -0.5, 0, 6.29); ctx.fill();
      ctx.restore();
      const bx = x + 52, by = y + h / 2 - 6, bw = w - 68, bh = 12;
      rr(ctx, bx, by, bw, bh, 6); ctx.fillStyle = 'rgba(8,5,16,0.72)'; ctx.fill();
      if (frac > 0.005) {
        const fw = Math.max(5, (bw - 4) * frac);
        rr(ctx, bx + 2, by + 2, fw, bh - 4, 4);
        const g = ctx.createLinearGradient(bx, 0, bx + bw, 0);
        if (frac > 0.5) { g.addColorStop(0, '#8fe0c8'); g.addColorStop(0.5, '#f2c268'); g.addColorStop(1, '#f5b551'); }
        else if (frac > 0.25) { g.addColorStop(0, '#f5b551'); g.addColorStop(1, '#e87b45'); }
        else { g.addColorStop(0, '#f2574a'); g.addColorStop(1, '#c7202e'); }
        ctx.fillStyle = g; ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.22)'; rr(ctx, bx + 4, by + 3, Math.max(2, fw - 6), 2, 1); ctx.fill();
      }
      // segment ticks
      ctx.strokeStyle = 'rgba(10,6,16,0.75)'; ctx.lineWidth = 1.5;
      for (let i = 1; i < 10; i++) { const tx = bx + 2 + (bw - 4) * i / 10; ctx.beginPath(); ctx.moveTo(tx, by + 2); ctx.lineTo(tx, by + bh - 2); ctx.stroke(); }
      ctx.lineWidth = 1.4; ctx.strokeStyle = 'rgba(255,224,170,0.42)'; rr(ctx, bx, by, bw, bh, 6); ctx.stroke();
    }

    // ================= top-right: arena radar =================
    {
      const R = 63, cx = lw - 24 - R - 6, cy = 26 + R + 4;
      ctx.save();
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, 6.29); ctx.fillStyle = 'rgba(12,8,24,0.64)'; ctx.fill();
      ctx.lineWidth = 2.4; ctx.strokeStyle = 'rgba(255,214,150,0.72)'; ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, R - 6, 0, 6.29); ctx.strokeStyle = 'rgba(255,214,150,0.20)'; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, R - 5, 0, 6.29); ctx.clip();
      // arena water tint + rings
      const wg = ctx.createRadialGradient(cx, cy, 4, cx, cy, R); wg.addColorStop(0, 'rgba(58,40,88,0.32)'); wg.addColorStop(1, 'rgba(18,12,34,0.55)');
      ctx.fillStyle = wg; ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
      const mr = (R - 11) / 340;
      ctx.strokeStyle = 'rgba(255,214,150,0.22)'; ctx.lineWidth = 1;
      for (const f of [0.5, 1]) { ctx.beginPath(); ctx.arc(cx, cy, (R - 11) * f, 0, 6.29); ctx.stroke(); }
      ctx.beginPath(); ctx.moveTo(cx - mr * 340, cy); ctx.lineTo(cx + mr * 340, cy); ctx.moveTo(cx, cy - mr * 340); ctx.lineTo(cx, cy + mr * 340); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,210,140,0.42)'; ctx.lineWidth = 1.4; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.arc(cx, cy, 300 * mr, 0, 6.29); ctx.stroke(); ctx.setLineDash([]);
      // islands as rocky blobs
      for (const isl of d.mapIslands) {
        const ix = cx + isl.x * mr, iy = cy - isl.z * mr;
        if (ix < cx - R - 8 || ix > cx + R + 8 || iy < cy - R - 8 || iy > cy + R + 8) continue;
        const rad = Math.max(2.6, Math.min(9, isl.r * mr * 1.35));
        ctx.fillStyle = 'rgba(46,35,74,0.95)'; ctx.strokeStyle = 'rgba(150,120,190,0.42)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.ellipse(ix, iy, rad, rad * 0.78, 0.4, 0, 6.29); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.ellipse(ix - rad * 0.35, iy - rad * 0.28, rad * 0.42, rad * 0.36, -0.3, 0, 6.29); ctx.fillStyle = 'rgba(76,58,112,0.8)'; ctx.fill();
      }
      // chests
      for (const ch of d.chests) {
        if (!ch.active) continue;
        const x = cx + ch.x * mr, y = cy - ch.z * mr, pu = 0.6 + 0.4 * Math.sin(t * 4 + ch.seed);
        ctx.fillStyle = `rgba(255,208,110,${0.55 + 0.45 * pu})`; ctx.beginPath(); ctx.arc(x, y, 2.3 + pu * 0.8, 0, 6.29); ctx.fill();
      }
      // enemies
      for (const e of d.enemies) {
        if (!e.alive || e.sinking) continue;
        const x = cx + e.x * mr, y = cy - e.z * mr;
        ctx.fillStyle = 'rgba(255,90,78,0.28)'; ctx.beginPath(); ctx.arc(x, y, 6, 0, 6.29); ctx.fill();
        ctx.fillStyle = C.redHi; ctx.beginPath(); ctx.arc(x, y, 3, 0, 6.29); ctx.fill();
      }
      // player arrow
      const px = cx + P.x * mr, py = cy - P.z * mr;
      ctx.save(); ctx.translate(px, py); ctx.rotate(P.heading);
      // view cone
      ctx.fillStyle = 'rgba(255,230,180,0.13)'; ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 26, -Math.PI / 2 - 0.42, -Math.PI / 2 + 0.42); ctx.closePath(); ctx.fill();
      ctx.fillStyle = C.cream; ctx.strokeStyle = '#5e3a16'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(0, -7); ctx.lineTo(4.6, 5.2); ctx.lineTo(0, 2.6); ctx.lineTo(-4.6, 5.2); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.restore();
      ctx.restore();
      // rim ticks
      ctx.strokeStyle = 'rgba(255,214,150,0.55)'; ctx.lineWidth = 1.6;
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2, r0 = R + 2, r1 = R + (k % 3 === 0 ? 7 : 4);
        ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); ctx.stroke();
      }
      ctx.restore();
    }

    // ================= bottom-left: helm / throttle panel =================
    {
      const x = 24, y = lh - 24 - 92, w = 212, h = 92;
      rr(ctx, x, y, w, h, 20); ctx.fillStyle = C.ink; ctx.fill(); ctx.lineWidth = 1.4; ctx.strokeStyle = C.line; ctx.stroke();
      // wheel + steering arrows
      const wx = x + 56, wy = y + h / 2 + 2;
      const steer = d.keys.left || d.keys.right;
      if (d.keys.left) { ctx.fillStyle = C.goldHi; ctx.beginPath(); ctx.moveTo(wx - 42, wy); ctx.lineTo(wx - 32, wy - 7); ctx.lineTo(wx - 32, wy + 7); ctx.closePath(); ctx.fill(); }
      else { ctx.strokeStyle = 'rgba(255,224,170,0.28)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(wx - 39, wy - 5); ctx.lineTo(wx - 32, wy); ctx.lineTo(wx - 39, wy + 5); ctx.stroke(); }
      if (d.keys.right) { ctx.fillStyle = C.goldHi; ctx.beginPath(); ctx.moveTo(wx + 42, wy); ctx.lineTo(wx + 32, wy - 7); ctx.lineTo(wx + 32, wy + 7); ctx.closePath(); ctx.fill(); }
      else { ctx.strokeStyle = 'rgba(255,224,170,0.28)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(wx + 39, wy - 5); ctx.lineTo(wx + 32, wy); ctx.lineTo(wx + 39, wy + 5); ctx.stroke(); }
      wheelIcon(ctx, wx, wy, 21, P.rudder * 0.85, C.gold, 0.98);
      // sail icon + throttle bars
      const sx = x + 112, sy = y + 30;
      sailIcon(ctx, sx, sy + 8, 1.0, 0.95, P.throttle > 0.7 ? C.goldHi : C.gold);
      const nBars = 5, filledBars = P.throttle * nBars;
      for (let i = 0; i < nBars; i++) {
        const bx = sx + 26 + i * 13, bh = 10 + i * 6.5, by = y + h - 20 - bh;
        const f = clamp(filledBars - i, 0, 1);
        rr(ctx, bx, by, 8.5, bh, 4); ctx.fillStyle = 'rgba(8,5,16,0.6)'; ctx.fill();
        if (f > 0.02) {
          rr(ctx, bx + 1, by + 1 + (bh - 2) * (1 - f), 6.5, (bh - 2) * f, 3.2);
          const g = ctx.createLinearGradient(0, by + bh, 0, by); g.addColorStop(0, '#f39a4a'); g.addColorStop(1, '#ffe2a1');
          ctx.fillStyle = g; ctx.fill();
        }
      }
      // up/down chevrons next to bars
      const ax = x + w - 14, ay = y + 34;
      ctx.fillStyle = d.keys.up ? C.goldHi : 'rgba(255,224,170,0.35)'; ctx.beginPath(); ctx.moveTo(ax, ay - 5); ctx.lineTo(ax + 6, ay + 5); ctx.lineTo(ax - 6, ay + 5); ctx.closePath(); ctx.fill();
      ctx.fillStyle = d.keys.down ? C.goldHi : 'rgba(255,224,170,0.35)'; ctx.beginPath(); ctx.moveTo(ax, ay + 18); ctx.lineTo(ax + 6, ay + 8); ctx.lineTo(ax - 6, ay + 8); ctx.closePath(); ctx.fill();
    }

    // ================= bottom-center: broadside readiness =================
    {
      const cx = lw * 0.5, cy = lh - 50, R = 23;
      const cdFrac = P.cooldownMax > 0 ? clamp(1 - P.cooldown / P.cooldownMax, 0, 1) : 1;
      const ready = cdFrac >= 0.999;
      ctx.save();
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, 6.29); ctx.fillStyle = 'rgba(13,8,24,0.66)'; ctx.fill();
      ctx.lineWidth = 4.2; ctx.strokeStyle = 'rgba(255,220,170,0.20)'; ctx.stroke();
      ctx.lineWidth = 4.4; ctx.lineCap = 'round';
      ctx.strokeStyle = ready ? C.goldHi : C.gold; ctx.beginPath(); ctx.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + 6.283 * cdFrac); ctx.stroke();
      if (ready) {
        const p = 0.5 + 0.5 * Math.sin(t * 5.2);
        ctx.strokeStyle = `rgba(255,220,150,${0.25 + 0.35 * p})`; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.arc(cx, cy, R + 6 + p * 2.5, 0, 6.29); ctx.stroke();
      }
      cannonIcon(ctx, cx, cy, 0.82, ready ? C.cream : 'rgba(255,236,200,0.62)');
      // side chevrons for flanking broadside
      for (const sd of [-1, 1]) {
        ctx.fillStyle = ready ? 'rgba(255,224,160,0.85)' : 'rgba(255,224,160,0.28)';
        const ox = cx + sd * (R + 13);
        ctx.beginPath(); ctx.moveTo(ox + sd * 4, cy); ctx.lineTo(ox - sd * 3, cy - 6); ctx.lineTo(ox - sd * 3, cy + 6); ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    }

    // ================= onboarding icon hints =================
    if (d.state === 'playing' && d.hintAlpha > 0.01) {
      const a = d.hintAlpha;
      const cx = lw / 2, y = lh - (lw < 920 ? 176 : 118);
      const hgap = lw < 640 ? 112 : 152;
      const pods = [
        { x: cx - hgap, done: d.hintState.steer, type: 'steer' },
        { x: cx, done: d.hintState.throttle, type: 'throttle' },
        { x: cx + hgap, done: d.hintState.fire, type: 'fire' },
      ];
      for (const p of pods) {
        ctx.save(); ctx.globalAlpha = a * (p.done ? 0.35 : 1);
        rr(ctx, p.x - 44, y - 23, 88, 46, 23); ctx.fillStyle = 'rgba(14,9,26,0.58)'; ctx.fill();
        ctx.lineWidth = 1.6; ctx.strokeStyle = p.done ? 'rgba(255,224,170,0.25)' : 'rgba(255,220,160,0.58)'; ctx.stroke();
        if (p.type === 'steer') {
          wheelIcon(ctx, p.x, y, 13, 0, C.goldHi, 0.95);
          ctx.fillStyle = C.gold; for (const sd of [-1, 1]) { ctx.beginPath(); ctx.moveTo(p.x + sd * 31, y); ctx.lineTo(p.x + sd * 23, y - 5.5); ctx.lineTo(p.x + sd * 23, y + 5.5); ctx.closePath(); ctx.fill(); }
        } else if (p.type === 'throttle') {
          sailIcon(ctx, p.x - 6, y, 0.72, 0.95, C.goldHi);
          ctx.fillStyle = C.gold; ctx.beginPath(); ctx.moveTo(p.x + 16, y - 4); ctx.lineTo(p.x + 24, y + 8); ctx.lineTo(p.x + 8, y + 8); ctx.closePath(); ctx.fill();
          ctx.beginPath(); ctx.moveTo(p.x + 16, y + 16); ctx.lineTo(p.x + 24, y + 4); ctx.lineTo(p.x + 8, y + 4); ctx.closePath(); ctx.fill();
        } else {
          cannonIcon(ctx, p.x - 4, y, 0.62, C.goldHi);
          // burst rays
          ctx.strokeStyle = C.gold; ctx.lineWidth = 2; ctx.lineCap = 'round';
          for (const ang of [-0.9, -0.4, 0.1]) { const ox = p.x + 13, oy = y - 1; ctx.beginPath(); ctx.moveTo(ox + Math.cos(ang) * 7, oy + Math.sin(ang) * 7 - 2); ctx.lineTo(ox + Math.cos(ang) * 14, oy + Math.sin(ang) * 14 - 2); ctx.stroke(); }
        }
        ctx.restore();
      }
    }

    // ================= state overlays =================
    if (d.state !== 'playing' && d.stateAge > 0.25) {
      const a = smoothstep(0.25, 0.95, d.stateAge);
      const won = d.state === 'won';
      ctx.save();
      ctx.fillStyle = `rgba(8,5,18,${0.58 * a})`; ctx.fillRect(0, 0, lw, lh);
      const cx = lw / 2, cy = lh / 2 - 6;
      // radial glow
      const glow = ctx.createRadialGradient(cx, cy - 40, 8, cx, cy - 40, 360);
      if (won) { glow.addColorStop(0, `rgba(255,196,90,${0.44 * a})`); glow.addColorStop(0.45, `rgba(255,140,60,${0.14 * a})`); glow.addColorStop(1, 'rgba(255,120,50,0)'); }
      else { glow.addColorStop(0, `rgba(255,80,72,${0.34 * a})`); glow.addColorStop(0.5, `rgba(140,30,60,${0.14 * a})`); glow.addColorStop(1, 'rgba(80,20,50,0)'); }
      ctx.fillStyle = glow; ctx.fillRect(0, 0, lw, lh);
      ctx.globalAlpha = a;
      // rotating rays
      ctx.save(); ctx.translate(cx, cy - 30); ctx.rotate(t * 0.12);
      const rays = 18, rg = ctx.createRadialGradient(0, 0, 20, 0, 0, 320);
      rg.addColorStop(0, won ? 'rgba(255,214,130,0.22)' : 'rgba(255,110,100,0.16)'); rg.addColorStop(1, 'rgba(255,180,90,0)');
      ctx.fillStyle = rg;
      for (let i = 0; i < rays; i++) { const a0 = (i / rays) * 6.283, a1 = a0 + 0.08; ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 330, a0, a1); ctx.closePath(); ctx.fill(); }
      ctx.restore();
      // big emblem
      const bob = Math.sin(t * 1.7) * 7 + (1 - a) * 22;
      ctx.save(); ctx.translate(cx, cy - 30 + bob);
      if (won) {
        crownIcon(ctx, 0, -112, 1.45);
        ctx.save(); ctx.shadowColor = 'rgba(255,180,70,0.95)'; ctx.shadowBlur = 34; chestIcon(ctx, 0, 0, 4.6, true); ctx.restore();
      } else {
        // broken ship silhouette with sinking waves
        ctx.save(); ctx.scale(1.9, 1.9);
        ctx.strokeStyle = C.redHi; ctx.lineWidth = 3.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        // hull tilted and broken
        ctx.save(); ctx.rotate(-0.22);
        ctx.beginPath(); ctx.moveTo(-34, 6); ctx.quadraticCurveTo(-28, 24, 0, 24); ctx.lineTo(18, 24); ctx.lineTo(8, 9); ctx.closePath(); ctx.fillStyle = 'rgba(50,16,30,0.9)'; ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(-2, 9); ctx.lineTo(4, -30); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(2, -24); ctx.lineTo(22, -12); ctx.lineTo(4, -8); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(3, 6); ctx.lineTo(26, -4); ctx.lineTo(24, 16); ctx.closePath(); ctx.fillStyle = 'rgba(130,32,46,0.85)'; ctx.fill(); ctx.stroke();
        ctx.restore();
        // waves
        ctx.strokeStyle = C.cream; ctx.lineWidth = 2.6;
        for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.moveTo(-40 + k * 6, 30 + k * 7); ctx.quadraticCurveTo(-24, 22 + k * 7, -8 + k * 4, 30 + k * 7); ctx.quadraticCurveTo(8 + k * 2, 38 + k * 7, 26, 30 + k * 7); ctx.stroke(); }
        ctx.restore();
      }
      ctx.restore();
      // collection pips under emblem
      if (won) {
        const gap = 34;
        for (let i = 0; i < d.goal; i++) chestIcon(ctx, cx + (i - (d.goal - 1) / 2) * gap, cy + 108, 0.9, i < d.treasure);
      } else {
        // dim heart
        ctx.save(); ctx.translate(cx, cy + 110); ctx.globalAlpha = a * 0.85;
        heartPath(ctx, 0, 0, 20); ctx.fillStyle = '#5a1c2a'; ctx.fill(); ctx.lineWidth = 2.6; ctx.strokeStyle = C.redHi; ctx.stroke();
        ctx.strokeStyle = C.redHi; ctx.lineWidth = 3.4; ctx.beginPath(); ctx.moveTo(-9, -13); ctx.lineTo(9, 13); ctx.moveTo(9, -13); ctx.lineTo(-9, 13); ctx.stroke();
        ctx.restore();
      }
      // replay button
      replayIcon(ctx, cx, cy + 196, 30, t);
      ctx.restore();
    }
  }
  return { resize, draw };
}
