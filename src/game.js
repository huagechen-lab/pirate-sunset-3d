import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { waveHeight } from './ocean.js';
import { ARENA_R } from './world.js';
import { makeGlowTexture, mulberry32, clamp, lerp, damp, smoothstep, canvasTexture } from './utils.js';
import { createEnemyFactory } from './enemy.js';

const GOAL = 10;
const COOLDOWN = 1.45;
const PLAYER_PORTS_Z = [-4.55, -1.62, 1.31, 4.24, 7.17];
const GRAV = 9.6;

function wrapAngle(a) { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }

function createBeamTexture() {
  const c = document.createElement('canvas'); c.width = 16; c.height = 128;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 128, 0, 0);
  g.addColorStop(0, 'rgba(255,255,255,0.85)'); g.addColorStop(0.3, 'rgba(255,255,255,0.4)'); g.addColorStop(0.75, 'rgba(255,255,255,0.1)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 16, 128);
  const t = canvasTexture(c, { repeat: false }); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
}

export function createGame({ scene, ship, world, fx, audio }) {
  const rng = mulberry32(90210);
  const enemyFactory = createEnemyFactory();

  // ---------------- player ----------------
  const player = {
    x: 0, y: 0, z: 0, heading: 0, speed: 6.2, throttle: 0.72, throttleT: 0.72, rudder: 0, rudderT: 0,
    health: 100, maxHealth: 100, cooldown: 0, cooldownMax: COOLDOWN,
    heave: 0, pitch: 0, roll: 0,
  };
  ship.group.rotation.order = 'YXZ';
  const keys = { left: false, right: false, up: false, down: false };
  const hintState = { steer: false, throttle: false, fire: false };
  let hintTimer = 0;

  // ---------------- state ----------------
  let state = 'playing';
  let stateAge = 0;
  let time = 0;
  let treasure = 0;
  let damageFlash = 0, pickupFlash = 0, hitFlash = 0, fireFlash = 0;
  let shake = 0, damageDir = null;
  let targetIdx = -1;
  let boundaryCD = 0, collideCD = 0, shipCollideCD = 0;
  let sinkT = 0;
  let spawnTimer = 0, fireworkTimer = 0, fireworkSide = 0;
  let hintAlphaCur = 1;

  // ---------------- chests ----------------
  const CHEST_POOL = 12;
  const chests = [];
  const chestMats = {
    wood: new THREE.MeshStandardMaterial({ color: 0x7c4a26, roughness: 0.52, metalness: 0.05, emissive: 0x3a1a05, emissiveIntensity: 0.5 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xf2b648, roughness: 0.28, metalness: 0.9, emissive: 0x6a3a08, emissiveIntensity: 0.7, envMapIntensity: 1.3 }),
    glow: new THREE.SpriteMaterial({ map: makeGlowTexture(), color: new THREE.Color().setRGB(1.45, 0.98, 0.42), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.55 }),
    beam: new THREE.MeshBasicMaterial({ map: createBeamTexture(), color: new THREE.Color().setRGB(1.1, 0.74, 0.32), transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
  };
  {
    const baseG = new RoundedBoxGeometry(1.95, 0.95, 1.25, 3, 0.12);
    const lidG = new THREE.CylinderGeometry(0.63, 0.63, 1.95, 16).rotateZ(Math.PI / 2);
    const bandG = new THREE.BoxGeometry(0.15, 1.02, 1.32);
    const archG = new THREE.TorusGeometry(0.66, 0.07, 6, 14, Math.PI).rotateY(Math.PI / 2);
    const lockG = new RoundedBoxGeometry(0.26, 0.32, 0.14, 2, 0.04);
    const beamG = new THREE.CylinderGeometry(0.10, 0.62, 8.5, 16, 1, true);
    for (let i = 0; i < CHEST_POOL; i++) {
      const g = new THREE.Group(); g.visible = false;
      const base = new THREE.Mesh(baseG, chestMats.wood); base.position.y = 0; base.castShadow = true; g.add(base);
      const lid = new THREE.Mesh(lidG, chestMats.wood); lid.position.y = 0.4; lid.castShadow = true; g.add(lid);
      for (const sx of [-0.62, 0.62]) {
        const band = new THREE.Mesh(bandG, chestMats.gold); band.position.set(sx, 0.05, 0); g.add(band);
        const arch = new THREE.Mesh(archG, chestMats.gold); arch.position.set(sx, 0.4, 0); g.add(arch);
      }
      const lock = new THREE.Mesh(lockG, chestMats.gold); lock.position.set(0, 0.42, 0.66); g.add(lock);
      const trim = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.12, 1.32), chestMats.gold); trim.position.y = -0.42; g.add(trim);
      const glow = new THREE.Sprite(chestMats.glow); glow.position.y = 0.9; glow.scale.setScalar(6.2); glow.renderOrder = 5; g.add(glow);
      const beam = new THREE.Mesh(beamG, chestMats.beam); beam.position.y = 5.0; beam.renderOrder = 4; g.add(beam);
      scene.add(g);
      chests.push({ group: g, active: false, x: 0, y: 0, z: 0, seed: i * 1.7, glow, beam, drop: false });
    }
  }
  function clearChests() { for (const c of chests) { c.active = false; c.group.visible = false; } }
  function findChestSlot() { return chests.find(c => !c.active) || null; }
  function spawnChestAt(x, z, drop = false) {
    const c = findChestSlot(); if (!c) return null;
    c.active = true; c.x = x; c.z = z; c.drop = drop; c.seed = rng() * 20;
    c.group.visible = true; c.group.position.set(x, 0, z);
    return c;
  }
  function randomChestSpot(minR = 60, maxR = 250) {
    for (let k = 0; k < 50; k++) {
      const a = rng() * Math.PI * 2, rr = minR + Math.sqrt(rng()) * (maxR - minR);
      const x = Math.sin(a) * rr, z = Math.cos(a) * rr;
      if (Math.hypot(x - player.x, z - player.z) < 34) continue;
      let ok = true;
      for (const col of world.colliders) if (Math.hypot(x - col.x, z - col.z) < col.r + 16) { ok = false; break; }
      if (ok) for (const ch of chests) if (ch.active && Math.hypot(x - ch.x, z - ch.z) < 28) { ok = false; break; }
      if (ok) for (const e of enemies) if (e.alive && Math.hypot(x - e.x, z - e.z) < 30) { ok = false; break; }
      if (ok) return { x, z };
    }
    const a = rng() * Math.PI * 2, rr = 80 + rng() * 150;
    return { x: Math.sin(a) * rr, z: Math.cos(a) * rr };
  }
  function spawnRandomChest(minR, maxR) { const p = randomChestSpot(minR, maxR); if (p) return spawnChestAt(p.x, p.z); return null; }

  // ---------------- enemies ----------------
  const enemies = [];
  const ENEMY_STARTS = [
    { x: -46, z: 122, hp: 110, strafe: 1 }, { x: 132, z: 48, hp: 110, strafe: -1 }, { x: -22, z: -142, hp: 132, strafe: 1 },
  ];
  for (let i = 0; i < 3; i++) {
    const inst = enemyFactory.createInstance();
    scene.add(inst.group);
    const s = ENEMY_STARTS[i];
    enemies.push({
      inst, group: inst.group, index: i, x: s.x, z: s.z, y: 0, heading: Math.atan2(-s.x, -s.z), speed: 4.2, turnRate: 0.50 + i * 0.035,
      health: s.hp, maxHealth: s.hp, alive: true, sinking: false, sinkT: 0, cooldown: 2.2 + i * 1.3, strafeSign: s.strafe, seed: i * 2.3 + 0.7,
      velX: 0, velZ: 0, hitFlash: 0, fireFlash: 0, heave: 0, pitch: 0, roll: 0, enraged: false, fireCount: 0,
    });
  }
  const enemyHiddenList = [];

  // ---------------- helpers ----------------
  const localToWorld = (lx, lz, heading, x, z) => [x + lx * Math.cos(heading) + lz * Math.sin(heading), z - lx * Math.sin(heading) + lz * Math.cos(heading)];

  function damagePlayer(amount, source) {
    if (state !== 'playing') return;
    player.health = clamp(player.health - amount, 0, player.maxHealth);
    damageFlash = Math.max(damageFlash, 0.95);
    if (source) damageDir = { x: source.x, z: source.z };
    audio.play('damage');
    if (player.health <= 0) triggerLose();
  }

  function triggerWin() {
    if (state !== 'playing') return;
    state = 'won'; stateAge = 0; fireworkTimer = 0; audio.play('win');
    for (const e of enemies) if (e.alive && !e.sinking) e.cooldown = 99;
  }
  function triggerLose() {
    if (state !== 'playing') return;
    state = 'lost'; stateAge = 0; sinkT = 0; audio.play('lose');
    fx.burstExplosion({ x: player.x, y: player.y + 2, z: player.z });
    fx.burstExplosion({ x: player.x + 3, y: player.y + 5, z: player.z - 3 });
    shake = Math.max(shake, 1.2);
  }

  function safeDropSpot(e, k) {
    for (let attempt = 0; attempt < 8; attempt++) {
      let x, z;
      if (attempt < 4) { const a = rng() * Math.PI * 2, d = 7 + k * 4; x = e.x + Math.cos(a) * d; z = e.z + Math.sin(a) * d; }
      else { const dx = player.x - e.x, dz = player.z - e.z, l = Math.hypot(dx, dz) || 1; x = e.x + dx / l * (9 + k * 4) + (rng() - 0.5) * 6; z = e.z + dz / l * (9 + k * 4) + (rng() - 0.5) * 6; }
      if (Math.hypot(x, z) > ARENA_R - 12) continue;
      let ok = true;
      for (const c of world.colliders) if (Math.hypot(x - c.x, z - c.z) < c.r + 10) { ok = false; break; }
      if (ok) return { x, z };
    }
    return { x: e.x, z: e.z };
  }

  function sinkEnemy(e) {
    if (e.sinking || !e.alive) return;
    e.sinking = true; e.sinkT = 0; e.cooldown = 99; e.speed = 0;
    fx.burstExplosion({ x: e.x, y: e.y + 4, z: e.z });
    fx.burstExplosion({ x: e.x + Math.sin(e.heading) * 5, y: e.y + 6, z: e.z + Math.cos(e.heading) * 5 });
    audio.play('explosion'); shake = Math.max(shake, 1.0); hitFlash = 1;
    for (let k = 0; k < 2; k++) {
      const spot = safeDropSpot(e, k);
      spawnChestAt(spot.x, spot.z, true);
    }
  }

  function firePlayer() {
    if (state !== 'playing' || player.cooldown > 0) return false;
    // choose nearest living target
    let best = -1, bestD = 108;
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i]; if (!e.alive || e.sinking) continue;
      const d = Math.hypot(e.x - player.x, e.z - player.z);
      if (d < bestD) { bestD = d; best = i; }
    }
    targetIdx = best;
    const target = best >= 0 ? enemies[best] : null;
    let sides = [1, -1];
    if (target) {
      const rx = target.x - player.x, rz = target.z - player.z;
      const stbd = rx * Math.cos(player.heading) - rz * Math.sin(player.heading);
      sides = [stbd >= 0 ? 1 : -1];
    }
    for (const side of sides) {
      for (const lz of PLAYER_PORTS_Z) {
        const [wx, wz] = localToWorld(side * 5.25, lz, player.heading, player.x, player.z);
        const wy = 3.45 + waveHeight(player.x, player.z, time) * 0.6;
        let vx, vy, vz, dx, dz;
        if (target) {
          const ddx = target.x - wx, ddz = target.z - wz, dist = Math.hypot(ddx, ddz);
          const flight = Math.max(0.28, dist / 33);
          const tx = target.x + target.velX * flight * 0.72 + (rng() - 0.5) * 2.4;
          const tz = target.z + target.velZ * flight * 0.72 + (rng() - 0.5) * 2.4;
          const ty = 3.1 + (rng() - 0.5) * 1.4;
          vx = (tx - wx) / flight; vz = (tz - wz) / flight; vy = (ty - wy) / flight + 0.5 * GRAV * flight;
          const l = Math.hypot(vx, vz) || 1; dx = vx / l; dz = vz / l;
        } else {
          const svx = Math.cos(player.heading) * side, svz = -Math.sin(player.heading) * side;
          const fvx = Math.sin(player.heading), fvz = Math.cos(player.heading);
          const sp = 30 + rng() * 4;
          vx = (svx + fvx * 0.12 + (rng() - 0.5) * 0.09) * sp;
          vz = (svz + fvz * 0.12 + (rng() - 0.5) * 0.09) * sp;
          vy = 2.4 + rng() * 1.5;
          dx = svx; dz = svz;
        }
        fx.spawnBall({ owner: 0, x: wx + dx * 0.8, y: wy, z: wz + dz * 0.8, vx, vy, vz, damage: 14 + rng() * 3.5, radius: 0.25, life: 4.2 });
        fx.burstMuzzle({ x: wx + dx * 0.8, y: wy, z: wz + dz * 0.8 }, { x: dx, y: 0.08, z: dz }, false);
      }
    }
    player.cooldown = COOLDOWN; fireFlash = 1; shake = Math.max(shake, 0.42); hintState.fire = true;
    audio.play('cannon');
    return true;
  }

  function enemyFire(e) {
    const pdx = player.x - e.x, pdz = player.z - e.z, pdist = Math.hypot(pdx, pdz);
    const stbd = pdx * Math.cos(e.heading) - pdz * Math.sin(e.heading);
    const side = stbd >= 0 ? 1 : -1;
    const ports = enemyFactory.ports[side] || enemyFactory.ports[1];
    e.cooldown = (e.enraged ? 2.5 : 3.0) + rng() * 1.3; e.fireFlash = 1; e.fireCount++;
    const dirOut = [Math.cos(e.heading) * side, -Math.sin(e.heading) * side];
    for (let k = 0; k < ports.length; k++) {
      if (k === 1) continue;
      const lp = ports[k];
      const [wx, wz] = localToWorld(lp.x, lp.z, e.heading, e.x, e.z);
      const wy = lp.y + e.y + 0.2;
      const ddx = player.x - wx, ddz = player.z - wz, dist = Math.hypot(ddx, ddz);
      const flight = Math.max(0.3, dist / 26);
      const lead = clamp(flight * 0.65, 0.2, 1.2);
      const tx = player.x + Math.sin(player.heading) * player.speed * lead + (rng() - 0.5) * 5.0;
      const tz = player.z + Math.cos(player.heading) * player.speed * lead + (rng() - 0.5) * 5.0;
      const ty = 3.2 + (rng() - 0.5) * 2.6;
      const vx = (tx - wx) / flight, vz = (tz - wz) / flight, vy = (ty - wy) / flight + 0.5 * GRAV * flight;
      fx.spawnBall({ owner: 1, x: wx, y: wy, z: wz, vx: clamp(vx, -26, 26), vy: clamp(vy, -2, 16), vz: clamp(vz, -26, 26), damage: 9 + rng() * 3.5, radius: 0.21, life: 4.2 });
      fx.burstMuzzle({ x: wx + dirOut[0] * 0.6, y: wy, z: wz + dirOut[1] * 0.6 }, { x: dirOut[0], y: 0.08, z: dirOut[1] }, true);
    }
    if (pdist < 120) audio.play('enemyCannon');
  }

  // ---------------- per-frame update ----------------
  function update(dt, t, pointScale) {
    time = t;
    fx.update(dt, t, pointScale);
    stateAge += dt;
    // decay flashes
    {
      const hintTarget = (state === 'playing' && stateAge < 22 && !(hintState.steer && hintState.throttle && hintState.fire)) ? 1 : 0;
      hintAlphaCur = damp(hintAlphaCur, hintTarget, hintTarget ? 8 : 2.4, dt);
    }
    damageFlash *= Math.exp(-3.4 * dt); pickupFlash *= Math.exp(-3.6 * dt); hitFlash *= Math.exp(-6.5 * dt); fireFlash *= Math.exp(-6.0 * dt);
    shake *= Math.exp(-5.2 * dt); if (shake < 0.001) shake = 0;
    player.cooldown = Math.max(0, player.cooldown - dt);
    boundaryCD -= dt; collideCD -= dt; shipCollideCD -= dt;

    // ---------- player navigation ----------
    let moving = state === 'playing';
    if (moving) {
      const steerInput = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
      player.rudderT = steerInput;
      if (steerInput !== 0) hintState.steer = true;
      if (keys.up) { player.throttleT = clamp(player.throttleT + 0.72 * dt, 0.08, 1); hintState.throttle = true; }
      if (keys.down) { player.throttleT = clamp(player.throttleT - 0.85 * dt, 0.08, 1); hintState.throttle = true; }
    } else {
      player.rudderT = 0; player.throttleT = state === 'lost' ? 0.05 : 0.35;
    }
    player.throttle = damp(player.throttle, player.throttleT, 2.8, dt);
    player.rudder = damp(player.rudder, player.rudderT, 4.2, dt);
    const speedTarget = state === 'lost' ? 0.8 : lerp(2.2, 10.2, player.throttle);
    player.speed = damp(player.speed, speedTarget, state === 'lost' ? 0.8 : 1.4, dt);
    if (state === 'playing') {
      player.heading += player.rudder * 0.62 * (0.38 + 0.62 * player.throttle) * clamp(player.speed / 5.2, 0.45, 1.25) * dt;
    }
    let fx_ = Math.sin(player.heading), fz_ = Math.cos(player.heading);
    if (state !== 'lost') {
      player.x += fx_ * player.speed * dt; player.z += fz_ * player.speed * dt;
    }
    if (state === 'playing') {
      // arena boundary + island collisions
      const rr = Math.hypot(player.x, player.z);
      if (rr > ARENA_R - 3.5) {
        const nx = player.x / rr, nz = player.z / rr;
        player.x = nx * (ARENA_R - 3.5); player.z = nz * (ARENA_R - 3.5);
        const phi = Math.atan2(nx, nz), d = wrapAngle(player.heading - phi);
        const outward = Math.cos(d);
        if (outward > 0.04) {
          const target = phi + (d >= 0 ? Math.PI / 2 : -Math.PI / 2);
          player.heading += wrapAngle(target - player.heading) * Math.min(1, dt * 3.0);
          player.speed *= Math.pow(0.72, dt);
          if (outward > 0.30 && boundaryCD <= 0) { boundaryCD = 1.1; damagePlayer(4, null); damageFlash = Math.max(damageFlash, 0.5); shake = Math.max(shake, 0.3); }
        }
      }
      for (const c of world.colliders) {
        const dx = player.x - c.x, dz = player.z - c.z, d = Math.hypot(dx, dz), minD = c.r + 5.4;
        if (d < minD && d > 0.001) {
          const nx = dx / d, nz = dz / d;
          player.x = c.x + nx * minD; player.z = c.z + nz * minD;
          const inward = fx_ * nx + fz_ * nz;
          if (collideCD <= 0 && inward < -0.12) {
            collideCD = 1.0; damagePlayer(9, { x: c.x, z: c.z }); shake = Math.max(shake, 0.85);
            player.speed *= 0.42;
            // glance off the rocks
            const phi = Math.atan2(nx, nz), dh = wrapAngle(player.heading - phi);
            player.heading = phi + (dh >= 0 ? Math.PI / 2 : -Math.PI / 2);
          }
          player.speed *= Math.pow(0.45, dt);
        }
      }
    }

    // ship buoyancy, heel & transform
    fx_ = Math.sin(player.heading); fz_ = Math.cos(player.heading);
    {
      const L = 9.8, Hw = 3.2;
      const hC = waveHeight(player.x, player.z, t);
      const hB = waveHeight(player.x + fx_ * L, player.z + fz_ * L, t), hS = waveHeight(player.x - fx_ * L, player.z - fz_ * L, t);
      const rxv = Math.cos(player.heading), rzv = -Math.sin(player.heading);
      const hR = waveHeight(player.x + rxv * Hw, player.z + rzv * Hw, t), hL = waveHeight(player.x - rxv * Hw, player.z - rzv * Hw, t);
      if (state === 'lost') {
        sinkT += dt;
        const sp = Math.min(1, sinkT / 4.5);
        player.y = hC * 0.6 - sp * sp * 7.5;
        player.roll = damp(player.roll, 0.52 + sp * 0.25, 1.4, dt);
        player.pitch = damp(player.pitch, -0.18 + Math.sin(t * 1.2) * 0.05, 1.4, dt);
        player.heave = player.y;
      } else {
        player.heave = damp(player.heave, hC * 0.95, 3.4, dt);
        player.pitch = damp(player.pitch, -(hB - hS) / (2 * L) * 1.02 + 0.006 * Math.sin(t * 0.7) + (player.throttle - 0.5) * 0.012, 2.7, dt);
        player.roll = damp(player.roll, (hR - hL) / (2 * Hw) * 0.95 - 0.035 + 0.02 * Math.sin(t * 0.53 + 0.4) + player.rudder * 0.16 * clamp(player.speed / 8, 0, 1.2), 2.6, dt);
        player.y = player.heave;
      }
      player.x = clamp(player.x, -ARENA_R - 2, ARENA_R + 2); player.z = clamp(player.z, -ARENA_R - 2, ARENA_R + 2);
      ship.group.position.set(player.x, player.y, player.z);
      ship.group.rotation.set(player.pitch, player.heading, player.roll);
      ship.update(t, dt);
    }

    // ---------- chests ----------
    if (state === 'playing') {
      for (const ch of chests) {
        if (!ch.active) continue;
        const dx = ch.x - player.x, dz = ch.z - player.z;
        if (dx * dx + dz * dz < 8.2 * 8.2) {
          ch.active = false; ch.group.visible = false;
          treasure = Math.min(GOAL, treasure + 1);
          player.health = Math.min(player.maxHealth, player.health + 8);
          pickupFlash = 1; hitFlash = 0;
          fx.burstPickup({ x: ch.x, y: waveHeight(ch.x, ch.z, t) + 1.2, z: ch.z });
          audio.play('pickup');
          if (treasure >= GOAL) triggerWin();
        }
      }
      spawnTimer -= dt;
      let active = 0; for (const ch of chests) if (ch.active) active++;
      const want = 4;
      if (active < want && spawnTimer <= 0) { spawnRandomChest(70, 250); spawnTimer = 0.25; }
    }
    for (const ch of chests) {
      if (!ch.active) continue;
      const wy = waveHeight(ch.x, ch.z, t);
      ch.y = wy + 1.05;
      ch.group.position.set(ch.x, wy + 0.35 + Math.sin(t * 1.6 + ch.seed) * 0.28, ch.z);
      ch.group.rotation.set(Math.sin(t * 1.1 + ch.seed) * 0.06, t * 0.5 + ch.seed, Math.sin(t * 0.9 + ch.seed * 2.0) * 0.07);
      ch.glow.scale.setScalar(5.8 + Math.sin(t * 3.0 + ch.seed) * 0.8);
      ch.beam.scale.set(1 + 0.08 * Math.sin(t * 2.0 + ch.seed), 1, 1 + 0.08 * Math.sin(t * 2.0 + ch.seed));
    }

    // ---------- enemies ----------
    targetIdx = -1;
    let bestD = 112;
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i]; if (!e.alive || e.sinking) continue;
      const dd = Math.hypot(e.x - player.x, e.z - player.z);
      if (dd < bestD) { bestD = dd; targetIdx = i; }
    }
    for (const e of enemies) {
      if (!e.alive) continue;
      if (e.sinking) {
        e.sinkT += dt;
        const sp = Math.min(1, e.sinkT / 3.2);
        e.y -= dt * (0.6 + sp * 2.2);
        e.roll = damp(e.roll, 0.58, 1.1, dt); e.pitch = damp(e.pitch, 0.24 * Math.sin(e.sinkT * 1.1 + e.index), 1.2, dt);
        e.hitFlash *= Math.exp(-5 * dt); e.fireFlash *= Math.exp(-6 * dt);
        e.group.position.set(e.x, e.y, e.z);
        e.group.rotation.set(e.pitch, e.heading, e.roll);
        enemyFactory.updateVisual(e.inst, t);
        if (e.sinkT > 3.8) { e.alive = false; e.sinking = false; e.group.visible = false; }
        continue;
      }
      // steering AI
      let dx = player.x - e.x, dz = player.z - e.z;
      const dist = Math.hypot(dx, dz) || 0.001;
      let dirx, dirz;
      if (state !== 'playing') { dirx = dx / dist * (dist > 50 ? 1 : 0); dirz = dz / dist * (dist > 50 ? 1 : 0); }
      else if (dist > 56) { dirx = dx / dist; dirz = dz / dist; }
      else if (dist < 38) { dirx = -dx / dist; dirz = -dz / dist; }
      else {
        dirx = (-dz / dist) * e.strafeSign + (dx / dist) * 0.30;
        dirz = (dx / dist) * e.strafeSign + (dz / dist) * 0.30;
        const l = Math.hypot(dirx, dirz) || 1; dirx /= l; dirz /= l;
      }
      const er = Math.hypot(e.x, e.z);
      if (er > 246) { dirx += -e.x / er * 2.0; dirz += -e.z / er * 2.0; }
      for (const c of world.colliders) {
        const cdx = e.x - c.x, cdz = e.z - c.z, cd = Math.hypot(cdx, cdz) || 1, safe = c.r + 23;
        if (cd < safe) { const str = (safe - cd) / 23; dirx += (cdx / cd) * str * 2.8; dirz += (cdz / cd) * str * 2.8; }
      }
      for (const o of enemies) {
        if (o === e || !o.alive || o.sinking) continue;
        const odx = e.x - o.x, odz = e.z - o.z, od = Math.hypot(odx, odz) || 1;
        if (od < 26) { dirx += (odx / od) * (26 - od) / 26 * 1.6; dirz += (odz / od) * (26 - od) / 26 * 1.6; }
      }
      const targetAng = Math.atan2(dirx, dirz);
      if (Math.hypot(dirx, dirz) > 0.05) {
        const da = wrapAngle(targetAng - e.heading);
        e.heading += clamp(da, -1, 1) * e.turnRate * dt;
      }
      e.enraged = e.health < e.maxHealth * 0.45;
      const chase = state === 'playing' ? (dist > 52 ? 4.7 : 3.5) + (e.enraged ? 0.55 : 0) : (dist > 50 ? 2.2 : 0.4);
      e.speed = damp(e.speed, chase, 0.9, dt);
      if (state === 'won') e.speed = damp(e.speed, 0.5, 0.6, dt);
      e.velX = Math.sin(e.heading) * e.speed; e.velZ = Math.cos(e.heading) * e.speed;
      e.x += e.velX * dt; e.z += e.velZ * dt;
      // keep enemies out of rocks / inside arena
      const er2 = Math.hypot(e.x, e.z);
      if (er2 > ARENA_R - 12) { const nx = e.x / er2, nz = e.z / er2; e.x = nx * (ARENA_R - 12); e.z = nz * (ARENA_R - 12); e.heading += wrapAngle(Math.atan2(-nx, -nz) - e.heading) * Math.min(1, dt * 2); }
      for (const c of world.colliders) {
        const cdx = e.x - c.x, cdz = e.z - c.z, cd = Math.hypot(cdx, cdz), md = c.r + 8;
        if (cd < md && cd > 0.01) { e.x = c.x + cdx / cd * md; e.z = c.z + cdz / cd * md; }
      }
      // buoyancy & pose
      const ffx = Math.sin(e.heading), ffz = Math.cos(e.heading);
      const eh = waveHeight(e.x, e.z, t), ehB = waveHeight(e.x + ffx * 8, e.z + ffz * 8, t), ehS = waveHeight(e.x - ffx * 8, e.z - ffz * 8, t);
      const erx = Math.cos(e.heading), erz = -Math.sin(e.heading);
      const ehR = waveHeight(e.x + erx * 2.8, e.z + erz * 2.8, t), ehL = waveHeight(e.x - erx * 2.8, e.z - erz * 2.8, t);
      e.heave = damp(e.heave, eh * 0.95, 3.2, dt);
      e.pitch = damp(e.pitch, -(ehB - ehS) / 16 * 0.95 + 0.008 * Math.sin(t * 0.8 + e.seed), 2.5, dt);
      const turnHeel = clamp(wrapAngle(targetAng - e.heading), -1, 1) * 0.12;
      e.roll = damp(e.roll, (ehR - ehL) / 5.6 * 0.9 - 0.03 + turnHeel + 0.025 * Math.sin(t * 0.6 + e.seed), 2.4, dt);
      e.y = e.heave;
      e.group.position.set(e.x, e.y, e.z);
      e.group.rotation.set(e.pitch, e.heading, e.roll);
      e.hitFlash *= Math.exp(-5.5 * dt); e.fireFlash *= Math.exp(-6 * dt);
      enemyFactory.updateVisual(e.inst, t);

      // keep hulls from interpenetrating (soft separation + bump damage)
      if (state !== 'lost') {
        const SEP = 25.5, HIT = 22.5;
        if (dist < SEP) {
          const nx = dx / dist, nz = dz / dist;
          const push = SEP - dist;
          e.x -= nx * push * 0.62; e.z -= nz * push * 0.62;
          player.x += nx * push * 0.38; player.z += nz * push * 0.38;
          player.speed *= Math.pow(0.72, dt);
          if (state === 'playing' && dist < HIT && shipCollideCD <= 0) {
            shipCollideCD = 1.15;
            damagePlayer(9, { x: e.x, z: e.z }); e.health -= 6; e.hitFlash = 1; shake = Math.max(shake, 0.8);
            audio.play('hit'); fx.burstHit({ x: (e.x + player.x) * 0.5, y: 3.2, z: (e.z + player.z) * 0.5 }, true);
            if (e.health <= 0) sinkEnemy(e);
          }
        }
      }
      // enemy fire
      e.cooldown -= dt;
      if (state === 'playing' && e.cooldown <= 0 && dist < 80 && dist > 12) enemyFire(e);
    }

    // ---------- projectile collisions ----------
    for (const b of fx.balls) {
      if (!b.active) continue;
      if (b.owner === 0) {
        for (const e of enemies) {
          if (!e.alive || e.sinking) continue;
          const dx = b.x - e.x, dz = b.z - e.z;
          const lx = dx * Math.cos(e.heading) - dz * Math.sin(e.heading);
          const lz = dx * Math.sin(e.heading) + dz * Math.cos(e.heading);
          if ((lx / 5.4) * (lx / 5.4) + (lz / 11.6) * (lz / 11.6) < 1 && b.y < 13.2 && b.y > -1.5) {
            e.health -= b.damage; e.hitFlash = 1; hitFlash = 1;
            fx.killBall(b); fx.burstHit({ x: b.x, y: b.y, z: b.z }, true); audio.play('hit');
            shake = Math.max(shake, 0.32);
            if (e.health <= 0) sinkEnemy(e);
            break;
          }
        }
      } else {
        const dx = b.x - player.x, dz = b.z - player.z;
        const lx = dx * Math.cos(player.heading) - dz * Math.sin(player.heading);
        const lz = dx * Math.sin(player.heading) + dz * Math.cos(player.heading);
        if ((lx / 5.4) * (lx / 5.4) + (lz / 11.0) * (lz / 11.0) < 1 && b.y < 12.2 && b.y > -1.5) {
          fx.killBall(b);
          fx.burstPlayerHit({ x: b.x, y: Math.max(1, b.y - 1.5), z: b.z }, { x: -b.vx * 0.08, z: -b.vz * 0.08 });
          damagePlayer(b.damage, { x: b.x - b.vx * 0.25, z: b.z - b.vz * 0.25 });
          shake = Math.max(shake, 0.85);
        }
      }
    }

    if (state !== 'lost') { ship.group.position.set(player.x, player.y, player.z); ship.group.rotation.set(player.pitch, player.heading, player.roll); }

    // ---------- win / lose timeline ----------
    if (state === 'won') {
      fireworkTimer -= dt;
      if (fireworkTimer <= 0) {
        fireworkTimer = 0.5 + rng() * 0.25; fireworkSide = (fireworkSide + 1) % 3;
        const a = rng() * Math.PI * 2, r = 16 + rng() * 26;
        fx.burstFirework({ x: player.x + Math.cos(a) * r, y: 20 + rng() * 14, z: player.z + Math.sin(a) * r + 8 }, fireworkSide !== 1);
      }
    }
    if (state === 'lost' && sinkT > 0.2 && sinkT < 2.2 && Math.random() < dt * 3.2) {
      fx.burstSplash({ x: player.x + (rng() - 0.5) * 14, y: waveHeight(player.x, player.z, t) + 0.2, z: player.z + (rng() - 0.5) * 18 }, 1.3);
    }
    if (state !== 'playing' && stateAge > 0.5 && Math.random() < dt * 1.2) audio.play(state === 'won' ? 'pickup' : 'splash');
  }

  // ---------------- reset / restart ----------------
  function reset() {
    state = 'playing'; stateAge = 0; treasure = 0;
    damageFlash = pickupFlash = hitFlash = fireFlash = 0; shake = 0; damageDir = null; targetIdx = -1;
    boundaryCD = collideCD = shipCollideCD = 0; sinkT = 0; spawnTimer = 0; hintTimer = 0;
    hintState.steer = hintState.throttle = hintState.fire = false;
    player.x = 0; player.z = 0; player.y = 0; player.heading = 0; player.speed = 6.2; player.throttle = 0.72; player.throttleT = 0.72;
    player.rudder = 0; player.rudderT = 0; player.health = player.maxHealth; player.cooldown = 0; player.heave = 0; player.pitch = 0; player.roll = 0;
    fx.clear();
    clearChests();
    const starts = [[18, 62], [-68, 44], [78, 146], [-30, -74], [-150, 110]];
    for (const [sx, sz] of starts) spawnChestAt(sx, sz, false);
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i], s = ENEMY_STARTS[i];
      e.x = s.x; e.z = s.z; e.y = 0; e.heading = Math.atan2(-s.x, -s.z); e.speed = 4.2; e.health = e.maxHealth; e.alive = true; e.sinking = false; e.sinkT = 0;
      e.cooldown = 2.2 + i * 1.3; e.strafeSign = s.strafe; e.velX = 0; e.velZ = 0; e.hitFlash = 0; e.fireFlash = 0; e.enraged = false; e.fireCount = 0;
      e.heave = 0; e.pitch = 0; e.roll = 0; e.group.visible = true;
      e.group.position.set(e.x, 0, e.z); e.group.rotation.set(0, e.heading, 0);
    }
    ship.group.position.set(0, 0, 0); ship.group.rotation.set(0, 0, 0);
  }
  reset();

  // ---------------- input API ----------------
  function setKey(code, down) {
    switch (code) {
      case 'KeyA': case 'ArrowLeft': keys.left = down; return true;
      case 'KeyD': case 'ArrowRight': keys.right = down; return true;
      case 'KeyW': case 'ArrowUp': keys.up = down; return true;
      case 'KeyS': case 'ArrowDown': keys.down = down; return true;
    }
    return false;
  }
  function tryRestart() {
    if (state === 'playing') return false;
    if (stateAge < 0.55) return false;
    reset();
    return true;
  }

  function hudData(camFwd, camRight) {
    return {
      t: time, state, stateAge, treasure, goal: GOAL, targetIdx,
      enemies, chests, mapIslands: world.mapIslands,
      player: { x: player.x, y: player.y, z: player.z, heading: player.heading, health: player.health, maxHealth: player.maxHealth, throttle: player.throttle, rudder: player.rudder, cooldown: player.cooldown, cooldownMax: player.cooldownMax },
      keys, hitFlash, pickupFlash, damageFlash, damageDir,
      hintState, hintAlpha: hintAlphaCur,
      camFwd, camRight,
    };
  }

  return {
    update, reset, fire: firePlayer, setKey, tryRestart, hudData, debugDamage: (n) => damagePlayer(n, { x: player.x + 12, z: player.z + 6 }),
    get player() { return player; },
    get state() { return state; },
    get stateAge() { return stateAge; },
    get shake() { return shake; },
    get treasure() { return treasure; },
    get enemies() { return enemies; },
    get chests() { return chests; },
    get fxHidden() { return enemyHiddenList; },
    enemyTris: enemyFactory.tris,
    GOAL, ARENA_R,
  };
}
