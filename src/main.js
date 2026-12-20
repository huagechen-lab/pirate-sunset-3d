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
import { createWeatherFX } from './weather.js';
import { createGame } from './game.js';
import { clamp, damp, smoothstep } from './utils.js';

const SUN_DIR = new THREE.Vector3(-0.46, 0.050, 0.885).normalize();
const HERO = { theta: 2.36, phi: 1.452, r: 58.5, ty: 13.8, tz: 0.6 };
const UP = new THREE.Vector3(0, 1, 0);
const SETTINGS_KEY = 'pirate-sunset-settings-v2';
const QUALITY_CAPS = [1.0, 1.4, 2.0];
const smoothstepJS = smoothstep;

const IS_COARSE = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
const settings = (() => {
  const def = { quality: IS_COARSE ? 1 : 2, volume: 3, invertY: false, shake: true, lowMotion: false, autoAim: true };
  try { const raw = localStorage.getItem(SETTINGS_KEY); if (raw) return { ...def, ...JSON.parse(raw) }; } catch (e) { /* ignore */ }
  return def;
})();
function saveSettings() { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) { /* ignore */ } }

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

const sky = createSky(SUN_DIR, 0);
scene.add(sky);
const ocean = createOcean(SUN_DIR);
scene.add(ocean.mesh);

const sunLight = new THREE.DirectionalLight(0xffa35c, 3.3);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(2048, 2048);
sunLight.shadow.camera.left = -27; sunLight.shadow.camera.right = 27;
sunLight.shadow.camera.top = 33; sunLight.shadow.camera.bottom = -23;
sunLight.shadow.camera.near = 10; sunLight.shadow.camera.far = 240;
sunLight.shadow.bias = -0.0006; sunLight.shadow.normalBias = 0.06;
scene.add(sunLight); scene.add(sunLight.target);
const hemi = new THREE.HemisphereLight(0x7c8bd6, 0x6a3a2a, 1.15);
scene.add(hemi);
const fillLight = new THREE.DirectionalLight(0xa9b6ee, 3.0);
scene.add(fillLight); scene.add(fillLight.target);
const flashLight = new THREE.DirectionalLight(0xbfd0ff, 0.0);
flashLight.position.set(-40, 120, 30);
scene.add(flashLight);

function makeEnvironment() {
  const envScene = new THREE.Scene();
  const envSky = createSky(SUN_DIR, 0);
  envSky.material.uniforms.uEnvMode.value = 1.0;
  envSky.scale.setScalar(0.01);
  envScene.add(envSky);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(envScene, 0.03, 0.1, 60);
  pmrem.dispose(); envSky.geometry.dispose(); envSky.material.dispose();
  return rt.texture;
}
scene.environment = makeEnvironment();
scene.environmentIntensity = 0.95;

const ship = createPirateShip(SUN_DIR, { maxAniso: Math.min(8, renderer.capabilities.getMaxAnisotropy()) });
scene.add(ship.group);
const world = createWorld({ scene, shipGroup: ship.group, sunDir: SUN_DIR });
const fx = createCombatFX(scene);
const audio = createAudio();
const hud = createHud(hudCanvas);
const weatherFX = createWeatherFX(scene);
const game = createGame({ scene, ship, world, fx, audio });
audio.setVolume(settings.volume / 4);
game.setAutoAim(settings.autoAim);

// lighting colour targets for day/night/storm
const COL = {
  sunDay: new THREE.Color(0xffa35c), sunNight: new THREE.Color(0x8fa8ee), sunStorm: new THREE.Color(0xa89ab8),
  fogDay: new THREE.Color(0x38234c), fogNight: new THREE.Color(0x0a1124), fogStorm: new THREE.Color(0x1c2234),
  hemiSkyDay: new THREE.Color(0x7c8bd6), hemiSkyNight: new THREE.Color(0x2a3d76), hemiSkyStorm: new THREE.Color(0x55607e),
  fillDay: new THREE.Color(0xa9b6ee), fillNight: new THREE.Color(0x4f68b6),
};
const _c1 = new THREE.Color(), _c2 = new THREE.Color();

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
  reflCam.up.copy(_up); reflCam.lookAt(_refTarget);
  reflCam.updateMatrixWorld(true); reflCam.matrixWorldInverse.copy(reflCam.matrixWorld).invert();
  reflCam.projectionMatrix.copy(camera.projectionMatrix); reflCam.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
  texMatrix.copy(biasMatrix).multiply(reflCam.projectionMatrix).multiply(reflCam.matrixWorldInverse);
  ocean.uniforms.uTexMatrix.value.copy(texMatrix);
  for (const o of hiddenInReflection) o.visible = false;
  const prevPlanes = renderer.clippingPlanes;
  renderer.clippingPlanes = [clipPlane];
  renderer.setRenderTarget(reflRT); renderer.clear(); renderer.render(scene, reflCam); renderer.setRenderTarget(null);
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

// ---------- resize & quality ----------
let W = 1, H = 1, DPR = 1;
let maxDPR = Math.min(window.devicePixelRatio || 1, QUALITY_CAPS[settings.quality]);
let currentDPR = maxDPR;
function resize() {
  W = window.innerWidth; H = window.innerHeight; DPR = maxDPR;
  renderer.setPixelRatio(DPR); renderer.setSize(W, H, false);
  camera.aspect = W / H; camera.updateProjectionMatrix();
  composer.setPixelRatio(DPR); composer.setSize(W, H);
  const rw = Math.max(256, Math.round(W * DPR * 0.62)), rh = Math.max(128, Math.round(H * DPR * 0.62));
  reflRT.setSize(rw, rh);
  bloomPass.setSize(W * DPR, H * DPR);
  gradePass.uniforms.uResolution.value.set(W * DPR, H * DPR);
  fxaaPass.material.uniforms.resolution.value.set(1 / (W * DPR), 1 / (H * DPR));
  hud.resize(W, H, DPR);
}
function applyQuality() {
  currentDPR = Math.min(window.devicePixelRatio || 1, QUALITY_CAPS[settings.quality]);
  maxDPR = currentDPR;
  resize();
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => { setTimeout(resize, 260); setTimeout(resize, 700); });
if (window.visualViewport) window.visualViewport.addEventListener('resize', () => resize());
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

const pointer = { x: -1, y: -1, touchMode: IS_COARSE };
const touchHolds = new Map(); // pointerId -> key name

function hitZone(x, y) {
  const zs = hud.hotzones || [];
  for (let i = zs.length - 1; i >= 0; i--) {
    const z = zs[i];
    if (z.rect) { const [rx, ry, rw, rh] = z.rect; if (x >= rx && x <= rx + rw && y >= ry && y <= ry + rh) return z; }
    else if (Math.hypot(x - z.x, y - z.y) <= z.r) return z;
  }
  return null;
}
function releaseTouchHold(pointerId) {
  if (pointerId !== undefined) {
    const key = touchHolds.get(pointerId);
    if (key) { game.setKey(key, false); touchHolds.delete(pointerId); }
    return;
  }
  for (const [id, key] of touchHolds) game.setKey(key, false);
  touchHolds.clear();
}
function touchZoneDown(z, pointerId) {
  if (z.id === 'tleft') { game.setKey('KeyA', true); touchHolds.set(pointerId, 'KeyA'); return true; }
  if (z.id === 'tright') { game.setKey('KeyD', true); touchHolds.set(pointerId, 'KeyD'); return true; }
  if (z.id === 'tup') { game.setKey('KeyW', true); touchHolds.set(pointerId, 'KeyW'); return true; }
  if (z.id === 'tdown') { game.setKey('KeyS', true); touchHolds.set(pointerId, 'KeyS'); return true; }
  if (z.id === 'tfire') { game.fire(); return false; }
  if (z.id === 'tchain') { game.fireChain(); return false; }
  if (z.id === 'tgrape') { game.fireGrape(); return false; }
  if (z.id === 'taim') { toggleAutoAim(); return false; }
  return false;
}
function dispatchZone(z, x, y) {
  audio.unlock();
  if (!z) return false;
  if (z.id.startsWith('mode')) { game.startMode(z.index ?? 0); resetCamera(); audio.play('pickup'); return true; }
  switch (z.id) {
    case 'pauseBtn': releaseAllKeys(); game.pause(); return true;
    case 'resume': game.resume(); return true;
    case 'restart': releaseAllKeys(); game.restart(); resetCamera(); return true;
    case 'menu': releaseAllKeys(); game.openMenu(); resetCamera(); return true;
    case 'set_quality': settings.quality = (settings.quality + 1) % 3; applyQuality(); saveSettings(); return true;
    case 'set_volume': settings.volume = (settings.volume + 1) % 5; audio.setVolume(settings.volume / 4); saveSettings(); return true;
    case 'set_autoAim': settings.autoAim = !settings.autoAim; game.setAutoAim(settings.autoAim); saveSettings(); return true;
    case 'set_invertY': settings.invertY = !settings.invertY; saveSettings(); return true;
    case 'set_shake': settings.shake = !settings.shake; saveSettings(); return true;
    case 'set_lowMotion': settings.lowMotion = !settings.lowMotion; saveSettings(); return true;
    case 'replay': if (game.tryRestart() || game.state === 'paused' || game.state === 'upgrade') { releaseAllKeys(); game.restart(); resetCamera(); audio.play('pickup'); } return true;
    case 'share': if (hud.shareCanvas) { hud.downloadShareCard(hud.shareCanvas, hud.shareData || {}); } return true;
    case 'fireMain': game.fire(); return true;
    case 'chain': game.fireChain(); return true;
    case 'grape': game.fireGrape(); return true;
    case 'aim': { settings.autoAim = game.toggleAutoAim(); saveSettings(); return true; }
    default:
      if (z.id.startsWith('upgrade')) return game.chooseUpgrade(z.index ?? 0);
      return false;
  }
}
function releaseAllKeys() {
  for (const c of ['KeyA', 'KeyD', 'KeyW', 'KeyS', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) game.setKey(c, false);
  releaseTouchHold();
}

function bindInput() {
  const el = canvas;
  el.addEventListener('contextmenu', e => e.preventDefault());
  el.addEventListener('pointermove', e => {
    pointer.x = e.clientX; pointer.y = e.clientY;
    if (!rig.pointers.has(e.pointerId)) return;
    rig.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (rig.pointers.size === 2) {
      const pts = [...rig.pointers.values()];
      const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (rig.pinchDist > 0) rig.rT = clamp(rig.rT + (rig.pinchDist - d) * 0.0032, R_MIN - 1, R_MAX - 1);
      rig.pinchDist = d; rig.moved = 99; return;
    }
    if (!rig.dragging) return;
    const dx = e.clientX - rig.lastX, dy = e.clientY - rig.lastY;
    rig.moved += Math.abs(dx) + Math.abs(dy);
    rig.lastX = e.clientX; rig.lastY = e.clientY;
    if (rig.moved < 2) return;
    if (rig.panning) { rig.panXT = clamp(rig.panXT - dx * 0.035, -12, 12); rig.panYT = clamp(rig.panYT + dy * 0.028, -7, 12); }
    else {
      rig.thetaT -= dx * 0.0052;
      const iy = settings.invertY ? -1 : 1;
      rig.phiT = clamp(rig.phiT - dy * 0.0038 * iy, PHI_MIN - HERO.phi, PHI_MAX - HERO.phi);
      if (Math.abs(rig.thetaT) > Math.PI * 1.2) rig.thetaT = Math.sign(rig.thetaT) * Math.PI * 1.2;
    }
  });
  el.addEventListener('pointerdown', e => {
    audio.unlock();
    pointer.x = e.clientX; pointer.y = e.clientY;
    if (e.pointerType === 'touch') pointer.touchMode = true;
    // touch buttons (also accepts pen/mouse on drawn buttons when in touch mode)
    if ((e.pointerType === 'touch' || pointer.touchMode) && game.state === 'playing') {
      const tz = hitZone(e.clientX, e.clientY);
      if (tz && tz.id.startsWith('t')) {
        const hold = touchZoneDown(tz, e.pointerId);
        if (hold) el.setPointerCapture(e.pointerId);
        return;
      }
    }
    el.setPointerCapture(e.pointerId);
    rig.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (rig.pointers.size === 1) { rig.downX = e.clientX; rig.downY = e.clientY; rig.downT = performance.now(); rig.moved = 0; }
    if (rig.pointers.size === 2) { const pts = [...rig.pointers.values()]; rig.pinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y); rig.dragging = false; }
    else { rig.dragging = true; rig.panning = (e.button === 2 || e.shiftKey); rig.lastX = e.clientX; rig.lastY = e.clientY; el.classList.add('dragging'); }
  });
  const end = e => {
    pointer.x = e.clientX; pointer.y = e.clientY;
    if (touchHolds.has(e.pointerId)) { releaseTouchHold(e.pointerId); try { rig.pointers.delete(e.pointerId); } catch (err) { /* */ } if (e.pointerType === 'touch') { pointer.x = -1; pointer.y = -1; } return; }
    const wasClick = rig.pointers.size === 1 && rig.moved < 8 && performance.now() - rig.downT < 600 && (!rig.panning || e.button === 2);
    rig.pointers.delete(e.pointerId);
    if (rig.pointers.size < 2) rig.pinchDist = 0;
    if (rig.pointers.size === 0) { rig.dragging = false; rig.panning = false; el.classList.remove('dragging'); }
    if (wasClick && e.type === 'pointerup') handleClick(e.clientX, e.clientY, e.button, e.pointerType);
    if (e.pointerType === 'touch') { pointer.x = -1; pointer.y = -1; }
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', e => { releaseTouchHold(e.pointerId); rig.pointers.delete(e.pointerId); rig.pointers.clear(); rig.dragging = false; rig.panning = false; el.classList.remove('dragging'); });
  el.addEventListener('wheel', e => {
    if (game.state === 'menu' || game.state === 'paused' || game.state === 'upgrade') return;
    e.preventDefault();
    rig.rT = clamp(rig.rT + e.deltaY * 0.00062, R_MIN - 1, R_MAX - 1);
  }, { passive: false });
  window.addEventListener('pointermove', e => { if (e.target !== canvas) { pointer.x = e.clientX; pointer.y = e.clientY; } });
}
function handleClick(x, y, button, pointerType = 'mouse') {
  audio.unlock();
  const z = hitZone(x, y);
  if (z) { dispatchZone(z, x, y); return; }
  const st = game.state;
  if (st === 'playing') {
    if (pointerType === 'touch') return; // touch players use the dedicated fire button
    if (button === 2) game.fireChain(); else if (button === 0) game.fire();
  } else if (st === 'won' || st === 'lost') { if (game.tryRestart()) { releaseAllKeys(); resetCamera(); } }
}
bindInput();

function restartAll() {
  audio.unlock(); releaseAllKeys();
  game.restart(); resetCamera(); audio.play('pickup');
}
function toggleAutoAim() {
  settings.autoAim = game.toggleAutoAim(); saveSettings();
  if (game.state === 'paused') { /* nothing */ }
}
window.addEventListener('keydown', e => {
  audio.unlock();
  if (e.code === 'Escape' || e.code === 'KeyP') {
    e.preventDefault();
    if (e.repeat) return;
    if (game.state === 'playing') { game.pause(); releaseAllKeys(); }
    else if (game.state === 'paused') game.resume();
    return;
  }
  if (game.state === 'menu') {
    if (e.repeat) return;
    const dm = /^Digit([1-5])$/.exec(e.code) || /^Numpad([1-5])$/.exec(e.code);
    if (dm) { dispatchZone({ id: 'mode' + (parseInt(dm[1], 10) - 1), index: parseInt(dm[1], 10) - 1 }); return; }
    if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); dispatchZone({ id: 'mode' + (game.modeIndex >= 0 ? game.modeIndex : 0), index: game.modeIndex >= 0 ? game.modeIndex : 0 }); }
    return;
  }
  if (game.state === 'upgrade') {
    if (e.repeat) return;
    const dm = /^Digit([1-3])$/.exec(e.code) || /^Numpad([1-3])$/.exec(e.code);
    if (dm) { game.chooseUpgrade(parseInt(dm[1], 10) - 1); return; }
    return;
  }
  if (game.state === 'paused') {
    if (e.repeat) return;
    if (e.code === 'KeyR') restartAll();
    else if (e.code === 'KeyM') { releaseAllKeys(); game.openMenu(); resetCamera(); }
    return;
  }
  if (game.setKey(e.code, true)) { e.preventDefault(); return; }
  if (e.repeat) return;
  switch (e.code) {
    case 'Space':
      e.preventDefault(); if (game.state === 'playing') game.fire(); else if (game.state === 'won' || game.state === 'lost') { if (game.tryRestart()) { resetCamera(); releaseAllKeys(); } }
      break;
    case 'KeyQ': if (game.state === 'playing') game.fireSide(-1); break;
    case 'KeyE': if (game.state === 'playing') game.fireSide(1); break;
    case 'KeyF': if (game.state === 'playing') game.fireChain(); break;
    case 'KeyG': if (game.state === 'playing') game.fireGrape(); break;
    case 'KeyV': toggleAutoAim(); break;
    case 'KeyR': restartAll(); break;
    case 'KeyC': resetCamera(); break;
    case 'KeyM': if (game.state === 'won' || game.state === 'lost' || game.state === 'playing') { releaseAllKeys(); game.openMenu(); resetCamera(); } break;
    default: break;
  }
});
window.addEventListener('keyup', e => { game.setKey(e.code, false); });
window.addEventListener('blur', () => releaseAllKeys());

// ---------- gamepad ----------
const gpPrev = {};
let gpActive = false, gamepadMock = null;
function pollGamepad() {
  let gp = null;
  if (gamepadMock) gp = gamepadMock;
  else if (navigator.getGamepads) {
    try { for (const p of navigator.getGamepads()) { if (p && p.connected) { gp = p; break; } } } catch (e) { /* ignore */ }
  }
  if (!gp) { if (gpActive) { releaseAllKeys(); gpActive = false; } return; }
  audio.unlock(); gpActive = true;
  const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
  const btn = i => !!(gp.buttons[i] && gp.buttons[i].pressed);
  const val = i => (gp.buttons[i] && gp.buttons[i].value) || 0;
  const edge = (i) => { const p = btn(i); const was = gpPrev[i]; gpPrev[i] = p; return p && !was; };
  if (game.state === 'playing') {
    game.setKey('KeyA', ax < -0.28); game.setKey('KeyD', ax > 0.28);
    game.setKey('KeyW', val(7) > 0.2 || ay < -0.45); game.setKey('KeyS', val(6) > 0.2 || ay > 0.45);
    if (edge(0)) game.fire();
    if (edge(2)) game.fireChain();
    if (edge(1)) game.fireGrape();
    if (edge(3)) toggleAutoAim();
    if (edge(4)) game.fireSide(-1);
    if (edge(5)) game.fireSide(1);
  } else {
    for (const c of ['KeyA', 'KeyD', 'KeyW', 'KeyS']) game.setKey(c, false);
  }
  if (edge(9)) { if (game.state === 'playing') { game.pause(); releaseAllKeys(); } else if (game.state === 'paused') game.resume(); else if (game.state === 'menu') dispatchZone({ id: 'mode' + (game.modeIndex || 0), index: game.modeIndex || 0 }); }
  if (game.state === 'menu' && edge(0)) dispatchZone({ id: 'mode' + (game.modeIndex || 0), index: game.modeIndex || 0 });
  if (game.state === 'upgrade' && edge(0)) { const choices = game.hudData().upgradeChoices; if (choices.length) game.chooseUpgrade(0); }
  if ((game.state === 'won' || game.state === 'lost') && edge(0)) { if (game.tryRestart()) resetCamera(); }
  if (game.state === 'paused' && edge(1)) { restartAll(); }
}

// ---------- weather / day-night timeline ----------
let forcedWeather = null;
let flash = 0, nextLightning = 5.5, lightningSeq = 0, lightningTimer = 0;
const weatherEnv = { night: 0, storm: 0, flash: 0 };
function updateWeather(dt, t) {
  let night = 0, storm = 0;
  if (forcedWeather) { night = forcedWeather.night; storm = forcedWeather.storm; }
  else {
    const cyc = game.runClock % 180;
    if (cyc < 40) { night = 0; storm = 0; }
    else if (cyc < 56) { storm = smoothstepJS(40, 56, cyc); night = 0; }
    else if (cyc < 88) { storm = 1; night = 0; }
    else if (cyc < 104) { storm = 1 - smoothstepJS(88, 104, cyc); night = smoothstepJS(88, 104, cyc) * 0.86; }
    else if (cyc < 162) { storm = 0; night = 0.86; }
    else if (cyc < 180) { storm = 0; night = 0.86 * (1 - smoothstepJS(162, 180, cyc)); }
  }
  // lightning during storm (multi-pulse bolts)
  if (dt > 0 && !forcedWeather && game.state !== 'paused' && game.state !== 'upgrade' && game.state !== 'menu' && storm > 0.55) {
    nextLightning -= dt;
    if (nextLightning <= 0) { nextLightning = 3.2 + Math.random() * 6.5; lightningSeq = 2 + (Math.random() < 0.4 ? 1 : 0); lightningTimer = 0; audio.play('thunder'); }
  }
  flash *= Math.exp(-6.5 * dt); if (flash < 0.002) flash = 0;
  if (dt > 0 && lightningSeq > 0) {
    lightningTimer -= dt;
    if (lightningTimer <= 0) { lightningSeq--; lightningTimer = 0.11 + Math.random() * 0.11; flash = 0.68 + Math.random() * 0.32; }
  }
  weatherEnv.night = night; weatherEnv.storm = storm; weatherEnv.flash = flash;
  return weatherEnv;
}
function applyWeather(env, dt) {
  const n = env.night, st = env.storm, fl = env.flash;
  sky.material.uniforms.uNight.value = n; sky.material.uniforms.uStorm.value = st; sky.material.uniforms.uFlash.value = fl;
  sky.material.uniforms.uCloudCover.value = st * 0.085;
  ocean.uniforms.uNight.value = n; ocean.uniforms.uStorm.value = st;
  // sun/moon & fills
  _c1.copy(COL.sunDay).lerp(COL.sunNight, n).lerp(COL.sunStorm, st * 0.55);
  sunLight.color.copy(_c1);
  sunLight.intensity = 3.3 * (1 - 0.84 * n) * (1 - 0.58 * st);
  _c1.copy(COL.fillDay).lerp(COL.fillNight, n);
  fillLight.color.copy(_c1);
  fillLight.intensity = 3.0 * (1 - 0.64 * n) * (1 - 0.34 * st);
  _c1.copy(COL.hemiSkyDay).lerp(COL.hemiSkyNight, n).lerp(COL.hemiSkyStorm, st * 0.6);
  hemi.color.copy(_c1);
  hemi.intensity = 1.15 * (1 - 0.64 * n) * (1 - 0.36 * st) + fl * 0.9;
  scene.environmentIntensity = 0.95 * (1 - 0.74 * n) * (1 - 0.48 * st) + fl * 0.5;
  flashLight.intensity = fl * 5.5;
  _c1.copy(COL.fogDay).lerp(COL.fogNight, n).lerp(COL.fogStorm, st * 0.72);
  scene.fog.color.copy(_c1);
  scene.fog.density = 0.00062 + 0.00055 * st + 0.00025 * n;
  renderer.toneMappingExposure = 0.98 * (1 - 0.08 * n) * (1 - 0.08 * st);
  const p = game.player;
  const wx = Math.sin((game.hudData ? 0 : 0) + 0.6) * 0.3;
  weatherFX.update(dt, simTime, p.x, p.z, st, 0.65 + 0.3 * Math.sin(simTime * 0.11), 0.2);
}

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
  const lowM = settings.lowMotion;
  const intro = smoothstep(0, 2.8, wallTime);
  const menu = game.state === 'menu';
  const autoTheta = lowM ? 0 : (menu ? 0.24 * Math.sin(wallTime * 0.12 + 0.4) : 0.045 * Math.sin(wallTime * 0.052 + 0.3) + 0.02 * Math.sin(wallTime * 0.115 + 1.1));
  const autoPhi = lowM ? 0 : (menu ? 0.035 * Math.sin(wallTime * 0.09) : 0.014 * Math.sin(wallTime * 0.047 + 0.8));
  const autoR = lowM ? 0 : (menu ? 2.2 * Math.sin(wallTime * 0.07) : 0.8 * Math.sin(wallTime * 0.04 + 0.4));
  const theta = p.heading + HERO.theta + rig.thetaUser + autoTheta + (1 - intro) * -0.20;
  const phi = clamp(HERO.phi + rig.phiUser + autoPhi + (1 - intro) * 0.06 - (menu ? 0.025 : 0), 0.45, 1.56);
  const aspectBoost = clamp(1.24 / camera.aspect, 1.0, 2.05);
  const rDes = Math.max(22, (HERO.r * (1 + rig.rUser) + autoR + (1 - intro) * 10) * aspectBoost);
  const fx_ = Math.sin(p.heading), fz_ = Math.cos(p.heading);
  const rx_ = Math.cos(p.heading), rz_ = -Math.sin(p.heading);
  const lead = 0.7 + (1 - intro) * HERO.tz + rig.panZ;
  const tx = p.x + fx_ * lead + rx_ * rig.panX;
  const tz = p.z + fz_ * lead + rz_ * rig.panX;
  const ty = HERO.ty + rig.panY + p.y * 0.35;
  const dirHx = Math.sin(theta), dirHz = Math.cos(theta);
  function probeT(sinP, cosP) {
    const A2 = sinP * sinP; let tBest = rDes;
    for (const c of world.colliders) {
      const ocx = tx - c.x, ocz = tz - c.z, Rc = c.r + 7.5;
      const ocD = ocx * dirHx + ocz * dirHz;
      const tC = -ocD / Math.max(sinP, 1e-3);
      if (tC > 0 && tC < rDes) { const perp = Math.abs(ocx * dirHz - ocz * dirHx) * sinP, yC = ty + tC * cosP; if (perp <= Rc && yC > c.h + 7) continue; }
      const C2 = ocx * ocx + ocz * ocz - Rc * Rc, bh = sinP * ocD;
      if (C2 <= 0) { if (bh < 0) tBest = Math.min(tBest, 16); continue; }
      const disc = bh * bh - A2 * C2;
      if (disc > 0) { const tHit = (-bh - Math.sqrt(disc)) / Math.max(A2, 1e-4); if (tHit > 0.1 && tHit < tBest) tBest = Math.max(15, tHit - 3.2); }
    }
    const limit = ARENA_R + 52, C2 = tx * tx + tz * tz - limit * limit, bh = sinP * (tx * dirHx + tz * dirHz);
    const disc = bh * bh - A2 * C2;
    if (disc > 0) { const tExit = (-bh + Math.sqrt(disc)) / Math.max(A2, 1e-4); if (tExit > 0.1 && tExit < tBest) tBest = Math.max(15, tExit); }
    return tBest;
  }
  let sinPhi = Math.sin(phi);
  let camT = probeT(sinPhi, Math.cos(phi));
  const liftTarget = camT < 38 ? clamp((38 - camT) / 30, 0.48, 1) * 0.8 : 0;
  camLift = damp(camLift, liftTarget, camT < 38 ? 6.5 : 2.6, dt);
  const phiEff = Math.max(0.50, phi - camLift);
  if (camLift > 0.002) { sinPhi = Math.sin(phiEff); camT = probeT(sinPhi, Math.cos(phiEff)); }
  if (camDist === null) camDist = camT; else camDist = damp(camDist, camT, camT < camDist ? 10 : 5.5, dt);
  const rEff = Math.max(16, Math.min(rDes, camDist));
  camera.position.set(tx + rEff * sinPhi * dirHx, ty + rEff * Math.cos(phiEff), tz + rEff * sinPhi * dirHz);
  const sh = (settings.shake && !lowM) ? game.shake : 0;
  if (sh > 0.002) {
    camera.position.x += (Math.random() - 0.5) * sh * 0.9; camera.position.y += (Math.random() - 0.5) * sh * 0.7; camera.position.z += (Math.random() - 0.5) * sh * 0.9;
  }
  camera.lookAt(tx, ty, tz);
  if (sh > 0.002) camera.rotation.z += (Math.random() - 0.5) * sh * 0.022;
  camera.updateMatrixWorld();
}

// ---------- main loop ----------
let simTime = 0, wallTime = 0, lastFrame = performance.now() / 1000;
let shareCaptured = false, lastGameState = 'menu';
let shareCanvas = null, shareCtx = null;
const shareSnapshot = document.createElement('canvas'); shareSnapshot.width = 1200; shareSnapshot.height = 750; shareCtx = shareSnapshot.getContext('2d');
let lastHudData = null;

function musicMode() {
  const st = game.state;
  if (st === 'menu') return ['menu', 0];
  if (st === 'paused') return ['menu', 0];
  if (st === 'upgrade') return ['menu', 0];
  if (st === 'won') return ['win', 0];
  if (st === 'lost') return ['lose', 0];
  if (st === 'escort') return ['escort', 0.8];
  let near = 999, boss = false;
  for (const e of game.enemies) { if (!e.alive || e.sinking) continue; if (e.isBoss) boss = true; near = Math.min(near, Math.hypot(e.x - game.player.x, e.z - game.player.z)); }
  if (boss && near < 160) return ['boss', 1];
  if (near < 88) return ['combat', 1];
  if (game.mode === 'escort') return ['escort', 0.35];
  if (game.mode === 'timed') return ['timed', 0.6];
  return ['sail', 0];
}

function animate() {
  const now = performance.now() / 1000;
  const dt = Math.min(now - lastFrame, 0.05);
  lastFrame = now;
  pollGamepad();
  const frozen = game.state === 'paused' || game.state === 'upgrade';
  const simDt = frozen ? 0 : dt;
  simTime += simDt; wallTime += dt;
  const pointScale = (H * renderer.getPixelRatio()) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) * 0.5));

  const env = updateWeather(simDt, simTime);
  game.setWeatherEnv(env);
  if (!frozen) game.update(simDt, simTime, pointScale);
  else fx.update(0, simTime, pointScale);
  const p = game.player;
  shipPos.set(p.x, p.y, p.z);

  updateCamera(dt, wallTime);
  sky.position.copy(camera.position);
  sky.material.uniforms.uTime.value = simTime;
  applyWeather(env, simDt);

  fillLight.position.set(camera.position.x, camera.position.y + 26, camera.position.z);
  fillLight.target.position.set(p.x, p.y + 10, p.z); fillLight.target.updateMatrixWorld();
  sunLight.position.set(p.x + SUN_DIR.x * 95, p.y + SUN_DIR.y * 95, p.z + SUN_DIR.z * 95);
  sunLight.target.position.set(p.x, p.y + 10, p.z); sunLight.target.updateMatrixWorld();
  flashLight.position.set(p.x - 30, 110, p.z + 40); flashLight.target.position.set(p.x, 0, p.z); flashLight.target.updateMatrixWorld();

  ocean.mesh.position.set(p.x, 0, p.z);
  ocean.uniforms.uTime.value = simTime;
  ocean.uniforms.uShipPos.value.set(p.x, 0, p.z);
  ocean.uniforms.uFoamStrength.value = 0.78 + 0.26 * clamp(p.throttle, 0, 1) + 0.08 * env.storm;
  const spraySpeed = game.state === 'menu' ? 1.4 : p.speed;
  world.update(simTime, simDt, shipPos, camera, pointScale, spraySpeed, p.heading);

  renderer.shadowMap.needsUpdate = true;
  renderReflection();

  gradePass.uniforms.uTime.value = wallTime;
  composer.render();

  // capture scene snapshot for the share card when a run ends (must happen immediately after render, before the drawing buffer is presented/cleared)
  if ((game.state === 'won' || game.state === 'lost') && !shareCaptured) {
    try { shareCtx.drawImage(renderer.domElement, 0, 0, shareSnapshot.width, shareSnapshot.height); shareCaptured = true; }
    catch (e) { /* ignore */ }
  } else if (game.state === 'playing' || game.state === 'menu') { shareCaptured = false; }

  camera.getWorldDirection(_camFwd);
  _camRight.crossVectors(_camFwd, UP).normalize();
  const hd = game.hudData(_camFwd, _camRight);
  hd.camera = camera; hd.uiTime = wallTime; hd.hover = { x: pointer.x, y: pointer.y }; hd.settings = settings; hd.touchMode = pointer.touchMode;
  hd.shareReady = shareCaptured;
  lastHudData = hd;
  if (game.runSummary) {
    hud.shareCanvas = shareSnapshot;
    hud.shareData = { ...game.runSummary, modeIcon: game.mode === 'endless' ? 'wave' : game.mode === 'timed' ? 'hourglass' : game.mode === 'daily' ? 'calendar' : game.mode === 'escort' ? 'anchor' : 'chest' };
  }
  hud.draw(hd);

  const [mm, mi] = musicMode(); audio.music(mm, mi); audio.tick();
  lastGameState = game.state;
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
    if (avgFps < 40 && currentDPR > 0.78) { currentDPR = Math.max(0.72, currentDPR * 0.84); maxDPR = Math.min(maxDPR, currentDPR); resize(); }
    perfTimeSum = 0; perfFrames = 0;
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// PWA service worker (only when served over http/https)
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('./sw.js').catch(() => {}); });
}
document.addEventListener('gesturestart', e => e.preventDefault());

// debug handle for automated verification (not visible)
window.__PIRATE__ = {
  setView(theta, phi, r, panX = 0, panY = 0, panZ = 0) {
    rig.thetaT = theta - HERO.theta; rig.phiT = phi - HERO.phi; rig.rT = r / HERO.r - 1;
    rig.thetaUser = rig.thetaT; rig.phiUser = rig.phiT; rig.rUser = rig.rT;
    rig.panXT = panX; rig.panYT = panY; rig.panZT = panZ; rig.panX = panX; rig.panY = panY; rig.panZ = panZ;
  },
  resetCamera, restart: restartAll, startMode: (i) => dispatchZone({ id: 'mode' + i, index: i }), dispatchZone, clickAt: (x, y, b = 0) => handleClick(x, y, b), hitZone,
  fire: () => game.fire(), fireSide: (s) => game.fireSide(s), fireChain: () => game.fireChain(), fireGrape: () => game.fireGrape(), chooseUpgrade: (i) => game.chooseUpgrade(i),
  forceWeather: (v) => { forcedWeather = v; }, forceLightning: () => { flash = 1; lightningSeq = 2; lightningTimer = 0.14; audio.play('thunder'); },
  setTouchMode: (v) => { pointer.touchMode = v; }, isCoarse: () => IS_COARSE,
  touchDown: (x, y, id = 1) => { const z = hitZone(x, y); if (z && z.id.startsWith('t')) { touchZoneDown(z, id); return z.id; } return null; }, touchUp: (id) => releaseTouchHold(id),
  setGamepadMock: (g) => { gamepadMock = g; },
  debugDamage: (n) => game.debug.damage(n),
  teleport(x, z, heading = 0) { const p = game.player; p.x = x; p.z = z; p.heading = heading; },
  getState() {
    const info = game.debug.stateInfo();
    const p = game.player;
    return {
      simTime, state: info.state, mode: info.mode, stateAge: game.stateAge, treasure: info.treasure, goal: info.goal, wave: info.wave, timedLeft: info.timedLeft, health: info.health, maxHealth: info.maxHealth,
      x: p.x, y: p.y, z: p.z, heading: p.heading, speed: p.speed, throttle: p.throttle, rudder: p.rudder, cooldown: info.cooldown, chainCd: info.chainCd, grapeCd: info.grapeCd, autoAim: info.autoAim,
      camera: camera.position.toArray(), texts: document.body.innerText.trim().length,
      enemies: info.enemies, ally: info.ally, chestsActive: info.chestsActive, whirlpools: info.whirlpools, barrels: info.barrels, mines: info.mines, castaways: info.castaways,
      upgrades: info.runUpgrades, pendingUpgrades: info.pendingUpgrades, upgradeChoices: info.upgradeChoices, mods: info.mods, runSummary: info.runSummary, save: info.save,
      weather: { ...weatherEnv }, tris: ship.totalTris + game.enemyTris, hotzones: hud.hotzones.map(z => ({ id: z.id, x: z.rect ? z.rect[0] + z.rect[2] / 2 : z.x, y: z.rect ? z.rect[1] + z.rect[3] / 2 : z.y, rect: z.rect, r: z.r, index: z.index })),
    };
  },
  renderer, scene, ship, camera, game, fx, world, hud, audio, settings, weatherFX, ARENA_R,
};
