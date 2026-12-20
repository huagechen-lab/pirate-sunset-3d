import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { waveHeight } from './ocean.js';
import { ARENA_R } from './world.js';
import { makeGlowTexture, mulberry32, clamp, lerp, damp, smoothstep, canvasTexture } from './utils.js';
import { createEnemyFactory } from './enemy.js';
import { createPickupFactory, createWhirlpool, createSkullFort } from './seaobjects.js';
import { UPGRADES, MEDALS, MODE_INFO } from './upgrades.js';

const GRAV = 9.6;
const BASE_COOLDOWN = 1.45;
const CHAIN_CD = 5.5, GRAPE_CD = 5.0;
const PLAYER_PORTS_Z = [-4.55, -1.62, 1.31, 4.24, 7.17];
const SAVE_KEY = 'pirate-sunset-save-v2';
const WRECK_POS = { x: -172, z: -56, r: 11 };
const ENEMY_KINDS = {
  sloop: { scale: 0.74, hp: 58, speed: 6.4, turn: 0.92, dmg: 7, balls: 2, cd: [2.2, 3.0], err: 3.4, drop: 1, ram: 6 },
  raider: { scale: 1.0, hp: 110, speed: 4.7, turn: 0.50, dmg: 10, balls: 3, cd: [3.0, 4.2], err: 2.8, drop: 2, ram: 9 },
  gunship: { scale: 1.18, hp: 190, speed: 2.9, turn: 0.32, dmg: 14, balls: 3, cd: [3.5, 4.8], err: 2.4, drop: 3, ram: 12 },
};
const MODE_DEFS = {
  adventure: { goal: 10, timed: 0, hazards: true, targets: { chest: 4, barrel: 2, mine: 3, castaway: 1, whirl: 2 }, allies: false },
  endless: { goal: 0, timed: 0, hazards: true, targets: { chest: 3, barrel: 2, mine: 3, castaway: 1, whirl: 2 }, allies: false },
  timed: { goal: 0, timed: 60, hazards: false, targets: { chest: 7, barrel: 1, mine: 0, castaway: 0, whirl: 0 }, allies: false },
  daily: { goal: 10, timed: 0, hazards: true, targets: { chest: 4, barrel: 2, mine: 3, castaway: 1, whirl: 2 }, allies: false },
  escort: { goal: 0, timed: 0, hazards: true, targets: { chest: 2, barrel: 1, mine: 0, castaway: 1, whirl: 1 }, allies: true },
};

function wrapAngle(a) { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }
function todayStr() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function dailySeed(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function emptySave() {
  return { medals: {}, bestTreasure: 0, bestTimed: 0, bestEndlessWave: 0, bestEscortHp: 0, bestDaily: { date: '', score: 0 }, totalSunk: 0, wins: 0, runs: 0, lastMode: 0 };
}
function loadSave() {
  try { const raw = localStorage.getItem(SAVE_KEY); if (raw) { const p = JSON.parse(raw); return { ...emptySave(), ...p, medals: { ...(p.medals || {}) }, bestDaily: { ...{ date: '', score: 0 }, ...(p.bestDaily || {}) } }; } } catch (e) { /* ignore */ }
  return emptySave();
}

function createBeamTexture() {
  const c = document.createElement('canvas'); c.width = 16; c.height = 128;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 128, 0, 0);
  g.addColorStop(0, 'rgba(255,255,255,0.85)'); g.addColorStop(0.3, 'rgba(255,255,255,0.4)'); g.addColorStop(0.75, 'rgba(255,255,255,0.1)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 16, 128);
  const t = canvasTexture(c, { repeat: false }); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
}

export function createGame({ scene, ship, world, fx, audio }) {
  let rng = mulberry32(90210);
  const enemyFactory = createEnemyFactory();
  const pickups = createPickupFactory(scene);
  const fort = createSkullFort(scene);
  ship.group.rotation.order = 'YXZ';

  // ---------------- player ----------------
  const player = {
    x: 0, y: 0, z: 0, heading: 0, speed: 6.2, throttle: 0.72, throttleT: 0.72, rudder: 0, rudderT: 0,
    health: 100, maxHealth: 100, cooldown: 0, cooldownMax: BASE_COOLDOWN, chainCd: 0, chainCdMax: CHAIN_CD, grapeCd: 0, grapeCdMax: GRAPE_CD,
    heave: 0, pitch: 0, roll: 0,
  };
  const keys = { left: false, right: false, up: false, down: false };
  const hintState = { steer: false, throttle: false, fire: false };
  let hintAlphaCur = 1, hintEnemyShown = false, hintEnemyTimer = 0, hintSpecialShown = false;

  function makeMods() {
    return { cooldown: 1, extraBalls: 0, damageMult: 1, burn: 0, turnMult: 1, rudderMult: 1, ramBonus: 0, collisionResist: 1, healBonus: 0, extraDrops: 0, specialCdMult: 1, speedMult: 1, windBonus: 0, regen: 0, maxHp: 0 };
  }
  let mods = makeMods();
  let runUpgrades = {};
  const emptyRunUpgrades = () => { const o = {}; for (const u of UPGRADES) o[u.id] = 0; return o; };

  // ---------------- state ----------------
  let state = 'menu';
  let mode = 'adventure';
  let modeDef = MODE_DEFS.adventure;
  let stateAge = 0, time = 0;
  let treasure = 0, goal = 10, timedLeft = 0, timedTotal = 0, timeLeft = 0;
  let chestsSinceUpgrade = 0, pendingUpgrades = 0, upgradeChoices = [];
  let runSunk = 0, runBossKilled = false, tookDamage = false, runTime = 0;
  let winReason = '', loseReason = '';
  let wave = 1, waveDelay = 0, waveClearedPending = false;
  let bossSpawned = false;
  let autoAim = true;
  let save = loadSave();
  let newMedals = [];
  let damageFlash = 0, pickupFlash = 0, hitFlash = 0, fireFlash = 0, specialFlash = 0, healFlash = 0;
  let shake = 0, damageDir = null, targetIdx = -1;
  let boundaryCD = 0, collideCD = 0, shipCollideCD = 0, sinkT = 0;
  let spawnTimer = 0, fireworkTimer = 0, fireworkSide = 0;
  let windAngle = 0;
  let prevState = 'playing', pausedFrom = null;
  let runSummary = null, runClock = 0;

  // ---------------- chests ----------------
  const CHEST_POOL = 16;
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
      const base = new THREE.Mesh(baseG, chestMats.wood); base.castShadow = true; g.add(base);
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
    c.active = true; c.x = x; c.z = z; c.drop = drop; c.seed = rng() * 20; c.group.visible = true; c.group.position.set(x, 0, z);
    return c;
  }
  function validSeaSpot(x, z, pad = 16, minPlayer = 34) {
    if (Math.hypot(x, z) > ARENA_R - 12) return false;
    if (Math.hypot(x - player.x, z - player.z) < minPlayer) return false;
    for (const col of world.colliders) if (Math.hypot(x - col.x, z - col.z) < col.r + pad) return false;
    return true;
  }
  function randomSeaSpot(minR = 55, maxR = 250, pad = 16, minPlayer = 34) {
    for (let k = 0; k < 60; k++) {
      const a = rng() * Math.PI * 2, rr = minR + Math.sqrt(rng()) * (maxR - minR);
      const x = Math.sin(a) * rr, z = Math.cos(a) * rr;
      if (!validSeaSpot(x, z, pad, minPlayer)) continue;
      if (whirlpools.some(w => Math.hypot(x - w.x, z - w.z) < w.radius + 8)) continue;
      return { x, z };
    }
    return { x: Math.sin(rng() * 6.28) * 90, z: Math.cos(rng() * 6.28) * 90 };
  }
  function randomChestSpot(minR = 60, maxR = 250) {
    for (let k = 0; k < 60; k++) {
      const p = randomSeaSpot(minR, maxR, 16, 36);
      if (chests.some(c => c.active && Math.hypot(p.x - c.x, p.z - c.z) < 26)) continue;
      if (enemies.some(e => e.alive && Math.hypot(p.x - e.x, p.z - e.z) < 30)) continue;
      return p;
    }
    return randomSeaSpot(minR, maxR, 16, 40);
  }
  function spawnRandomChest(minR = 70, maxR = 250) {
    const p = randomChestSpot(minR, maxR); return spawnChestAt(p.x, p.z);
  }

  // ---------------- enemy visuals & ally ----------------
  const enemyVisuals = [];
  for (let i = 0; i < 9; i++) {
    const inst = enemyFactory.createInstance();
    inst.group.visible = false; scene.add(inst.group);
    enemyVisuals.push({ inst, group: inst.group, used: false });
  }
  const allyVisual = enemyFactory.createAllyInstance();
  allyVisual.group.visible = false; scene.add(allyVisual.group);
  const ally = { active: false, x: 0, z: 0, y: 0, heading: 0, health: 240, maxHealth: 240, speed: 3.5, wpi: 0, progress: 0, finished: false, sinking: false, sinkT: 0, heave: 0, pitch: 0, roll: 0, velX: 0, velZ: 0, path: [], segLens: [], totalLen: 1 };
  const ESCORT_PATH = [{ x: 4, z: 100 }, { x: -16, z: 172 }, { x: -50, z: 232 }];
  const enemies = []; // active enemies + boss
  let bossRef = null;
  let bossCollider = null;

  // ---------------- sea hazards & props ----------------
  const whirlpools = [];
  const barrels = [], mines = [], castaways = [];
  for (let i = 0; i < 4; i++) { const g = pickups.barrel(); g.visible = false; barrels.push({ group: g, active: false, x: 0, z: 0, phase: i * 1.7 }); }
  for (let i = 0; i < 6; i++) { const g = pickups.mine(); g.visible = false; mines.push({ group: g, active: false, x: 0, z: 0, phase: i * 1.3, respawn: 0 }); }
  for (let i = 0; i < 2; i++) { castaways.push({ obj: pickups.castaway(), active: false, x: 0, z: 0, phase: i * 2.1, respawn: 0 }); castaways[i].group = castaways[i].obj.group; castaways[i].group.visible = false; }
  // half-sunken ghost wreck (scenery + bonus chests + collision)
  const wreckInst = enemyFactory.createInstance();
  wreckInst.group.scale.setScalar(1.02);
  wreckInst.group.position.set(WRECK_POS.x, -2.4, WRECK_POS.z);
  wreckInst.group.rotation.order = 'YXZ';
  wreckInst.group.rotation.set(0.14, 1.15, 0.58);
  if (wreckInst.flag) wreckInst.flag.mesh.visible = false;
  for (const h of wreckInst.halos) h.visible = false;
  scene.add(wreckInst.group);
  const wreckCollider = { x: WRECK_POS.x, z: WRECK_POS.z, r: WRECK_POS.r, h: 12 };
  world.colliders.push(wreckCollider);
  let debrisTimer = 0, barrelTimer = 1, castawayTimer = 3, mineTimer = 2, waveClearTimer = 0, upgradeBanner = 0;

  // ---------------- helpers ----------------
  const localToWorld = (lx, lz, heading, x, z) => [x + lx * Math.cos(heading) + lz * Math.sin(heading), z - lx * Math.sin(heading) + lz * Math.cos(heading)];
  function removeEnemyVisual(e) { if (e.visual) { e.group.visible = false; e.visual.used = false; e.visual = null; } }
  function freeWhirlpools() { for (const w of whirlpools) w.dispose(); whirlpools.length = 0; }

  function spawnUpgradeChoices() {
    const avail = UPGRADES.filter(u => (runUpgrades[u.id] || 0) < u.max);
    if (!avail.length) { pendingUpgrades = 0; return false; }
    const pool = avail.slice();
    const picks = [];
    while (picks.length < 3 && pool.length) {
      let total = 0; for (const u of pool) total += u.weight;
      let r = rng() * total, idx = 0;
      for (let i = 0; i < pool.length; i++) { r -= pool[i].weight; if (r <= 0) { idx = i; break; } idx = i; }
      picks.push(pool.splice(idx, 1)[0].id);
    }
    upgradeChoices = picks;
    state = 'upgrade'; upgradeBanner = 1;
    return true;
  }
  function applyUpgrade(id) {
    runUpgrades[id] = (runUpgrades[id] || 0) + 1;
    switch (id) {
      case 'reload': mods.cooldown *= 0.80; break;
      case 'armor': mods.maxHp += 25; player.maxHealth = 100 + mods.maxHp; player.health = Math.min(player.maxHealth, player.health + 25); break;
      case 'scatter': mods.extraBalls += 2; break;
      case 'incendiary': mods.damageMult *= 1.22; mods.burn += 1; break;
      case 'steering': mods.turnMult *= 1.22; mods.rudderMult *= 1.14; break;
      case 'ram': mods.ramBonus += 14; mods.collisionResist *= 0.6; break;
      case 'loot': mods.healBonus += 8; mods.extraDrops += 1; mods.specialCdMult *= 0.8; break;
      case 'hull': mods.speedMult *= 1.13; mods.windBonus += 0.07; break;
      case 'regen': mods.regen += 0.8; break;
      default: break;
    }
  }

  function damagePlayer(amount, source, silent = false) {
    if (state !== 'playing') return;
    player.health = clamp(player.health - amount, 0, player.maxHealth);
    if (amount > 0.2) { tookDamage = true; damageFlash = Math.max(damageFlash, 0.95); if (source) damageDir = { x: source.x, z: source.z }; if (!silent) audio.play('damage'); }
    if (player.health <= 0) triggerLose('ship');
  }
  function damageEnemy(e, amount, source, hitPos) {
    if (!e.alive || e.sinking) return;
    e.health -= amount; e.hitFlash = 1;
    if (e.health <= 0) sinkEnemy(e);
  }

  function triggerWin(reason) {
    if (state !== 'playing') return;
    state = 'won'; stateAge = 0; winReason = reason; fireworkTimer = 0; audio.play('win');
    for (const e of enemies) if (e.alive && !e.sinking && !e.isBoss) e.cooldown = 99;
    finalizeRun(true);
  }
  function triggerLose(reason) {
    if (state !== 'playing') return;
    state = 'lost'; stateAge = 0; loseReason = reason; sinkT = 0; audio.play('lose');
    if (reason === 'ally') {
      if (ally.active) { ally.sinking = true; fx.burstExplosion({ x: ally.x, y: ally.y + 4, z: ally.z }); }
    } else {
      fx.burstExplosion({ x: player.x, y: player.y + 2, z: player.z });
      fx.burstExplosion({ x: player.x + 3, y: player.y + 5, z: player.z - 3 });
      shake = Math.max(shake, 1.2);
    }
    finalizeRun(false);
  }
  function finalizeRun(won) {
    save.runs = (save.runs || 0) + 1; if (won) save.wins = (save.wins || 0) + 1;
    save.totalSunk = (save.totalSunk || 0) + runSunk;
    save.bestTreasure = Math.max(save.bestTreasure || 0, treasure);
    save.lastMode = MODE_INFO.findIndex(m => m.id === mode);
    newMedals = [];
    function unlock(id) { if (id && !save.medals[id]) { save.medals[id] = true; newMedals.push(id); } }
    if (mode === 'adventure' || mode === 'daily') {
      if (treasure >= 10) unlock('treasure');
      if (won && runTime <= 100) unlock('swift');
      if (won && !tookDamage) unlock('flawless');
      if (runBossKilled) unlock('boss');
    }
    if ((save.totalSunk || 0) >= 10) unlock('hunter');
    if (mode === 'endless') { save.bestEndlessWave = Math.max(save.bestEndlessWave || 0, wave); if (wave >= 5) unlock('wave'); }
    if (mode === 'timed') { save.bestTimed = Math.max(save.bestTimed || 0, treasure); if (treasure >= 12) unlock('timed'); }
    if (mode === 'daily') { const d = todayStr(); if (save.bestDaily.date !== d) save.bestDaily = { date: d, score: 0 }; save.bestDaily.score = Math.max(save.bestDaily.score, treasure); unlock('daily'); }
    if (mode === 'escort' && won) { save.bestEscortHp = Math.max(save.bestEscortHp || 0, Math.round(ally.health)); unlock('anchor'); }
    runSummary = { won, mode, reason: won ? winReason : loseReason, treasure, wave, runTime, runSunk, tookDamage, timedTotal, bossKilled: runBossKilled, allyHp: Math.round(ally.health), newMedals: newMedals.slice(), runUpgrades: { ...runUpgrades } };
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* storage may be unavailable on file:// */ }
  }

  // ---------------- enemies / boss ----------------
  function spawnEnemy(kind, x, z, opts = {}) {
    const vs = enemyVisuals.find(v => !v.used); if (!vs) return null;
    const st = ENEMY_KINDS[kind]; const scale = st.scale * (opts.scaleMul || 1);
    vs.used = true; vs.group.visible = true; vs.group.scale.setScalar(scale); vs.group.position.set(x, 0, z);
    const hpMul = opts.hpMul || 1;
    const e = {
      kind, isBoss: false, visual: vs, group: vs.group, scale, x, z, y: 0, heading: opts.heading ?? Math.atan2(-x, -z),
      speed: st.speed, turnRate: st.turn, health: st.hp * hpMul, maxHealth: st.hp * hpMul, alive: true, sinking: false, sinkT: 0,
      cooldown: opts.cooldown ?? (1.8 + rng() * 1.8), strafeSign: opts.strafe ?? (rng() > 0.5 ? 1 : -1), seed: rng() * 6.28,
      velX: 0, velZ: 0, hitFlash: 0, fireFlash: 0, heave: 0, pitch: 0, roll: 0, enraged: false, slow: 0, burn: 0, burnDps: 0,
      targetAlly: !!opts.targetAlly, hunter: !!opts.targetAlly, stats: st, drop: Math.max(1, st.drop + (opts.dropBonus ?? 0)),
      contactCd: 0,
    };
    enemies.push(e);
    return e;
  }

  function spawnBoss(hpMul = 1, colMul = 1) {
    const x = -45, z = 215;
    fort.group.visible = true; fort.group.position.set(x, 0, z);
    const hpm = 340 * hpMul;
    const e = {
      kind: 'boss', isBoss: true, src: fort, group: fort.group, scale: 1, x, z, y: 0, heading: Math.atan2(player.x - x, player.z - z),
      health: hpm, maxHealth: hpm, alive: true, sinking: false, sinkT: 0, cooldown: 2.4, phase: 1, hitFlash: 0, fireFlash: 0,
      visual: null, slow: 0, burn: 0, burnDps: 0, r: fort.radius * colMul, colliderR: fort.radius * colMul, colMul, drop: 4, velX: 0, velZ: 0, enraged: false,
    };
    bossRef = e;
    bossCollider = { x, z, r: e.colliderR, h: 24 };
    world.colliders.push(bossCollider);
    enemies.push(e);
    fx.burstExplosion({ x, y: 4, z }); fx.burstSplash({ x, y: 0.5, z }, 1.8);
    audio.play('boss'); shake = Math.max(shake, .5);
    return e;
  }
  function spawnBossIfNeeded() {
    if (bossSpawned || bossRef) return;
    if (mode === 'adventure' || mode === 'daily') {
      if (runSunk >= 1 || treasure >= 4) { bossSpawned = true; spawnBoss(1, 1); }
    }
  }

  function sinkEnemy(e) {
    if (e.sinking || !e.alive) return;
    e.sinking = true; e.sinkT = 0; e.cooldown = 99; e.speed = 0;
    if (e.isBoss) {
      fx.burstExplosion({ x: e.x, y: 8, z: e.z }); fx.burstExplosion({ x: e.x - 6, y: 15, z: e.z + 3 }); fx.burstExplosion({ x: e.x + 7, y: 10, z: e.z - 2 });
      audio.play('explosion'); shake = Math.max(shake, 1.4);
      runBossKilled = true; runSunk++; pendingUpgrades = Math.min(4, pendingUpgrades + 1);
      if (bossCollider) { const i = world.colliders.indexOf(bossCollider); if (i >= 0) world.colliders.splice(i, 1); bossCollider = null; }
      for (let k = 0; k < 4; k++) { const a = rng() * 6.28, d = 17 + (k % 2) * 5; let sx = e.x + Math.cos(a) * d, sz = e.z + Math.sin(a) * d; if (!validSeaSpot(sx, sz, 6, 0)) { sx = e.x + (player.x - e.x) * 0.25 + (rng() - .5) * 8; sz = e.z + (player.z - e.z) * 0.25 + (rng() - .5) * 8; } spawnChestAt(sx, sz, true); }
      return;
    }
    fx.burstExplosion({ x: e.x, y: e.y + 4, z: e.z });
    fx.burstExplosion({ x: e.x + Math.sin(e.heading) * 5, y: e.y + 6, z: e.z + Math.cos(e.heading) * 5 });
    audio.play('explosion'); shake = Math.max(shake, 1.0); hitFlash = 1;
    runSunk++; pendingUpgrades = Math.min(4, pendingUpgrades + 1);
    const drops = Math.min(4, e.drop + mods.extraDrops);
    for (let k = 0; k < drops; k++) {
      let sx = e.x + Math.cos(rng() * 6.28) * (6 + k * 3), sz = e.z + Math.sin(rng() * 6.28) * (6 + k * 3);
      if (!validSeaSpot(sx, sz, 5, 0)) { const dx = player.x - e.x, dz = player.z - e.z, l = Math.hypot(dx, dz) || 1; sx = e.x + dx / l * (9 + k * 4) + (rng() - .5) * 5; sz = e.z + dz / l * (9 + k * 4) + (rng() - .5) * 5; }
      spawnChestAt(sx, sz, true);
    }
    if (chests.length && enemyFactory) { /* no-op */ }
  }

  // ---------------- fire logic ----------------
  function nearestEnemy(maxDist = 108) {
    let best = null, bd = maxDist;
    for (const e of enemies) {
      if (!e.alive || e.sinking) continue;
      const d = Math.hypot(e.x - player.x, e.z - player.z) - (e.isBoss ? 10 : 0);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }
  function muzzleFlash(x, y, z, dir, enemy = false, scale = 1) {
    fx.burstMuzzle({ x, y, z }, { x: dir[0] * scale, y: 0.08, z: dir[1] * scale }, enemy);
  }
  function fireSide(side, target, opts = {}) {
    const count = opts.count ?? (5 + mods.extraBalls);
    const dmgBase = (opts.damage ?? 14) * (opts.dmgMul ?? mods.damageMult);
    const kind = opts.kind ?? 'normal';
    for (let k = 0; k < count; k++) {
      const lz = PLAYER_PORTS_Z[k % PLAYER_PORTS_Z.length] + (k >= PLAYER_PORTS_Z.length ? (k - PLAYER_PORTS_Z.length - 1.5) * 1.6 : 0);
      const [wx, wz] = localToWorld(side * 5.25, lz, player.heading, player.x, player.z);
      const wy = 3.45 + waveHeight(player.x, player.z, time) * 0.6;
      let vx, vy, vz, dx, dz;
      if (target) {
        const ddx = target.x - wx, ddz = target.z - wz, dist = Math.hypot(ddx, ddz);
        const flight = Math.max(0.26, dist / 33);
        const tvx = target.velX || 0, tvz = target.velZ || 0, tr = target.isBoss ? 7 : 4.6 * (target.scale || 1);
        const tx = target.x + tvx * flight * 0.72 + (rng() - 0.5) * (2.4 + tr * 0.35);
        const tz = target.z + tvz * flight * 0.72 + (rng() - 0.5) * (2.4 + tr * 0.35);
        const ty = (target.isBoss ? 10 : 3.1 + (target.scale - 0.74) * 1.3) + (rng() - 0.5) * (target.isBoss ? 6 : 1.4);
        vx = (tx - wx) / flight; vz = (tz - wz) / flight; vy = (ty - wy) / flight + 0.5 * GRAV * flight;
        const l = Math.hypot(vx, vz) || 1; dx = vx / l; dz = vz / l;
      } else {
        const svx = Math.cos(player.heading) * side, svz = -Math.sin(player.heading) * side;
        const fvx = Math.sin(player.heading), fvz = Math.cos(player.heading);
        const sp = 30 + rng() * 4;
        vx = (svx + fvx * 0.1 + (rng() - 0.5) * (opts.spread ?? 0.12)) * sp;
        vz = (svz + fvz * 0.1 + (rng() - 0.5) * (opts.spread ?? 0.12)) * sp;
        vy = 2.4 + rng() * 1.5;
        dx = svx; dz = svz;
      }
      fx.spawnBall({ owner: opts.owner ?? 0, x: wx + dx * 0.8, y: wy, z: wz + dz * 0.8, vx, vy, vz, damage: dmgBase + rng() * 3.5, radius: opts.radius ?? 0.25, life: opts.life ?? 4.2, kind });
      if (k < 6) muzzleFlash(wx + dx * 0.8, wy, wz + dz * 0.8, [dx, dz], false, 1);
    }
  }
  function fireNormal(side = 0) {
    if (state !== 'playing' || player.cooldown > 0) return false;
    const target = nearestEnemy(108);
    if (side !== 0) {
      // independent port/starboard broadside (Q / E)
      let tgt = null;
      if (autoAim && target) {
        const relx = target.x - player.x, relz = target.z - player.z;
        const stbd = relx * Math.cos(player.heading) - relz * Math.sin(player.heading);
        if ((side > 0) === (stbd >= 0)) tgt = target;
      }
      fireSide(side, tgt);
    } else if (autoAim && target) {
      const relx = target.x - player.x, relz = target.z - player.z;
      const stbd = relx * Math.cos(player.heading) - relz * Math.sin(player.heading);
      fireSide(stbd >= 0 ? 1 : -1, target);
    } else {
      // unaimed or manual mode: fire both broadsides straight abeam
      fireSide(1, null); fireSide(-1, null);
    }
    player.cooldownMax = BASE_COOLDOWN * mods.cooldown; player.cooldown = player.cooldownMax;
    fireFlash = 1; shake = Math.max(shake, 0.42); hintState.fire = true; audio.play('cannon');
    return true;
  }
  function fireChain() {
    if (state !== 'playing' || player.chainCd > 0) return false;
    const target = nearestEnemy(108);
    const side = target ? ((target.x - player.x) * Math.cos(player.heading) - (target.z - player.z) * Math.sin(player.heading) >= 0 ? 1 : -1) : 0;
    const sides = side ? [side] : [1, -1];
    for (const sd of sides) fireSide(sd, autoAim ? target : null, { count: 3, damage: 5, dmgMul: 1, kind: 'chain', owner: 2, radius: 0.22, life: 3.6 });
    player.chainCdMax = CHAIN_CD * mods.specialCdMult; player.chainCd = player.chainCdMax;
    specialFlash = 1; shake = Math.max(shake, 0.3); hintSpecialShown = true; audio.play('special');
    return true;
  }
  function fireGrape() {
    if (state !== 'playing' || player.grapeCd > 0) return false;
    const target = nearestEnemy(46);
    const side = target ? ((target.x - player.x) * Math.cos(player.heading) - (target.z - player.z) * Math.sin(player.heading) >= 0 ? 1 : -1) : 0;
    const sides = side ? [side] : [1, -1];
    for (const sd of sides) {
      for (let k = 0; k < 7; k++) {
        const [wx, wz] = localToWorld(sd * 5.25, (rng() - 0.5) * 8.5, player.heading, player.x, player.z);
        const wy = 3.3;
        let vx, vy, vz, dx, dz;
        if (target && Math.hypot(target.x - wx, target.z - wz) < 42) {
          const ddx = target.x - wx, ddz = target.z - wz, dist = Math.hypot(ddx, ddz), flight = Math.max(0.16, dist / 32);
          const tx = target.x + target.velX * flight * 0.5 + (rng() - 0.5) * 4.8, tz = target.z + target.velZ * flight * 0.5 + (rng() - 0.5) * 4.8;
          vx = (tx - wx) / flight; vz = (tz - wz) / flight; vy = (3.0 - wy) / flight + 0.5 * GRAV * flight;
          const l = Math.hypot(vx, vz) || 1; dx = vx / l; dz = vz / l;
        } else {
          const svx = Math.cos(player.heading) * sd, svz = -Math.sin(player.heading) * sd, fvx = Math.sin(player.heading), fvz = Math.cos(player.heading);
          const ang = (rng() - 0.5) * 0.65, ca = Math.cos(ang), sa = Math.sin(ang);
          const ox = svx * ca + fvx * sa, oz = svz * ca + fvz * sa;
          vx = ox * 31; vz = oz * 31; vy = 1.7 + rng() * 1.3; dx = ox; dz = oz;
        }
        fx.spawnBall({ owner: 3, x: wx + dx * 0.8, y: wy, z: wz + dz * 0.8, vx, vy, vz, damage: 6.2 * mods.damageMult, radius: 0.16, life: 1.7, kind: 'grape' });
      }
      const [fx0, fz0] = localToWorld(sd * 5.25, 0, player.heading, player.x, player.z);
      muzzleFlash(fx0, 3.2, fz0, [Math.cos(player.heading) * sd, -Math.sin(player.heading) * sd], false, 1.2);
    }
    player.grapeCdMax = GRAPE_CD * mods.specialCdMult; player.grapeCd = player.grapeCdMax;
    specialFlash = 2; shake = Math.max(shake, 0.55); hintSpecialShown = true; audio.play('special'); audio.play('cannon');
    return true;
  }
  function enemyFire(e, tgt) {
    const st = e.stats;
    const pdx = tgt.x - e.x, pdz = tgt.z - e.z, pdist = Math.hypot(pdx, pdz);
    const stbd = pdx * Math.cos(e.heading) - pdz * Math.sin(e.heading);
    const side = stbd >= 0 ? 1 : -1;
    const ports = enemyFactory.ports[side] || enemyFactory.ports[1];
    e.cooldown = (st.cd[0] + rng() * (st.cd[1] - st.cd[0])) * (e.enraged ? 0.82 : 1); e.fireFlash = 1;
    const dirOut = [Math.cos(e.heading) * side, -Math.sin(e.heading) * side];
    const nBalls = st.balls + (e.enraged ? 1 : 0);
    const used = [];
    for (let k = 0; k < ports.length && used.length < nBalls; k++) {
      if (k === 1 && nBalls <= 3) continue;
      used.push(k);
    }
    for (const k of used) {
      const lp = ports[k];
      const [wx, wz] = localToWorld(lp.x, lp.z, e.heading, e.x, e.z);
      const wy = lp.y * e.scale + e.y + 0.2;
      const ddx = tgt.x - wx, ddz = tgt.z - wz, dist = Math.hypot(ddx, ddz);
      const flight = Math.max(0.3, dist / 26);
      const lead = clamp(flight * 0.65, 0.2, 1.2);
      const err = st.err + (e.slow > 0 ? 2.4 : 0);
      const tx = tgt.x + (tgt.velX || 0) * lead + (rng() - 0.5) * err * 2;
      const tz = tgt.z + (tgt.velZ || 0) * lead + (rng() - 0.5) * err * 2;
      const ty = (tgt.isAlly ? 3.2 : 3.2) + (rng() - 0.5) * 2.4;
      const vx = (tx - wx) / flight, vz = (tz - wz) / flight, vy = (ty - wy) / flight + 0.5 * GRAV * flight;
      fx.spawnBall({ owner: 1, x: wx, y: wy, z: wz, vx: clamp(vx, -27, 27), vy: clamp(vy, -2, 17), vz: clamp(vz, -27, 27), damage: st.dmg + rng() * 2.5, radius: 0.21, life: 4.2, kind: 'enemy' });
      fx.burstMuzzle({ x: wx + dirOut[0] * 0.6, y: wy, z: wz + dirOut[1] * 0.6 }, { x: dirOut[0], y: 0.08, z: dirOut[1] }, true);
    }
    if (pdist < 130) audio.play('enemyCannon');
  }
  function bossFire(e) {
    const ratio = e.health / e.maxHealth;
    e.phase = ratio > 0.66 ? 1 : ratio > 0.33 ? 2 : 3;
    e.cooldown = e.phase === 1 ? 2.9 : e.phase === 2 ? 3.1 : 2.15;
    const tgt = player;
    const mps = fort.muzzlePoints;
    const toWorld = (p) => { const c = Math.cos(e.heading), s = Math.sin(e.heading); return [e.x + p.x * c + p.z * s, e.y + p.y, e.z - p.x * s + p.z * c]; };
    const targetAt = (wx, wy, wz, spread = 3.2, speed = 24) => {
      const ddx = tgt.x - wx, ddz = tgt.z - wz, dist = Math.hypot(ddx, ddz), flight = Math.max(0.35, dist / speed), lead = clamp(flight * 0.65, 0.2, 1.3);
      const tx = tgt.x + Math.sin(player.heading) * player.speed * lead + (rng() - 0.5) * spread * 2;
      const tz = tgt.z + Math.cos(player.heading) * player.speed * lead + (rng() - 0.5) * spread * 2;
      const ty = 3.2 + (rng() - 0.5) * 2.4;
      return { vx: clamp((tx - wx) / flight, -speed * 1.15, speed * 1.15), vy: clamp((ty - wy) / flight + 0.5 * GRAV * flight, -2, 18), vz: clamp((tz - wz) / flight, -speed * 1.15, speed * 1.15) };
    };
    // aimed shots
    const aimCount = e.phase === 3 ? 3 : 2;
    for (let k = 0; k < aimCount; k++) {
      const mp = mps[(k + 1) % mps.length]; const [wx, wy, wz] = toWorld(mp);
      const vel = targetAt(wx, wy, wz, e.phase === 1 ? 3.4 : 2.6, 24);
      fx.spawnBall({ owner: 1, x: wx, y: wy, z: wz, vx: vel.vx, vy: vel.vy, vz: vel.vz, damage: 8 + rng() * 2.5 + e.phase * 0.8, radius: 0.26, life: 4.5, kind: 'boss' });
      fx.burstMuzzle({ x: wx, y: wy, z: wz }, { x: vel.vx * 0.04, y: 0.1, z: vel.vz * 0.04 }, true);
    }
    // radial barrages in phase 2 & 3
    if (e.phase >= 2) {
      const ringN = e.phase === 2 ? 9 : 12, cx = e.x, cz = e.z, cy = 7.2;
      const baseAng = rng() * 6.28;
      for (let k = 0; k < ringN; k++) {
        const a = baseAng + (k / ringN) * Math.PI * 2, sp = e.phase === 2 ? 18 : 21;
        fx.spawnBall({ owner: 1, x: cx + Math.cos(a) * 6, y: cy, z: cz + Math.sin(a) * 6, vx: Math.cos(a) * sp, vy: 6.5 + rng() * 2, vz: Math.sin(a) * sp, damage: 7, radius: 0.26, life: 5.5, kind: 'boss' });
      }
      fx.burstExplosion({ x: cx, y: 10, z: cz });
    }
    audio.play('enemyCannon'); audio.play('boss');
    shake = Math.max(shake, 0.25);
  }

  // ---------------- player fire incoming ----------------
  function handleBalls() {
    for (const b of fx.balls) {
      if (!b.active) continue;
      if (b.owner === 0 || b.owner === 2 || b.owner === 3) {
        // mines can be shot
        let consumed = false;
        for (const m of mines) {
          if (m.active && Math.hypot(b.x - m.x, b.z - m.z) < 4.4 + b.radius && b.y < 4.5) { fx.killBall(b); explodeMine(m); consumed = true; break; }
        }
        if (consumed) continue;
        for (const e of enemies) {
          if (!e.alive || e.sinking) continue;
          let hit = false;
          if (e.isBoss) {
            hit = Math.hypot(b.x - e.x, b.z - e.z) < e.r + 1.4 && b.y < 29;
          } else {
            const dx = b.x - e.x, dz = b.z - e.z;
            const lx = dx * Math.cos(e.heading) - dz * Math.sin(e.heading), lz = dx * Math.sin(e.heading) + dz * Math.cos(e.heading);
            const rx = 5.4 * e.scale, rz = 11.6 * e.scale;
            hit = (lx / rx) * (lx / rx) + (lz / rz) * (lz / rz) < 1 && b.y < 13.2 * e.scale && b.y > -1.5;
          }
          if (hit) {
            const mult = 1;
            if (b.kind === 'chain') { e.slow = Math.max(e.slow, 4.5); e.cooldown = Math.max(e.cooldown, 0.8); }
            if (b.kind === 'grape') { e.slow = Math.max(e.slow, 0.6); }
            damageEnemy(e, b.damage * mult, player, { x: b.x, y: b.y, z: b.z });
            hitFlash = 1;
            fx.killBall(b); fx.burstHit({ x: b.x, y: b.y, z: b.z }, !e.isBoss);
            if (e.isBoss) fx.burstExplosion({ x: b.x, y: b.y, z: b.z });
            audio.play('hit'); shake = Math.max(shake, e.isBoss ? 0.35 : 0.28);
            if (b.kind !== 'chain' && mods.burn > 0 && e.alive && !e.sinking) { e.burn = Math.max(e.burn, 3.0); e.burnDps = 3.2 * mods.burn; }
            break;
          }
        }
      } else if (b.owner === 1) {
        let consumed = false;
        // escort ally can be hit by raiders
        if (mode === 'escort' && ally.active && !ally.finished && !ally.sinking) {
          const dx = b.x - ally.x, dz = b.z - ally.z;
          const lx = dx * Math.cos(ally.heading) - dz * Math.sin(ally.heading), lz = dx * Math.sin(ally.heading) + dz * Math.cos(ally.heading);
          if ((lx / (5.4 * 0.92)) ** 2 + (lz / (11.6 * 0.92)) ** 2 < 1 && b.y < 11.5 && b.y > -1.5) {
            const dmg = b.damage * 0.58;
            ally.health = Math.max(0, ally.health - dmg); ally.hitFlash = 1;
            fx.killBall(b); fx.burstHit({ x: b.x, y: b.y, z: b.z }, true); audio.play('hit'); shake = Math.max(shake, 0.35);
            if (ally.health <= 0 && state === 'playing') triggerLose('ally');
            consumed = true;
          }
        }
        if (consumed) continue;
        const dx = b.x - player.x, dz = b.z - player.z;
        const lx = dx * Math.cos(player.heading) - dz * Math.sin(player.heading), lz = dx * Math.sin(player.heading) + dz * Math.cos(player.heading);
        if ((lx / 5.4) ** 2 + (lz / 11.0) ** 2 < 1 && b.y < 12.2 && b.y > -1.5) {
          fx.killBall(b);
          fx.burstPlayerHit({ x: b.x, y: Math.max(1, b.y - 1.5), z: b.z }, { x: -b.vx * 0.08, z: -b.vz * 0.08 });
          damagePlayer(b.damage, { x: b.x - b.vx * 0.25, z: b.z - b.vz * 0.25 });
          shake = Math.max(shake, 0.85);
        }
      }
    }
  }

  // ---------------- hazards ----------------
  function spawnBarrel() {
    const b = barrels.find(o => !o.active); if (!b) return;
    const p = randomSeaSpot(55, 245, 14, 45); b.active = true; b.x = p.x; b.z = p.z; b.group.visible = true;
  }
  function spawnMine() {
    const m = mines.find(o => !o.active); if (!m) return;
    const p = randomSeaSpot(60, 250, 14, 42); m.active = true; m.x = p.x; m.z = p.z; m.group.visible = true; m.respawn = 0;
  }
  function spawnCastaway() {
    const c = castaways.find(o => !o.active); if (!c) return;
    const p = randomSeaSpot(65, 240, 14, 48); c.active = true; c.x = p.x; c.z = p.z; c.group.visible = true;
  }
  function explodeMine(m) {
    if (!m.active) return;
    m.active = false; m.group.visible = false; m.respawn = 7 + rng() * 4;
    const my = waveHeight(m.x, m.z, time) + 1.0;
    fx.burstExplosion({ x: m.x, y: my, z: m.z }); fx.burstSplash({ x: m.x, y: 0.4, z: m.z }, 1.4);
    audio.play('mine'); shake = Math.max(shake, 0.9);
    const pd = Math.hypot(player.x - m.x, player.z - m.z);
    if (pd < 15 && state === 'playing') damagePlayer(15, { x: m.x, z: m.z });
    for (const e of enemies.slice()) {
      if (!e.alive || e.sinking) continue;
      const dd = Math.hypot(e.x - m.x, e.z - m.z);
      if (dd < 16 + (e.isBoss ? e.r * 0.5 : 0)) damageEnemy(e, e.isBoss ? 46 : 38, { x: m.x, z: m.z }, { x: m.x, y: my, z: m.z });
    }
  }
  function updateSeaObjects(dt, t) {
    const tg = modeDef.targets;
    // wreck visuals
    enemyFactory.updateVisual(wreckInst, t);
    // barrels
    if (mode !== 'menu') {
      let act = 0; for (const b of barrels) if (b.active) act++;
      barrelTimer -= dt;
      if (act < tg.barrel && barrelTimer <= 0) { spawnBarrel(); barrelTimer = 1.1; }
      for (const b of barrels) {
        if (!b.active) continue;
        const wy = waveHeight(b.x, b.z, t);
        b.group.position.set(b.x, wy + 0.35 + Math.sin(t * 1.5 + b.phase) * 0.22, b.z);
        b.group.rotation.set(Math.sin(t * 1.1 + b.phase) * 0.12, t * 0.4 + b.phase, Math.sin(t * 0.9 + b.phase) * 0.1);
        if (state === 'playing' && Math.hypot(player.x - b.x, player.z - b.z) < 7.5) {
          b.active = false; b.group.visible = false; barrelTimer = 2.4;
          player.health = Math.min(player.maxHealth, player.health + 18 + mods.healBonus); healFlash = 1; pickupFlash = Math.max(pickupFlash, 0.7);
          fx.burstPickup({ x: b.x, y: wy + 1.2, z: b.z }); audio.play('barrel');
        }
      }
      // mines
      let mAct = 0; for (const m of mines) if (m.active) mAct++;
      mineTimer -= dt;
      if (tg.mine > 0 && mAct < tg.mine && mineTimer <= 0) { spawnMine(); mineTimer = 1.6; }
      for (const m of mines) {
        if (m.respawn > 0) { m.respawn -= dt; if (m.respawn <= 0 && tg.mine > 0 && mAct < tg.mine) { spawnMine(); mAct++; } }
        if (!m.active) continue;
        const wy = waveHeight(m.x, m.z, t);
        m.group.position.set(m.x, wy + 0.15 + Math.sin(t * 1.7 + m.phase) * 0.2, m.z);
        m.group.rotation.y = t * 0.35 + m.phase; m.group.rotation.z = Math.sin(t * 1.3 + m.phase) * 0.12;
        if (state !== 'playing') continue;
        let boom = Math.hypot(player.x - m.x, player.z - m.z) < 5.8;
        if (!boom) for (const e of enemies) { if (e.alive && !e.sinking && Math.hypot(e.x - m.x, e.z - m.z) < (e.isBoss ? e.r + 2 : 6.2 * e.scale)) { boom = true; break; } }
        if (boom) explodeMine(m);
      }
      // castaways
      let cAct = 0; for (const c of castaways) if (c.active) cAct++;
      castawayTimer -= dt;
      const wantCast = tg.castaway || 0;
      if (wantCast > 0 && cAct < wantCast && castawayTimer <= 0) { spawnCastaway(); castawayTimer = 2.2; }
      for (const c of castaways) {
        if (c.respawn > 0) { c.respawn -= dt; if (c.respawn <= 0 && cAct < wantCast) { spawnCastaway(); cAct++; } }
        if (!c.active) continue;
        const wy = waveHeight(c.x, c.z, t);
        c.group.position.set(c.x, wy + 0.25 + Math.sin(t * 1.6 + c.phase) * 0.25, c.z);
        c.group.rotation.set(Math.sin(t * 1.25 + c.phase) * 0.09, 0.5 + Math.sin(t * 0.35 + c.phase) * 0.2, Math.sin(t * 1.05 + c.phase) * 0.07);
        const flag = c.obj.flag; if (flag) flag.rotation.y = Math.sin(t * 3.5 + c.phase) * 0.25;
        if (state === 'playing' && Math.hypot(player.x - c.x, player.z - c.z) < 8.6) {
          c.active = false; c.group.visible = false; c.respawn = 9 + rng() * 5; castawayTimer = 2.5;
          fx.burstPickup({ x: c.x, y: wy + 1.5, z: c.z }); audio.play('rescue');
          healFlash = 1; player.health = Math.min(player.maxHealth, player.health + 20 + mods.healBonus);
          if (['adventure', 'daily'].includes(mode)) { treasure = Math.min(goal, treasure + 1); pickupFlash = 1; checkTreasureWin(); }
          else if (mode === 'endless') { pendingUpgrades = Math.min(4, pendingUpgrades + 1); }
          else if (mode === 'escort') { treasure = Math.min(99, treasure + 1); pickupFlash = 1; }
        }
      }
    }
    // whirlpools
    for (const w of whirlpools) {
      const wy = waveHeight(w.x, w.z, t);
      w.update(t, wy);
      if (state !== 'playing') continue;
      const pullOn = (obj, isPlayer) => {
        const dx = w.x - obj.x, dz = w.z - obj.z, dist = Math.hypot(dx, dz) || 1;
        if (dist > w.radius) return;
        const f = Math.pow(1 - dist / w.radius, 1.15);
        const nx = dx / dist, nz = dz / dist, tx = -nz, tz = nx;
        obj.x += (nx * 3.2 + tx * 2.0) * f * dt * (isPlayer ? 1.6 : 1.0);
        obj.z += (nz * 3.2 + tz * 2.0) * f * dt * (isPlayer ? 1.6 : 1.0);
        if (isPlayer) { player.speed *= Math.pow(0.60, dt * (0.4 + f)); player.heading += f * 0.55 * dt; }
        else { obj.speed *= Math.pow(0.75, dt); obj.heading += f * 0.5 * dt; }
        obj._whirlCd = (obj._whirlCd || 0) - dt;
        if (dist < w.core + 2.2 && obj._whirlCd <= 0) {
          obj._whirlCd = 0.95;
          if (isPlayer) { damagePlayer(10, null); shake = Math.max(shake, 0.5); } else if (obj.alive && !obj.sinking) damageEnemy(obj, 14, null, null);
        }
      };
      pullOn(player, true);
      for (const e of enemies) if (e.alive && !e.sinking && !e.isBoss) pullOn(e, false);
    }
  }

  // ---------------- run setup / reset ----------------
  function cleanupEnemies() {
    for (const e of enemies) {
      if (e.isBoss) { e.alive = false; e.sinking = false; fort.group.visible = false; }
      else removeEnemyVisual(e);
    }
    enemies.length = 0; bossRef = null;
    if (bossCollider) { const i = world.colliders.indexOf(bossCollider); if (i >= 0) world.colliders.splice(i, 1); bossCollider = null; }
  }
  function clearSeaObjects() {
    for (const b of barrels) { b.active = false; b.group.visible = false; }
    for (const m of mines) { m.active = false; m.group.visible = false; m.respawn = 0; }
    for (const c of castaways) { c.active = false; c.group.visible = false; c.respawn = 0; }
    freeWhirlpools();
  }
  function clearFX() { fx.clear(); }

  function resetPlayer() {
    player.x = 0; player.z = 0; player.y = 0; player.heading = 0; player.speed = 6.2; player.throttle = 0.72; player.throttleT = 0.72;
    player.rudder = 0; player.rudderT = 0; player.maxHealth = 100; player.health = 100; player.cooldown = 0; player.chainCd = 0; player.grapeCd = 0;
    player.chainCdMax = CHAIN_CD; player.grapeCdMax = GRAPE_CD; player.cooldownMax = BASE_COOLDOWN;
    player.heave = 0; player.pitch = 0; player.roll = 0;
  }

  function setupMenuScene() {
    cleanupEnemies(); clearChests(); clearSeaObjects(); clearFX();
    resetPlayer();
    ally.active = false; allyVisual.group.visible = false;
    const t = time;
    const hC = waveHeight(0, 0, t);
    ship.group.position.set(0, hC * 0.85, 0); ship.group.rotation.set(0.005, 0.12, -0.035 + 0.02 * Math.sin(t * 0.53));
    state = 'menu'; stateAge = 0; upgradeChoices = []; pendingUpgrades = 0; runSummary = null;
  }

  function startMode(index) {
    mode = MODE_INFO[index]?.id || 'adventure';
    modeDef = MODE_DEFS[mode];
    save = loadSave();
    resetRun();
  }

  function initWhirls() {
    const tg = modeDef.targets;
    if (!tg.whirl) return;
    const spots = [{ x: -74, z: -58, radius: 33, size: 54 }, { x: 138, z: 74, radius: 30, size: 48 }, { x: 64, z: -120, radius: 28, size: 44 }];
    if (mode === 'daily') { const rs = dailySeed(todayStr()); const r = mulberry32(rs); for (const s of spots) { const a = r() * 6.28; s.x += Math.cos(a) * 12; s.z += Math.sin(a) * 12; } }
    for (let i = 0; i < Math.min(tg.whirl, spots.length); i++) {
      const s = spots[i];
      // make sure the whirlpool does not overlap a rock collider
      let ok = spots[i]; for (let k = 0; k < 16; k++) { if (validSeaSpot(ok.x, ok.z, 24, 20)) break; ok = { x: spots[(i + 1 + k) % spots.length].x * (0.8 + k * 0.04), z: spots[(i + 1 + k) % spots.length].z * (0.8 + k * 0.04) }; }
      whirlpools.push(createWhirlpool(scene, ok.x, ok.z, { radius: s.radius, size: s.size, seed: 21 + i * 13 }));
    }
  }

  function resetRun() {
    save = loadSave();
    cleanupEnemies(); clearChests(); clearSeaObjects(); clearFX();
    resetPlayer();
    time = 0; stateAge = 0; runTime = 0; runClock = 0; treasure = 0; goal = modeDef.goal; timedTotal = modeDef.timed; timedLeft = modeDef.timed;
    chestsSinceUpgrade = 0; pendingUpgrades = 0; upgradeChoices = []; runUpgrades = emptyRunUpgrades(); mods = makeMods();
    runSunk = 0; runBossKilled = false; tookDamage = false; winReason = ''; loseReason = ''; runSummary = null; newMedals = [];
    wave = 1; waveDelay = 1.9; waveClearedPending = false; bossSpawned = false;
    damageFlash = pickupFlash = hitFlash = fireFlash = specialFlash = healFlash = 0; shake = 0; damageDir = null; targetIdx = -1;
    boundaryCD = collideCD = shipCollideCD = sinkT = 0; spawnTimer = 0; barrelTimer = 2; castawayTimer = 4; mineTimer = 3; waveClearTimer = 0; upgradeBanner = 0;
    hintEnemyShown = false; hintEnemyTimer = 0; hintSpecialShown = false; hintAlphaCur = 1;
    hintState.steer = hintState.throttle = hintState.fire = false;
    state = 'playing'; prevState = 'playing'; pausedFrom = null;
    if (mode === 'daily') rng = mulberry32(dailySeed(todayStr() + '::pirate')); else rng = mulberry32(90210 ^ Math.floor(Math.random() * 1e6));
    initWhirls();
    ally.active = false; allyVisual.group.visible = false;
    ally.path = ESCORT_PATH.map(p => ({ ...p })); ally.segLens = []; ally.totalLen = 1;
    if (modeDef.allies) {
      ally.active = true; ally.x = -10; ally.z = 14; ally.y = 0; ally.heading = 0; ally.health = 240; ally.maxHealth = 240; ally.speed = 3.5; ally.wpi = 0; ally.progress = 0; ally.finished = false; ally.sinking = false; ally.sinkT = 0; ally.hitFlash = 0; ally.velX = 0; ally.velZ = 0; ally.heave = 0; ally.pitch = 0; ally.roll = 0;
      let prev = { x: ally.x, z: ally.z };
      for (const p of ally.path) { const l = Math.hypot(p.x - prev.x, p.z - prev.z); ally.segLens.push(l); prev = p; }
      ally.totalLen = ally.segLens.reduce((a, b) => a + b, 0);
      allyVisual.group.visible = true; allyVisual.group.scale.setScalar(0.92);
    }
    // initial chests & enemy waves
    const starts = [[18, 62], [-68, 44], [78, 146], [-30, -74]];
    if (mode === 'timed') {
      for (let i = 0; i < 7; i++) { const p = randomChestSpot(55, 250); spawnChestAt(p.x, p.z); }
    } else {
      const nInit = Math.min(starts.length, mode === 'escort' ? 3 : 4);
      for (let i = 0; i < nInit; i++) spawnChestAt(starts[i][0], starts[i][1]);
      // bonus loot around the wreck
      const wreckSpots = [[-160, -44], [-181, -67], [-158, -66]];
      const nW = mode === 'escort' ? 1 : 2;
      for (let i = 0; i < nW; i++) spawnChestAt(wreckSpots[i][0], wreckSpots[i][1], true);
    }
    if (mode === 'adventure' || mode === 'daily') {
      const kinds = mode === 'daily' ? ['raider', 'sloop', 'gunship'] : ['sloop', 'raider', 'gunship'];
      spawnEnemy(kinds[0], -46, 122, { strafe: 1 });
      spawnEnemy(kinds[1], 132, 48, { strafe: -1 });
      spawnEnemy(kinds[2], -22, -142, { strafe: 1, hpMul: 0.95 });
    } else if (mode === 'endless') {
      startWave(1);
    } else if (mode === 'escort') {
      spawnEnemy('sloop', -34, 62, { targetAlly: true, cooldown: 3.2 });
      spawnEnemy('raider', 34, 36, { targetAlly: false, cooldown: 2.4 });
      ally.nextWave = 1;
    }
    targetIdx = -1;
  }

  // ---------------- modes / waves ----------------
  const ESCORT_WAVES = [
    { p: 0.0, list: [['sloop', true], ['raider', false]] },
    { p: 0.36, list: [['gunship', true], ['sloop', false]] },
    { p: 0.70, list: [['raider', true], ['sloop', true], ['sloop', false]] },
  ];
  function startWave(n) {
    wave = n; waveClearedPending = false; waveClearTimer = 0;
    const hpMul = 1 + (n - 1) * 0.10;
    if (n % 4 === 0) {
      bossSpawned = true; spawnBoss(1 + (Math.floor(n / 4) - 1) * 0.25, 1);
      spawnEnemy('sloop', 72, 150, { hpMul, strafe: 1 });
      spawnEnemy('sloop', -140, 100, { hpMul, strafe: -1 });
    } else {
      const count = Math.min(5, 1 + Math.floor((n + 1) * 0.72));
      const ringSpots = [[-60, 132], [128, 56], [-28, -136], [150, -50], [-150, 40], [50, 170]];
      for (let i = 0; i < count; i++) {
        const r = (n * 3 + i * 5) % 10;
        const kind = r < 4 ? 'sloop' : r < 8 ? 'raider' : 'gunship';
        const sp = ringSpots[(n + i * 2) % ringSpots.length];
        spawnEnemy(kind, sp[0] + (rng() - 0.5) * 26, sp[1] + (rng() - 0.5) * 26, { hpMul, strafe: i % 2 ? -1 : 1, dropBonus: (n >= 5 && kind === 'sloop') ? 1 : 0 });
      }
    }
    save = loadSave();
  }

  // ---------------- upgrades ----------------
  function checkTreasureWin() {
    if (state !== 'playing') return;
    if ((mode === 'adventure' || mode === 'daily') && treasure >= goal) triggerWin('treasure');
  }
  function collectChest(ch) {
    const t = time; const wy = waveHeight(ch.x, ch.z, t);
    ch.active = false; ch.group.visible = false;
    const timing = mode === 'timed';
    treasure = Math.min(999, treasure + 1);
    player.health = Math.min(player.maxHealth, player.health + 8 + mods.healBonus);
    if (mode === 'escort' && ally.active && !ally.sinking) ally.health = Math.min(ally.maxHealth, ally.health + 8);
    pickupFlash = 1; healFlash = Math.max(healFlash, 0.6); hintSpecialShown = hintSpecialShown;
    fx.burstPickup({ x: ch.x, y: wy + 1.2, z: ch.z }); audio.play('pickup');
    chestsSinceUpgrade++;
    if (chestsSinceUpgrade >= 3) { chestsSinceUpgrade = 0; pendingUpgrades = Math.min(4, pendingUpgrades + 1); }
    if (mode === 'endless') waveClearedPending = waveClearedPending; // no-op
    spawnTimer = 0.1;
    if (mode === 'adventure' || mode === 'daily') { spawnBossIfNeeded(); checkTreasureWin(); }
  }
  function chooseUpgrade(index) {
    if (state !== 'upgrade') return false;
    const id = upgradeChoices[index]; if (!id) return false;
    applyUpgrade(id);
    pendingUpgrades = Math.max(0, pendingUpgrades - 1);
    upgradeFlashHack(); audio.play('upgrade');
    if (pendingUpgrades > 0 && spawnUpgradeChoices()) { /* next choice */ }
    else { upgradeChoices = []; state = 'playing'; player.cooldown = Math.min(player.cooldown, 0.3); }
    return true;
  }
  function upgradeFlashHack() { pickupFlash = Math.max(pickupFlash, 0.8); shake = Math.max(shake, 0.25); }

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
  function setAutoAim(v) { autoAim = !!v; }
  function toggleAutoAim() { autoAim = !autoAim; return autoAim; }
  function pause() { if (state === 'playing') { prevState = 'playing'; state = 'paused'; audio.play('pickup'); return true; } return false; }
  function resume() { if (state === 'paused') { state = 'playing'; return true; } return false; }
  function togglePause() { return state === 'paused' ? resume() : pause(); }
  function openMenu() { setupMenuScene(); return true; }
  function restart() { if (mode) resetRun(); else startMode(0); }
  function tryRestart() { if (state !== 'won' && state !== 'lost') return false; if (stateAge < 0.55) return false; resetRun(); return true; }

  // ---------------- main per-frame update ----------------
  function update(dt, t, pointScale) {
    time = t;
    fx.update(dt, t, pointScale);
    if (state === 'paused' || state === 'upgrade') return;
    enemyFactory.updateVisual(wreckInst, t);

    if (state === 'menu') {
      // ambient menu scene: ship idles in place, gulls & sea continue around it
      const wy = waveHeight(0, 0, t);
      player.y = damp(player.y, wy * 0.85, 2.2, dt);
      player.roll = damp(player.roll, -0.035 + 0.025 * Math.sin(t * 0.53), 1.6, dt);
      player.pitch = damp(player.pitch, 0.006 * Math.sin(t * 0.7), 1.6, dt);
      player.x = 0; player.z = 0; player.heading = 0;
      ship.group.position.set(0, player.y, 0); ship.group.rotation.set(player.pitch, 0.10 + 0.08 * Math.sin(t * 0.12), player.roll);
      ship.update(t, dt);
      return;
    }

    stateAge += dt; runClock += dt; if (state === 'playing') runTime += dt;
    upgradeBanner *= Math.exp(-2.5 * dt);
    damageFlash *= Math.exp(-2.1 * dt); pickupFlash *= Math.exp(-3.6 * dt); hitFlash *= Math.exp(-6.5 * dt); fireFlash *= Math.exp(-6.0 * dt); healFlash *= Math.exp(-4 * dt);
    if (shotFlashTimer > 0) shotFlashTimer -= dt;
    shake *= Math.exp(-5.2 * dt); if (shake < 0.001) shake = 0;
    player.cooldown = Math.max(0, player.cooldown - dt); player.chainCd = Math.max(0, player.chainCd - dt); player.grapeCd = Math.max(0, player.grapeCd - dt);
    boundaryCD -= dt; collideCD -= dt; shipCollideCD -= dt;
    {
      const hintTarget = (state === 'playing' && stateAge < 22 && !(hintState.steer && hintState.throttle && hintState.fire)) ? 1 : 0;
      hintAlphaCur = damp(hintAlphaCur, hintTarget, hintTarget ? 8 : 2.4, dt);
      if (hintEnemyTimer > 0) hintEnemyTimer -= dt;
    }
    // wind (world angle, 0 = +Z)
    const storminess = weatherEnv.storm || 0;
    windAngle = 0.34 * Math.sin(t * 0.045 + 1.3) + 0.22 * Math.sin(t * 0.105 + 0.4) + 0.52 * storminess;
    const moving = state === 'playing';
    if (moving) {
      const steerInput = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
      player.rudderT = steerInput; if (steerInput !== 0) hintState.steer = true;
      if (keys.up) { player.throttleT = clamp(player.throttleT + 0.72 * dt, 0.08, 1); hintState.throttle = true; }
      if (keys.down) { player.throttleT = clamp(player.throttleT - 0.85 * dt, 0.08, 1); hintState.throttle = true; }
    } else { player.rudderT = 0; player.throttleT = state === 'lost' ? 0.05 : 0.32; }
    player.throttle = damp(player.throttle, player.throttleT, 2.8, dt);
    player.rudder = damp(player.rudder, player.rudderT, 4.2 * mods.rudderMult, dt);
    const align = Math.cos(player.heading - windAngle);
    const windFactor = Math.max(0.42, lerp(0.62, 1.30, align * 0.5 + 0.5) * (1 + 0.09 * storminess) + mods.windBonus);
    const speedTarget = state === 'lost' ? 0.8 : lerp(2.0, 10.0, player.throttle) * windFactor * mods.speedMult;
    player.speed = damp(player.speed, speedTarget, state === 'lost' ? 0.8 : 1.4, dt);
    if (state === 'playing') {
      player.heading += player.rudder * 0.62 * (0.38 + 0.62 * player.throttle) * clamp(player.speed / 5.2, 0.45, 1.25) * mods.turnMult * dt;
      if (mods.regen > 0) player.health = Math.min(player.maxHealth, player.health + mods.regen * dt);
    }
    let fx_ = Math.sin(player.heading), fz_ = Math.cos(player.heading);
    if (state !== 'lost') { player.x += fx_ * player.speed * dt; player.z += fz_ * player.speed * dt; }

    // boundary & island collisions
    if (state === 'playing') {
      const rr = Math.hypot(player.x, player.z);
      if (rr > ARENA_R - 3.5) {
        const nx = player.x / rr, nz = player.z / rr;
        player.x = nx * (ARENA_R - 3.5); player.z = nz * (ARENA_R - 3.5);
        const phi = Math.atan2(nx, nz), d = wrapAngle(player.heading - phi), outward = Math.cos(d);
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
          const nx = dx / d, nz = dz / d; player.x = c.x + nx * minD; player.z = c.z + nz * minD;
          const inward = fx_ * nx + fz_ * nz;
          if (collideCD <= 0 && inward < -0.12) {
            collideCD = 1.0; damagePlayer(9 * mods.collisionResist, { x: c.x, z: c.z }); shake = Math.max(shake, 0.85); player.speed *= 0.42;
            const phi = Math.atan2(nx, nz), dh = wrapAngle(player.heading - phi); player.heading = phi + (dh >= 0 ? Math.PI / 2 : -Math.PI / 2);
          }
          player.speed *= Math.pow(0.45, dt);
        }
      }
    }
    if (ally.active && !ally.sinking) {
      const adx = player.x - ally.x, adz = player.z - ally.z, ad = Math.hypot(adx, adz), minA = 23;
      if (ad < minA && ad > 0.01) { const nx = adx / ad, nz = adz / ad, push = minA - ad; player.x += nx * push * 0.6; player.z += nz * push * 0.6; ally.x -= nx * push * 0.4; ally.z -= nz * push * 0.4; player.speed *= Math.pow(0.8, dt); }
    }
    fx_ = Math.sin(player.heading); fz_ = Math.cos(player.heading);

    // ship buoyancy & transform
    {
      const L = 9.8, Hw = 3.2;
      const hC = waveHeight(player.x, player.z, t);
      const hB = waveHeight(player.x + fx_ * L, player.z + fz_ * L, t), hS = waveHeight(player.x - fx_ * L, player.z - fz_ * L, t);
      const rxv = Math.cos(player.heading), rzv = -Math.sin(player.heading);
      const hR = waveHeight(player.x + rxv * Hw, player.z + rzv * Hw, t), hL = waveHeight(player.x - rxv * Hw, player.z - rzv * Hw, t);
      if (state === 'lost' && loseReason !== 'ally') {
        sinkT += dt; const sp = Math.min(1, sinkT / 4.5);
        player.y = hC * 0.6 - sp * sp * 7.5; player.roll = damp(player.roll, 0.52 + sp * 0.25, 1.4, dt); player.pitch = damp(player.pitch, -0.18 + Math.sin(t * 1.2) * 0.05, 1.4, dt); player.heave = player.y;
      } else {
        player.heave = damp(player.heave, hC * 0.95, 3.4, dt);
        player.pitch = damp(player.pitch, -(hB - hS) / (2 * L) * 1.02 + 0.006 * Math.sin(t * 0.7) + (player.throttle - 0.5) * 0.012, 2.7, dt);
        player.roll = damp(player.roll, (hR - hL) / (2 * Hw) * 0.95 - 0.035 + 0.02 * Math.sin(t * 0.53 + 0.4) + player.rudder * 0.16 * clamp(player.speed / 8, 0, 1.2), 2.6, dt);
        player.y = player.heave;
      }
      player.x = clamp(player.x, -ARENA_R - 2, ARENA_R + 2); player.z = clamp(player.z, -ARENA_R - 2, ARENA_R + 2);
      ship.group.position.set(player.x, player.y, player.z); ship.group.rotation.set(player.pitch, player.heading, player.roll);
      ship.update(t, dt);
    }

    // chests & spawning
    if (state === 'playing') {
      for (const ch of chests) {
        if (!ch.active) continue;
        const dx = ch.x - player.x, dz = ch.z - player.z;
        if (dx * dx + dz * dz < 8.2 * 8.2) collectChest(ch);
      }
      spawnTimer -= dt;
      let active = 0; for (const ch of chests) if (ch.active) active++;
      const want = modeDef.targets.chest;
      if (active < want && spawnTimer <= 0 && chests.filter(c => !c.active).length > 0) {
        if (mode === 'timed') { const p = randomChestSpot(50, 250); spawnChestAt(p.x, p.z); }
        else spawnRandomChest(70, 250);
        spawnTimer = 0.25;
      }
      // timed mode countdown
      if (mode === 'timed') {
        timedLeft -= dt;
        if (timedLeft <= 0) { timedLeft = 0; triggerWin('time'); }
      }
      updateSeaObjects(dt, t);
    } else if (state !== 'menu') {
      for (const ch of chests) if (ch.active) { const wy = waveHeight(ch.x, ch.z, t); ch.y = wy + 1.05; ch.group.position.set(ch.x, wy + 0.35 + Math.sin(t * 1.6 + ch.seed) * 0.28, ch.z); ch.group.rotation.set(Math.sin(t * 1.1 + ch.seed) * 0.06, t * 0.5 + ch.seed, Math.sin(t * 0.9 + ch.seed * 2.0) * 0.07); }
      if (state === 'won' || state === 'lost' || state === 'paused' || state === 'upgrade') updateWhirlVisualsOnly(t);
    }
    for (const ch of chests) {
      if (!ch.active) continue;
      const wy = waveHeight(ch.x, ch.z, t); ch.y = wy + 1.05;
      ch.group.position.set(ch.x, wy + 0.35 + Math.sin(t * 1.6 + ch.seed) * 0.28, ch.z);
      ch.group.rotation.set(Math.sin(t * 1.1 + ch.seed) * 0.06, t * 0.5 + ch.seed, Math.sin(t * 0.9 + ch.seed * 2.0) * 0.07);
      ch.glow.scale.setScalar(5.8 + Math.sin(t * 3.0 + ch.seed) * 0.8);
      ch.beam.scale.set(1 + 0.08 * Math.sin(t * 2.0 + ch.seed), 1, 1 + 0.08 * Math.sin(t * 2.0 + ch.seed));
    }

    // enemies + ally
    if (state === 'playing' || state === 'won' || state === 'lost') {
      updateAlly(dt, t);
      updateEnemies(dt, t);
    }
    handleBalls();

    // endless mode: next wave once the arena is clear
    if (mode === 'endless' && state === 'playing') {
      const anyAlive = enemies.some(e => e.alive);
      if (anyAlive) waveDelay = 1.8;
      else {
        waveDelay -= dt;
        if (waveDelay <= 0) {
          wave++;
          pendingUpgrades = Math.min(4, pendingUpgrades + 1);
          startWave(wave); waveDelay = 1.8;
        }
      }
    }

    // win/lose timelines
    if (state === 'won') {
      fireworkTimer -= dt;
      if (fireworkTimer <= 0) {
        fireworkTimer = 0.45 + rng() * 0.25; fireworkSide = (fireworkSide + 1) % 3;
        const a = rng() * Math.PI * 2, r = 16 + rng() * 26;
        fx.burstFirework({ x: player.x + Math.cos(a) * r, y: 20 + rng() * 14, z: player.z + Math.sin(a) * r + 8 }, fireworkSide !== 1);
      }
    }
    if (state === 'lost' && sinkT > 0.2 && sinkT < 2.2 && Math.random() < dt * 3.2) fx.burstSplash({ x: player.x + (rng() - 0.5) * 14, y: waveHeight(player.x, player.z, t) + 0.2, z: player.z + (rng() - 0.5) * 18 }, 1.3);
    if (state !== 'playing' && stateAge > 0.5 && Math.random() < dt * 1.0) audio.play(state === 'won' ? 'pickup' : 'splash');

    // upgrade choice interrupt
    if (state === 'playing' && pendingUpgrades > 0 && !upgradeCooldownTimer) {
      if (spawnUpgradeChoices()) { upgradeCooldownTimer = 0.01; }
    }
    if (upgradeCooldownTimer > 0) upgradeCooldownTimer -= dt;

    // target selection for HUD
    targetIdx = -1; let bd = 112, bi = 0;
    for (let i = 0; i < enemies.length; i++) { const e = enemies[i]; if (!e.alive || e.sinking) continue; const dd = Math.hypot(e.x - player.x, e.z - player.z) - (e.isBoss ? 8 : 0); if (dd < bd) { bd = dd; targetIdx = i; } }
  }
  let upgradeCooldownTimer = 0, shotFlashTimer = 0;
  let weatherEnv = { storm: 0, night: 0 };
  function updateWhirlVisualsOnly(t) { for (const w of whirlpools) w.update(t, waveHeight(w.x, w.z, t)); }

  function updateAlly(dt, t) {
    if (!ally.active) return;
    if (ally.sinking) {
      ally.sinkT += dt; ally.groupY = -ally.sinkT * 1.4; allyVisual.group.position.set(ally.x, waveHeight(ally.x, ally.z, t) - ally.sinkT * 1.2, ally.z);
      allyVisual.group.rotation.set(0.2, ally.heading, 0.62 + ally.sinkT * 0.08); enemyFactory.updateVisual(allyVisual, t);
      if (ally.sinkT > 4.2) { ally.active = false; allyVisual.group.visible = false; }
      return;
    }
    if (!ally.finished) {
      const wp = ally.path[Math.min(ally.wpi, ally.path.length - 1)];
      const dx = wp.x - ally.x, dz = wp.z - ally.z, dist = Math.hypot(dx, dz);
      if (dist < 4.5) {
        if (ally.wpi >= ally.path.length - 1) { ally.finished = true; ally.progress = 1; if (state === 'playing') triggerWin('escort'); }
        else ally.wpi++;
      } else {
        const desired = Math.atan2(dx, dz); let da = wrapAngle(desired - ally.heading);
        ally.heading += clamp(da, -0.62 * dt, 0.62 * dt);
      }
      if (state === 'playing' || state === 'won') {
        const sp = ally.finished ? 1.2 : ally.speed;
        ally.x += Math.sin(ally.heading) * sp * dt; ally.z += Math.cos(ally.heading) * sp * dt;
      }
      // progress along path
      let remain = Math.hypot(wp.x - ally.x, wp.z - ally.z);
      for (let i = ally.wpi + 1; i < ally.path.length; i++) remain += ally.segLens[i];
      ally.progress = clamp(1 - remain / ally.totalLen, 0, 1);
      ally.velX = Math.sin(ally.heading) * ally.speed; ally.velZ = Math.cos(ally.heading) * ally.speed;
    } else { ally.velX = 0; ally.velZ = 0; }
    // buoyancy & pose
    const ffx = Math.sin(ally.heading), ffz = Math.cos(ally.heading);
    const wy = waveHeight(ally.x, ally.z, t), wyB = waveHeight(ally.x + ffx * 8, ally.z + ffz * 8, t), wyS = waveHeight(ally.x - ffx * 8, ally.z - ffz * 8, t);
    ally.heave = damp(ally.heave, wy * 0.95, 3.3, dt); ally.pitch = damp(ally.pitch, -(wyB - wyS) / 16 * 0.9, 2.4, dt);
    ally.roll = damp(ally.roll, -0.04 + 0.025 * Math.sin(t * 0.5), 2.2, dt); ally.y = ally.heave;
    allyVisual.group.position.set(ally.x, ally.y, ally.z); allyVisual.group.rotation.set(ally.pitch, ally.heading, ally.roll);
    enemyFactory.updateVisual(allyVisual, t);
    if (ally.hitFlash > 0) ally.hitFlash = Math.max(0, ally.hitFlash - dt * 4);
    // escort wave spawning
    if (mode === 'escort' && state === 'playing' && ally.nextWave < ESCORT_WAVES.length && ally.progress >= ESCORT_WAVES[ally.nextWave].p) {
      const wv = ESCORT_WAVES[ally.nextWave++];
      let k = 0;
      for (const [kind, targetAlly] of wv.list) {
        // spawn ahead along path, to the sides
        const aheadZ = Math.min(265, ally.z + 46 + k * 14), side = (k % 2 ? 1 : -1) * (42 + k * 10);
        const sx = clamp(ally.x + side, -ARENA_R + 25, ARENA_R - 25), sz = clamp(aheadZ, -ARENA_R + 25, ARENA_R - 25);
        spawnEnemy(kind, sx, sz, { targetAlly, hpMul: 1.05, dropBonus: 0 });
        k++;
      }
      audio.play('boss');
    }
  }

  function updateEnemies(dt, t) {
    for (const e of enemies) {
      if (!e.alive) continue;
      if (e.isBoss) { updateBoss(e, dt, t); continue; }
      if (e.sinking) {
        e.sinkT += dt; const sp = Math.min(1, e.sinkT / 3.2);
        e.y -= dt * (0.6 + sp * 2.2); e.roll = damp(e.roll, 0.58, 1.1, dt); e.pitch = damp(e.pitch, 0.24 * Math.sin(e.sinkT * 1.1 + e.seed), 1.2, dt);
        e.hitFlash *= Math.exp(-5 * dt); e.fireFlash *= Math.exp(-6 * dt);
        e.group.position.set(e.x, e.y, e.z); e.group.rotation.set(e.pitch, e.heading, e.roll);
        enemyFactory.updateVisual(e.visual.inst, t);
        if (Math.random() < dt * 5.0) fx.burstSplash({ x: e.x + (rng() - .5) * 9, y: waveHeight(e.x, e.z, t) + 0.2, z: e.z + (rng() - .5) * 9 }, 0.8);
        if (e.sinkT > 3.8) { e.alive = false; e.sinking = false; removeEnemyVisual(e); }
        continue;
      }
      if (e.slow > 0) { e.slow -= dt; if (e.slow < 0) e.slow = 0; }
      const slowF = e.slow > 0 ? 0.45 : 1;
      if (e.burn > 0 && state === 'playing') {
        e.burn -= dt; damageEnemy(e, e.burnDps * dt, player, null);
        if (Math.random() < dt * 10) fx.burstHit({ x: e.x + (rng() - .5) * 4, y: 4 + rng() * 4, z: e.z + (rng() - .5) * 4 }, false);
        if (!e.alive || e.sinking) continue;
      }
      const tInfo = targetInfo(e);
      let dx = tInfo.x - e.x, dz = tInfo.z - e.z;
      const dist = Math.hypot(dx, dz) || 0.001;
      let dirx, dirz;
      const chaseDist = 54 * Math.sqrt(e.scale), retreat = 36 * Math.sqrt(e.scale);
      if (state !== 'playing') { dirx = dx / dist * (dist > 50 ? 1 : 0); dirz = dz / dist * (dist > 50 ? 1 : 0); }
      else if (dist > chaseDist) { dirx = dx / dist; dirz = dz / dist; }
      else if (dist < retreat) { dirx = -dx / dist; dirz = -dz / dist; }
      else { dirx = (-dz / dist) * e.strafeSign + (dx / dist) * 0.30; dirz = (dx / dist) * e.strafeSign + (dz / dist) * 0.30; const l = Math.hypot(dirx, dirz) || 1; dirx /= l; dirz /= l; }
      const er = Math.hypot(e.x, e.z);
      if (er > 246) { dirx += -e.x / er * 2.0; dirz += -e.z / er * 2.0; }
      for (const c of world.colliders) {
        if (c.x === e.x && c.z === e.z) continue;
        const cdx = e.x - c.x, cdz = e.z - c.z, cd = Math.hypot(cdx, cdz) || 1, safe = c.r + 16 + 8 * e.scale;
        if (cd < safe) { const str = (safe - cd) / 23; dirx += (cdx / cd) * str * 2.8; dirz += (cdz / cd) * str * 2.8; }
      }
      for (const o of enemies) {
        if (o === e || !o.alive || o.sinking || o.isBoss) continue;
        const odx = e.x - o.x, odz = e.z - o.z, od = Math.hypot(odx, odz) || 1, sepMin = 22 * (e.scale + o.scale) * 0.5;
        if (od < sepMin) { dirx += (odx / od) * (sepMin - od) / sepMin * 1.8; dirz += (odz / od) * (sepMin - od) / sepMin * 1.8; }
      }
      if (mode === 'escort' && ally.active && !ally.sinking) {
        const adx = e.x - ally.x, adz = e.z - ally.z, ad = Math.hypot(adx, adz) || 1, safeA = 20 * (0.6 + e.scale * 0.4);
        if (ad < safeA) { dirx += (adx / ad) * (safeA - ad) / safeA * 2.5; dirz += (adz / ad) * (safeA - ad) / safeA * 2.5; }
      }
      const targetAng = Math.atan2(dirx, dirz);
      if (Math.hypot(dirx, dirz) > 0.05) { const da = wrapAngle(targetAng - e.heading); e.heading += clamp(da, -1, 1) * e.turnRate * slowF * dt; }
      e.enraged = e.health < e.maxHealth * 0.45;
      const baseSp = state === 'playing' ? (dist > chaseDist ? e.stats.speed * (e.enraged ? 1.16 : 1) : e.stats.speed * 0.68) : (dist > 50 ? 2.0 : 0.3);
      const chase = baseSp * slowF * (e.burn > 0 ? 0.9 : 1);
      e.speed = damp(e.speed, chase, 0.9, dt);
      if (state === 'won') e.speed = damp(e.speed, 0.4, 0.6, dt);
      e.velX = Math.sin(e.heading) * e.speed; e.velZ = Math.cos(e.heading) * e.speed;
      e.x += e.velX * dt; e.z += e.velZ * dt;
      const er2 = Math.hypot(e.x, e.z);
      if (er2 > ARENA_R - 12) { const nx = e.x / er2, nz = e.z / er2; e.x = nx * (ARENA_R - 12); e.z = nz * (ARENA_R - 12); e.heading += wrapAngle(Math.atan2(-nx, -nz) - e.heading) * Math.min(1, dt * 2); }
      for (const c of world.colliders) {
        const cdx = e.x - c.x, cdz = e.z - c.z, cd = Math.hypot(cdx, cdz), md = c.r + 8 * e.scale;
        if (cd < md && cd > 0.01) { e.x = c.x + cdx / cd * md; e.z = c.z + cdz / cd * md; }
      }
      // buoyancy & pose
      const ffx = Math.sin(e.heading), ffz = Math.cos(e.heading);
      const eh = waveHeight(e.x, e.z, t), ehB = waveHeight(e.x + ffx * 8, e.z + ffz * 8, t), ehS = waveHeight(e.x - ffx * 8, e.z - ffz * 8, t);
      const erx = Math.cos(e.heading), erz = -Math.sin(e.heading);
      const ehR = waveHeight(e.x + erx * 2.8, e.z + erz * 2.8, t), ehL = waveHeight(e.x - erx * 2.8, e.z - erz * 2.8, t);
      e.heave = damp(e.heave, eh * 0.95, 3.2, dt);
      e.pitch = damp(e.pitch, -(ehB - ehS) / 16 * 0.9 + 0.008 * Math.sin(t * 0.8 + e.seed), 2.5, dt);
      const turnHeel = clamp(wrapAngle(targetAng - e.heading), -1, 1) * 0.12;
      e.roll = damp(e.roll, (ehR - ehL) / 5.6 * 0.9 - 0.03 + turnHeel + 0.025 * Math.sin(t * 0.6 + e.seed), 2.4, dt);
      e.y = e.heave;
      e.group.position.set(e.x, e.y, e.z); e.group.rotation.set(e.pitch, e.heading, e.roll);
      e.hitFlash *= Math.exp(-5.5 * dt); e.fireFlash *= Math.exp(-6 * dt);
      enemyFactory.updateVisual(e.visual.inst, t);
      // soft separation from player
      if (state !== 'lost') {
        const SEP = 20 + 5.5 * e.scale, HIT = SEP - 3;
        if (dist < SEP) {
          const nx = dx / dist, nz = dz / dist, push = SEP - dist;
          e.x -= nx * push * 0.62; e.z -= nz * push * 0.62; player.x += nx * push * 0.38; player.z += nz * push * 0.38;
          player.speed *= Math.pow(0.72, dt);
          e.contactCd -= dt;
          if (state === 'playing' && dist < HIT && e.contactCd <= 0) {
            e.contactCd = 1.1;
            damagePlayer(e.stats.ram * mods.collisionResist, { x: e.x, z: e.z }); e.health -= 6 + mods.ramBonus; e.hitFlash = 1; shake = Math.max(shake, 0.8);
            audio.play('hit'); fx.burstHit({ x: (e.x + player.x) * 0.5, y: 3.2, z: (e.z + player.z) * 0.5 }, true);
            if (e.health <= 0) sinkEnemy(e);
          }
        }
      }
      // enemy fire
      e.contactCd -= dt * 0; e.cooldown -= dt;
      if (state === 'playing') {
        if (!hintEnemyShown && dist < 90) { hintEnemyShown = true; hintEnemyTimer = 4; }
        if (e.cooldown <= 0 && dist < 82 && dist > 12) {
          if (mode === 'escort' && ally.active && !ally.sinking && e.targetAlly) enemyFire(e, { x: ally.x + (ally.velX || 0) * 0.2, z: ally.z + (ally.velZ || 0) * 0.2, velX: ally.velX, velZ: ally.velZ, isAlly: true });
          else enemyFire(e, { x: player.x, z: player.z, velX: Math.sin(player.heading) * player.speed, velZ: Math.cos(player.heading) * player.speed });
        }
      }
    }
  }
  function targetInfo(e) {
    if (mode === 'escort' && ally.active && !ally.sinking && !ally.finished) {
      if (e.targetAlly) return { x: ally.x, z: ally.z, isAlly: true };
      const da = Math.hypot(ally.x - e.x, ally.z - e.z), dp = Math.hypot(player.x - e.x, player.z - e.z);
      if (da < dp * 0.65) return { x: ally.x, z: ally.z, isAlly: true };
    }
    return { x: player.x, z: player.z, isAlly: false };
  }

  function updateBoss(e, dt, t) {
    if (e.sinking) {
      e.sinkT += dt; const k = Math.min(1, e.sinkT / 5.0);
      e.y = -k * k * 9.0; e.x = e.x; e.roll = k * 0.22;
      fort.group.position.set(e.x, e.y, e.z); fort.group.rotation.set(e.pitch || 0, e.heading, e.roll || 0); fort.update(t);
      if (Math.random() < dt * 5) { const a = rng() * 6.28, rr = 4 + rng() * 10; fx.burstExplosion({ x: e.x + Math.cos(a) * rr, y: 4 + rng() * 14 + e.y, z: e.z + Math.sin(a) * rr }); }
      if (e.sinkT > 5.2) { e.alive = false; e.sinking = false; fort.group.visible = false; if (bossRef === e) bossRef = null; }
      return;
    }
    // face the player slowly
    const desired = Math.atan2(player.x - e.x, player.z - e.z);
    e.heading += wrapAngle(desired - e.heading) * Math.min(1, dt * 0.8);
    e.y = Math.sin(t * 0.6) * 0.25 + waveHeight(e.x, e.z, t) * 0.15;
    fort.group.position.set(e.x, e.y, e.z); fort.group.rotation.set(0, e.heading, Math.sin(t * 0.45) * 0.018);
    fort.update(t);
    e.hitFlash *= Math.exp(-5 * dt); e.fireFlash *= Math.exp(-6 * dt);
    if (state !== 'playing') return;
    e.cooldown -= dt;
    const ratio = e.health / e.maxHealth; e.phase = ratio > 0.66 ? 1 : ratio > 0.33 ? 2 : 3;
    const dist = Math.hypot(player.x - e.x, player.z - e.z);
    if (e.cooldown <= 0 && dist < 150) bossFire(e);
    if (mode === 'adventure' || mode === 'daily' || mode === 'endless') { /* no op */ }
  }

  // ---------------- HUD data ----------------
  function hudData(camFwd, camRight) {
    return {
      t: time, state, stateAge, mode, modeIndex: MODE_INFO.findIndex(m => m.id === mode), MODE_INFO, goal, treasure, wave, timedLeft, timedTotal, runTime,
      windAngle, aimMode: autoAim,
      enemies, targetIdx, chests, barrels, mines, castaways, whirlpools, wreck: WRECK_POS, ally,
      player: { x: player.x, y: player.y, z: player.z, heading: player.heading, health: player.health, maxHealth: player.maxHealth, throttle: player.throttle, throttleT: player.throttleT, rudder: player.rudder, cooldown: player.cooldown, cooldownMax: player.cooldownMax, chainCd: player.chainCd, chainCdMax: player.chainCdMax, grapeCd: player.grapeCd, grapeCdMax: player.grapeCdMax, speed: player.speed },
      keys, hitFlash, pickupFlash, damageFlash, damageDir, healFlash, specialFlash, fireFlash, upgradeBanner,
      hintState, hintAlpha: hintAlphaCur, hintEnemy: hintEnemyTimer > 0 ? hintEnemyTimer : 0,
      upgradeChoices, runUpgrades, pendingUpgrades, autoAim, bossActive: !!bossRef,
      medals: save.medals, newMedals, runSummary, saveSummary: { bestTreasure: save.bestTreasure, bestTimed: save.bestTimed, bestEndlessWave: save.bestEndlessWave, bestDaily: save.bestDaily, bestEscortHp: save.bestEscortHp, wins: save.wins, runs: save.runs, totalSunk: save.totalSunk },
      mapIslands: world.mapIslands, camFwd, camRight,
    };
  }

  function menuAmbient(dt, t) {
    // when game is not updating due to pause/upgrade no-op needed; main calls this in menu via update already
  }

  // init: show clean menu scene
  setupMenuScene();

  return {
    update, startMode, restart, reset: restart, tryRestart, openMenu,
    fire: fireNormal, fireSide: (side) => fireNormal(side), fireChain, fireGrape,
    chooseUpgrade, setKey, setAutoAim, toggleAutoAim, pause, resume, togglePause, hudData,
    setWeatherEnv: (env) => { weatherEnv = env; },
    get player() { return player; },
    get state() { return state; },
    get stateAge() { return stateAge; },
    get mode() { return mode; },
    get modeIndex() { return MODE_INFO.findIndex(m => m.id === mode); },
    get shake() { return shake; },
    get treasure() { return treasure; },
    get enemies() { return enemies; },
    get chests() { return chests; },
    get cooldown() { return player.cooldown; },
    get runSummary() { return runSummary; },
    get runClock() { return runClock; },
    get autoAim() { return autoAim; },
    get ally() { return ally; },
    enemyTris: enemyFactory.tris, GOAL: 10, ARENA_R,
    debug: {
      damage: (n) => damagePlayer(n, { x: player.x + 10, z: player.z + 6 }),
      killAll: () => { for (const e of enemies.slice()) if (e.alive && !e.sinking) sinkEnemy(e); },
      killEnemy: (i) => { const e = enemies[i]; if (e && e.alive && !e.sinking) { e.health = 0; sinkEnemy(e); } },
      addTreasure: (n) => { treasure = Math.max(0, treasure + n); if (mode === 'timed') timedLeft = Math.min(timedLeft, 3); if (mode === 'adventure' || mode === 'daily') { spawnBossIfNeeded(); checkTreasureWin(); } },
      pendingUpgrade: () => { pendingUpgrades = Math.min(4, pendingUpgrades + 1); },
      spawnBoss: () => { if (!bossRef) { bossSpawned = true; spawnBoss(1, 1); } },
      forceUpgrade: () => { if (state === 'playing' && spawnUpgradeChoices()) { upgradeCooldownTimer = 0.1; return true; } return false; },
      forceStormBoss: () => { spawnBoss(0.25, 1); },
      grantUpgrade: (id) => applyUpgrade(id),
      setAllyProgress: (p) => { ally.wpi = Math.min(ally.path.length - 1, p); },
      damageAlly: (n) => { ally.health = Math.max(0, ally.health - n); if (ally.health <= 0 && state === 'playing') triggerLose('ally'); },
      setRunClock: (n) => { runClock = n; },
      hurtEnemy: (i, n) => { const e = enemies[i]; if (e && e.alive && !e.sinking) damageEnemy(e, n, player, null); },
      hurtBoss: (n) => { if (bossRef && bossRef.alive && !bossRef.sinking) damageEnemy(bossRef, n, player, null); },
      collectNearestChest: () => { const c = chests.find(x => x.active); if (c) { player.x = c.x; player.z = c.z; } },
      hazardInfo: () => ({ barrels: barrels.filter(b => b.active).map(b => ({ x: b.x, z: b.z })), mines: mines.filter(m => m.active).map(m => ({ x: m.x, z: m.z })), castaways: castaways.filter(c => c.active).map(c => ({ x: c.x, z: c.z })) }),
      finishEscort: () => { if (ally.active) { ally.x = ally.path[ally.path.length - 1].x; ally.z = ally.path[ally.path.length - 1].z; ally.finished = true; ally.progress = 1; if (state === 'playing') triggerWin('escort'); } },
      triggerWin: (r = 'treasure') => triggerWin(r), triggerLose: (r = 'ship') => triggerLose(r),
      stateInfo: () => ({ state, mode, goal, treasure, wave, timedLeft, pendingUpgrades, upgradeChoices: upgradeChoices.slice(), runUpgrades: { ...runUpgrades }, mods: { ...mods }, autoAim, chainCd: player.chainCd, grapeCd: player.grapeCd, cooldown: player.cooldown, health: player.health, maxHealth: player.maxHealth, ally: { active: ally.active, x: +ally.x.toFixed(1), z: +ally.z.toFixed(1), health: +ally.health.toFixed(1), progress: +ally.progress.toFixed(2), finished: ally.finished, wpi: ally.wpi }, enemies: enemies.map(e => ({ kind: e.kind, x: +e.x.toFixed(1), z: +e.z.toFixed(1), health: +e.health.toFixed(1), alive: e.alive, sinking: e.sinking, phase: e.phase || 0, isBoss: !!e.isBoss })), chestsActive: chests.filter(c => c.active).length, whirlpools: whirlpools.map(w => ({ x: +w.x.toFixed(1), z: +w.z.toFixed(1) })), barrels: barrels.filter(b => b.active).length, mines: mines.filter(m => m.active).length, castaways: castaways.filter(c => c.active).length, save, runSummary }),
    },
  };
}
