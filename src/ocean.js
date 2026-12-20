import * as THREE from 'three';
import { SKY_NOISE_GLSL, HORIZON_GLSL } from './sky.js';

// Shared wave definition (JS + GLSL). dir is normalised in JS.
export const WAVES = [
  { dx: 0.52, dz: -0.854, amp: 0.52, len: 46.0, steep: 0.80, phase: 0.4 },
  { dx: 0.84, dz: 0.543, amp: 0.32, len: 28.5, steep: 0.76, phase: 1.9 },
  { dx: -0.48, dz: 0.877, amp: 0.20, len: 17.5, steep: 0.70, phase: 3.4 },
  { dx: -0.80, dz: -0.60, amp: 0.135, len: 10.8, steep: 0.65, phase: 4.8 },
  { dx: 0.30, dz: 0.954, amp: 0.075, len: 6.3, steep: 0.60, phase: 2.3 },
  { dx: 0.86, dz: -0.51, amp: 0.046, len: 3.7, steep: 0.55, phase: 5.2 },
].map(w => {
  const l = Math.hypot(w.dx, w.dz);
  const k = (Math.PI * 2) / w.len;
  const omega = Math.sqrt(9.81 * k) * 0.94;
  return { ...w, dx: w.dx / l, dz: w.dz / l, k, omega };
});

// Wave height at world x,z (used for ship buoyancy)
export function waveHeight(x, z, t) {
  let y = 0;
  for (const w of WAVES) {
    y += w.amp * Math.sin(w.k * (w.dx * x + w.dz * z) - w.omega * t + w.phase);
  }
  return y;
}

const OCEAN_VERTEX = /* glsl */`
precision highp float;
#define NW 6
uniform vec4 uWaveA[NW];
uniform vec4 uWaveB[NW];
uniform float uTime;
uniform vec3 uShipPos;
uniform mat4 uTexMatrix;

varying vec3 vWorldPos;
varying vec3 vBaseWorldPos;
varying float vHeight;
varying float vJac;
varying vec4 vReflCoord;

void main(){
  vec4 baseW = modelMatrix * vec4(position, 1.0);
  vec2 p = baseW.xz;
  float dist = length(p - cameraPosition.xz);
  float att = mix(0.42, 1.0, smoothstep(1500.0, 220.0, dist));
  vec3 disp = vec3(0.0);
  float jac = 0.0;
  for(int i = 0; i < NW; i++){
    vec2 d = uWaveA[i].xy;
    float A = uWaveA[i].z;
    float k = uWaveA[i].w;
    vec2 bw = uWaveB[i].xy;
    float w = bw.x;
    float ph = bw.y;
    float st = uWaveB[i].z;
    float phase = k * dot(d, p) - w * uTime + ph;
    float s = sin(phase), c = cos(phase);
    float a = A * att;
    disp.xz += d * (st * a * c);
    disp.y += a * s;
    jac += st * a * k * s;
  }

  // ---- sculpted bow wave, stern churn and Kelvin wake swell ----
  vec2 lp = p - uShipPos.xz;
  float absY = abs(lp.y);
  float ax = abs(lp.x);
  float hullHalf = 4.4 * pow(max(0.0, 1.0 - pow(clamp(absY / 13.6, 0.0, 1.0), 2.2)), 0.55);
  float sideX = ax - hullHalf;
  // raised bow wave shoulders
  float bowT = exp(-pow((lp.y - 10.6) / 4.4, 2.0));
  float ridge = exp(-pow((sideX - 0.55) / 1.55, 2.0)) * bowT;
  float curl = exp(-pow((ax - hullHalf - 0.35) / 1.05, 2.0)) * exp(-pow((lp.y - 11.8) / 2.1, 2.0));
  disp.y += ridge * 0.80 + curl * 0.55;
  // stern depression / churn
  float d = max(0.0, -lp.y - 8.6);
  float wW = 2.4 + 0.125 * d;
  float churn = exp(-pow(lp.x / wW, 2.0)) * exp(-d * 0.018) * smoothstep(0.0, 3.0, d);
  disp.y -= 0.34 * churn * (1.0 - smoothstep(18.0, 64.0, d));
  // trailing divergent waves
  float da = 8.9 - lp.y;
  float daP = max(da, 0.0);
  float armAtt = smoothstep(0.0, 6.0, da) * exp(-daP * 0.0155);
  float vx = 3.1 + daP * 0.36;
  float armD = ax - vx;
  float armWave = cos(armD * 1.30 + daP * 0.80) * exp(-armD * armD / 8.0) * armAtt;
  float vx2 = 2.0 + daP * 0.22;
  float armD2 = ax - vx2;
  float armWave2 = cos(armD2 * 2.05 + daP * 1.35) * exp(-armD2 * armD2 / 4.2) * armAtt;
  disp.y += armWave * 0.40 + armWave2 * 0.18;

  vec3 posW = vec3(p.x + disp.x, disp.y, p.y + disp.z);
  vBaseWorldPos = vec3(p.x, 0.0, p.y);
  vWorldPos = posW;
  vHeight = disp.y;
  vJac = jac;
  vReflCoord = uTexMatrix * vec4(posW, 1.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(posW, 1.0);
}
`;

const OCEAN_FRAGMENT = /* glsl */`
precision highp float;
#define NW 6
uniform vec4 uWaveA[NW];
uniform vec4 uWaveB[NW];
uniform float uTime;
uniform vec3 uShipPos;
uniform vec3 uSunDir;
uniform sampler2D uReflection;
uniform mat4 uTexMatrix;
uniform float uFoamStrength;
uniform float uReflStrength;
uniform float uNight;
uniform float uStorm;

varying vec3 vWorldPos;
varying vec3 vBaseWorldPos;
varying float vHeight;
varying float vJac;
varying vec4 vReflCoord;

${SKY_NOISE_GLSL}
${HORIZON_GLSL}

void addRipple(inout vec3 N, vec2 p, vec2 d, float k, float amp, float omega, float phase, float fade){
  float ph = k * dot(d, p) - omega * uTime + phase;
  N.xz -= d * (k * amp * cos(ph) * fade);
}

void main(){
  vec2 p = vBaseWorldPos.xz;
  vec3 toCam = cameraPosition - vWorldPos;
  float dist = length(toCam);
  vec3 V = toCam / max(dist, 1e-4);

  // ---------------- multi-scale analytic normal ----------------
  float macroFade = mix(1.0, 0.42, smoothstep(130.0, 950.0, dist));
  vec3 N = vec3(0.0, 1.0, 0.0);
  float jacSum = 0.0;
  for(int i = 0; i < NW; i++){
    vec2 d = uWaveA[i].xy;
    float A = uWaveA[i].z;
    float k = uWaveA[i].w;
    vec2 bw = uWaveB[i].xy;
    float w = bw.x;
    float ph0 = bw.y;
    float st = uWaveB[i].z;
    float phase = k * dot(d, p) - w * uTime + ph0;
    float c = cos(phase), s = sin(phase);
    N.xz -= d * (k * A * c * macroFade);
    jacSum += st * A * k * s;
  }

  // layered wind ripples (keeps the surface alive and breaks up reflections)
  float microFade = exp(-dist * 0.0021) * mix(1.0, 0.55, smoothstep(30.0, 190.0, dist));
  float rgroup = 0.72 + 0.28 * vnoise(p * 0.14 + vec2(uTime * 0.10, -uTime * 0.06));
  float mf = microFade * rgroup;
  addRipple(N, p, vec2(0.898, 0.439), 1.91, 0.056, 3.25, 0.3, mf);
  addRipple(N, p, vec2(-0.50, 0.866), 2.73, 0.040, 3.95, 1.7, mf);
  addRipple(N, p, vec2(0.70, 0.714), 3.92, 0.026, 4.80, 4.1, mf);
  addRipple(N, p, vec2(-0.80, 0.60), 5.35, 0.017, 5.70, 2.4, mf);
  addRipple(N, p, vec2(0.30, -0.954), 7.15, 0.011, 6.70, 5.0, mf);
  addRipple(N, p, vec2(0.953, -0.303), 9.45, 0.0070, 7.85, 0.9, mf);
  addRipple(N, p, vec2(0.55, 0.835), 12.6, 0.0048, 9.20, 3.2, mf);
  addRipple(N, p, vec2(-0.65, -0.760), 16.4, 0.0032, 10.70, 5.6, mf);
  // organic noise-gradient ripples
  {
    float e = 0.22;
    vec2 q1 = p * 1.35 + vec2(uTime * 0.34, -uTime * 0.22);
    float h0 = vnoise(q1);
    float hx = vnoise(q1 + vec2(e, 0.0));
    float hz = vnoise(q1 + vec2(0.0, e));
    N.xz -= (vec2(hx - h0, hz - h0) / e) * 0.050 * microFade;
    vec2 q2 = p * 3.3 + vec2(-uTime * 0.46, uTime * 0.31);
    float g0 = vnoise(q2);
    float gx = vnoise(q2 + vec2(e, 0.0));
    float gz = vnoise(q2 + vec2(0.0, e));
    N.xz -= (vec2(gx - g0, gz - g0) / e) * 0.013 * microFade;
  }
  N = normalize(N);

  // ---------------- foam noises ----------------
  float nMid = fbm4(p * 0.42 + vec2(uTime * 0.040, -uTime * 0.055));
  float nHi = vnoise(p * 2.15 + vec2(uTime * 0.22, -uTime * 0.17)) * 0.55
            + vnoise(p * 4.9 + vec2(-uTime * 0.16, uTime * 0.28)) * 0.45;
  float lace = fbm4(p * 1.08 + vec2(uTime * 0.11, uTime * 0.045)) * 0.58 + nHi * 0.42;

  // ---------------- wake & whitecap foam ----------------
  vec2 lp = p - uShipPos.xz;
  float absY = abs(lp.y);
  float ax = abs(lp.x);

  float crestFoam = smoothstep(0.165, 0.270, jacSum) * smoothstep(0.43, 0.66, lace * 0.76 + nMid * 0.30);
  crestFoam *= 0.40;

  float hullHalf = 4.4 * pow(max(0.012, 1.0 - pow(clamp(absY / 13.7, 0.0, 1.0), 2.2)), 0.52);
  float sideX = ax - hullHalf;
  float inShip = smoothstep(14.0, 13.0, absY);
  float htex = smoothstep(0.36, 0.68, nHi * 0.52 + nMid * 0.50 + 0.04);
  float contact = smoothstep(1.25, 0.08, abs(sideX - 0.08)) * htex;
  float bowWash = exp(-pow((lp.y - 10.3) / 4.0, 2.0)) * smoothstep(2.8, 0.15, abs(sideX - 0.85))
                * smoothstep(0.30, 0.66, lace + nHi * 0.20);
  float peel = smoothstep(3.6, 0.2, abs(sideX - 1.20)) * smoothstep(5.8, 10.8, lp.y) * (1.0 - smoothstep(11.2, 13.3, lp.y))
             * smoothstep(0.34, 0.66, nHi * 0.52 + nMid * 0.52);
  float hullFoam = (contact * (0.55 + 0.55 * bowWash) + bowWash * 0.55 + peel * 0.52) * inShip;

  float d = max(0.0, -lp.y - 11.0);
  float centerFoam = 0.0;
  float vFoam = 0.0;
  float wakeEnv = 0.0;
  if(d > 0.0001){
    float wC = 2.35 + 0.108 * d;
    float center = smoothstep(wC, wC * 0.10, ax);
    float decay = exp(-d * 0.0145) * smoothstep(0.0, 2.0, d);
    vec2 fp = vec2(lp.x * 0.46, (lp.y + uTime * 0.65) * 0.092);
    float flow = fbm4(fp + vec2(nMid * 0.40, 0.0));
    float lc = flow * 0.58 + nHi * 0.42;
    float island = smoothstep(0.34, 0.58, lc + 0.10 * (1.0 - center));
    float core = smoothstep(wC * 0.55, 0.0, ax) * smoothstep(0.18, 0.50, lc + 0.08);
    centerFoam = decay * (center * island * 0.72 + core * 0.28);
    float edge = smoothstep(wC + 1.4, wC * 0.85, ax) * (1.0 - center) * smoothstep(0.30, 0.58, lc);
    centerFoam += edge * decay * 0.38;
    wakeEnv = center * decay;

    float da = 8.9 - lp.y;
    float daP = max(da, 0.0);
    float armAtt = smoothstep(0.0, 3.0, da) * exp(-daP * 0.0108);
    float vx = 3.15 + daP * 0.365;
    float armD = ax - vx;
    float armW = 0.55 + daP * 0.010;
    float arm = exp(-pow(armD / armW, 2.0));
    float flow2 = fbm4(vec2(lp.x * 0.8, lp.y * 0.10 + uTime * 0.55) + vec2(daP * 0.122, 0.0));
    float armTex = smoothstep(0.38, 0.62, flow2 * 0.55 + nHi * 0.45 + 0.04);
    float armFoam = arm * armAtt * (0.18 + 0.82 * armTex);
    float armHalo = exp(-pow(armD / (2.1 + daP * 0.028), 2.0)) * armAtt * smoothstep(0.36, 0.64, flow2 * 0.5 + nMid * 0.5) * 0.26;
    float vx2 = 2.02 + daP * 0.225;
    float arm2D = ax - vx2;
    float arm2 = exp(-pow(arm2D / (0.42 + daP * 0.006), 2.0)) * armAtt * (0.14 + 0.50 * armTex) * 0.52;
    float vx3 = 4.1 + daP * 0.428;
    float arm3D = ax - vx3;
    float arm3 = exp(-pow(arm3D / (1.05 + daP * 0.02), 2.0)) * armAtt * smoothstep(0.40, 0.66, flow2 * 0.45 + nMid * 0.55) * 0.30;
    vFoam = armFoam + armHalo + arm2 + arm3;
  }

  float bubble = smoothstep(0.22, 0.72, vnoise(p * 8.5 + vec2(uTime * 0.42, -uTime * 0.31)) * 0.55 + vnoise(p * 16.5 - vec2(uTime * 0.25, uTime * 0.33)) * 0.25 + nHi * 0.20);
  float laceFine = vnoise(p * 5.6 + vec2(uTime * 0.30, -uTime * 0.21)) * 0.55 + nHi * 0.45;
  float hole = smoothstep(0.26, 0.60, laceFine);
  float speck = smoothstep(0.72, 0.86, nHi) * wakeEnv * 0.38;
  float foamRaw = (crestFoam + hullFoam + centerFoam + vFoam) * (0.56 + 0.46 * bubble + 0.32 * hole) + speck;
  float foamMask = smoothstep(0.14, 0.66, foamRaw) * uFoamStrength;

  // ---------------- water body colour ----------------
  float crestH = smoothstep(-0.30, 0.58, vHeight);
  float facing = clamp(dot(N, normalize(vec3(uSunDir.x, 0.50, uSunDir.z))), 0.0, 1.0);
  float towardSun = clamp(-dot(V, uSunDir) * 1.55 + 0.16, 0.0, 1.0);
  vec3 sunLow = normalize(vec3(uSunDir.x, 0.16, uSunDir.z));
  float microL = clamp(dot(N, sunLow) * 0.5 + 0.5, 0.0, 1.0);
  float offL = clamp(dot(N, normalize(vec3(-uSunDir.x, 0.32, -uSunDir.z))) * 0.5 + 0.5, 0.0, 1.0);
  vec3 deep = vec3(0.0028, 0.019, 0.040);
  deep = mix(deep, vec3(0.006, 0.052, 0.070), smoothstep(0.34, 0.78, microL) * 0.72);
  deep = mix(deep, vec3(0.008, 0.034, 0.066), offL * 0.35);
  deep += vec3(0.0025, 0.018, 0.019) * crestH;
  // backlit jade scattering on ripples facing the sun
  deep += vec3(0.010, 0.082, 0.064) * pow(towardSun, 2.0) * (0.20 + 0.80 * microL) * (0.30 + 0.70 * crestH);
  // warm direct-light bleed on wave faces tilted toward the low sun
  deep += vec3(0.036, 0.014, 0.006) * pow(max(dot(N, uSunDir), 0.0), 3.0) * 0.22;
  // gentle blue-violet ambient lift so troughs never crush to black
  deep += vec3(0.006, 0.007, 0.015) * (0.6 + 0.4 * N.y);

  float nearHullDark = inShip * (1.0 - smoothstep(0.0, 5.0, abs(sideX))) * smoothstep(0.0, 2.0, sideX + 1.0);
  deep *= 1.0 - 0.32 * nearHullDark;
  // weather grading: cooler, deeper water at night / under storm clouds
  deep *= mix(vec3(1.0), vec3(0.24, 0.32, 0.58), uNight * 0.92);
  deep = mix(deep, deep * vec3(0.46, 0.52, 0.68), uStorm * 0.78);

  // ---------------- planar reflection ----------------
  float distortK = 1.35 + 0.90 * (1.0 - smoothstep(0.0, 110.0, dist));
  vec3 Pw = vWorldPos + vec3(N.x, 0.0, N.z) * distortK;
  vec4 rc = uTexMatrix * vec4(Pw, 1.0);
  vec2 ruv = rc.xy / max(rc.w, 1e-4);
  vec3 R = reflect(-V, N);
  R.y = abs(R.y) + 0.02;
  vec3 skyR = mix(horizonBase(R, uSunDir), vec3(0.055, 0.032, 0.125), smoothstep(0.0, 0.45, R.y));
  float sdR = max(dot(R, uSunDir), 0.0);
  skyR += vec3(1.2, 0.42, 0.11) * (pow(sdR, 110.0) * 4.5 + pow(sdR, 12.0) * 0.40);
  float edge = smoothstep(0.0, 0.025, ruv.x) * smoothstep(1.0, 0.975, ruv.x)
             * smoothstep(0.0, 0.03, ruv.y) * smoothstep(1.0, 0.97, ruv.y);
  vec2 ruvC = clamp(ruv, vec2(0.002), vec2(0.998));
  vec3 refl = texture2D(uReflection, ruvC).rgb;
  refl = mix(skyR, refl, edge);
  refl = mix(skyR, refl, uReflStrength);
  refl = refl / (1.0 + 0.28 * refl);
  refl *= vec3(0.76, 0.77, 0.83);

  // ---------------- Fresnel composition ----------------
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float F = 0.028 + 0.972 * pow(1.0 - ndv, 5.0);
  F = clamp(F * 0.82, 0.0, 0.90);
  vec3 col = mix(deep, refl, F);

  // ---------------- sun glitter ----------------
  vec3 H = normalize(V + uSunDir);
  float ndh = max(dot(N, H), 0.0);
  float spec = pow(ndh, 2200.0) * 30.0 + pow(ndh, 420.0) * 2.1 + pow(ndh, 62.0) * 0.075;
  float specFade = 0.50 + 0.50 * smoothstep(0.0, 55.0, dist);
  col += vec3(1.35, 0.62, 0.24) * spec * specFade;

  // ---------------- foam shading ----------------
  float foamDetail = smoothstep(0.22, 0.80, nHi * 0.58 + nMid * 0.42);
  vec3 foamCool = vec3(0.15, 0.21, 0.29);
  vec3 foamWarm = vec3(0.64, 0.48, 0.34);
  vec3 foamCol = mix(foamCool, foamWarm, clamp(0.42 + 0.58 * facing, 0.0, 1.0));
  foamCol *= 0.66 + 0.42 * foamDetail;
  foamCol += vec3(0.72, 0.30, 0.11) * towardSun * 0.18;
  foamCol *= mix(vec3(1.0), vec3(0.32, 0.42, 0.68), uNight * 0.88);
  foamCol = mix(foamCol, foamCol * vec3(0.66, 0.72, 0.86), uStorm * 0.7);
  col = mix(col, foamCol, clamp(foamMask, 0.0, 1.0));

  // ---------------- aerial depth / horizon fog ----------------
  vec3 hdir = normalize(vec3(vWorldPos.x - cameraPosition.x, 0.0, vWorldPos.z - cameraPosition.z) + vec3(1e-4));
  vec3 fogCol = horizonBase(hdir, uSunDir) * 0.62;
  fogCol *= mix(vec3(1.0), vec3(0.16, 0.22, 0.42), max(uNight * 0.85, uStorm * 0.8));
  fogCol = mix(fogCol, vec3(dot(fogCol, vec3(0.333))) * vec3(0.22, 0.34, 0.72), uNight * 0.86);
  fogCol = mix(fogCol, vec3(0.12, 0.16, 0.28), uStorm * 0.3 * (1.0 - uNight));
  float fog = 1.0 - exp(-dist * mix(0.00102, 0.0019, max(uNight * 0.5, uStorm)));
  fog = clamp(fog, 0.0, 0.84);
  col = mix(col, fogCol, fog);

  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
`;

export function createOcean(sunDir) {
  const N = 300;
  const R = 1500;
  const mapAxis = (s) => 60 * s + 300 * s * s * s + 1140 * Math.pow(s, 7);
  const count = (N + 1) * (N + 1);
  const positions = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  let ptr = 0, uptr = 0;
  for (let j = 0; j <= N; j++) {
    const sj = (j / N) * 2 - 1;
    const z = mapAxis(sj);
    for (let i = 0; i <= N; i++) {
      const si = (i / N) * 2 - 1;
      positions[ptr++] = mapAxis(si);
      positions[ptr++] = 0;
      positions[ptr++] = z;
      uvs[uptr++] = i / N;
      uvs[uptr++] = j / N;
    }
  }
  const indices = new Uint32Array(N * N * 6);
  let ip = 0;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const a = j * (N + 1) + i, b = a + 1, c = a + (N + 1), d = c + 1;
      indices[ip++] = a; indices[ip++] = c; indices[ip++] = b;
      indices[ip++] = b; indices[ip++] = c; indices[ip++] = d;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1600);

  const waveA = WAVES.map(w => new THREE.Vector4(w.dx, w.dz, w.amp, w.k));
  const waveB = WAVES.map(w => new THREE.Vector4(w.omega, w.phase, w.steep, 0));

  const uniforms = {
    uTime: { value: 0 },
    uShipPos: { value: new THREE.Vector3(0, 0, 0) },
    uSunDir: { value: sunDir.clone() },
    uWaveA: { value: waveA },
    uWaveB: { value: waveB },
    uTexMatrix: { value: new THREE.Matrix4() },
    uReflection: { value: null },
    uFoamStrength: { value: 1.0 },
    uReflStrength: { value: 1.0 },
    uNight: { value: 0.0 },
    uStorm: { value: 0.0 },
  };
  const mat = new THREE.ShaderMaterial({
    vertexShader: OCEAN_VERTEX,
    fragmentShader: OCEAN_FRAGMENT,
    uniforms,
    side: THREE.FrontSide,
    fog: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = true;
  mesh.renderOrder = 0;
  return { mesh, mat, uniforms };
}
