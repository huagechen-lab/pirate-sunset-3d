import * as THREE from 'three';

export const SKY_NOISE_GLSL = /* glsl */`
float hash21(vec2 p){
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm4(vec2 p){
  float f = 0.0, a = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for(int i = 0; i < 4; i++){
    f += a * vnoise(p);
    p = rot * p * 2.03 + vec2(17.3, 9.1);
    a *= 0.5;
  }
  return f;
}
float fbm5(vec2 p){
  float f = 0.0, a = 0.52;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for(int i = 0; i < 5; i++){
    f += a * vnoise(p);
    p = rot * p * 2.02 + vec2(13.7, 7.1);
    a *= 0.5;
  }
  return f;
}
`;

export const HORIZON_GLSL = /* glsl */`
vec3 horizonBase(vec3 dir, vec3 sunDir){
  vec2 hd = normalize(dir.xz + vec2(1e-4));
  vec2 sd = normalize(sunDir.xz + vec2(1e-4));
  float az = dot(hd, sd) * 0.5 + 0.5;
  float warm = smoothstep(0.12, 1.0, pow(az, 2.1));
  vec3 cool = vec3(0.23, 0.070, 0.120);
  vec3 warmC = vec3(1.75, 0.33, 0.052);
  return mix(cool, warmC, warm);
}
`;

export const SKY_FRAGMENT = /* glsl */`
precision highp float;
uniform vec3 uSunDir;
uniform float uTime;
uniform float uCloudCover;
uniform float uEnvMode;
uniform float uNight;
uniform float uStorm;
uniform float uFlash;
varying vec3 vWorldDir;

${SKY_NOISE_GLSL}
${HORIZON_GLSL}

vec3 skyColor(vec3 dir, float time, float coverBoost){
  dir = normalize(dir);
  vec3 sunDir = normalize(uSunDir);
  float hh = clamp(dir.y, 0.0, 1.0);
  vec2 hd = normalize(dir.xz + vec2(1e-4));
  vec2 sd = normalize(sunDir.xz + vec2(1e-4));
  float az = dot(hd, sd) * 0.5 + 0.5;
  float warm = pow(az, 3.0);
  float ang = acos(clamp(dot(dir, sunDir), -1.0, 1.0));
  float sunProx = pow(clamp(az, 0.0, 1.0), 7.0);

  // ---- vertical gradient (rich, saturated cinematic sunset) ----
  vec3 zen = vec3(0.006, 0.012, 0.072);
  vec3 midCool = vec3(0.026, 0.026, 0.125);
  vec3 midWarm = vec3(0.125, 0.022, 0.135);
  vec3 lowMidCool = vec3(0.085, 0.030, 0.150);
  vec3 lowMidWarm = vec3(0.42, 0.045, 0.135);
  vec3 lowCool = vec3(0.130, 0.045, 0.145);
  vec3 lowWarm = vec3(0.90, 0.120, 0.038);
  vec3 horCool = vec3(0.215, 0.065, 0.115);
  vec3 horWarm = vec3(1.62, 0.285, 0.044);
  float w = smoothstep(0.04, 1.0, warm);
  vec3 mid = mix(midCool, midWarm, w);
  vec3 lowMid = mix(lowMidCool, lowMidWarm, w);
  vec3 low = mix(lowCool, lowWarm, w);
  vec3 hor = mix(horCool, horWarm, w);
  vec3 col = mix(hor, low, smoothstep(0.0, 0.055, hh));
  col = mix(col, lowMid, smoothstep(0.018, 0.120, hh));
  col = mix(col, mid, smoothstep(0.075, 0.225, hh));
  col = mix(col, zen, smoothstep(0.17, 0.60, hh) * (0.92 + 0.08 * (1.0 - w)));

  // ---- warm atmospheric scattering near sun ----
  col += vec3(1.15, 0.19, 0.030) * exp(-ang * 5.6) * 0.17;
  col += vec3(1.50, 0.40, 0.075) * exp(-ang * 15.0) * 0.38;
  col += vec3(2.0, 0.92, 0.34) * exp(-ang * 48.0) * 0.50;

  // ---- sun crepuscular rays ----
  vec3 sunRight = normalize(cross(sunDir, vec3(0.0, 1.0, 0.0)));
  vec3 sunUp = cross(sunRight, sunDir);
  float ca = atan(dot(dir, sunUp), dot(dir, sunRight));
  float rays = vnoise(vec2(ca * 5.0 + time * 0.01, 1.7)) * vnoise(vec2(ca * 13.0 - 2.0, 7.3));
  col += vec3(1.4, 0.36, 0.07) * rays * exp(-ang * 3.2) * 0.20 * smoothstep(-0.02, 0.12, dir.y) * smoothstep(0.02, 0.16, ang);

  // ---- stars (upper sky) ----
  {
    vec2 sp = dir.xz / (dir.y + 0.35) * 26.0;
    vec2 sid = floor(sp);
    vec2 sf = fract(sp) - 0.5;
    float rnd = hash21(sid);
    float star = step(0.968, rnd) * smoothstep(0.22, 0.02, length(sf + (vec2(hash21(sid + 3.1), hash21(sid + 7.7)) - 0.5) * 0.6));
    float tw = 0.55 + 0.45 * sin(time * 1.7 + rnd * 60.0);
    col += vec3(0.55, 0.68, 1.0) * star * tw * 0.55 * smoothstep(0.28, 0.68, dir.y) * (0.35 + 0.65 * (1.0 - w));
  }

  // ---- high cirrus layer ----
  vec2 wind = vec2(time * 0.0045, time * 0.0022);
  {
    vec2 c2 = dir.xz / (hh + 0.30);
    vec2 p2 = vec2(c2.x * 0.9 + c2.y * 0.35, c2.y * 1.9 - c2.x * 0.2) * 0.95 + wind * 1.9;
    float ci = fbm4(p2 + vec2(fbm4(p2 * 0.7 + 4.0) * 1.2, 2.0));
    float cm = smoothstep(0.50, 0.76, ci) * smoothstep(0.06, 0.24, hh) * (1.0 - smoothstep(0.5, 0.92, hh) * 0.75);
    vec3 ciCol = mix(vec3(0.075, 0.045, 0.145), vec3(0.95, 0.20, 0.085), smoothstep(0.2, 0.95, w) * 0.85 + sunProx * 0.3);
    col = mix(col, ciCol, cm * 0.36);
  }

  // ---- main cumulus cloud deck ----
  {
    float horizonY = max(hh, 0.0);
    vec2 cuv = vec2(dir.x * 0.84, dir.z) / (horizonY + 0.20);
    vec2 windC = vec2(time * 0.0065, time * 0.0030);
    vec2 wq = cuv * 0.52 + windC * 0.7;
    vec2 warp = vec2(fbm4(wq + vec2(1.7, 9.2)), fbm4(wq + vec2(8.3, 2.8))) - 0.5;
    vec2 p = cuv * 1.14 + warp * 0.95 + windC;
    float base = fbm5(p + vec2(0.0, 1.3));
    vec2 pd = p * 3.6 + vec2(3.1, 7.7) - windC * 1.2;
    float detail = fbm4(pd);
    float f = base * 0.66 + detail * 0.34;
    // keep a luminous window around the sun and build a broken low horizon bank
    float sunWindow = exp(-ang * ang * 24.0) * 0.115;
    float lowBank = smoothstep(0.11, 0.012, hh) * (0.5 + 0.5 * sin(dir.x * 6.0 + dir.z * 3.0 + 0.6));
    float th = 0.505 + coverBoost + sunWindow - lowBank * 0.050 + smoothstep(0.15, 0.36, hh) * 0.030;
    float band = smoothstep(-0.003, 0.028, dir.y) * (1.0 - smoothstep(0.42, 0.92, hh) * 0.88);
    float cloud = smoothstep(th, th + 0.060, f) * band;
    float cloudSoft = smoothstep(th - 0.09, th + 0.22, f) * band;
    float thick = smoothstep(th + 0.04, th + 0.23, f);

    // directional self-shadowing toward sun
    vec2 shift = sd * 0.085;
    float base2 = fbm4((p + shift) + vec2(0.0, 1.3));
    float detail2 = vnoise((p + shift) * 3.6 + vec2(3.1, 7.7));
    float f2 = base2 * 0.66 + detail2 * 0.34;
    float edge = smoothstep(th + 0.13, th, f);
    float lit = clamp(0.10 + (f2 - f) * 8.2 + edge * 0.12, 0.0, 1.0);
    lit *= mix(1.0, 0.72, thick);
    lit = smoothstep(0.02, 0.94, lit);
    // low clouds catch extra belly light from the horizon
    float under = exp(-max(hh, 0.0) * 7.5);
    lit = clamp(lit + under * 0.20, 0.0, 1.0);

    vec3 cDark = mix(vec3(0.009, 0.010, 0.038), vec3(0.030, 0.011, 0.070), w);
    vec3 cMid = mix(vec3(0.040, 0.030, 0.120), vec3(0.130, 0.026, 0.100), w);
    vec3 cLit = mix(vec3(0.15, 0.085, 0.245), vec3(0.92, 0.165, 0.042), w);
    vec3 cHot = vec3(1.95, 0.82, 0.30);
    vec3 cloudCol = mix(cDark, cMid, smoothstep(0.0, 0.42, lit));
    cloudCol = mix(cloudCol, cLit, smoothstep(0.38, 0.92, lit));
    cloudCol *= 0.72 + 0.62 * detail;
    // luminous rim near the sun
    float lining = (pow(sunProx, 4.0) * smoothstep(th, th + 0.055, f) * smoothstep(th + 0.30, th + 0.085, f) + exp(-ang * 3.4) * 0.32);
    cloudCol += cHot * lining * cloudSoft * 0.52;
    // underlit bellies low on the horizon
    cloudCol += vec3(0.95, 0.18, 0.040) * under * (0.25 + 0.75 * lit) * w * 0.44;

    col = mix(col, cloudCol, cloud * 0.96);
  }

  // ---- horizon haze band ----
  vec3 haze = horizonBase(vec3(dir.x, 0.0, dir.z), sunDir);
  haze += vec3(1.15, 0.26, 0.045) * exp(-ang * 3.2) * 0.14;
  float hz = exp(-max(dir.y, 0.0) * 18.0);
  col = mix(col, haze, hz * 0.30);

  // ---- sun disc ----
  float R = 0.027;
  float sunDisc = 1.0 - smoothstep(R * 0.90, R * 1.035, ang);
  vec3 sCol = mix(vec3(1.70, 0.40, 0.050), vec3(2.3, 1.12, 0.42), smoothstep(R, R * 0.08, ang));
  float burn = sunDisc * (0.36 + 0.64 * smoothstep(0.22, 0.01, hh));
  col = mix(col, sCol * 4.4, clamp(burn, 0.0, 1.0));

  // ---- night / storm / lightning grading ----
  if(uNight > 0.001){
    float lumN = dot(col, vec3(0.25, 0.5, 0.25));
    vec3 nightBase = mix(vec3(0.0012, 0.0030, 0.016), vec3(0.0045, 0.010, 0.036), smoothstep(0.0, 0.55, dir.y));
    vec3 cN = col / (1.0 + 1.5 * col);
    vec3 nightCol = nightBase * (0.55 + lumN * 0.40) + cN * vec3(0.055, 0.085, 0.17);
    // horizon keeps a faint cool afterglow
    nightCol += vec3(0.020, 0.028, 0.065) * exp(-max(dir.y, 0.0) * 9.0) * (0.35 + 0.65 * w);
    float Rm = 0.024;
    float moon = 1.0 - smoothstep(Rm * 0.86, Rm * 1.03, ang);
    nightCol = mix(nightCol, vec3(0.82, 0.96, 1.25) * (0.72 + 0.28 * smoothstep(Rm, 0.0, ang)), moon * 0.95);
    // halo around the moon
    nightCol += vec3(0.16, 0.22, 0.36) * exp(-ang * 16.0) * 0.45;
    vec2 spN = dir.xz / (dir.y + 0.22) * 42.0;
    vec2 sidN = floor(spN); vec2 sfN = fract(spN) - 0.5;
    float rn = hash21(sidN);
    float starN = step(0.945, rn) * smoothstep(0.30, 0.025, length(sfN + (vec2(hash21(sidN + 3.7), hash21(sidN + 9.1)) - 0.5) * 0.6));
    nightCol += vec3(0.65, 0.80, 1.15) * starN * (0.55 + 0.45 * sin(time * 1.6 + rn * 70.0)) * smoothstep(0.02, 0.22, dir.y) * 1.5;
    col = mix(col, nightCol, smoothstep(0.06, 0.72, uNight));
  }
  if(uStorm > 0.001){
    float lumS = dot(col, vec3(0.25, 0.5, 0.25));
    vec3 stormCol = mix(col * vec3(0.36, 0.39, 0.52), vec3(lumS) * vec3(0.17, 0.20, 0.29), 0.58);
    col = mix(col, stormCol, uStorm);
  }
  col += vec3(0.62, 0.74, 1.0) * uFlash * (0.22 + 0.50 * smoothstep(0.0, 0.55, dir.y)) * (1.0 - 0.4 * uNight);
  col += vec3(1.0, 0.95, 0.85) * uFlash * 0.14 * pow(max(dot(dir, sunDir), 0.0), 4.0);

  if(uEnvMode > 0.5){
    float below = smoothstep(0.0, -0.25, dir.y);
    col = mix(col, vec3(0.010, 0.014, 0.028), below);
  }
  return col;
}

void main(){
  vec3 dir = normalize(vWorldDir);
  vec3 col = skyColor(dir, uTime, uCloudCover);
  // dithering
  float dh = hash21(gl_FragCoord.xy + fract(uTime) * 7.0) - 0.5;
  col += dh * 0.018;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
`;

export const SKY_VERTEX = /* glsl */`
varying vec3 vWorldDir;
void main(){
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldDir = wp.xyz - cameraPosition;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export function createSky(sunDir, time = 0) {
  const geo = new THREE.SphereGeometry(1800, 64, 40);
  const mat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERTEX,
    fragmentShader: SKY_FRAGMENT,
    uniforms: {
      uSunDir: { value: sunDir.clone() },
      uTime: { value: time },
      uCloudCover: { value: 0.0 },
      uEnvMode: { value: 0.0 },
      uNight: { value: 0.0 },
      uStorm: { value: 0.0 },
      uFlash: { value: 0.0 },
    },
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -100;
  mesh.matrixAutoUpdate = true;
  return mesh;
}
