import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';

import { createSky } from './sky.js';
import { createOcean } from './ocean.js';
import { createPirateShip } from './ship.js';
import { createWorld, ARENA_R } from './world.js';
import { createCombatFX } from './fx.js';
import { createAudio } from './audio.js';
import { createHud } from './hud.js';
import { createGame } from './game.js';
import { clamp, damp, smoothstep } from './utils.js';

const SUN_DIR = new THREE.Vector3(-0.46, 0.050, 0.885).normalize();
const HERO = { theta: 2.36, phi: 1.452, r: 58.5, ty: 13.8, tz: 0.6 };
const UP = new THREE.Vector3(0, 1, 0);

const canvas = document.getElementById('stage');
const hudCanvas = document.getElementById('hud');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.98;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x38234c, 0.00062);
const camera = new THREE.PerspectiveCamera(42, 1, 0.25, 3600);

// ---------- sky + ocean ----------
const sky = createSky(SUN_DIR, 0);
scene.add(sky);
const ocean = createOcean(SUN_DIR);
scene.add(ocean.mesh);

// ---------- lights ----------
const sunLight = new THREE.DirectionalLight(0xffa35c, 3.3);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(2048, 2048);
sunLight.shadow.camera.left = -27; sunLight.shadow.camera.right = 27;
sunLight.shadow.camera.top = 33; sunLight.shadow.camera.bottom = -23;
sunLight.shadow.camera.near = 10; sunLight.shadow.camera.far = 240;
sunLight.shadow.bias = -0.0006;
sunLight.shadow.normalBias = 0.06;
scene.add(sunLight); scene.add(sunLight.target);
const hemi = new THREE.HemisphereLight(0x7c8bd6, 0x6a3a2a, 1.15);
scene.add(hemi);
const fillLight = new THREE.DirectionalLight(0xa9b6ee, 3.0);
scene.add(fillLight); scene.add(fillLight.target);

function makeEnvironment() {
  const envScene = new THREE.Scene();
  const envSky = createSky(SUN_DIR, 0);
  envSky.material.uniforms.uEnvMode.value = 1.0;
  envSky.scale.setScalar(0.01);
  envScene.add(envSky);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(envScene, 0.03, 0.1, 60);
  pmrem.dispose();
  envSky.geometry.dispose(); envSky.material.dispose();
  return rt.texture;
}
scene.environment = makeEnvironment();
scene.environmentIntensity = 0.95;

// ---------- world, ship, game systems ----------
const ship = createPirateShip(SUN_DIR, { maxAniso: Math.min(8, renderer.capabilities.getMaxAnisotropy()) });
scene.add(ship.group);
const world = createWorld({ scene, shipGroup: ship.group, sunDir: SUN_DIR });
const fx = createCombatFX(scene);
const audio = createAudio();
const hud = createHud(hudCanvas);
const game = createGame({ scene, ship, world, fx, audio });

// ---------- planar reflection ----------
const reflRT = new THREE.WebGLRenderTarget(1024, 512, { type: THREE.HalfFloatType, depthBuffer: true, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
const reflCam = new THREE.PerspectiveCamera();
const clipPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.45);
const texMatrix = new THREE.Matrix4();
const biasMatrix = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
ocean.uniforms.uReflection.value = reflRT.texture;
const hiddenInReflection = [ocean.mesh, ...world.hiddenInReflection];
const _fwd = new THREE.Vector3(), _target = new THREE.Vector3(), _up = new THREE.Vector3(), _refTarget = new THREE.Vector3();

function renderReflection() {
  camera.getWorldDirection(_fwd);
  _target.copy(camera.position).add(_fwd);
  _refTarget.set(_target.x, -_target.y, _target.z);
  _up.set(0, 1, 0).applyQuaternion(camera.quaternion); _up.y *= -1;
  reflCam.position.set(camera.position.x, -camera.position.y, camera.position.z);
  reflCam.up.copy(_up);
  reflCam.lookAt(_refTarget);
  reflCam.updateMatrixWorld(true);
  reflCam.matrixWorldInverse.copy(reflCam.matrixWorld).invert();
  reflCam.projectionMatrix.copy(camera.projectionMatrix);
  reflCam.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
  texMatrix.copy(biasMatrix).multiply(reflCam.projectionMatrix).multiply(reflCam.matrixWorldInverse);
  ocean.uniforms.uTexMatrix.value.copy(texMatrix);
  for (const o of hiddenInReflection) o.visible = false;
  const prevPlanes = renderer.clippingPlanes;
  renderer.clippingPlanes = [clipPlane];
  renderer.setRenderTarget(reflRT);
  renderer.clear();
  renderer.render(scene, reflCam);
  renderer.setRenderTarget(null);
  renderer.clippingPlanes = prevPlanes;
  for (const o of hiddenInReflection) o.visible = true;
}

// ---------- post processing ----------
const composerRT = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: true });
const composer = new EffectComposer(renderer, composerRT);
composer.addPass(new RenderPass(scene, camera));
const bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.26, 0.52, 0.92);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uResolution: { value: new THREE.Vector2(1, 1) } },
  vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    precision highp float;
    uniform sampler2D tDiffuse; uniform float uTime; uniform vec2 uResolution;
    varying vec2 vUv;
    float hash21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    void main(){
      vec2 uv = vUv; vec2 c = uv - 0.5; float r2 = dot(c, c);
      vec2 ca = c * r2 * 0.012;
      vec3 col;
      col.r = texture2D(tDiffuse, uv + ca).r; col.g = texture2D(tDiffuse, uv).g; col.b = texture2D(tDiffuse, uv - ca).b;
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, 1.16);
      col *= mix(vec3(0.93, 1.0, 1.075), vec3(1.05, 1.0, 0.94), smoothstep(0.12, 0.86, l));
      col = clamp(col, 0.0, 1.0);
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.34);
      col = col * 0.982 + 0.004;
      float vig = smoothstep(0.92, 0.28, length((uv - 0.5) * vec2(1.02, 1.10)));
      col *= mix(0.52, 1.0, vig);
      float g = hash21(uv * uResolution + fract(uTime) * vec2(113.1, 71.7)) - 0.5;
      col += g * 0.024 * (0.3 + 0.7 * (1.0 - l));
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }`,
};
const gradePass = new ShaderPass(GradeShader);
composer.addPass(gradePass);
const fxaaPass = new ShaderPass(FXAAShader);
composer.addPass(fxaaPass);

// ---------- resize & adaptive quality ----------
let W = 1, H = 1, DPR = 1;
let maxDPR = Math.min(window.devicePixelRatio || 1, 2.0);
let currentDPR = maxDPR;
function resize() {
  W = window.innerWidth; H = window.innerHeight;
  DPR = maxDPR;
  renderer.setPixelRatio(DPR);
  renderer.setSize(W, H, false);
  camera.aspect = W / H; camera.updateProjectionMatrix();
  composer.setPixelRatio(DPR);
  composer.setSize(W, H);
  const rw = Math.max(256, Math.round(W * DPR * 0.62)), rh = Math.max(128, Math.round(H * DPR * 0.62));
  reflRT.setSize(rw, rh);
  bloomPass.setSize(W * DPR, H * DPR);
  gradePass.uniforms.uResolution.value.set(W * DPR, H * DPR);
  fxaaPass.material.uniforms.resolution.value.set(1 / (W * DPR), 1 / (H * DPR));
  hud.resize(W, H, DPR);
}
window.addEventListener('resize', resize);
resize();

// ---------- camera rig & input ----------
const rig = { thetaUser: 0, phiUser: 0, rUser: 0, thetaT: 0, phiT: 0, rT: 0, panX: 0, panY: 0, panZ: 0, panXT: 0, panYT: 0, panZT: 0, dragging: false, panning: false, lastX: 0, lastY: 0, pointers: new Map(), pinchDist: 0, downX: 0, downY: 0, downT: 0, moved: 0 };
const PHI_MIN = 0.62, PHI_MAX = 1.535, R_MIN = 0.46, R_MAX = 1.62;
let camDist = null, camLift = 0;
function resetCamera() {
  camDist = null; camLift = 0;
  rig.thetaT = 0; rig.phiT = 0; rig.rT = 0; rig.panXT = 0; rig.panYT = 0; rig.panZT = 0;
  rig.thetaUser = 0; rig.phiUser = 0; rig.rUser = 0; rig.panX = 0; rig.panY = 0; rig.panZ = 0;
}
function bindInput() {
  const el = canvas;
  el.addEventListener('contextmenu', e => e.preventDefault());
  el.addEventListener('pointerdown', e => {
    audio.unlock();
    el.setPointerCapture(e.pointerId);
    rig.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (rig.pointers.size === 1) {
      rig.downX = e.clientX; rig.downY = e.clientY; rig.downT = performance.now(); rig.moved = 0;
    }
    if (rig.pointers.size === 2) {
      const pts = [...rig.pointers.values()];
      rig.pinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      rig.dragging = false;
    } else {
      rig.dragging = true; rig.panning = (e.button === 2 || e.shiftKey);
      rig.lastX = e.clientX; rig.lastY = e.clientY;
      el.classList.add('dragging');
    }
  });
  el.addEventListener('pointermove', e => {
    if (!rig.pointers.has(e.pointerId)) return;
    rig.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (rig.pointers.size === 2) {
      const pts = [...rig.pointers.values()];
      const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (rig.pinchDist > 0) rig.rT = clamp(rig.rT + (rig.pinchDist - d) * 0.0032, R_MIN - 1, R_MAX - 1);
      rig.pinchDist = d; rig.moved = 99;
      return;
    }
    if (!rig.dragging) return;
    const dx = e.clientX - rig.lastX, dy = e.clientY - rig.lastY;
    rig.moved += Math.abs(dx) + Math.abs(dy);
    rig.lastX = e.clientX; rig.lastY = e.clientY;
    if (rig.moved < 2) return;
    if (rig.panning) {
      rig.panXT = clamp(rig.panXT - dx * 0.035, -12, 12);
      rig.panYT = clamp(rig.panYT + dy * 0.028, -7, 12);
    } else {
      rig.thetaT -= dx * 0.0052;
      rig.phiT = clamp(rig.phiT - dy * 0.0038, PHI_MIN - HERO.phi, PHI_MAX - HERO.phi);
      if (Math.abs(rig.thetaT) > Math.PI * 1.2) rig.thetaT = Math.sign(rig.thetaT) * Math.PI * 1.2;
    }
  });
  const end = e => {
    const wasClick = rig.pointers.size === 1 && !rig.panning && rig.moved < 7 && performance.now() - rig.downT < 420 && e.button !== 2;
    rig.pointers.delete(e.pointerId);
    if (rig.pointers.size < 2) rig.pinchDist = 0;
    if (rig.pointers.size === 0) { rig.dragging = false; rig.panning = false; el.classList.remove('dragging'); }
    if (wasClick && e.type === 'pointerup') {
      audio.unlock();
      if (game.state === 'playing') game.fire();
      else if (game.tryRestart()) resetCamera();
    }
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', e => { rig.pointers.delete(e.pointerId); rig.dragging = false; rig.pointers.clear(); el.classList.remove('dragging'); });
  el.addEventListener('wheel', e => {
    e.preventDefault();
    rig.rT = clamp(rig.rT + e.deltaY * 0.00062, R_MIN - 1, R_MAX - 1);
  }, { passive: false });
}
bindInput();

function restartAll() {
  audio.unlock();
  game.reset();
  resetCamera();
  audio.play('pickup');
}
window.addEventListener('keydown', e => {
  audio.unlock();
  if (game.setKey(e.code, true)) { e.preventDefault(); return; }
  if (e.repeat) return;
  switch (e.code) {
    case 'Space':
      e.preventDefault();
      if (game.state === 'playing') game.fire(); else if (game.tryRestart()) resetCamera();
      break;
    case 'KeyR':
      restartAll();
      break;
    case 'KeyC':
      resetCamera();
      break;
    default: break;
  }
});
window.addEventListener('keyup', e => { game.setKey(e.code, false); });
window.addEventListener('blur', () => { for (const c of ['KeyA', 'KeyD', 'KeyW', 'KeyS', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) game.setKey(c, false); });

// ---------- camera update ----------
const shipPos = new THREE.Vector3();
const _camFwd = new THREE.Vector3(), _camRight = new THREE.Vector3();
function updateCamera(dt, wallTime) {
  rig.thetaUser = damp(rig.thetaUser, rig.thetaT, 7.5, dt);
  rig.phiUser = damp(rig.phiUser, rig.phiT, 7.5, dt);
  rig.rUser = damp(rig.rUser, rig.rT, 6.5, dt);
  rig.panX = damp(rig.panX, rig.panXT, 6.5, dt);
  rig.panY = damp(rig.panY, rig.panYT, 6.5, dt);
  rig.panZ = damp(rig.panZ, rig.panZT, 6.5, dt);
  const p = game.player;
  const intro = smoothstep(0, 2.8, wallTime);
  const autoTheta = 0.050 * Math.sin(wallTime * 0.052 + 0.3) + 0.022 * Math.sin(wallTime * 0.115 + 1.1);
  const autoPhi = 0.016 * Math.sin(wallTime * 0.047 + 0.8);
  const autoR = 0.9 * Math.sin(wallTime * 0.04 + 0.4);
  const theta = p.heading + HERO.theta + rig.thetaUser + autoTheta + (1 - intro) * -0.20;
  const phi = clamp(HERO.phi + rig.phiUser + autoPhi + (1 - intro) * 0.06, 0.45, 1.56);
  const aspectBoost = clamp(1.24 / camera.aspect, 1.0, 2.05);
  const r = Math.max(22, (HERO.r * (1 + rig.rUser) + autoR + (1 - intro) * 10) * aspectBoost);
  const fx_ = Math.sin(p.heading), fz_ = Math.cos(p.heading);
  const rx_ = Math.cos(p.heading), rz_ = -Math.sin(p.heading);
  const lead = 0.7 + (1 - intro) * HERO.tz + rig.panZ;
  const tx = p.x + fx_ * lead + rx_ * rig.panX;
  const tz = p.z + fz_ * lead + rz_ * rig.panX;
  const ty = HERO.ty + rig.panY + p.y * 0.35;
  // --- keep the camera out of sea stacks: rise over obstacles, then shorten if still needed ---
  const dirHx = Math.sin(theta), dirHz = Math.cos(theta);
  function probeT(sinP, cosP) {
    const A2 = sinP * sinP;
    let tBest = r;
    for (const c of world.colliders) {
      const ocx = tx - c.x, ocz = tz - c.z, Rc = c.r + 7.5;
      // where the view ray crosses the rock's footprint, is it already above the summit?
      const ocD = ocx * dirHx + ocz * dirHz;
      const tC = -ocD / Math.max(sinP, 1e-3);
      const tC3 = tC; // 3D parameter when horizontally nearest the rock centre
      if (tC3 > 0 && tC3 < r) {
        const perp = Math.abs(ocx * dirHz - ocz * dirHx) * sinP;
        const yC = ty + tC3 * cosP;
        if (perp <= Rc && yC > c.h + 7) continue;
      }
      const C2 = ocx * ocx + ocz * ocz - Rc * Rc;
      const bh = sinP * ocD;
      if (C2 <= 0) { if (bh < 0) tBest = Math.min(tBest, 16); continue; }
      const disc = bh * bh - A2 * C2;
      if (disc > 0) {
        const tHit = (-bh - Math.sqrt(disc)) / Math.max(A2, 1e-4);
        if (tHit > 0.1 && tHit < tBest) tBest = Math.max(15, tHit - 3.2);
      }
    }
    const limit = ARENA_R + 52, C2 = tx * tx + tz * tz - limit * limit, bh = sinP * (tx * dirHx + tz * dirHz);
    const disc = bh * bh - A2 * C2;
    if (disc > 0) { const tExit = (-bh + Math.sqrt(disc)) / Math.max(A2, 1e-4); if (tExit > 0.1 && tExit < tBest) tBest = Math.max(15, tExit); }
    return tBest;
  }
  let sinPhi = Math.sin(phi);
  let camT = probeT(sinPhi, Math.cos(phi));
  const liftTarget = camT < 38 ? clamp((38 - camT) / 30, 0.48, 1) * 0.80 : 0;
  camLift = damp(camLift, liftTarget, camT < 38 ? 6.5 : 2.6, dt);
  const phiEff = Math.max(0.50, phi - camLift);
  if (camLift > 0.002) { sinPhi = Math.sin(phiEff); camT = probeT(sinPhi, Math.cos(phiEff)); }
  if (camDist === null) camDist = camT;
  else camDist = damp(camDist, camT, camT < camDist ? 10 : 5.5, dt);
  const rEff = Math.max(16, Math.min(r, camDist));
  camera.position.set(tx + rEff * sinPhi * dirHx, ty + rEff * Math.cos(phiEff), tz + rEff * sinPhi * dirHz);
  const sh = game.shake;
  if (sh > 0.002) {
    camera.position.x += (Math.random() - 0.5) * sh * 0.9;
    camera.position.y += (Math.random() - 0.5) * sh * 0.7;
    camera.position.z += (Math.random() - 0.5) * sh * 0.9;
  }
  camera.lookAt(tx, ty, tz);
  if (sh > 0.002) camera.rotation.z += (Math.random() - 0.5) * sh * 0.022;
  camera.updateMatrixWorld();
}

// ---------- main loop ----------
let simTime = 0, wallTime = 0, lastFrame = performance.now() / 1000;
function animate() {
  const now = performance.now() / 1000;
  const dt = Math.min(now - lastFrame, 0.05);
  lastFrame = now;
  simTime += dt; wallTime += dt;
  const t = simTime;
  const pointScale = (H * renderer.getPixelRatio()) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) * 0.5));

  game.update(dt, t, pointScale);
  const p = game.player;
  shipPos.set(p.x, p.y, p.z);

  updateCamera(dt, wallTime);
  sky.position.copy(camera.position);
  sky.material.uniforms.uTime.value = t;

  fillLight.position.set(camera.position.x, camera.position.y + 26, camera.position.z);
  fillLight.target.position.set(p.x, p.y + 10, p.z);
  fillLight.target.updateMatrixWorld();
  sunLight.position.set(p.x + SUN_DIR.x * 95, p.y + SUN_DIR.y * 95, p.z + SUN_DIR.z * 95);
  sunLight.target.position.set(p.x, p.y + 10, p.z);
  sunLight.target.updateMatrixWorld();

  ocean.mesh.position.set(p.x, 0, p.z);
  ocean.uniforms.uTime.value = t;
  ocean.uniforms.uShipPos.value.set(p.x, 0, p.z);
  ocean.uniforms.uFoamStrength.value = 0.78 + 0.26 * clamp(p.throttle, 0, 1);
  world.update(t, dt, shipPos, camera, pointScale, p.speed, p.heading);

  renderer.shadowMap.needsUpdate = true;
  renderReflection();

  gradePass.uniforms.uTime.value = wallTime;
  composer.render();

  camera.getWorldDirection(_camFwd);
  _camRight.crossVectors(_camFwd, UP).normalize();
  const hd = game.hudData(_camFwd, _camRight);
  hd.camera = camera;
  hud.draw(hd);
}

let started = false;
let perfTimeSum = 0, perfFrames = 0, perfWarmup = 2.5, lastPerfNow = 0;
function loop() {
  animate();
  if (!started) { started = true; canvas.classList.add('ready'); hudCanvas.classList.add('ready'); }
  const nowT = performance.now();
  if (lastPerfNow > 0) { perfTimeSum += nowT - lastPerfNow; perfFrames++; }
  lastPerfNow = nowT;
  if (perfWarmup > 0) perfWarmup -= 0.016;
  else if (perfTimeSum > 2600) {
    const avgFps = 1000 * perfFrames / perfTimeSum;
    if (avgFps < 40 && currentDPR > 0.78) {
      currentDPR = Math.max(0.72, currentDPR * 0.84);
      maxDPR = Math.min(maxDPR, currentDPR);
      resize();
    }
    perfTimeSum = 0; perfFrames = 0;
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// debug handle for automated verification (not visible)
window.__PIRATE__ = {
  setView(theta, phi, r, panX = 0, panY = 0, panZ = 0) {
    rig.thetaT = theta - HERO.theta; rig.phiT = phi - HERO.phi; rig.rT = r / HERO.r - 1;
    rig.thetaUser = rig.thetaT; rig.phiUser = rig.phiT; rig.rUser = rig.rT;
    rig.panXT = panX; rig.panYT = panY; rig.panZT = panZ; rig.panX = panX; rig.panY = panY; rig.panZ = panZ;
  },
  resetCamera,
  getState() {
    const p = game.player;
    return {
      simTime, state: game.state, stateAge: game.stateAge, treasure: game.treasure, goal: game.GOAL, health: p.health, x: p.x, y: p.y, z: p.z, heading: p.heading, speed: p.speed, throttle: p.throttle, rudder: p.rudder, cooldown: p.cooldown,
      camera: camera.position.toArray(), texts: document.body.innerText.trim().length,
      enemies: game.enemies.map(e => ({ x: +e.x.toFixed(1), z: +e.z.toFixed(1), health: +e.health.toFixed(1), alive: e.alive, sinking: e.sinking })),
      chests: game.chests.filter(c => c.active).map(c => ({ x: +c.x.toFixed(1), z: +c.z.toFixed(1) })),
      tris: ship.totalTris + game.enemyTris, stats: ship.stats, hitFlash: 0,
    };
  },
  fire() { return game.fire(); },
  restart() { restartAll(); },
  debugDamage(n) { game.debugDamage(n); },
  debugKillEnemy(i) { const e = game.enemies[i]; if (e && e.alive && !e.sinking) { e.health = 0; } },
  teleport(x, z, heading = 0) { const p = game.player; p.x = x; p.z = z; p.heading = heading; },
  renderer, scene, ship, camera, game, fx, world, hud, ARENA_R,
};
