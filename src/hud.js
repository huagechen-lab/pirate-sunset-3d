import * as THREE from 'three';
import { clamp, lerp, smoothstep } from './utils.js';

// Pure iconographic HUD — all glyphs are vector shapes drawn on a 2D canvas (no text, no numerals).
const C = {
  gold: '#f3b955', goldHi: '#ffe8b0', goldDk: '#9c5f1c',
  cream: '#fff2dc', red: '#f2574a', redHi: '#ff9a82', redDk: '#8f2029',
  teal: '#7ee0d6', tealHi: '#c9fff7', green: '#8fe6a4',
  ink: 'rgba(13,8,24,0.62)', inkSoft: 'rgba(22,12,36,0.44)', line: 'rgba(255,224,170,0.36)',
};
const _v = new THREE.Vector3();
function makeProj(camera, lw, lh) {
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
  if (p.front) { dx = p.x - cx; dy = p.y - cy; } else { dx = p.vx; dy = -p.vy; }
  const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
  const bx0 = marginX, bx1 = lw - marginX, by0 = marginTop, by1 = lh - marginBottom;
  let t = 1e9;
  if (dx > 1e-4) t = Math.min(t, (bx1 - cx) / dx); else if (dx < -1e-4) t = Math.min(t, (bx0 - cx) / dx);
  if (dy > 1e-4) t = Math.min(t, (by1 - cy) / dy); else if (dy < -1e-4) t = Math.min(t, (by0 - cy) / dy);
  return { x: cx + dx * t, y: cy + dy * t, ang: Math.atan2(dy, dx) };
}
function rr(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h); ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r); ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
}
function poly(ctx, pts, close = true) { ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]); if (close) ctx.closePath(); }
function diamond(ctx, x, y, r, fill, stroke = null, lw = 2) {
  ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.lineWidth = lw; ctx.strokeStyle = stroke; ctx.stroke(); }
}
function heartPath(ctx, x, y, r) {
  ctx.beginPath(); ctx.moveTo(x, y + r * 0.92);
  ctx.bezierCurveTo(x - r * 1.45, y + r * 0.05, x - r * 1.05, y - r * 1.0, x, y - r * 0.32);
  ctx.bezierCurveTo(x + r * 1.05, y - r * 1.0, x + r * 1.45, y + r * 0.05, x, y + r * 0.92); ctx.closePath();
}
function glowStroke(ctx, color, blur, fn) { ctx.save(); ctx.shadowColor = color; ctx.shadowBlur = blur; fn(); ctx.restore(); }

// ---------------- reusable icon library ----------------
function chestIcon(ctx, x, y, s, filled) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  ctx.beginPath(); ctx.moveTo(-11, -3); ctx.quadraticCurveTo(-11, -11, 0, -11); ctx.quadraticCurveTo(11, -11, 11, -3); ctx.closePath();
  rr(ctx, -12, -3, 24, 13, 2.5);
  if (filled) { const g = ctx.createLinearGradient(0, -11, 0, 11); g.addColorStop(0, '#ffe6a4'); g.addColorStop(0.5, '#f2b24a'); g.addColorStop(1, '#b06c20'); ctx.fillStyle = g; ctx.fill(); }
  else { ctx.fillStyle = 'rgba(15,10,26,0.55)'; ctx.fill(); }
  ctx.lineWidth = 1.8; ctx.strokeStyle = filled ? '#6b3d12' : 'rgba(255,224,170,0.45)'; ctx.stroke();
  ctx.strokeStyle = filled ? 'rgba(92,50,12,0.85)' : 'rgba(255,224,170,0.3)'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(-5.5, -9.4); ctx.lineTo(-5.5, 9.4); ctx.moveTo(5.5, -9.4); ctx.lineTo(5.5, 9.4); ctx.stroke();
  rr(ctx, -3.2, -3.4, 6.4, 7, 1.5); ctx.fillStyle = filled ? '#5d3210' : 'rgba(255,224,170,0.35)'; ctx.fill();
  if (filled) { ctx.fillStyle = '#ffe8b0'; ctx.beginPath(); ctx.arc(0, 0.2, 1.25, 0, 6.29); ctx.fill(); }
  ctx.restore();
}
function cannonIcon(ctx, x, y, s, color = C.cream) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineCap = 'round';
  for (const dir of [-1, 1]) {
    ctx.save(); ctx.rotate(dir * -0.62);
    rr(ctx, -13, -2.8, 25, 5.6, 2.6); ctx.fill();
    ctx.lineWidth = 2.2; ctx.beginPath(); ctx.arc(-8, 5.5, 3.6, 0, 6.29); ctx.stroke();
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
    const a = (k / 8) * Math.PI * 2; ctx.save(); ctx.rotate(a);
    ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(0, r * 0.30); ctx.lineTo(0, r * 0.90); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, r * 0.86); ctx.lineTo(0, r * 1.13); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, r * 1.16, r * 0.085, 0, 6.29); ctx.fill(); ctx.restore();
  }
  ctx.beginPath(); ctx.arc(0, 0, r * 0.14, 0, 6.29); ctx.fill(); ctx.restore();
}
function sailIcon(ctx, x, y, s, alpha = 1, lit = C.goldHi) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.globalAlpha = alpha; ctx.lineCap = 'round';
  ctx.strokeStyle = C.gold; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(-6, -18); ctx.lineTo(-6, 18); ctx.stroke();
  ctx.fillStyle = lit; ctx.beginPath(); ctx.moveTo(-3, -16); ctx.quadraticCurveTo(16, -10, 14, 2); ctx.quadraticCurveTo(7, 0, -3, 4); ctx.closePath(); ctx.fill();
  ctx.fillStyle = C.gold; ctx.beginPath(); ctx.moveTo(-3, 5); ctx.quadraticCurveTo(11, 5, 12, 14); ctx.quadraticCurveTo(4, 11, -3, 15); ctx.closePath(); ctx.fill();
  ctx.restore();
}
function hourglassIcon(ctx, x, y, s, color = C.goldHi) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 2.6; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-9, -13); ctx.lineTo(9, -13); ctx.moveTo(-9, 13); ctx.lineTo(9, 13); ctx.moveTo(-7, -12); ctx.quadraticCurveTo(-7, -3, 0, 0); ctx.quadraticCurveTo(7, 3, 7, 12); ctx.moveTo(7, -12); ctx.quadraticCurveTo(7, -3, 0, 0); ctx.quadraticCurveTo(-7, 3, -7, 12); ctx.stroke();
  ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(-4.4, -9.2); ctx.lineTo(4.4, -9.2); ctx.lineTo(0, -2); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-5.5, 11); ctx.lineTo(5.5, 11); ctx.lineTo(0, 5); ctx.closePath(); ctx.fill(); ctx.restore();
}
function crownIcon(ctx, x, y, s) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.fillStyle = C.gold; ctx.strokeStyle = '#6b3d12'; ctx.lineWidth = 2; ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(-26, 12); ctx.lineTo(-30, -12); ctx.lineTo(-13, 1); ctx.lineTo(0, -18); ctx.lineTo(13, 1); ctx.lineTo(30, -12); ctx.lineTo(26, 12); ctx.closePath(); ctx.fill(); ctx.stroke();
  for (const [px, py] of [[-30, -12], [0, -18], [30, -12]]) { ctx.fillStyle = C.red; ctx.beginPath(); ctx.arc(px, py, 4.2, 0, 6.29); ctx.fill(); ctx.strokeStyle = '#6b3d12'; ctx.lineWidth = 1.6; ctx.stroke(); }
  rr(ctx, -26, 12, 52, 7, 3); ctx.fillStyle = C.goldHi; ctx.fill(); ctx.strokeStyle = '#6b3d12'; ctx.lineWidth = 1.6; ctx.stroke(); ctx.restore();
}
function replayIcon(ctx, x, y, r, t) {
  ctx.save(); ctx.translate(x, y); const pulse = 1 + 0.035 * Math.sin(t * 3.2); ctx.scale(pulse, pulse);
  ctx.beginPath(); ctx.arc(0, 0, r, 0, 6.29); ctx.fillStyle = 'rgba(16,10,28,0.78)'; ctx.fill(); ctx.lineWidth = 2.6; ctx.strokeStyle = C.gold; ctx.stroke();
  ctx.lineWidth = Math.max(3, r * 0.15); ctx.strokeStyle = C.cream; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(0, 0, r * 0.5, -0.35, Math.PI * 1.45); ctx.stroke();
  const a = Math.PI * 1.45, ax = Math.cos(a) * r * 0.5, ay = Math.sin(a) * r * 0.5, m = r * 0.28;
  ctx.fillStyle = C.cream; ctx.beginPath(); ctx.moveTo(ax + m * 0.7, ay + m * 0.1); ctx.lineTo(ax - m * 0.45, ay - m * 0.65); ctx.lineTo(ax - m * 0.25, ay + m * 0.6); ctx.closePath(); ctx.fill(); ctx.restore();
}
function playIcon(ctx, x, y, r) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, 6.29); ctx.fillStyle = 'rgba(16,10,28,0.78)'; ctx.fill(); ctx.lineWidth = 2.6; ctx.strokeStyle = C.gold; ctx.stroke();
  ctx.fillStyle = C.cream; ctx.beginPath(); ctx.moveTo(x - r * 0.24, y - r * 0.42); ctx.lineTo(x + r * 0.46, y); ctx.lineTo(x - r * 0.24, y + r * 0.42); ctx.closePath(); ctx.fill();
}
function homeIcon(ctx, x, y, r) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, 6.29); ctx.fillStyle = 'rgba(16,10,28,0.78)'; ctx.fill(); ctx.lineWidth = 2.6; ctx.strokeStyle = C.gold; ctx.stroke();
  ctx.strokeStyle = C.cream; ctx.lineWidth = Math.max(2.4, r * 0.14); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(x - r * 0.46, y - r * 0.02); ctx.lineTo(x, y - r * 0.44); ctx.lineTo(x + r * 0.46, y - r * 0.02); ctx.moveTo(x - r * 0.32, y - r * 0.08); ctx.lineTo(x - r * 0.32, y + r * 0.38); ctx.lineTo(x + r * 0.32, y + r * 0.38); ctx.lineTo(x + r * 0.32, y - r * 0.08); ctx.stroke();
  ctx.fillStyle = C.gold; ctx.fillRect(x - r * 0.08, y + r * 0.08, r * 0.16, r * 0.3);
}
function shareIcon(ctx, x, y, r) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, 6.29); ctx.fillStyle = 'rgba(16,10,28,0.78)'; ctx.fill(); ctx.lineWidth = 2.6; ctx.strokeStyle = C.gold; ctx.stroke();
  ctx.strokeStyle = C.cream; ctx.fillStyle = C.cream; ctx.lineWidth = Math.max(2.2, r * 0.13); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  // tray + up arrow
  ctx.beginPath(); ctx.moveTo(x - r * 0.42, y + r * 0.12); ctx.lineTo(x - r * 0.42, y + r * 0.42); ctx.lineTo(x + r * 0.42, y + r * 0.42); ctx.lineTo(x + r * 0.42, y + r * 0.12); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x, y + r * 0.2); ctx.lineTo(x, y - r * 0.42); ctx.moveTo(x - r * 0.24, y - r * 0.18); ctx.lineTo(x, y - r * 0.44); ctx.lineTo(x + r * 0.24, y - r * 0.18); ctx.stroke();
}
function anchorIcon(ctx, x, y, s, color = C.cream) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(0, -10, 4, 0, 6.29); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(0, 12); ctx.moveTo(-6, -2); ctx.lineTo(6, -2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-11, 4); ctx.quadraticCurveTo(-9, 12, 0, 12); ctx.quadraticCurveTo(9, 12, 11, 4); ctx.stroke();
  poly(ctx, [[-12, 6], [-8.5, 3], [-7.5, 8.5]]); ctx.fill(); poly(ctx, [[12, 6], [8.5, 3], [7.5, 8.5]]); ctx.fill(); ctx.restore();
}
function skullWaveIcon(ctx, x, y, s, color = C.goldHi) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
  // waves
  for (const yy of [7, 12]) { ctx.beginPath(); ctx.moveTo(-15, yy); ctx.quadraticCurveTo(-10, yy - 5, -5, yy); ctx.quadraticCurveTo(0, yy + 5, 5, yy); ctx.quadraticCurveTo(10, yy - 5, 15, yy); ctx.stroke(); }
  // tiny skull
  ctx.beginPath(); ctx.arc(0, -5, 7, 0, 6.29); ctx.fill(); rr(ctx, -3.6, -1, 7.2, 5, 1.5); ctx.fill();
  ctx.fillStyle = '#1a1022'; ctx.beginPath(); ctx.arc(-2.6, -5.4, 1.6, 0, 6.29); ctx.arc(2.6, -5.4, 1.6, 0, 6.29); ctx.fill(); ctx.restore();
}
function calendarIcon(ctx, x, y, s, color = C.goldHi) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 2.3; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  rr(ctx, -11, -9, 22, 20, 3); ctx.stroke();
  ctx.fillRect(-11, -9, 22, 6);
  ctx.beginPath(); ctx.moveTo(-5, -12); ctx.lineTo(-5, -7); ctx.moveTo(5, -12); ctx.lineTo(5, -7); ctx.stroke();
  // sun symbol in the middle
  ctx.beginPath(); ctx.arc(0, 3, 3.6, 0, 6.29); ctx.fill();
  for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; ctx.beginPath(); ctx.moveTo(Math.cos(a) * 5.8, 3 + Math.sin(a) * 5.8); ctx.lineTo(Math.cos(a) * 7.6, 3 + Math.sin(a) * 7.6); ctx.stroke(); }
  ctx.restore();
}
function compassStar(ctx, x, y, r, color = C.goldHi) {
  ctx.save(); ctx.translate(x, y); ctx.fillStyle = color;
  for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4, l = k % 2 ? r * 0.55 : r; ctx.beginPath(); ctx.moveTo(Math.cos(a) * l, Math.sin(a) * l); ctx.lineTo(Math.cos(a + 0.4) * r * 0.22, Math.sin(a + 0.4) * r * 0.22); ctx.lineTo(Math.cos(a - 0.4) * r * 0.22, Math.sin(a - 0.4) * r * 0.22); ctx.closePath(); ctx.fill(); }
  ctx.restore();
}
function modeIcon(ctx, id, x, y, s, color = C.cream) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  switch (id) {
    case 'chest': chestIcon(ctx, 0, 0, 2.2, true); break;
    case 'wave': skullWaveIcon(ctx, 0, -2, 2.0, color); break;
    case 'hourglass': hourglassIcon(ctx, 0, 0, 2.0, color); break;
    case 'calendar': calendarIcon(ctx, 0, -1, 2.0, color); break;
    case 'anchor': anchorIcon(ctx, 0, 0, 1.9, color); break;
    case 'boss': {
      ctx.fillStyle = color; ctx.beginPath(); ctx.arc(0, -2, 15, 0, 6.29); ctx.fill(); rr(ctx, -7, 4, 14, 12, 3); ctx.fill();
      for (const sd of [-1, 1]) { ctx.beginPath(); ctx.moveTo(sd * 10, -10); ctx.quadraticCurveTo(sd * 25, -24, sd * 26, -6); ctx.quadraticCurveTo(sd * 20, -14, sd * 12, -2); ctx.closePath(); ctx.fill(); }
      ctx.fillStyle = '#1a1022'; ctx.beginPath(); ctx.ellipse(-5.5, -2, 4, 5, -0.3, 0, 6.29); ctx.ellipse(5.5, -2, 4, 5, 0.3, 0, 6.29); ctx.fill();
      break;
    }
    default: break;
  }
  ctx.restore();
}
function upgradeIcon(ctx, id, x, y, s, color = C.goldHi) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  switch (id) {
    case 'reload': // cannonball + circular arrow
      ctx.beginPath(); ctx.arc(0, 2, 9, 0, 6.29); ctx.fill(); ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.beginPath(); ctx.arc(-3, -1, 2.5, 0, 6.29); ctx.fill();
      ctx.beginPath(); ctx.arc(0, 0, 17, -2.5, 0.9); ctx.stroke(); poly(ctx, [[15, 11], [18, 2], [10, 5]]); ctx.fill(); break;
    case 'armor': // shield with heart
      ctx.beginPath(); ctx.moveTo(0, -18); ctx.lineTo(15, -12); ctx.quadraticCurveTo(16, 6, 0, 19); ctx.quadraticCurveTo(-16, 6, -15, -12); ctx.closePath(); ctx.fill();
      heartPath(ctx, 0, 0, 7); ctx.fillStyle = '#7a1822'; ctx.fill(); break;
    case 'scatter': // three cannonballs diverging
      for (const [dx, dy, r] of [[-10, -5, 5], [1, 2, 5.5], [11, -7, 4.5]]) { ctx.beginPath(); ctx.arc(dx, dy, r, 0, 6.29); ctx.fill(); }
      ctx.beginPath(); ctx.moveTo(0, 13); ctx.lineTo(0, 7); ctx.moveTo(-6, 12); ctx.lineTo(-10, 7); ctx.moveTo(6, 12); ctx.lineTo(10, 7); ctx.stroke(); break;
    case 'incendiary': // flame
      ctx.beginPath(); ctx.moveTo(0, -20); ctx.bezierCurveTo(14, -6, 15, 3, 10, 11); ctx.bezierCurveTo(6, 18, -6, 20, -11, 11); ctx.bezierCurveTo(-17, 2, -7, -4, -4, -11); ctx.bezierCurveTo(-2, -6, 0, -13, 0, -20); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff3c8'; ctx.beginPath(); ctx.moveTo(1, -3); ctx.bezierCurveTo(6, 3, 6, 8, 2, 12); ctx.bezierCurveTo(-3, 14, -7, 8, -3, 2); ctx.closePath(); ctx.fill(); break;
    case 'steering': wheelIcon(ctx, 0, 0, 15, 0, color, 1);
      ctx.fillStyle = C.tealHi; ctx.beginPath(); ctx.arc(14, 13, 7, 0, 6.29); ctx.fill(); ctx.strokeStyle = '#123'; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(14, 9); ctx.lineTo(14, 17); ctx.moveTo(10, 13); ctx.lineTo(18, 13); ctx.stroke(); break;
    case 'ram': // prow with spike
      ctx.beginPath(); ctx.moveTo(-17, 5); ctx.lineTo(-8, 13); ctx.lineTo(8, 13); ctx.lineTo(18, 2); ctx.lineTo(25, 0); ctx.lineTo(16, -4); ctx.lineTo(8, -9); ctx.lineTo(-8, -9); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#1a1022'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-4, -9); ctx.lineTo(-4, -19); ctx.lineTo(4, -19); ctx.stroke();
      ctx.fillStyle = C.tealHi; poly(ctx, [[20, 0], [29, -3], [20, 4]]); ctx.fill(); break;
    case 'loot': // chest + small star
      chestIcon(ctx, -2, 2, 1.35, true); compassStar(ctx, 13, -13, 8, C.tealHi); break;
    case 'hull': // sail + speed chevrons
      sailIcon(ctx, -2, 0, 1.2, 1, color); ctx.strokeStyle = color; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(12, -8); ctx.lineTo(20, -8); ctx.moveTo(15, 0); ctx.lineTo(23, 0); ctx.moveTo(12, 8); ctx.lineTo(20, 8); ctx.stroke(); break;
    case 'regen': // heart + plus
      heartPath(ctx, 0, 1, 15); ctx.fill(); ctx.fillStyle = C.tealHi; ctx.beginPath(); ctx.arc(14, 12, 8, 0, 6.29); ctx.fill(); ctx.strokeStyle = '#123'; ctx.lineWidth = 2.6; ctx.beginPath(); ctx.moveTo(14, 7.5); ctx.lineTo(14, 16.5); ctx.moveTo(9.5, 12); ctx.lineTo(18.5, 12); ctx.stroke(); break;
    default: break;
  }
  ctx.restore();
}
function chainIcon(ctx, x, y, s, color = C.cream) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.lineCap = 'round';
  for (const [dx, dy, rot] of [[-6, 2, -0.5], [6, -2, -0.5]]) { ctx.save(); ctx.translate(dx, dy); ctx.rotate(rot); rr(ctx, -8, -4.5, 16, 9, 4.5); ctx.stroke(); ctx.restore(); }
  ctx.restore();
}
function grapeIcon(ctx, x, y, s, color = C.cream) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.fillStyle = color;
  for (const [dx, dy] of [[-6, -5], [2, -7], [8, -1], [-8, 3], [0, 3], [5, 8], [-3, 10]]) { ctx.beginPath(); ctx.arc(dx, dy, 3.6, 0, 6.29); ctx.fill(); }
  ctx.restore();
}
function aimIcon(ctx, x, y, s, auto) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.strokeStyle = auto ? C.goldHi : C.cream; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(0, 0, 8, 0, 6.29); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, -13); ctx.lineTo(0, -6); ctx.moveTo(0, 6); ctx.lineTo(0, 13); ctx.moveTo(-13, 0); ctx.lineTo(-6, 0); ctx.moveTo(6, 0); ctx.lineTo(13, 0); ctx.stroke();
  if (auto) { ctx.fillStyle = C.gold; ctx.beginPath(); ctx.arc(0, 0, 2.4, 0, 6.29); ctx.fill(); }
  else { ctx.strokeStyle = C.redHi; ctx.beginPath(); ctx.moveTo(-12, 12); ctx.lineTo(12, -12); ctx.stroke(); }
  ctx.restore();
}
function medalIcon(ctx, id, x, y, r, lit, t = 0) {
  ctx.save(); ctx.translate(x, y);
  const pal = { treasure: [C.goldHi, '#c7862a'], swift: ['#fff0c4', '#d9893a'], flawless: [C.tealHi, '#358b92'], hunter: ['#ffd2c8', '#a22b37'], wave: ['#b7f0ff', '#2b6d9a'], timed: [C.goldHi, '#b87322'], anchor: [C.tealHi, '#1f7a83'], boss: ['#ffb0a0', '#8f1e2d'], daily: ['#ffe6a2', '#b5742a'] }[id] || [C.cream, '#8b6a45'];
  ctx.beginPath(); ctx.arc(0, 0, r, 0, 6.29);
  if (lit) { const g = ctx.createLinearGradient(0, -r, 0, r); g.addColorStop(0, pal[0]); g.addColorStop(1, pal[1]); ctx.fillStyle = g; ctx.shadowColor = pal[1]; ctx.shadowBlur = 10 + 3 * Math.sin(t * 2 + r); ctx.fill(); }
  else { ctx.fillStyle = 'rgba(18,12,30,0.62)'; ctx.fill(); }
  ctx.shadowBlur = 0; ctx.lineWidth = 2.4; ctx.strokeStyle = lit ? '#4a2a10' : 'rgba(255,224,170,0.26)'; ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 0, r * 0.8, 0, 6.29); ctx.lineWidth = 1.2; ctx.strokeStyle = lit ? 'rgba(90,52,16,0.45)' : 'rgba(255,224,170,0.12)'; ctx.stroke();
  const col = lit ? '#3a1f0a' : 'rgba(255,224,170,0.25)';
  ctx.save(); ctx.scale(r / 26, r / 26); ctx.translate(0, 0);
  switch (id) {
    case 'treasure': chestIcon(ctx, 0, 1, 1.15, lit); if (!lit) { ctx.globalAlpha = 1; } break;
    case 'swift': ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(0, 0, 11, 0.6, 5.2); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, -7); ctx.lineTo(0, 1); ctx.lineTo(6, 4); ctx.stroke(); break;
    case 'flawless': heartPath(ctx, 0, 1, 13); ctx.fillStyle = col; ctx.fill(); break;
    case 'hunter': ctx.fillStyle = col; ctx.beginPath(); ctx.arc(0, -2, 9, 0, 6.29); ctx.fill(); rr(ctx, -5, 4, 10, 8, 2); ctx.fill(); ctx.fillStyle = lit ? pal[0] : '#1a1022'; ctx.beginPath(); ctx.arc(-3.4, -2, 2.2, 0, 6.29); ctx.arc(3.4, -2, 2.2, 0, 6.29); ctx.fill(); break;
    case 'wave': skullWaveIcon(ctx, 0, -1, 1.35, col); break;
    case 'timed': hourglassIcon(ctx, 0, 0, 0.95, col); break;
    case 'anchor': anchorIcon(ctx, 0, 1, 1.2, col); break;
    case 'boss': ctx.fillStyle = col; ctx.beginPath(); ctx.arc(0, -2, 8, 0, 6.29); ctx.fill(); rr(ctx, -4.5, 2, 9, 7, 2); ctx.fill(); for (const sd of [-1, 1]) { ctx.beginPath(); ctx.moveTo(sd * 6, -7); ctx.quadraticCurveTo(sd * 14, -14, sd * 14, -3); ctx.quadraticCurveTo(sd * 11, -8, sd * 6, -2); ctx.closePath(); ctx.fill(); } break;
    case 'daily': calendarIcon(ctx, 0, 0, 1.05, col); break;
    default: break;
  }
  ctx.restore(); ctx.restore();
}
function windVane(ctx, x, y, r, windAngle, t) {
  ctx.save(); ctx.translate(x, y);
  ctx.beginPath(); ctx.arc(0, 0, r, 0, 6.29); ctx.fillStyle = 'rgba(13,8,24,0.62)'; ctx.fill(); ctx.lineWidth = 1.6; ctx.strokeStyle = 'rgba(255,224,170,0.42)'; ctx.stroke();
  // world +Z is up, wind angle measured from +Z toward +X
  ctx.save(); ctx.rotate(windAngle); ctx.strokeStyle = C.tealHi; ctx.fillStyle = C.teal; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, r * 0.62); ctx.lineTo(0, -r * 0.52); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, -r * 0.72); ctx.lineTo(r * 0.3, -r * 0.26); ctx.lineTo(0, -r * 0.36); ctx.lineTo(-r * 0.3, -r * 0.26); ctx.closePath(); ctx.fill();
  // small wind swirl lines
  ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 1.3;
  ctx.beginPath(); ctx.moveTo(r * 0.38, r * 0.35); ctx.quadraticCurveTo(r * 0.62, r * 0.15, r * 0.42, -r * 0.02); ctx.moveTo(-r * 0.36, r * 0.42); ctx.quadraticCurveTo(-r * 0.62, r * 0.25, -r * 0.45, r * 0.08); ctx.stroke();
  ctx.restore(); ctx.restore();
}

export function createHud(canvas) {
  const ctx = canvas.getContext('2d');
  let W = 1, H = 1, DPR = 1, s = 1, lw = 1440, lh = 900;
  let offL = 0, offT = 0, safe = { top: 0, right: 0, bottom: 0, left: 0 };
  const hud = { hotzones: [], shareCanvas: null, shareData: null, shareFileName: 'pirate-sunset.png' };
  let hoverCss = { x: -1, y: -1 };

  function readSafe() {
    const probe = document.getElementById('safe-probe');
    if (!probe) return;
    const cs = getComputedStyle(probe);
    safe.top = parseFloat(cs.paddingTop) || 0; safe.right = parseFloat(cs.paddingRight) || 0;
    safe.bottom = parseFloat(cs.paddingBottom) || 0; safe.left = parseFloat(cs.paddingLeft) || 0;
  }
  function resize(w, h, dpr) {
    W = w; H = h; DPR = dpr; readSafe();
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
  }
  function inZone(z, lx, ly) {
    if (z.rect) return lx >= z.rect[0] && lx <= z.rect[0] + z.rect[2] && ly >= z.rect[1] && ly <= z.rect[1] + z.rect[3];
    return Math.hypot(lx - z.x, ly - z.y) <= z.r;
  }

  function draw(d) {
    const uiT = d.uiTime;
    s = clamp(Math.min(W / 1440, H / 900), 0.62, 1.15);
    lw = W / s; lh = H / s;
    ctx.setTransform(DPR * s, 0, 0, DPR * s, 0, 0);
    ctx.clearRect(0, 0, lw, lh);
    hud.hotzones = [];
    hoverCss = d.hover || { x: -1, y: -1 };
    const hl = { x: hoverCss.x / s, y: hoverCss.y / s };
    const hoverId = (id, lx, ly, r) => Math.hypot(hl.x - lx, hl.y - ly) <= (r || 0) + 2;
    const addZone = (id, x, y, r, extra = {}) => { hud.hotzones.push({ id, x: x * s, y: y * s, r: (r + 4) * s, ...extra }); };
    const addRect = (id, x, y, w, h, extra = {}) => { hud.hotzones.push({ id, rect: [x * s, y * s, w * s, h * s], ...extra }); };
    const ctxState = { hl, addZone, addRect, hoverId, s, lw, lh };
    if (d.state === 'menu') { drawMenu(d, ctxState); return; }
    drawVignettes(d, uiT);
    if (d.state === 'paused') { drawPause(d, ctxState, uiT); return; }
    if (d.state === 'upgrade') { drawUpgrade(d, ctxState, uiT); return; }
    drawWorld(d, ctxState, uiT);
    drawTop(d, ctxState, uiT);
    drawHealthWind(d, ctxState);
    drawRadar(d, ctxState, uiT);
    drawHelm(d, ctxState);
    drawActionBar(d, ctxState, uiT);
    drawHints(d, ctxState, uiT);
    if (d.touchMode && d.state === 'playing') drawTouch(d, ctxState, uiT);
    if (d.state === 'won' || d.state === 'lost') drawOverlay(d, ctxState, uiT);
  }

  // ---------------- shared: vignettes ----------------
  function drawVignettes(d, t) {
    const P = d.player;
    if (d.state === 'playing') {
      const lowF = 1 - clamp(P.health / P.maxHealth);
      const pulse = 0.5 + 0.5 * Math.sin(t * 5.2);
      const a = clamp(d.damageFlash * 0.60 + smoothstep(0.35, 0.85, lowF) * (0.24 + 0.20 * pulse), 0, 0.82);
      if (a > 0.004) {
        const g = ctx.createRadialGradient(lw * 0.5, lh * 0.5, Math.min(lw, lh) * 0.34, lw * 0.5, lh * 0.5, Math.max(lw, lh) * 0.66);
        g.addColorStop(0, 'rgba(255,60,50,0)'); g.addColorStop(0.72, `rgba(255,60,50,${(a * 0.55).toFixed(3)})`); g.addColorStop(1, `rgba(180,20,30,${a.toFixed(3)})`);
        ctx.fillStyle = g; ctx.fillRect(0, 0, lw, lh);
      }
    }
    if (d.pickupFlash > 0.01) {
      const g2 = ctx.createRadialGradient(lw * 0.5, lh * 0.5, Math.min(lw, lh) * 0.38, lw * 0.5, lh * 0.5, Math.max(lw, lh) * 0.64);
      g2.addColorStop(0, 'rgba(255,200,90,0)'); g2.addColorStop(1, `rgba(255,198,86,${(d.pickupFlash * 0.24).toFixed(3)})`);
      ctx.fillStyle = g2; ctx.fillRect(0, 0, lw, lh);
    }
    if (d.healFlash > 0.01) {
      const g3 = ctx.createRadialGradient(lw * 0.5, lh * 0.5, Math.min(lw, lh) * 0.4, lw * 0.5, lh * 0.5, Math.max(lw, lh) * 0.66);
      g3.addColorStop(0, 'rgba(120,240,170,0)'); g3.addColorStop(1, `rgba(120,235,170,${(d.healFlash * 0.18).toFixed(3)})`);
      ctx.fillStyle = g3; ctx.fillRect(0, 0, lw, lh);
    }
    if (d.damageDir && d.damageFlash > 0.02) {
      const camPos = d.camera.position, fwd = d.camFwd, right = d.camRight;
      const dx = d.damageDir.x - camPos.x, dz = d.damageDir.z - camPos.z;
      const fx = dx * fwd.x + dz * fwd.z, sx = dx * right.x + dz * right.z;
      const ang = Math.atan2(sx, fx) - Math.PI / 2, R = Math.min(lw, lh) * 0.41;
      const grd = ctx.createRadialGradient(lw / 2, lh / 2, R * 0.82, lw / 2, lh / 2, R * 1.14);
      grd.addColorStop(0, 'rgba(255,80,60,0)'); grd.addColorStop(0.75, `rgba(255,84,64,${(d.damageFlash * 0.78).toFixed(3)})`); grd.addColorStop(1, 'rgba(255,80,60,0)');
      ctx.save(); ctx.translate(lw / 2, lh / 2); ctx.rotate(ang); ctx.strokeStyle = grd; ctx.lineWidth = 26; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(0, 0, R, -0.34, 0.34); ctx.stroke(); ctx.restore();
    }
  }

  // ---------------- world markers ----------------
  function drawWorld(d, cs, t) {
    const proj = makeProj(d.camera, lw, lh); const P = d.player;
    const narrowTop = lw < 1000;
    const edge = (pr) => edgePoint(pr, lw, lh, narrowTop ? 34 : 58, narrowTop ? 172 : 128, 132);
    // chests (gold) and castaways (teal)
    for (const ch of d.chests) {
      if (!ch.active) continue;
      const pr = proj(ch.x, ch.y + 3.4, ch.z); const pulse = 0.5 + 0.5 * Math.sin(t * 3.4 + ch.seed);
      if (pr.inside) { diamond(ctx, pr.x, pr.y - 26 - pulse * 4, 7.2, 'rgba(255,196,86,0.24)', C.goldHi, 2.2); diamond(ctx, pr.x, pr.y - 26 - pulse * 4, 2.8, C.goldHi); }
      else { const ep = edge(pr); ctx.save(); ctx.translate(ep.x, ep.y); ctx.rotate(ep.ang + Math.PI / 2); ctx.globalAlpha = 0.85; diamond(ctx, 0, 0, 8.5, 'rgba(38,22,8,0.6)', C.gold, 2.2); diamond(ctx, 0, 0, 3.2, C.goldHi); ctx.restore(); }
    }
    for (const c of d.castaways) {
      if (!c.active) continue;
      const pr = proj(c.x, 4.2, c.z); const pulse = 0.5 + 0.5 * Math.sin(t * 3.9 + c.phase);
      if (pr.inside) { ctx.save(); ctx.shadowColor = C.teal; ctx.shadowBlur = 10; diamond(ctx, pr.x, pr.y - 24 - pulse * 4, 7, 'rgba(80,210,205,0.28)', C.tealHi, 2.2); ctx.restore(); anchorIcon(ctx, pr.x, pr.y - 24 - pulse * 4, 0.42, C.tealHi); }
      else { const ep = edge(pr); ctx.save(); ctx.translate(ep.x, ep.y); ctx.rotate(ep.ang + Math.PI / 2); ctx.globalAlpha = 0.85; diamond(ctx, 0, 0, 8, 'rgba(8,38,42,0.65)', C.teal, 2.2); ctx.restore(); }
    }
    // enemy markers
    let boss = null;
    for (let i = 0; i < d.enemies.length; i++) {
      const e = d.enemies[i];
      if (!e.alive || e.sinking) continue;
      if (e.isBoss) { boss = e; continue; }
      const topY = 12.5 * e.scale;
      const pr = proj(e.x, e.y + topY, e.z);
      const dist = Math.hypot(e.x - P.x, e.z - P.z);
      const isT = i === d.targetIdx; const pulse = 0.5 + 0.5 * Math.sin(t * 4.5 + i);
      if (pr.inside) {
        const bw = isT ? 64 : 46, bh = 6.5, bx = clamp(pr.x, 40, lw - 40), by = Math.max(84, pr.y - 10 - (isT ? 10 : 0));
        ctx.save();
        rr(ctx, bx - bw / 2, by, bw, bh, 3); ctx.fillStyle = 'rgba(12,6,18,0.72)'; ctx.fill();
        const frac = clamp(e.health / e.maxHealth, 0, 1);
        if (frac > 0) { rr(ctx, bx - bw / 2 + 1, by + 1, Math.max(2, (bw - 2) * frac), bh - 2, 2.2); const g = ctx.createLinearGradient(bx - bw / 2, 0, bx + bw / 2, 0); g.addColorStop(0, e.slow > 0 ? '#8fe6ff' : '#ff8a6a'); g.addColorStop(1, e.slow > 0 ? '#4aa6d9' : '#d9333d'); ctx.fillStyle = g; ctx.fill(); }
        ctx.lineWidth = 1.2; ctx.strokeStyle = 'rgba(255,200,170,0.55)'; rr(ctx, bx - bw / 2, by, bw, bh, 3); ctx.stroke();
        const cy = by - 13 - pulse * 2;
        diamond(ctx, bx, cy, isT ? 8.5 : 6.5, 'rgba(50,10,18,0.75)', isT ? C.redHi : C.red, 2.2); diamond(ctx, bx, cy, 2.8, C.redHi);
        if (e.kind === 'sloop') { ctx.fillStyle = C.cream; poly(ctx, [[bx - 46, by + 3], [bx - 54, by - 4], [bx - 54, by + 10]]); ctx.fill(); }
        else if (e.kind === 'gunship') { ctx.fillStyle = C.goldHi; rr(ctx, bx + 49, by - 2, 10, 10, 2); ctx.fill(); ctx.fillStyle = '#2a1414'; rr(ctx, bx + 51, by, 6, 3, 1); ctx.fill(); }
        if (e.slow > 0) { ctx.strokeStyle = C.tealHi; ctx.lineWidth = 2; ctx.beginPath(); for (let k = 0; k < 3; k++) { const xx = bx - 56 - k * 6, yy = by + 3; ctx.moveTo(xx, yy - 4); ctx.lineTo(xx + 4, yy); ctx.lineTo(xx, yy + 4); } ctx.stroke(); }
        if (isT) {
          const c = proj(e.x, e.y + 5.5 * e.scale, e.z);
          const sz = clamp(1500 / Math.max(18, dist) * 0.55, 24, 60), col = P.cooldown <= 0.001 ? C.goldHi : 'rgba(255,150,120,0.78)';
          ctx.strokeStyle = col; ctx.lineWidth = 2.4; ctx.lineCap = 'round'; const cxx = c.x, cyy = clamp(c.y, 30, lh - 150), len = sz * 0.42;
          for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { ctx.beginPath(); ctx.moveTo(cxx + sx * sz, cyy + sy * (sz - len)); ctx.lineTo(cxx + sx * sz, cyy + sy * sz); ctx.lineTo(cxx + sx * (sz - len), cyy + sy * sz); ctx.stroke(); }
        }
        ctx.restore();
      } else {
        const ep = edge(pr); ctx.save(); ctx.translate(ep.x, ep.y); ctx.rotate(ep.ang + Math.PI / 2);
        diamond(ctx, 0, 0, isT ? 10 : 8, 'rgba(50,10,18,0.75)', isT ? C.redHi : C.red, 2.2); diamond(ctx, 0, 0, 3, C.redHi); ctx.restore();
      }
    }
    // lock-on hit marker
    if (d.hitFlash > 0.02 && d.targetIdx >= 0 && d.enemies[d.targetIdx]) {
      const target = d.enemies[d.targetIdx]; const c = proj(target.x, target.y + (target.isBoss ? 15 : 6.5), target.z);
      if (c.inside) {
        const k = 12 + (1 - d.hitFlash) * 12; ctx.save(); ctx.translate(c.x, clamp(c.y, 30, lh - 140)); ctx.rotate(Math.PI / 4); ctx.globalAlpha = clamp(d.hitFlash, 0, 1);
        ctx.strokeStyle = C.goldHi; ctx.lineWidth = 3; ctx.lineCap = 'round';
        for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { ctx.beginPath(); ctx.moveTo(sx * k, sy * k); ctx.lineTo(sx * (k + 8), sy * (k + 8)); ctx.stroke(); }
        ctx.restore();
      }
    }
  }

  // ---------------- top HUD (mode-aware) ----------------
  function drawTop(d, cs, t) {
    const { addZone, addRect, hl, lw, lh } = cs;
    const narrow = lw < 1000, cx = lw / 2, y = narrow ? 98 : 36;
    if (d.mode === 'adventure' || d.mode === 'daily' || d.mode === 'timed' || d.mode === 'endless') {
      const n = d.mode === 'timed' ? 12 : d.mode === 'endless' ? 10 : d.goal;
      const gap = narrow ? 24 : d.mode === 'timed' ? 28 : 31, pillW = (n - 1) * gap + (narrow ? 40 : 54);
      rr(ctx, cx - pillW / 2, y - 18, pillW, 38, 19); ctx.fillStyle = 'rgba(13,8,24,0.38)'; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(255,220,160,0.18)'; ctx.stroke();
      const scBase = n >= 12 ? 0.74 : 0.88;
      for (let i = 0; i < n; i++) {
        const x = cx + (i - (n - 1) / 2) * gap;
        let filled, isNew = false;
        if (d.mode === 'endless') { filled = i < d.wave; }
        else { filled = i < d.treasure; isNew = filled && i === d.treasure - 1 && d.pickupFlash > 0.02; }
        const sc = (narrow ? scBase * 0.86 : scBase) * (1 + (isNew ? d.pickupFlash * 0.35 : 0));
        if (d.mode === 'endless') {
          ctx.save(); if (filled) { ctx.shadowColor = 'rgba(255,180,70,0.8)'; ctx.shadowBlur = 10; }
          ctx.globalAlpha = filled ? 1 : 0.32; skullWaveIcon(ctx, x, y, 0.85, filled ? C.goldHi : C.cream); ctx.restore();
        } else {
          if (filled) { ctx.save(); ctx.shadowColor = 'rgba(255,180,70,0.85)'; ctx.shadowBlur = 12; chestIcon(ctx, x, y, sc, true); ctx.restore(); }
          else chestIcon(ctx, x, y, sc, false);
        }
      }
      // mode badge icon to the left of pill
      const bx = cx - pillW / 2 - 26;
      const bi = d.mode === 'daily' ? 'calendar' : d.mode === 'timed' ? 'hourglass' : d.mode === 'endless' ? 'wave' : 'chest';
      ctx.save(); ctx.beginPath(); ctx.arc(bx, y, 17, 0, 6.29); ctx.fillStyle = 'rgba(13,8,24,0.5)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,220,160,0.35)'; ctx.lineWidth = 1.4; ctx.stroke(); modeIcon(ctx, bi, bx, y, 0.62, C.goldHi); ctx.restore();
    }
    if (d.mode === 'escort') {
      // route progress ribbon: ship -> flag, plus ally health
      const bw = narrow ? 250 : 340, bx = cx - bw / 2, by = y - 16;
      rr(ctx, bx - 26, by, bw + 52, 40, 20); ctx.fillStyle = 'rgba(13,8,24,0.44)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,220,160,0.24)'; ctx.lineWidth = 1.2; ctx.stroke();
      const p0 = bx + 10, p1 = bx + bw - 10, py = y;
      ctx.strokeStyle = 'rgba(255,224,170,0.28)'; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(p0, py); ctx.lineTo(p1, py); ctx.stroke();
      ctx.strokeStyle = C.teal; ctx.beginPath(); ctx.moveTo(p0, py); ctx.lineTo(lerp(p0, p1, d.ally.progress || 0), py); ctx.stroke();
      anchorIcon(ctx, p1 + 2, py - 1, 0.72, C.goldHi);
      // moving ally marker
      const mx = lerp(p0, p1, d.ally.progress || 0);
      ctx.save(); ctx.translate(mx, py); ctx.fillStyle = d.ally.sinking ? C.redHi : C.tealHi; ctx.strokeStyle = '#0c2430'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(-5, -6); ctx.lineTo(-2, 0); ctx.lineTo(-5, 6); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
      modeIcon(ctx, 'anchor', bx - 12 + 2, py, 0.5, C.tealHi);
      // ally hull bar under the ribbon
      const hw = narrow ? 180 : 230, hx = cx - hw / 2, hy = by + 44;
      const frac = clamp(d.ally.health / d.ally.maxHealth, 0, 1);
      rr(ctx, hx, hy, hw, 9, 4.5); ctx.fillStyle = 'rgba(8,5,16,0.7)'; ctx.fill();
      if (frac > 0) { rr(ctx, hx + 1.5, hy + 1.5, Math.max(2, (hw - 3) * frac), 6, 3); const g = ctx.createLinearGradient(hx, 0, hx + hw, 0); g.addColorStop(0, '#5fd6cc'); g.addColorStop(1, frac < 0.3 ? '#f2574a' : '#a8f4e4'); ctx.fillStyle = g; ctx.fill(); }
      ctx.strokeStyle = 'rgba(160,240,235,0.55)'; ctx.lineWidth = 1.2; rr(ctx, hx, hy, hw, 9, 4.5); ctx.stroke();
      anchorIcon(ctx, hx - 15, hy + 4, 0.42, C.tealHi);
    }
    // timed countdown bar
    if (d.mode === 'timed') {
      const bw = narrow ? 250 : 360, bx = cx - bw / 2, by = y + 30, frac = clamp(d.timedLeft / Math.max(1, d.timedTotal), 0, 1);
      const pulsing = frac < 0.2 ? 0.65 + 0.35 * Math.sin(t * 8) : 1;
      rr(ctx, bx, by, bw, 10, 5); ctx.fillStyle = 'rgba(10,6,18,0.7)'; ctx.fill();
      if (frac > 0) { rr(ctx, bx + 1.5, by + 1.5, Math.max(3, (bw - 3) * frac), 7, 3.5); ctx.fillStyle = frac < 0.25 ? `rgba(255,110,88,${pulsing})` : frac < 0.5 ? '#f3b955' : '#8fe0c8'; ctx.fill(); }
      ctx.strokeStyle = 'rgba(255,224,170,0.45)'; ctx.lineWidth = 1.3; rr(ctx, bx, by, bw, 10, 5); ctx.stroke();
      hourglassIcon(ctx, bx - 20, by + 5, 0.72, frac < 0.25 ? C.redHi : C.goldHi);
    }
    // boss health bar
    const boss = d.enemies.find(e => e.isBoss && e.alive && !e.sinking);
    if (boss) {
      const bw = narrow ? 300 : 420, bx = cx - bw / 2, by = y + (d.mode === 'adventure' || d.mode === 'daily' ? 32 : d.mode === 'escort' ? 66 : 34);
      const frac = clamp(boss.health / boss.maxHealth, 0, 1);
      ctx.save(); rr(ctx, bx - 28, by - 8, bw + 56, 30, 15); ctx.fillStyle = 'rgba(20,6,12,0.68)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,120,100,0.42)'; ctx.lineWidth = 1.4; ctx.stroke();
      rr(ctx, bx, by, bw, 14, 7); ctx.fillStyle = 'rgba(8,4,10,0.8)'; ctx.fill();
      if (frac > 0) { rr(ctx, bx + 2, by + 2, Math.max(3, (bw - 4) * frac), 10, 5); const g = ctx.createLinearGradient(bx, 0, bx + bw, 0); g.addColorStop(0, '#ff6a4f'); g.addColorStop(0.5, '#d32f3e'); g.addColorStop(1, '#7a1024'); ctx.fillStyle = g; ctx.fill(); }
      // phase marks
      ctx.strokeStyle = 'rgba(255,220,180,0.6)'; ctx.lineWidth = 2; for (const f of [0.66, 0.33]) { const px = bx + 2 + (bw - 4) * f; ctx.beginPath(); ctx.moveTo(px, by + 1); ctx.lineTo(px, by + 13); ctx.stroke(); }
      ctx.fillStyle = C.redHi; ctx.beginPath(); ctx.arc(bx - 14, by + 7, 12, 0, 6.29); ctx.fill(); ctx.fillStyle = '#3a0d14'; ctx.beginPath(); ctx.arc(bx - 18, by + 5, 2, 0, 6.29); ctx.arc(bx - 10, by + 5, 2, 0, 6.29); ctx.fill();
      for (let k = 0; k < 3; k++) { ctx.fillStyle = k < boss.phase ? C.goldHi : 'rgba(255,224,170,0.22)'; ctx.beginPath(); ctx.arc(bx + bw + 12 + k * 9, by + 7, 3, 0, 6.29); ctx.fill(); }
      ctx.restore();
    }
    // contextual first-enemy hint icon
    if (d.hintEnemy > 0 && d.state === 'playing') {
      const a = clamp(d.hintEnemy / 0.6, 0, 1) * clamp((4 - d.hintEnemy) / 0.3 + 0.2, 0, 1);
      ctx.save(); ctx.globalAlpha = clamp(a, 0, 1) * (0.7 + 0.3 * Math.sin(t * 7));
      const px = cx, py = y + 84;
      rr(ctx, px - 42, py - 20, 84, 40, 20); ctx.fillStyle = 'rgba(40,8,14,0.62)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,130,105,0.7)'; ctx.lineWidth = 1.6; ctx.stroke();
      modeIcon(ctx, 'wave', px, py, 0.78, C.redHi);
      ctx.strokeStyle = C.redHi; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { ctx.beginPath(); ctx.moveTo(px + sx * 24, py + sy * 8); ctx.lineTo(px + sx * 24, py + sy * 12); ctx.lineTo(px + sx * 20, py + sy * 12); ctx.stroke(); }
      ctx.restore();
    }
  }

  // ---------------- health + wind vane ----------------
  function drawHealthWind(d, cs) {
    const { addZone, lw, lh } = cs; const P = d.player;
    {
      const x = 24, y = 24, w = 244, h = 46;
      rr(ctx, x, y, w, h, 22); ctx.fillStyle = C.ink; ctx.fill(); ctx.lineWidth = 1.4; ctx.strokeStyle = C.line; ctx.stroke();
      const frac = clamp(P.health / P.maxHealth, 0, 1);
      const beat = 1 + (frac < 0.34 ? 0.09 * Math.pow(Math.max(0, Math.sin(cs.uiT || 0)), 8) : 0);
      ctx.save(); ctx.translate(x + 26, y + h / 2); ctx.scale(beat, beat);
      heartPath(ctx, 0, 0.5, 12.5); ctx.fillStyle = frac < 0.34 ? '#ff6c5c' : '#e94a44'; ctx.fill(); ctx.lineWidth = 2.2; ctx.strokeStyle = C.goldHi; ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.28)'; ctx.beginPath(); ctx.ellipse(-4.5, -4.5, 3.4, 2.2, -0.5, 0, 6.29); ctx.fill(); ctx.restore();
      const bx = x + 52, by = y + h / 2 - 6, bw = w - 68, bh = 12;
      rr(ctx, bx, by, bw, bh, 6); ctx.fillStyle = 'rgba(8,5,16,0.72)'; ctx.fill();
      if (frac > 0.005) {
        const fw = Math.max(5, (bw - 4) * frac); rr(ctx, bx + 2, by + 2, fw, bh - 4, 4);
        const g = ctx.createLinearGradient(bx, 0, bx + bw, 0);
        if (frac > 0.5) { g.addColorStop(0, '#8fe0c8'); g.addColorStop(0.5, '#f2c268'); g.addColorStop(1, '#f5b551'); }
        else if (frac > 0.25) { g.addColorStop(0, '#f5b551'); g.addColorStop(1, '#e87b45'); }
        else { g.addColorStop(0, '#f2574a'); g.addColorStop(1, '#c7202e'); }
        ctx.fillStyle = g; ctx.fill(); ctx.fillStyle = 'rgba(255,255,255,0.22)'; rr(ctx, bx + 4, by + 3, Math.max(2, fw - 6), 2, 1); ctx.fill();
      }
      ctx.strokeStyle = 'rgba(10,6,16,0.75)'; ctx.lineWidth = 1.5;
      for (let i = 1; i < 10; i++) { const tx = bx + 2 + (bw - 4) * i / 10; ctx.beginPath(); ctx.moveTo(tx, by + 2); ctx.lineTo(tx, by + bh - 2); ctx.stroke(); }
      ctx.lineWidth = 1.4; ctx.strokeStyle = 'rgba(255,224,170,0.42)'; rr(ctx, bx, by, bw, bh, 6); ctx.stroke();
    }
    windVane(ctx, 48, 98, 23, d.windAngle, 0);
  }

  // ---------------- radar ----------------
  function drawRadar(d, cs, t) {
    const R = 63, cx = lw - 24 - R - 6, cy = 26 + R + 4;
    const mr = (R - 11) / 350;
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, 6.29); ctx.fillStyle = 'rgba(12,8,24,0.64)'; ctx.fill();
    ctx.lineWidth = 2.4; ctx.strokeStyle = 'rgba(255,214,150,0.72)'; ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, R - 6, 0, 6.29); ctx.strokeStyle = 'rgba(255,214,150,0.20)'; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, R - 5, 0, 6.29); ctx.clip();
    const wg = ctx.createRadialGradient(cx, cy, 4, cx, cy, R); wg.addColorStop(0, 'rgba(58,40,88,0.32)'); wg.addColorStop(1, 'rgba(18,12,34,0.55)');
    ctx.fillStyle = wg; ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
    ctx.strokeStyle = 'rgba(255,214,150,0.20)'; ctx.lineWidth = 1;
    for (const f of [0.5, 1]) { ctx.beginPath(); ctx.arc(cx, cy, (R - 11) * f, 0, 6.29); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(cx - (R - 11), cy); ctx.lineTo(cx + (R - 11), cy); ctx.moveTo(cx, cy - (R - 11)); ctx.lineTo(cx, cy + (R - 11)); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,210,140,0.42)'; ctx.lineWidth = 1.4; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.arc(cx, cy, 300 * mr, 0, 6.29); ctx.stroke(); ctx.setLineDash([]);
    for (const isl of d.mapIslands) {
      const ix = cx + isl.x * mr, iy = cy - isl.z * mr;
      if (ix < cx - R - 8 || ix > cx + R + 8 || iy < cy - R - 8 || iy > cy + R + 8) continue;
      const rad = Math.max(2.4, Math.min(8, isl.r * mr * 1.35));
      ctx.fillStyle = 'rgba(46,35,74,0.95)'; ctx.strokeStyle = 'rgba(150,120,190,0.42)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(ix, iy, rad, rad * 0.78, 0.4, 0, 6.29); ctx.fill(); ctx.stroke();
    }
    // whirlpools
    for (const w of d.whirlpools) {
      const wx = cx + w.x * mr, wy = cy - w.z * mr;
      ctx.save(); ctx.translate(wx, wy); ctx.rotate(t * 1.2); ctx.strokeStyle = 'rgba(126,224,214,0.8)'; ctx.lineWidth = 1.5;
      for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.arc(0, 0, 3.5 + k * 2.1, k * 1.3, k * 1.3 + 2.4); ctx.stroke(); } ctx.restore();
    }
    // wreck
    {
      const wx = cx + d.wreck.x * mr, wy = cy - d.wreck.z * mr; ctx.fillStyle = 'rgba(150,125,185,0.6)'; ctx.beginPath(); ctx.ellipse(wx, wy, 4.4, 3, 0.3, 0, 6.29); ctx.fill();
    }
    for (const ch of d.chests) { if (!ch.active) continue; const x = cx + ch.x * mr, y = cy - ch.z * mr, pu = 0.6 + 0.4 * Math.sin(t * 4 + ch.seed); ctx.fillStyle = `rgba(255,208,110,${0.55 + 0.45 * pu})`; ctx.beginPath(); ctx.arc(x, y, 2.1 + pu * 0.7, 0, 6.29); ctx.fill(); }
    for (const c of d.castaways) { if (!c.active) continue; const x = cx + c.x * mr, y = cy - c.z * mr, pu = 0.6 + 0.4 * Math.sin(t * 4 + c.phase); ctx.strokeStyle = `rgba(126,224,214,${0.6 + 0.4 * pu})`; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(x, y, 2.8, 0, 6.29); ctx.stroke(); ctx.fillStyle = C.tealHi; ctx.beginPath(); ctx.arc(x, y, 1.2, 0, 6.29); ctx.fill(); }
    for (const b of d.barrels) { if (!b.active) continue; ctx.fillStyle = C.green; ctx.beginPath(); ctx.arc(cx + b.x * mr, cy - b.z * mr, 2.1, 0, 6.29); ctx.fill(); }
    for (const m of d.mines) { if (!m.active) continue; const x = cx + m.x * mr, y = cy - m.z * mr; ctx.fillStyle = (Math.sin(t * 6 + m.phase) > 0) ? C.red : 'rgba(255,120,80,0.4)'; ctx.beginPath(); ctx.arc(x, y, 2.0, 0, 6.29); ctx.fill(); }
    for (const e of d.enemies) {
      if (!e.alive || e.sinking) continue; const x = cx + e.x * mr, y = cy - e.z * mr, rr0 = e.isBoss ? 6.5 : 6;
      ctx.fillStyle = 'rgba(255,90,78,0.28)'; ctx.beginPath(); ctx.arc(x, y, rr0, 0, 6.29); ctx.fill();
      ctx.fillStyle = C.redHi; ctx.beginPath(); ctx.arc(x, y, e.isBoss ? 4 : 2.7, 0, 6.29); ctx.fill();
      if (e.isBoss) { ctx.strokeStyle = C.redHi; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.arc(x, y, 8.5, 0, 6.29); ctx.stroke(); }
    }
    if (d.ally.active && !d.ally.sinking) {
      const ax = cx + d.ally.x * mr, ay = cy - d.ally.z * mr;
      ctx.save(); ctx.translate(ax, ay); ctx.rotate(d.ally.heading); ctx.fillStyle = C.tealHi; ctx.beginPath(); ctx.moveTo(0, -5); ctx.lineTo(3.6, 4); ctx.lineTo(0, 2); ctx.lineTo(-3.6, 4); ctx.closePath(); ctx.fill(); ctx.restore();
    }
    const px = cx + d.player.x * mr, py = cy - d.player.z * mr;
    ctx.save(); ctx.translate(px, py); ctx.rotate(d.player.heading);
    ctx.fillStyle = 'rgba(255,230,180,0.13)'; ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 26, -Math.PI / 2 - 0.42, -Math.PI / 2 + 0.42); ctx.closePath(); ctx.fill();
    ctx.fillStyle = C.cream; ctx.strokeStyle = '#5e3a16'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(0, -7); ctx.lineTo(4.6, 5.2); ctx.lineTo(0, 2.6); ctx.lineTo(-4.6, 5.2); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
    // wind arrow on rim
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(d.windAngle);
    ctx.fillStyle = 'rgba(126,224,214,0.85)'; poly(ctx, [[0, -R - 5], [5.5, -R + 4], [0, -R + 1.5], [-5.5, -R + 4]]); ctx.fill(); ctx.restore();
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,214,150,0.55)'; ctx.lineWidth = 1.6;
    for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2, r0 = R + 2, r1 = R + (k % 3 === 0 ? 7 : 4); ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); ctx.stroke(); }
    ctx.restore();
  }

  // ---------------- helm / throttle panel ----------------
  function drawHelm(d, cs) {
    const { addZone } = cs; const P = d.player;
    const x = 24, y = lh - 24 - 92, w = 212, h = 92;
    rr(ctx, x, y, w, h, 20); ctx.fillStyle = C.ink; ctx.fill(); ctx.lineWidth = 1.4; ctx.strokeStyle = C.line; ctx.stroke();
    const wx = x + 56, wy = y + h / 2 + 2;
    if (d.keys.left) { ctx.fillStyle = C.goldHi; poly(ctx, [[wx - 42, wy], [wx - 32, wy - 7], [wx - 32, wy + 7]]); ctx.fill(); }
    else { ctx.strokeStyle = 'rgba(255,224,170,0.28)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(wx - 39, wy - 5); ctx.lineTo(wx - 32, wy); ctx.lineTo(wx - 39, wy + 5); ctx.stroke(); }
    if (d.keys.right) { ctx.fillStyle = C.goldHi; poly(ctx, [[wx + 42, wy], [wx + 32, wy - 7], [wx + 32, wy + 7]]); ctx.fill(); }
    else { ctx.strokeStyle = 'rgba(255,224,170,0.28)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(wx + 39, wy - 5); ctx.lineTo(wx + 32, wy); ctx.lineTo(wx + 39, wy + 5); ctx.stroke(); }
    wheelIcon(ctx, wx, wy, 21, P.rudder * 0.85, C.gold, 0.98);
    const sx = x + 112, sy = y + 30;
    sailIcon(ctx, sx, sy + 8, 1.0, 0.95, P.throttle > 0.7 ? C.goldHi : C.gold);
    const nBars = 5, filledBars = P.throttle * nBars;
    for (let i = 0; i < nBars; i++) {
      const bx = sx + 26 + i * 13, bh = 10 + i * 6.5, by = y + h - 20 - bh, f = clamp(filledBars - i, 0, 1);
      rr(ctx, bx, by, 8.5, bh, 4); ctx.fillStyle = 'rgba(8,5,16,0.6)'; ctx.fill();
      if (f > 0.02) { rr(ctx, bx + 1, by + 1 + (bh - 2) * (1 - f), 6.5, (bh - 2) * f, 3.2); const g = ctx.createLinearGradient(0, by + bh, 0, by); g.addColorStop(0, P.speed > 0 ? '#8fe0c8' : '#f39a4a'); g.addColorStop(1, '#ffe2a1'); ctx.fillStyle = g; ctx.fill(); }
    }
    const ax = x + w - 14, ay = y + 34;
    ctx.fillStyle = d.keys.up ? C.goldHi : 'rgba(255,224,170,0.35)'; poly(ctx, [[ax, ay - 5], [ax + 6, ay + 5], [ax - 6, ay + 5]]); ctx.fill();
    ctx.fillStyle = d.keys.down ? C.goldHi : 'rgba(255,224,170,0.35)'; poly(ctx, [[ax, ay + 18], [ax + 6, ay + 8], [ax - 6, ay + 8]]); ctx.fill();
  }

  // ---------------- bottom-center action bar ----------------
  function drawActionBar(d, cs, t) {
    const { addZone, hl, hoverId } = cs; const P = d.player;
    const cx = lw * 0.5, cy = lh - 50, R = 23;
    // chain shot
    const drawSpecial = (kind, x, y, r, cd, maxCd, iconFn) => {
      const ready = cd <= 0.001, hov = hoverId(kind, x, y, r);
      ctx.save(); ctx.beginPath(); ctx.arc(x, y, r, 0, 6.29); ctx.fillStyle = hov ? 'rgba(40,28,52,0.82)' : 'rgba(13,8,24,0.64)'; ctx.fill();
      ctx.lineWidth = 3.4; ctx.strokeStyle = 'rgba(255,220,170,0.20)'; ctx.stroke();
      const frac = ready ? 1 : clamp(1 - cd / maxCd, 0, 1);
      ctx.lineWidth = 3.6; ctx.lineCap = 'round'; ctx.strokeStyle = kind === 'chain' ? C.teal : C.goldHi; ctx.beginPath(); ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + 6.283 * frac); ctx.stroke();
      iconFn(ctx, x, y, 0.82, ready ? (kind === 'chain' ? C.tealHi : C.cream) : 'rgba(255,236,200,0.45)');
      ctx.restore(); addZone(kind, x, y, r);
    };
    drawSpecial('chain', cx - 62, cy + 2, 20, P.chainCd, P.chainCdMax, chainIcon);
    drawSpecial('grape', cx + 62, cy + 2, 20, P.grapeCd, P.grapeCdMax, grapeIcon);
    // aim mode toggle (small)
    {
      const ax = cx + 114, ay = cy + 2, ar = 16, hov = hoverId('aim', ax, ay, ar + 6);
      ctx.save(); ctx.beginPath(); ctx.arc(ax, ay, ar, 0, 6.29); ctx.fillStyle = hov ? 'rgba(40,28,52,0.82)' : 'rgba(13,8,24,0.58)'; ctx.fill(); ctx.lineWidth = 1.8; ctx.strokeStyle = d.aimMode ? 'rgba(255,214,150,0.65)' : 'rgba(255,140,120,0.55)'; ctx.stroke(); aimIcon(ctx, ax, ay, 0.78, d.aimMode); ctx.restore(); addZone('aim', ax, ay, ar + 4);
    }
    // main broadside readiness
    {
      const cdFrac = P.cooldownMax > 0 ? clamp(1 - P.cooldown / P.cooldownMax, 0, 1) : 1, ready = cdFrac >= 0.999, hov = hoverId('fireMain', cx, cy, R + 6);
      ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, R, 0, 6.29); ctx.fillStyle = hov ? 'rgba(40,28,52,0.8)' : 'rgba(13,8,24,0.68)'; ctx.fill();
      ctx.lineWidth = 4.2; ctx.strokeStyle = 'rgba(255,220,170,0.20)'; ctx.stroke();
      ctx.lineWidth = 4.4; ctx.lineCap = 'round'; ctx.strokeStyle = ready ? C.goldHi : C.gold; ctx.beginPath(); ctx.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + 6.283 * cdFrac); ctx.stroke();
      if (ready) { const p = 0.5 + 0.5 * Math.sin(t * 5.2); ctx.strokeStyle = `rgba(255,220,150,${0.25 + 0.35 * p})`; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.arc(cx, cy, R + 6 + p * 2.5, 0, 6.29); ctx.stroke(); }
      cannonIcon(ctx, cx, cy, 0.82, ready ? C.cream : 'rgba(255,236,200,0.62)');
      for (const sd of [-1, 1]) { ctx.fillStyle = ready ? 'rgba(255,224,160,0.85)' : 'rgba(255,224,160,0.28)'; const ox = cx + sd * (R + 13); poly(ctx, [[ox + sd * 4, cy], [ox - sd * 3, cy - 6], [ox - sd * 3, cy + 6]]); ctx.fill(); }
      ctx.restore(); addZone('fireMain', cx, cy, R + 2);
    }
  }

  // ---------------- onboarding hints & contextual icons ----------------
  function drawHints(d, cs, t) {
    const P = d.player;
    if (d.state === 'playing' && d.hintAlpha > 0.01) {
      const a = d.hintAlpha, narrow = lw < 920;
      const cx = lw / 2, y = lh - (narrow ? 176 : 126), hgap = lw < 700 ? 112 : 136;
      const pods = [{ x: cx - hgap, done: d.hintState.steer, type: 'steer' }, { x: cx, done: d.hintState.throttle, type: 'throttle' }, { x: cx + hgap, done: d.hintState.fire, type: 'fire' }];
      for (const p of pods) {
        ctx.save(); ctx.globalAlpha = a * (p.done ? 0.35 : 1);
        rr(ctx, p.x - 36, y - 20, 72, 40, 20); ctx.fillStyle = 'rgba(14,9,26,0.58)'; ctx.fill();
        ctx.lineWidth = 1.5; ctx.strokeStyle = p.done ? 'rgba(255,224,170,0.25)' : 'rgba(255,220,160,0.58)'; ctx.stroke();
        if (p.type === 'steer') {
          wheelIcon(ctx, p.x, y, 12, 0, C.goldHi, 0.95);
          ctx.fillStyle = C.gold; for (const sd of [-1, 1]) { poly(ctx, [[p.x + sd * 27, y], [p.x + sd * 20, y - 4.6], [p.x + sd * 20, y + 4.6]]); ctx.fill(); }
        } else if (p.type === 'throttle') {
          sailIcon(ctx, p.x - 5, y, 0.68, 0.95, C.goldHi);
          ctx.fillStyle = C.gold; poly(ctx, [[p.x + 15, y - 4], [p.x + 22, y + 7], [p.x + 8, y + 7]]); ctx.fill(); poly(ctx, [[p.x + 15, y + 14], [p.x + 22, y + 3], [p.x + 8, y + 3]]); ctx.fill();
        } else {
          cannonIcon(ctx, p.x - 4, y, 0.6, C.goldHi); ctx.strokeStyle = C.gold; ctx.lineWidth = 2; ctx.lineCap = 'round';
          for (const ang of [-0.9, -0.4, 0.1]) { const ox = p.x + 12, oy = y - 1; ctx.beginPath(); ctx.moveTo(ox + Math.cos(ang) * 6, oy + Math.sin(ang) * 6 - 2); ctx.lineTo(ox + Math.cos(ang) * 12, oy + Math.sin(ang) * 12 - 2); ctx.stroke(); }
        }
        ctx.restore();
      }
    }
  }

  // ---------------- touch controls ----------------
  function drawTouch(d, cs, t) {
    const { addZone } = cs; const P = d.player;
    const btn = (id, x, y, r, iconFn, active, cd = 0, maxCd = 0, ring = C.gold) => {
      ctx.save();
      ctx.beginPath(); ctx.arc(x, y, r, 0, 6.29); ctx.fillStyle = active ? 'rgba(243,185,85,0.40)' : 'rgba(13,8,24,0.52)'; ctx.fill();
      ctx.lineWidth = 2.2; ctx.strokeStyle = active ? C.goldHi : 'rgba(255,220,160,0.62)'; ctx.stroke();
      if (maxCd > 0) {
        const frac = clamp(1 - cd / maxCd, 0, 1);
        ctx.lineWidth = 4.2; ctx.lineCap = 'round'; ctx.strokeStyle = 'rgba(8,5,16,0.66)'; ctx.beginPath(); ctx.arc(x, y, r + 3, 0, 6.29); ctx.stroke();
        if (frac > 0.001) { ctx.strokeStyle = frac >= 0.999 ? ring : (frac < 0.34 ? C.redHi : ring); ctx.beginPath(); ctx.arc(x, y, r + 3, -Math.PI / 2, -Math.PI / 2 + 6.283 * frac); ctx.stroke(); }
      }
      iconFn(x, y, r); ctx.restore(); addZone(id, x, y, r + 4);
    };
    // steering pad (bottom-left)
    const sy = lh - 86;
    btn('tleft', 66, sy, 43, (x, y) => { ctx.fillStyle = d.keys.left ? '#2a1608' : C.cream; poly(ctx, [[x - 13, y], [x + 11, y - 15], [x + 11, y + 15]]); ctx.fill(); }, d.keys.left);
    btn('tright', 166, sy, 43, (x, y) => { ctx.fillStyle = d.keys.right ? '#2a1608' : C.cream; poly(ctx, [[x + 13, y], [x - 11, y - 15], [x - 11, y + 15]]); ctx.fill(); }, d.keys.right);
    // throttle pad (on very narrow logical widths, stack it above the steering pad)
    const narrowPad = lw < 600;
    const upX = narrowPad ? 66 : 258, upY = narrowPad ? lh - 164 : lh - 128;
    const downX = narrowPad ? 166 : 258, downY = narrowPad ? lh - 164 : lh - 52;
    btn('tup', upX, upY, 30, (x, y) => { ctx.fillStyle = d.keys.up ? '#2a1608' : C.goldHi; sailIcon(ctx, x - 4, y + 1, 0.55, 1, d.keys.up ? '#2a1608' : C.goldHi); poly(ctx, [[x + 12, y - 7], [x + 21, y + 4], [x + 4, y + 4]]); ctx.fill(); }, d.keys.up);
    btn('tdown', downX, downY, 30, (x, y) => { ctx.fillStyle = d.keys.down ? '#2a1608' : C.goldHi; sailIcon(ctx, x - 4, y + 1, 0.55, 0.8, C.gold); poly(ctx, [[x + 12, y + 7], [x + 21, y - 4], [x + 4, y - 4]]); ctx.fill(); }, d.keys.down);
    // action pad (bottom-right)
    const fx = lw - 78, fy = lh - 82;
    btn('tfire', fx, fy, 47, (x, y) => { const ready = P.cooldown <= 0.001; cannonIcon(ctx, x, y, 1.38, ready ? C.cream : 'rgba(255,236,200,0.55)'); }, P.cooldown > 0, P.cooldown, P.cooldownMax, C.goldHi);
    btn('tchain', lw - 182, lh - 130, 29, (x, y) => chainIcon(ctx, x, y, 1.15, P.chainCd <= 0.001 ? C.tealHi : 'rgba(255,236,200,0.45)'), false, P.chainCd, P.chainCdMax, C.teal);
    btn('tgrape', lw - 182, lh - 54, 29, (x, y) => grapeIcon(ctx, x, y, 1.12, P.grapeCd <= 0.001 ? C.cream : 'rgba(255,236,200,0.45)'), false, P.grapeCd, P.grapeCdMax, C.goldHi);
    btn('taim', lw - 258, lh - 92, 20, (x, y) => aimIcon(ctx, x, y, 0.95, d.aimMode), false);
  }

  // ---------------- upgrade overlay ----------------
  function drawUpgrade(d, cs, t) {
    const { addRect, hl, hoverId } = cs;
    ctx.fillStyle = 'rgba(8,5,18,0.62)'; ctx.fillRect(-offL / s, -offT / s, lw + 4, lh + 4);
    const g = ctx.createRadialGradient(lw / 2, lh * 0.48, 20, lw / 2, lh * 0.48, Math.min(lw, lh) * 0.6);
    g.addColorStop(0, 'rgba(255,190,90,0.16)'); g.addColorStop(1, 'rgba(255,180,80,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, lw, lh);
    const n = d.upgradeChoices.length, narrow = lw < 860;
    const gap = narrow ? 12 : 30;
    const cw = Math.min(220, (lw - 30 - (n - 1) * gap) / Math.max(1, n));
    const ch = Math.min(narrow ? 236 : 264, lh - 150);
    const k = cw / 220;
    const total = n * cw + (n - 1) * gap, x0 = (lw - total) / 2, cy = lh * 0.5 - 6;
    for (let j = -1; j <= 1; j++) compassStar(ctx, lw / 2 + j * 30 * k, cy - ch / 2 - 44 + (j === 0 ? -6 : 0), (j === 0 ? 15 : 10) * Math.max(0.8, k), j === 0 ? C.goldHi : C.gold);
    const pq = Math.min(4, d.pendingUpgrades);
    for (let j = 0; j < pq; j++) { ctx.beginPath(); ctx.arc(lw / 2 - (pq - 1) * 7 + j * 14, cy + ch / 2 + 62, 4.2, 0, 6.29); ctx.fillStyle = j === 0 ? C.goldHi : 'rgba(255,224,170,0.35)'; ctx.fill(); }
    const maxes = { reload: 3, armor: 3, scatter: 2, incendiary: 2, steering: 2, ram: 2, loot: 2, hull: 3, regen: 2 };
    for (let i = 0; i < n; i++) {
      const id = d.upgradeChoices[i], x = x0 + i * (cw + gap), y = cy - ch / 2;
      const hov = hl.x >= x && hl.x <= x + cw && hl.y >= y && hl.y <= y + ch;
      const lift = hov ? -8 : 0;
      ctx.save(); ctx.translate(0, lift);
      ctx.shadowColor = hov ? 'rgba(255,200,110,0.8)' : 'rgba(0,0,0,0.4)'; ctx.shadowBlur = hov ? 26 : 18;
      rr(ctx, x, y, cw, ch, 24 * k); const cg = ctx.createLinearGradient(0, y, 0, y + ch); cg.addColorStop(0, hov ? 'rgba(62,36,76,0.96)' : 'rgba(30,19,48,0.95)'); cg.addColorStop(1, 'rgba(16,10,30,0.96)'); ctx.fillStyle = cg; ctx.fill();
      ctx.shadowBlur = 0; ctx.lineWidth = hov ? 3.2 : 2; ctx.strokeStyle = hov ? C.goldHi : 'rgba(255,214,150,0.52)'; ctx.stroke();
      ctx.lineWidth = 1.2; ctx.strokeStyle = 'rgba(255,224,170,0.18)'; rr(ctx, x + 10 * k, y + 10 * k, cw - 20 * k, ch - 20 * k, 17 * k); ctx.stroke();
      const ix = x + cw / 2, iy = y + ch * 0.42;
      const mg = ctx.createRadialGradient(ix, iy, 4, ix, iy, 66 * k); mg.addColorStop(0, 'rgba(255,200,110,0.30)'); mg.addColorStop(1, 'rgba(255,180,80,0)'); ctx.fillStyle = mg; ctx.beginPath(); ctx.arc(ix, iy, 68 * k, 0, 6.29); ctx.fill();
      ctx.beginPath(); ctx.arc(ix, iy, 56 * k, 0, 6.29); ctx.fillStyle = 'rgba(12,8,24,0.55)'; ctx.fill(); ctx.lineWidth = 2.2; ctx.strokeStyle = 'rgba(255,214,150,0.55)'; ctx.stroke();
      upgradeIcon(ctx, id, ix, iy, 2.15 * k, C.goldHi);
      const cur = (d.runUpgrades[id] || 0), mx = maxes[id] || 2;
      for (let p = 0; p < mx; p++) { ctx.beginPath(); ctx.arc(ix - (mx - 1) * 8 * k + p * 16 * k, y + ch - 34 * k, 4.6 * k, 0, 6.29); ctx.fillStyle = p < cur ? C.tealHi : p === cur ? C.goldHi : 'rgba(255,224,170,0.25)'; ctx.fill(); }
      ctx.restore();
      addRect('upgrade' + i, x, y, cw, ch, { index: i });
    }
  }
  // ---------------- pause & settings ----------------
  function drawPause(d, cs, t) {
    const { addRect, addZone, hl, hoverId } = cs; const st = d.settings;
    ctx.fillStyle = 'rgba(8,5,18,0.60)'; ctx.fillRect(-offL / s, -offT / s, lw + 4, lh + 4);
    const cx = lw / 2, cy = lh / 2;
    const panelW = Math.min(620, lw - 22), panelH = Math.min(390, lh - 16), px = cx - panelW / 2, py = cy - panelH / 2 - 6;
    rr(ctx, px, py, panelW, panelH, 28); ctx.fillStyle = 'rgba(19,12,34,0.93)'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,214,150,0.45)'; ctx.stroke();
    compassStar(ctx, cx, py + 34, 16, C.goldHi);
    const btnY = py + 104, br = 36, spread = Math.min(170, panelW * 0.28);
    for (const [id, x] of [['resume', cx - spread], ['restart', cx], ['menu', cx + spread]]) {
      const hov = hoverId(id, x, btnY, br + 6);
      if (id === 'resume') { ctx.save(); if (hov) { ctx.shadowColor = C.goldHi; ctx.shadowBlur = 18; } playIcon(ctx, x, btnY, br); ctx.restore(); }
      else if (id === 'restart') replayIcon(ctx, x, btnY, br, t);
      else homeIcon(ctx, x, btnY, br);
      addZone(id, x, btnY, br + 6);
    }
    const items = [['quality', 'quality'], ['volume', 'volume'], ['autoAim', 'target'], ['invertY', 'invert'], ['shake', 'shake'], ['lowMotion', 'motion']];
    const cols = 3, innerW = panelW - 44, cw = innerW / cols, chh = Math.min(62, (panelH - 216) / 2 - 4), sx0 = px + 22, sy0 = py + 178;
    for (let i = 0; i < items.length; i++) {
      const [id, kind] = items[i], col = i % cols, row = Math.floor(i / cols), bx = sx0 + col * cw, by = sy0 + row * (chh + 12);
      const bw = cw - 12, hov = hl.x >= bx - 4 && hl.x <= bx + bw && hl.y >= by && hl.y <= by + chh;
      rr(ctx, bx - 4, by, bw, chh, 16); ctx.fillStyle = hov ? 'rgba(64,42,84,0.85)' : 'rgba(32,20,52,0.8)'; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = hov ? C.goldHi : 'rgba(255,214,150,0.28)'; ctx.stroke();
      const ix = bx + 22, iy = by + chh / 2 - 2;
      drawSettingIcon(kind, ix, iy, st, d, t);
      if (kind === 'quality') { for (let k = 0; k < 3; k++) { rr(ctx, bx + 48 + k * Math.min(15, bw * 0.09), by + chh / 2 + 12 - k * 6, 8.5, 12 + k * 6, 2.5); ctx.fillStyle = k <= st.quality ? C.goldHi : 'rgba(255,224,170,0.22)'; ctx.fill(); } }
      else if (kind === 'volume') { for (let k = 0; k < 4; k++) { ctx.beginPath(); ctx.arc(bx + 50 + k * Math.min(15, bw * 0.085), iy, 4.2, 0, 6.29); ctx.fillStyle = k < st.volume ? C.goldHi : 'rgba(255,224,170,0.22)'; ctx.fill(); } }
      else {
        const val = kind === 'autoAim' ? st.autoAim : kind === 'invertY' ? !st.invertY : kind === 'shake' ? st.shake : !st.lowMotion;
        ctx.beginPath(); ctx.arc(bx + bw - 26, iy, 8, 0, 6.29); ctx.fillStyle = val ? C.teal : 'rgba(255,224,170,0.18)'; ctx.fill(); ctx.lineWidth = 1.6; ctx.strokeStyle = val ? C.tealHi : 'rgba(255,224,170,0.3)'; ctx.stroke();
      }
      addRect('set_' + id, bx - 4, by, bw, chh, { action: id });
    }
    drawMedalStrip(cs, d, cx, py + panelH - 32, 15, Math.min(31, (panelW - 60) / 9));
  }
  function drawSettingIcon(kind, x, y, st, d, t) {
    ctx.save();
    switch (kind) {
      case 'quality': ctx.strokeStyle = C.goldHi; ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(x, y, 11, 0, 6.29); ctx.stroke(); ctx.beginPath(); ctx.arc(x, y, 4, 0, 6.29); ctx.fillStyle = C.goldHi; ctx.fill(); for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * 14, y + Math.sin(a) * 14); ctx.lineTo(x + Math.cos(a) * 18, y + Math.sin(a) * 18); ctx.stroke(); } break;
      case 'volume': ctx.fillStyle = C.goldHi; poly(ctx, [[x - 15, y - 5], [x - 8, y - 5], [x, y - 12], [x, y + 12], [x - 8, y + 5], [x - 15, y + 5]]); ctx.fill(); ctx.strokeStyle = C.goldHi; ctx.lineWidth = 2.2; ctx.lineCap = 'round'; if (st.volume > 0) { ctx.beginPath(); ctx.arc(x + 2, y, 8, -0.8, 0.8); ctx.stroke(); } if (st.volume > 2) { ctx.beginPath(); ctx.arc(x + 2, y, 14, -0.8, 0.8); ctx.stroke(); } if (st.volume === 0) { ctx.strokeStyle = C.redHi; ctx.beginPath(); ctx.moveTo(x + 6, y - 7); ctx.lineTo(x + 18, y + 7); ctx.moveTo(x + 18, y - 7); ctx.lineTo(x + 6, y + 7); ctx.stroke(); } break;
      case 'target': aimIcon(ctx, x, y, 1.15, st.autoAim); break;
      case 'invert': ctx.strokeStyle = C.goldHi; ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x - 7, y - 12); ctx.lineTo(x - 7, y + 12); ctx.moveTo(x - 12, y - 6); ctx.lineTo(x - 7, y - 12); ctx.lineTo(x - 2, y - 6); ctx.moveTo(x + 7, y + 12); ctx.lineTo(x + 7, y - 12); ctx.moveTo(x + 2, y + 6); ctx.lineTo(x + 7, y + 12); ctx.lineTo(x + 12, y + 6); ctx.stroke(); break;
      case 'shake': ctx.strokeStyle = C.goldHi; ctx.lineWidth = 2.4; ctx.lineCap = 'round'; rr(ctx, x - 7, y - 7, 14, 14, 3); ctx.stroke(); for (const sd of [-1, 1]) { ctx.beginPath(); ctx.arc(x, y, 16, sd > 0 ? -0.6 : Math.PI - 0.6, sd > 0 ? 0.6 : Math.PI + 0.6); ctx.stroke(); } break;
      case 'motion': ctx.strokeStyle = C.goldHi; ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x - 14, y); ctx.quadraticCurveTo(x - 7, y - 8, x, y); ctx.quadraticCurveTo(x + 7, y + 8, x + 14, y); ctx.stroke(); ctx.strokeStyle = C.redHi; ctx.beginPath(); ctx.moveTo(x - 10, y + 11); ctx.lineTo(x + 10, y - 11); ctx.stroke(); break;
      default: break;
    }
    ctx.restore();
  }
  function drawMedalStrip(cs, d, cx, y, r, gap) {
    const ids = ['treasure', 'swift', 'flawless', 'hunter', 'wave', 'timed', 'anchor', 'boss', 'daily'];
    const t = d.uiTime || 0;
    for (let i = 0; i < ids.length; i++) { const x = cx + (i - (ids.length - 1) / 2) * (gap || 30); medalIcon(ctx, ids[i], x, y, r || 12, !!(d.medals && d.medals[ids[i]]), t); }
  }

  // ---------------- menu ----------------
  function drawMenu(d, cs, t) {
    const { addZone, hl, hoverId } = cs;
    ctx.fillStyle = 'rgba(8,5,18,0.30)'; ctx.fillRect(0, 0, lw, lh);
    const g = ctx.createLinearGradient(0, 0, 0, lh); g.addColorStop(0, 'rgba(8,5,18,0.55)'); g.addColorStop(0.45, 'rgba(8,5,18,0.08)'); g.addColorStop(0.72, 'rgba(8,5,18,0.26)'); g.addColorStop(1, 'rgba(8,5,18,0.72)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, lw, lh);
    const cx = lw / 2, cy = lh * 0.66;
    // decorative crest above the mode row
    ctx.save(); ctx.globalAlpha = 0.9;
    const ay = lh * 0.34;
    ctx.beginPath(); ctx.arc(cx, ay, 42, 0, 6.29); ctx.fillStyle = 'rgba(14,9,26,0.5)'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,214,150,0.55)'; ctx.stroke();
    compassStar(ctx, cx, ay, 30, C.goldHi);
    ctx.restore();
    const modes = d.MODE_INFO || [];
    const n = modes.length, gap = lw < 760 ? 108 : 136, r = lw < 760 ? 42 : 52;
    for (let i = 0; i < n; i++) {
      const m = modes[i], x = cx + (i - (n - 1) / 2) * gap;
      const hov = hoverId('mode' + i, x, cy, r + 12);
      const last = (i === d.modeIndex);
      const lift = hov ? -8 : 0;
      ctx.save(); ctx.translate(x, cy + lift);
      ctx.beginPath(); ctx.arc(0, 0, r, 0, 6.29);
      const g2 = ctx.createLinearGradient(0, -r, 0, r); if (hov) { g2.addColorStop(0, '#5a3a78'); g2.addColorStop(1, '#241532'); } else { g2.addColorStop(0, 'rgba(42,26,68,0.94)'); g2.addColorStop(1, 'rgba(16,10,30,0.92)'); }
      ctx.fillStyle = g2; ctx.shadowColor = hov ? 'rgba(255,200,110,0.9)' : 'rgba(0,0,0,0.45)'; ctx.shadowBlur = hov ? 28 : 14; ctx.fill(); ctx.shadowBlur = 0;
      ctx.lineWidth = hov ? 3.6 : 2.4; ctx.strokeStyle = hov ? C.goldHi : last ? 'rgba(255,224,170,0.88)' : 'rgba(255,214,150,0.48)'; ctx.stroke();
      if (last) { ctx.beginPath(); ctx.arc(0, 0, r + 7, 0, 6.29); ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(255,224,170,0.45)'; ctx.setLineDash([5, 5]); ctx.stroke(); ctx.setLineDash([]); }
      if (hov) { ctx.beginPath(); ctx.arc(0, 0, r * 0.8, 0, 6.29); ctx.lineWidth = 1.4; ctx.strokeStyle = 'rgba(255,224,170,0.3)'; ctx.stroke(); }
      modeIcon(ctx, m.icon, 0, m.id === 'wave' ? -2 : 0, 1.45, C.goldHi);
      // small floor shadow / selection dot
      if (last) { ctx.beginPath(); ctx.arc(0, r + 20, 3.5, 0, 6.29); ctx.fillStyle = C.goldHi; ctx.fill(); }
      ctx.restore();
      addZone('mode' + i, x, cy, r + 10, { index: i });
    }
    // earned medals strip
    ctx.save(); ctx.globalAlpha = 0.95;
    drawMedalStrip(cs, d, cx, lh - 52, lh < 600 ? 13 : 17, lh < 600 ? 30 : 38);
    ctx.restore();
    // small mouse hint icons at bottom? subtle drag & key icons
    ctx.save(); ctx.globalAlpha = 0.55;
    const hy = lh - 18;
    wheelIcon(ctx, cx - 46, hy, 8, 0, C.gold, 0.9); ctx.fillStyle = C.cream; ctx.beginPath(); ctx.arc(cx, hy, 2.2, 0, 6.29); ctx.fill();
    sailIcon(ctx, cx + 44, hy - 2, 0.5, 0.9, C.goldHi);
    ctx.restore();
  }

  // ---------------- win / lose overlay ----------------
  function drawOverlay(d, cs, t) {
    const { addZone, hoverId } = cs;
    cs.hudResetZones?.();
    hud.hotzones = [];
    const a = smoothstep(0.25, 0.95, d.stateAge);
    const won = d.state === 'won', rs = d.runSummary || {};
    ctx.save();
    ctx.fillStyle = `rgba(8,5,18,${0.58 * a})`; ctx.fillRect(0, 0, lw, lh);
    const cx = lw / 2, cy = lh / 2 - 6;
    const glow = ctx.createRadialGradient(cx, cy - 40, 8, cx, cy - 40, 360);
    if (won) { glow.addColorStop(0, `rgba(255,196,90,${0.44 * a})`); glow.addColorStop(0.45, `rgba(255,140,60,${0.14 * a})`); glow.addColorStop(1, 'rgba(255,120,50,0)'); }
    else { glow.addColorStop(0, `rgba(255,80,72,${0.34 * a})`); glow.addColorStop(0.5, `rgba(140,30,60,${0.14 * a})`); glow.addColorStop(1, 'rgba(80,20,50,0)'); }
    ctx.fillStyle = glow; ctx.fillRect(0, 0, lw, lh);
    ctx.globalAlpha = a;
    // rotating rays
    ctx.save(); ctx.translate(cx, cy - 36); ctx.rotate(t * 0.12);
    const rays = 18, rg = ctx.createRadialGradient(0, 0, 20, 0, 0, 320);
    rg.addColorStop(0, won ? 'rgba(255,214,130,0.22)' : 'rgba(255,110,100,0.16)'); rg.addColorStop(1, 'rgba(255,180,90,0)'); ctx.fillStyle = rg;
    for (let i = 0; i < rays; i++) { const a0 = (i / rays) * 6.283, a1 = a0 + 0.08; ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 330, a0, a1); ctx.closePath(); ctx.fill(); }
    ctx.restore();
    const bob = Math.sin(t * 1.7) * 7 + (1 - a) * 22;
    ctx.save(); ctx.translate(cx, cy - 36 + bob);
    if (won) {
      if (d.mode === 'escort') { crownIcon(ctx, 0, -112, 1.4); anchorIcon(ctx, 0, 0, 4.2, C.goldHi); }
      else if (d.mode === 'timed') { crownIcon(ctx, 0, -112, 1.4); hourglassIcon(ctx, 0, 0, 4.2, C.goldHi); }
      else if (d.mode === 'endless') { crownIcon(ctx, 0, -112, 1.4); chestIcon(ctx, 0, 0, 4.6, true); }
      else { crownIcon(ctx, 0, -112, 1.45); ctx.save(); ctx.shadowColor = 'rgba(255,180,70,0.95)'; ctx.shadowBlur = 34; chestIcon(ctx, 0, 0, 4.6, true); ctx.restore(); }
    } else if (d.mode === 'escort' && rs.reason === 'ally') {
      anchorIcon(ctx, 0, 0, 4.2, C.redHi); ctx.strokeStyle = C.redHi; ctx.lineWidth = 10; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(-55, -65); ctx.lineTo(55, 65); ctx.moveTo(55, -65); ctx.lineTo(-55, 65); ctx.stroke();
    } else {
      ctx.save(); ctx.scale(1.9, 1.9);
      ctx.strokeStyle = C.redHi; ctx.lineWidth = 3.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.save(); ctx.rotate(-0.22);
      ctx.beginPath(); ctx.moveTo(-34, 6); ctx.quadraticCurveTo(-28, 24, 0, 24); ctx.lineTo(18, 24); ctx.lineTo(8, 9); ctx.closePath(); ctx.fillStyle = 'rgba(50,16,30,0.9)'; ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-2, 9); ctx.lineTo(4, -30); ctx.stroke(); ctx.beginPath(); ctx.moveTo(2, -24); ctx.lineTo(22, -12); ctx.lineTo(4, -8); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(3, 6); ctx.lineTo(26, -4); ctx.lineTo(24, 16); ctx.closePath(); ctx.fillStyle = 'rgba(130,32,46,0.85)'; ctx.fill(); ctx.stroke(); ctx.restore();
      ctx.strokeStyle = C.cream; ctx.lineWidth = 2.6;
      for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.moveTo(-40 + k * 6, 30 + k * 7); ctx.quadraticCurveTo(-24, 22 + k * 7, -8 + k * 4, 30 + k * 7); ctx.quadraticCurveTo(8 + k * 2, 38 + k * 7, 26, 30 + k * 7); ctx.stroke(); }
      ctx.restore();
    }
    ctx.restore();
    // mode-specific result pips / medal row
    const pipY = cy + 94;
    if (d.mode === 'adventure' || d.mode === 'daily') {
      const n = d.goal, gap = 32; for (let i = 0; i < n; i++) { const x = cx + (i - (n - 1) / 2) * gap; if (i < d.treasure) { ctx.save(); ctx.shadowColor = 'rgba(255,180,70,0.8)'; ctx.shadowBlur = 10; chestIcon(ctx, x, pipY, 0.9, true); ctx.restore(); } else chestIcon(ctx, x, pipY, 0.9, false); }
    } else if (d.mode === 'timed') {
      const n = Math.min(12, Math.max(12, d.treasure)), gap = 29; for (let i = 0; i < n; i++) chestIcon(ctx, cx + (i - (n - 1) / 2) * gap, pipY, 0.78, i < d.treasure);
    } else if (d.mode === 'endless') {
      const n = Math.min(10, Math.max(10, d.wave)); for (let i = 0; i < n; i++) { ctx.save(); ctx.globalAlpha = i < d.wave ? 1 : 0.3; skullWaveIcon(ctx, cx + (i - (n - 1) / 2) * 32, pipY, 0.9, C.goldHi); ctx.restore(); }
    } else if (d.mode === 'escort') {
      anchorIcon(ctx, cx, pipY - 4, 1.0, won ? C.goldHi : C.redHi); // simple emblem
      if (won) { for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(cx - 26 + i * 26, pipY, 5, 0, 6.29); ctx.fillStyle = C.tealHi; ctx.fill(); } }
    }
    // new medals unlocked this run
    if (d.newMedals && d.newMedals.length) {
      const my = cy + 146;
      d.newMedals.slice(0, 5).forEach((id, i, arr) => {
        const x = cx + (i - (arr.length - 1) / 2) * 50, yy = my + Math.sin(t * 3 + i) * 2;
        ctx.save(); ctx.shadowColor = 'rgba(255,200,110,0.9)'; ctx.shadowBlur = 16; medalIcon(ctx, id, x, yy, 21, true, t); ctx.restore();
      });
    } else {
      drawMedalStrip(cs, d, cx, cy + 146, 15, 34);
    }
    // buttons: replay / menu / share
    const by = cy + 208;
    replayIcon(ctx, cx, by, 30, t); addZone('replay', cx, by, 38);
    homeIcon(ctx, cx - 86, by, 25); addZone('menu', cx - 86, by, 32);
    shareIcon(ctx, cx + 86, by, 25); addZone('share', cx + 86, by, 32);
    ctx.restore();
  }

  // overlays need to clear zones after underlying gameplay HUD; handled by wrapper
  const origDraw = draw;

  function drawFinal(d) {
    const uiT = d.uiTime;
    const availW = Math.max(200, W - safe.left - safe.right), availH = Math.max(200, H - safe.top - safe.bottom);
    s = clamp(Math.min(availW / 1440, availH / 900), 0.58, 1.15); lw = availW / s; lh = availH / s;
    offL = safe.left; offT = safe.top;
    ctx.setTransform(DPR * s, 0, 0, DPR * s, DPR * offL, DPR * offT); ctx.clearRect(-offL / s, -offT / s, W / s + 4, H / s + 4); hud.hotzones = [];
    hoverCss = d.hover || { x: -1, y: -1 };
    const hl = { x: (hoverCss.x - offL) / s, y: (hoverCss.y - offT) / s };
    const hoverId = (id, lx, ly, r) => Math.hypot(hl.x - lx, hl.y - ly) <= (r || 0) + 2;
    const addZone = (id, x, y, r, extra = {}) => { hud.hotzones.push({ id, x: x * s + offL, y: y * s + offT, r: (r + 5) * s, ...extra }); };
    const addRect = (id, x, y, w, h, extra = {}) => { hud.hotzones.push({ id, rect: [x * s + offL, y * s + offT, w * s, h * s], ...extra }); };
    const cs = { hl, addZone, addRect, hoverId, s, lw, lh };
    if (d.state === 'menu') { drawMenu(d, cs, uiT); return; }
    drawVignettes(d, uiT);
    if (d.state === 'upgrade') { drawUpgrade(d, cs, uiT); return; }
    if (d.state === 'paused') { drawPause(d, cs, uiT); return; }
    drawWorld(d, cs, uiT); drawTop(d, cs, uiT); drawHealthWind(d, cs); drawRadar(d, cs, uiT);
    if (d.state === 'playing') {
      const px = lw - 40, py = 184, hovp = hoverId('pauseBtn', px, py, 22);
      ctx.save(); ctx.beginPath(); ctx.arc(px, py, 19, 0, 6.29); ctx.fillStyle = hovp ? 'rgba(48,32,66,0.86)' : 'rgba(13,8,24,0.58)'; ctx.fill(); ctx.lineWidth = 1.8; ctx.strokeStyle = hovp ? C.goldHi : 'rgba(255,214,150,0.52)'; ctx.stroke();
      ctx.fillStyle = C.cream; rr(ctx, px - 7, py - 8, 5.2, 16, 2); ctx.fill(); rr(ctx, px + 1.8, py - 8, 5.2, 16, 2); ctx.fill(); ctx.restore(); addZone('pauseBtn', px, py, 21);
    }
    if (d.state === 'playing') {
      if (d.touchMode) drawTouch(d, cs, uiT);
      else { drawHelm(d, cs); drawActionBar(d, cs, uiT); drawHints(d, cs, uiT); }
    } else if (d.state === 'won' || d.state === 'lost') { hud.hotzones = []; drawOverlay(d, cs, uiT); }
  }

  // ---------------- share card export ----------------
  function downloadShareCard(sceneCanvas, data) {
    try {
      const cw = 1200, ch = 630; const c = document.createElement('canvas'); c.width = cw; c.height = ch; const x = c.getContext('2d');
      x.fillStyle = '#0b0716'; x.fillRect(0, 0, cw, ch);
      if (sceneCanvas) { x.drawImage(sceneCanvas, 0, 0, cw, ch); }
      const g = x.createLinearGradient(0, 0, 0, ch); g.addColorStop(0, 'rgba(8,5,18,0.30)'); g.addColorStop(0.55, 'rgba(8,5,18,0.35)'); g.addColorStop(1, 'rgba(8,5,18,0.88)'); x.fillStyle = g; x.fillRect(0, 0, cw, ch);
      // border
      x.strokeStyle = '#f3b955'; x.lineWidth = 4; x.strokeRect(18, 18, cw - 36, ch - 36);
      // emblem and pips
      const cx = cw / 2;
      x.save(); x.translate(cx, 255); x.scale(1.9, 1.9);
      // draw chest using vector path (independent of screen canvas)
      x.fillStyle = '#f2b648'; x.strokeStyle = '#5a3210'; x.lineWidth = 2.4; x.beginPath(); x.moveTo(-22, -4); x.quadraticCurveTo(-22, -22, 0, -22); x.quadraticCurveTo(22, -22, 22, -4); x.closePath(); x.fill(); x.stroke(); x.beginPath(); x.roundRect(-24, -6, 48, 26, 5); x.fill(); x.stroke(); x.fillStyle = '#5a3210'; x.fillRect(-4, -8, 8, 14); x.restore();
      x.fillStyle = '#ffe8b0'; for (let i = 0; i < 10; i++) { const px = cx + (i - 4.5) * 46, py = 360; x.beginPath(); x.arc(px, py, 11, 0, 6.29); x.fillStyle = i < (data.treasure || 0) ? '#f2b648' : 'rgba(255,224,170,0.22)'; x.fill(); x.lineWidth = 2; x.strokeStyle = '#ffe8b0'; x.stroke(); }
      // small mode / medal icons via 2D icon functions in logical coordinates
      x.save(); x.translate(cx - 220, 470); const m = data.modeIcon || 'chest'; modeIcon(x, m, 0, 0, 2.0, '#ffe8b0'); x.restore();
      const newMedals = data.newMedals || [];
      newMedals.slice(0, 6).forEach((id, i) => { x.save(); x.translate(cx + 70 + i * 58, 470); x.scale(1.35, 1.35); medalIcon(x, id, 0, 0, 24, true, 0); x.restore(); });
      // small ship name line text is allowed on share card: only the game's signature name
      x.fillStyle = '#ffe8b0'; x.font = '700 34px Georgia, "Times New Roman", serif'; x.textAlign = 'center'; x.fillText('DeepSeek 1214', cx, 568);
      const a = document.createElement('a'); a.download = hud.shareFileName || 'pirate-sunset.png'; a.href = c.toDataURL('image/png'); document.body.appendChild(a); a.click(); a.remove();
      return a.href;
    } catch (e) { return null; }
  }

  hud.resize = resize; hud.draw = drawFinal; hud.downloadShareCard = downloadShareCard;
  return hud;
}
