/* ============================================================================
 * TP. Đà Nẵng 3D Digital Twin — Advanced WebGL Graphics Engine v38 (Three.js r128)
 * Bầu trời quang học Rayleigh/Mie + Mây thể tích Domain-Warped FBM 4-octave tự đổ bóng,
 * Mặt biển Vịnh Đà Nẵng – Mỹ Khê – Sơn Trà chuyển sắc ngọc bích -> lam thẫm,
 * Sóng FBM phi tuần hoàn (0% vằn sọc, 0% Moiré) + Phản xạ LED 4 cầu Sông Hàn đêm,
 * Sương mây núi nhẹ quanh Bà Nà Hills – Cầu Vàng – Đèo Hải Vân – Đỉnh Bàn Cờ,
 * Cân bằng phơi sáng AgX-like filmic, Cây xanh Vertex AO & Đá kè Granite rêu 8 cạnh.
 * ============================================================================ */
(function (global) {
  'use strict';

  const THREE = global.THREE;
  if (!THREE) {
    throw new Error('DanangGraphics yêu cầu THREE (Three.js r128) được nạp trước.');
  }

  function clamp(v, min, max) {
    return v < min ? min : (v > max ? max : v);
  }

  function clamp01(v) {
    return v < 0 ? 0 : (v > 1 ? 1 : v);
  }

  function smoothstep(edge0, edge1, x) {
    const t = clamp01((x - edge0) / (edge1 - edge0));
    return t * t * (3 - 2 * t);
  }

  // ==================== 1. KHÍ QUYỂN & BẦU TRỜI THEO TỪNG PHÚT (v38) ====================
  // Cân bằng độ sâu ban đêm điện ảnh (hạ ambient xám, giữ trời đêm xanh thẫm sâu & đèn rực rỡ)
  const ATMOS_KEYFRAMES = [
    { m: 0,    top: 0x030814, hor: 0x0a182e, bot: 0x02050d, sun: 0x7ca7e0, sunI: 0.24, hSky: 0x162e4f, hGnd: 0x070d18, hI: 0.26, gold: 0.00, blue: 0.00, night: 0.96, exp: 1.02 },
    { m: 300,  top: 0x061022, hor: 0x142642, bot: 0x040914, sun: 0x90b3e4, sunI: 0.34, hSky: 0x1d385c, hGnd: 0x0b1322, hI: 0.34, gold: 0.14, blue: 0.42, night: 0.72, exp: 1.02 },
    { m: 365,  top: 0x2b558e, hor: 0xf7b986, bot: 0x143348, sun: 0xffba7f, sunI: 1.88, hSky: 0xfcd5a4, hGnd: 0x2a3647, hI: 0.72, gold: 0.98, blue: 0.05, night: 0.12, exp: 0.99 },
    { m: 440,  top: 0x2362a8, hor: 0xcbe3f7, bot: 0x12364d, sun: 0xffeed9, sunI: 2.04, hSky: 0xdceeff, hGnd: 0x313f52, hI: 0.84, gold: 0.16, blue: 0.00, night: 0.00, exp: 1.00 },
    { m: 600,  top: 0x1d5ca6, hor: 0xd0e7f8, bot: 0x10354b, sun: 0xfff7ea, sunI: 2.15, hSky: 0xe0f1fe, hGnd: 0x344254, hI: 0.88, gold: 0.00, blue: 0.00, night: 0.00, exp: 1.00 },
    { m: 780,  top: 0x1855a0, hor: 0xd4eaf9, bot: 0x113850, sun: 0xfffaf0, sunI: 2.20, hSky: 0xe2f2ff, hGnd: 0x39475c, hI: 0.90, gold: 0.00, blue: 0.00, night: 0.00, exp: 0.98 },
    { m: 960,  top: 0x2661a3, hor: 0xdbe7f2, bot: 0x13364c, sun: 0xffead0, sunI: 2.00, hSky: 0xdcebfd, hGnd: 0x313f52, hI: 0.82, gold: 0.24, blue: 0.00, night: 0.00, exp: 1.00 },
    { m: 1035, top: 0x2e518a, hor: 0xf6a36a, bot: 0x162d42, sun: 0xffb26b, sunI: 1.90, hSky: 0xfcd59c, hGnd: 0x2b3648, hI: 0.70, gold: 1.00, blue: 0.05, night: 0.34, exp: 1.00 },
    { m: 1070, top: 0x1a3264, hor: 0xd6745e, bot: 0x0f1f33, sun: 0xff8e5c, sunI: 1.12, hSky: 0xb195c4, hGnd: 0x1d2738, hI: 0.56, gold: 0.68, blue: 0.62, night: 0.52, exp: 1.01 },
    { m: 1095, top: 0x091836, hor: 0x32527d, bot: 0x060f1f, sun: 0x76a2dc, sunI: 0.54, hSky: 0x31568a, hGnd: 0x101a2c, hI: 0.48, gold: 0.14, blue: 1.00, night: 0.68, exp: 1.05 },
    { m: 1135, top: 0x050d20, hor: 0x122440, bot: 0x030812, sun: 0x7ca7e0, sunI: 0.32, hSky: 0x1c3559, hGnd: 0x0a1220, hI: 0.32, gold: 0.00, blue: 0.30, night: 0.90, exp: 1.03 },
    { m: 1230, top: 0x030814, hor: 0x0a182e, bot: 0x02050d, sun: 0x7ca7e0, sunI: 0.24, hSky: 0x162e4f, hGnd: 0x070d18, hI: 0.26, gold: 0.00, blue: 0.00, night: 0.95, exp: 1.02 },
    { m: 1440, top: 0x030814, hor: 0x0a182e, bot: 0x02050d, sun: 0x7ca7e0, sunI: 0.24, hSky: 0x162e4f, hGnd: 0x070d18, hI: 0.26, gold: 0.00, blue: 0.00, night: 0.96, exp: 1.02 },
  ];

  const _cA = new THREE.Color();
  const _cB = new THREE.Color();

  function lerpHexColor(hexA, hexB, t, outColor) {
    _cA.setHex(hexA);
    _cB.setHex(hexB);
    return (outColor || new THREE.Color()).copy(_cA).lerp(_cB, t);
  }

  function computeSunDirection(minutes) {
    const daySpan = 1090 - 330;
    const isDayArc = minutes >= 320 && minutes <= 1105;
    if (isDayArc) {
      const u = clamp01((minutes - 330) / daySpan);
      const elevAngle = Math.sin(u * Math.PI) * 1.18 + 0.045;
      const azim = Math.PI * (0.04 + u * 0.92);
      const cosEl = Math.cos(elevAngle);
      return new THREE.Vector3(
        Math.cos(azim) * cosEl,
        Math.max(0.055, Math.sin(elevAngle)),
        Math.sin(azim) * cosEl * 0.62
      ).normalize();
    }
    const nightT = minutes > 1105
      ? (minutes - 1105) / (1440 - 1105 + 320)
      : (minutes + (1440 - 1105)) / (1440 - 1105 + 320);
    const moonAz = 0.55 + nightT * 1.45;
    const moonEl = 0.34 + 0.14 * Math.sin(nightT * Math.PI);
    return new THREE.Vector3(
      Math.cos(moonAz) * Math.cos(moonEl),
      Math.sin(moonEl),
      Math.sin(moonAz) * Math.cos(moonEl)
    ).normalize();
  }

  function computeAtmosphereState(minutes, fogPct, nightSliderPct) {
    const rawMins = typeof minutes === 'number' && !isNaN(minutes) ? minutes : 600;
    const m = ((rawMins % 1440) + 1440) % 1440;
    const fog = clamp(typeof fogPct === 'number' && !isNaN(fogPct) ? fogPct : 12, 0, 100);

    let k0 = ATMOS_KEYFRAMES[0];
    let k1 = ATMOS_KEYFRAMES[ATMOS_KEYFRAMES.length - 1];
    for (let i = 0; i < ATMOS_KEYFRAMES.length - 1; i++) {
      if (m >= ATMOS_KEYFRAMES[i].m && m <= ATMOS_KEYFRAMES[i + 1].m) {
        k0 = ATMOS_KEYFRAMES[i];
        k1 = ATMOS_KEYFRAMES[i + 1];
        break;
      }
    }
    const span = Math.max(1, k1.m - k0.m);
    const lin = clamp01((m - k0.m) / span);
    const t = 0.5 - 0.5 * Math.cos(lin * Math.PI);

    const autoNight = k0.night + (k1.night - k0.night) * t;
    const hasExplicitNight = typeof nightSliderPct === 'number' && !isNaN(nightSliderPct) && nightSliderPct >= 0;
    const nightFactor = hasExplicitNight ? clamp01(nightSliderPct / 100) : clamp01(autoNight);

    const goldenFactor = clamp01(k0.gold + (k1.gold - k0.gold) * t);
    const blueHourFactor = clamp01(k0.blue + (k1.blue - k0.blue) * t);
    const sunDir = computeSunDirection(m);
    const sunDayMask = smoothstep(322, 348, m) * (1.0 - smoothstep(1078, 1112, m));

    const topColor = lerpHexColor(k0.top, k1.top, t);
    const horizonColor = lerpHexColor(k0.hor, k1.hor, t);
    const bottomColor = lerpHexColor(k0.bot, k1.bot, t);
    const sunColor = lerpHexColor(k0.sun, k1.sun, t);
    const hemiSky = lerpHexColor(k0.hSky, k1.hSky, t);
    const hemiGround = lerpHexColor(k0.hGnd, k1.hGnd, t);

    // Sương mù chân trời dịu hơn, giữ sắc nét núi Bà Nà & Sơn Trà từ 26 km
    const fogDensity = 0.0000024 + (fog / 100) * 0.0000138 + goldenFactor * 0.0000015;

    return {
      minutes: m,
      fogPct: fog,
      nightFactor: nightFactor,
      skyDarkness: clamp01(autoNight),
      goldenFactor: goldenFactor,
      blueHourFactor: blueHourFactor,
      sunVisibility: sunDayMask,
      sunDir: sunDir,
      topColor: topColor,
      horizonColor: horizonColor,
      bottomColor: bottomColor,
      sunColor: sunColor,
      sunIntensity: k0.sunI + (k1.sunI - k0.sunI) * t,
      hemiSky: hemiSky,
      hemiGround: hemiGround,
      hemiIntensity: k0.hI + (k1.hI - k0.hI) * t,
      fogDensity: fogDensity,
      exposure: k0.exp + (k1.exp - k0.exp) * t,
    };
  }

  // ==================== 2. BẦU TRỜI QUANG HỌC + MÂY THỂ TÍCH FBM 4-OCTAVE (v38) ====================
  function createPhysicalSkyDome() {
    const uniforms = {
      topColor: { value: new THREE.Color(0x1d5ca6) },
      horizonColor: { value: new THREE.Color(0xd0e7f8) },
      bottomColor: { value: new THREE.Color(0x10354b) },
      uSunDir: { value: new THREE.Vector3(0.55, 0.72, 0.42).normalize() },
      uSunColor: { value: new THREE.Color(0xfff7ea) },
      uTime: { value: 0.0 },
      uNightFactor: { value: 0.0 },
      uSkyDarkness: { value: 0.0 },
      uGoldenFactor: { value: 0.0 },
      uBlueHourFactor: { value: 0.0 },
      uSunVisibility: { value: 1.0 },
    };

    const vertexShader = [
      'varying vec3 vWorldDir;',
      'void main() {',
      '  vWorldDir = position;',
      '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
      '}',
    ].join('\n');

    const fragmentShader = [
      'uniform vec3 topColor;',
      'uniform vec3 horizonColor;',
      'uniform vec3 bottomColor;',
      'uniform vec3 uSunDir;',
      'uniform vec3 uSunColor;',
      'uniform float uTime;',
      'uniform float uNightFactor;',
      'uniform float uSkyDarkness;',
      'uniform float uGoldenFactor;',
      'uniform float uBlueHourFactor;',
      'uniform float uSunVisibility;',
      'varying vec3 vWorldDir;',
      '',
      'float hash21(vec2 p) {',
      '  p = fract(p * vec2(123.34, 456.21));',
      '  p += dot(p, p + 45.32);',
      '  return fract(p.x * p.y);',
      '}',
      '',
      'float hash31(vec3 p) {',
      '  p = fract(p * vec3(0.1031, 0.1030, 0.0973));',
      '  p += dot(p, p.yxz + 33.33);',
      '  return fract((p.x + p.y) * p.z);',
      '}',
      '',
      'float noise2D(vec2 p) {',
      '  vec2 i = floor(p);',
      '  vec2 f = fract(p);',
      '  vec2 u = f * f * (3.0 - 2.0 * f);',
      '  return mix(',
      '    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),',
      '    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),',
      '    u.y',
      '  );',
      '}',
      '',
      'float fbm4(vec2 p) {',
      '  float v = 0.0;',
      '  float a = 0.5;',
      '  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);',
      '  for (int i = 0; i < 4; i++) {',
      '    v += a * noise2D(p);',
      '    p = rot * p * 2.04 + vec2(17.1, 31.7);',
      '    a *= 0.5;',
      '  }',
      '  return v;',
      '}',
      '',
      'float starLayer(vec3 dir, float scale, float threshold, float time) {',
      '  vec3 grid = dir * scale;',
      '  vec3 cell = floor(grid);',
      '  vec3 f = fract(grid) - 0.5;',
      '  float rnd = hash31(cell);',
      '  if (rnd < threshold) return 0.0;',
      '  vec3 jitter = vec3(hash31(cell + 1.3), hash31(cell + 2.7), hash31(cell + 4.1)) - 0.5;',
      '  float d = length(f - jitter * 0.45);',
      '  float size = mix(0.06, 0.14, fract(rnd * 73.1));',
      '  float core = smoothstep(size, 0.0, d);',
      '  float twinkle = 0.65 + 0.35 * sin(time * (1.4 + fract(rnd * 19.3) * 2.4) + rnd * 62.8);',
      '  return core * twinkle;',
      '}',
      '',
      'void main() {',
      '  vec3 dir = normalize(vWorldDir);',
      '  vec3 sunDir = normalize(uSunDir);',
      '  float h = dir.y;',
      '  float up = clamp(h, 0.0, 1.0);',
      '',
      '  // Tán xạ Rayleigh 3 dải màu (chân trời -> trung thiên -> thiên đỉnh) giàu chiều sâu quang học',
      '  vec3 midTint = mix(horizonColor, topColor, 0.42);',
      '  vec3 skyCol = h >= 0.0',
      '    ? mix(mix(horizonColor, midTint, smoothstep(0.0, 0.22, up)), topColor, smoothstep(0.16, 0.78, up))',
      '    : mix(horizonColor, bottomColor, smoothstep(0.0, 0.28, -h));',
      '',
      '  float sunCos = max(1e-4, dot(dir, sunDir));',
      '  float aboveHor = smoothstep(-0.04, 0.08, h);',
      '  float dayFactor = clamp(1.0 - uSkyDarkness, 0.0, 1.0);',
      '',
      '  // Vành sáng tán xạ chân trời ấm áp bình minh Mỹ Khê / hoàng hôn Hải Vân',
      '  float horBand = pow(max(1.0 - clamp(abs(h), 0.0, 1.0), 1e-4), 4.6);',
      '  float azGlow = pow(max(1e-4, dot(normalize(vec3(dir.x, 0.0, dir.z) + vec3(1e-5)), normalize(vec3(sunDir.x, 0.0, sunDir.z) + vec3(1e-5)))), 2.0);',
      '  skyCol += uSunColor * (horBand * (0.16 + 0.36 * azGlow) * uGoldenFactor * uSunVisibility);',
      '',
      '  // Ánh sáng đô thị ấm cực nhẹ ở đường chân trời ban đêm',
      '  if (uSkyDarkness > 0.22) {',
      '    float nGlow = smoothstep(0.22, 0.85, uSkyDarkness) * exp(-abs(h) * 14.0);',
      '    float gNoise = 0.55 + 0.45 * noise2D(dir.xz * 3.4);',
      '    skyCol += vec3(0.22, 0.14, 0.08) * nGlow * gNoise * 0.58;',
      '  }',
      '',
      '  // Tán xạ Mie 3 tầng + đĩa Mặt trời sắc nét (an toàn NaN ANGLE D3D11)',
      '  float mieWide = pow(sunCos, 9.0) * 0.22;',
      '  float mieMid = pow(sunCos, 64.0) * 0.38;',
      '  float mieTight = pow(sunCos, 360.0) * 0.82;',
      '  float sunDisc = smoothstep(0.99945, 0.99982, sunCos);',
      '  vec3 sunGlow = uSunColor * (mieWide + mieMid + mieTight) * aboveHor * uSunVisibility;',
      '  vec3 sunCore = mix(uSunColor, vec3(1.0, 0.98, 0.92), 0.65) * (sunDisc * 1.40 * aboveHor * uSunVisibility);',
      '  skyCol += sunGlow + sunCore;',
      '',
      '  // Mây thể tích Domain-Warped FBM 4-octave tự đổ bóng (ported từ HCMC pbr_studio_engine v3.20+)',
      '  float cloudMask = 0.0;',
      '  if (h > 0.004) {',
      '    vec2 cUv = (dir.xz / (h + 0.22)) * 0.82 + vec2(uTime * 0.0065, uTime * 0.0028);',
      '    vec2 warp = vec2(fbm4(cUv * 0.55 + vec2(3.1, 7.4)), fbm4(cUv * 0.55 + vec2(8.6, 2.3)));',
      '    float cDens = fbm4(cUv + warp * 0.52);',
      '    float cFine = fbm4(cUv * 2.15 - vec2(uTime * 0.0045, 0.0));',
      '    float cov = smoothstep(0.39, 0.72, cDens * 0.74 + cFine * 0.26);',
      '    float litSample = fbm4(cUv + warp * 0.52 + sunDir.xz * 0.14);',
      '    float selfShadow = clamp(0.60 + (cDens - litSample) * 2.25, 0.30, 1.12);',
      '',
      '    vec3 cLitDay = mix(vec3(1.00, 0.99, 0.98), vec3(1.00, 0.78, 0.54), uGoldenFactor * 0.88);',
      '    vec3 cShadeDay = mix(vec3(0.60, 0.72, 0.86), vec3(0.55, 0.41, 0.52), uGoldenFactor * 0.85);',
      '    vec3 cLitNight = vec3(0.11, 0.17, 0.28);',
      '    vec3 cShadeNight = vec3(0.04, 0.07, 0.14);',
      '    vec3 cloudLit = mix(cLitNight, cLitDay, pow(max(dayFactor, 1e-4), 0.75));',
      '    vec3 cloudShade = mix(cShadeNight, cShadeDay, pow(max(dayFactor, 1e-4), 0.75));',
      '    cloudLit = mix(cloudLit, vec3(0.26, 0.38, 0.58), uBlueHourFactor * 0.55);',
      '    cloudShade = mix(cloudShade, vec3(0.11, 0.18, 0.34), uBlueHourFactor * 0.55);',
      '',
      '    vec3 cloudCol = mix(cloudShade, cloudLit, selfShadow);',
      '    cloudCol += uSunColor * (pow(sunCos, 14.0) * 0.38 * uSunVisibility * (1.0 - cov * 0.45));',
      '    float cloudFade = smoothstep(0.008, 0.085, h) * (1.0 - smoothstep(0.76, 0.99, h) * 0.32);',
      '    float cloudVis = cov * cloudFade * mix(0.26, 0.84, clamp(dayFactor + uGoldenFactor * 0.35, 0.0, 1.0));',
      '    cloudMask = cloudVis;',
      '    skyCol = mix(skyCol, cloudCol, cloudVis);',
      '  }',
      '',
      '  // Bầu trời sao 2 lớp lấp lánh dịu ban đêm',
      '  float starStrength = smoothstep(0.32, 0.80, max(uNightFactor, uSkyDarkness * 0.92));',
      '  if (starStrength > 0.001 && h > 0.02) {',
      '    float s1 = starLayer(dir, 145.0, 0.985, uTime);',
      '    float s2 = starLayer(dir, 240.0, 0.990, uTime * 1.25);',
      '    float stars = (s1 * 0.90 + s2 * 0.58) * smoothstep(0.03, 0.24, h) * (1.0 - cloudMask * 0.85);',
      '    skyCol += vec3(0.84, 0.91, 1.0) * stars * starStrength * 1.05;',
      '  }',
      '',
      '  // Hòa sương chân trời mượt tuyệt đối khớp scene.fog.color',
      '  float horLock = 1.0 - smoothstep(0.0, 0.036, abs(h));',
      '  skyCol = mix(skyCol, horizonColor, horLock * 0.82);',
      '',
      '  gl_FragColor = vec4(skyCol, 1.0);',
      '}',
    ].join('\n');

    const geo = new THREE.SphereGeometry(95000, 48, 24);
    const mat = new THREE.ShaderMaterial({
      uniforms: uniforms,
      vertexShader: vertexShader,
      fragmentShader: fragmentShader,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
      toneMapped: false,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'Danang_Physical_SkyDome';
    mesh.renderOrder = -1000;
    mesh.frustumCulled = false;

    function update(sunDir, moodState, elapsedSec) {
      if (sunDir) uniforms.uSunDir.value.copy(sunDir).normalize();
      if (moodState) {
        if (moodState.topColor) uniforms.topColor.value.copy(moodState.topColor);
        if (moodState.horizonColor) uniforms.horizonColor.value.copy(moodState.horizonColor);
        if (moodState.bottomColor) uniforms.bottomColor.value.copy(moodState.bottomColor);
        if (moodState.sunColor) uniforms.uSunColor.value.copy(moodState.sunColor);
        if (typeof moodState.nightFactor === 'number') uniforms.uNightFactor.value = moodState.nightFactor;
        if (typeof moodState.skyDarkness === 'number') uniforms.uSkyDarkness.value = moodState.skyDarkness;
        if (typeof moodState.goldenFactor === 'number') uniforms.uGoldenFactor.value = moodState.goldenFactor;
        if (typeof moodState.blueHourFactor === 'number') uniforms.uBlueHourFactor.value = moodState.blueHourFactor;
        if (typeof moodState.sunVisibility === 'number') uniforms.uSunVisibility.value = moodState.sunVisibility;
      }
      if (typeof elapsedSec === 'number') uniforms.uTime.value = elapsedSec;
    }

    return { mesh: mesh, uniforms: uniforms, update: update };
  }

  // ==================== 3. BỘ ĐIỀU KHIỂN IBL PMREM (EQUIRECTANGULAR AN TOÀN 0 NaN) ====================
  function createEnvironmentController(renderer, scene) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    if (typeof pmrem.compileEquirectangularShader === 'function') {
      try { pmrem.compileEquirectangularShader(); } catch (e) {}
    }

    const width = 128;
    const height = 64;
    const data = new Uint8Array(width * height * 4);
    const equiTex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.UnsignedByteType);
    equiTex.mapping = THREE.EquirectangularReflectionMapping;
    equiTex.encoding = THREE.sRGBEncoding;
    equiTex.magFilter = THREE.LinearFilter;
    equiTex.minFilter = THREE.LinearFilter;
    equiTex.wrapS = THREE.RepeatWrapping;
    equiTex.wrapT = THREE.ClampToEdgeWrapping;
    equiTex.generateMipmaps = false;

    const _sunDir = new THREE.Vector3(0.55, 0.72, 0.42).normalize();
    const _top = new THREE.Color(0x1d5ca6);
    const _hor = new THREE.Color(0xd0e7f8);
    const _bot = new THREE.Color(0x10354b);
    const _sun = new THREE.Color(0xfff7ea);

    let currentRT = null;
    let lastBakeAt = -Infinity;
    let lastMinutes = null;
    let lastNightFactor = null;
    let lastGoldenFactor = null;
    let lastBlueHourFactor = null;

    function minuteDistance(a, b) {
      const diff = Math.abs(a - b);
      return Math.min(diff, 1440 - diff);
    }

    function paintEquirectangular(sunStrength) {
      const sx = _sunDir.x;
      const sy = _sunDir.y;
      const sz = _sunDir.z;

      for (let y = 0; y < height; y++) {
        const v = (y + 0.5) / height;
        const lat = (v - 0.5) * Math.PI;
        const dy = Math.sin(lat);
        const cosLat = Math.cos(lat);

        let baseR, baseG, baseB;
        if (dy >= 0) {
          const k = Math.pow(Math.max(0.0001, dy), 0.55);
          baseR = _hor.r + (_top.r - _hor.r) * k;
          baseG = _hor.g + (_top.g - _hor.g) * k;
          baseB = _hor.b + (_top.b - _hor.b) * k;
        } else {
          const k = smoothstep(0.0, 0.42, -dy);
          const gndR = _hor.r * 0.48;
          const gndG = _hor.g * 0.52;
          const gndB = _hor.b * 0.58;
          baseR = gndR + (_bot.r - gndR) * k;
          baseG = gndG + (_bot.g - gndG) * k;
          baseB = gndB + (_bot.b - gndB) * k;
        }

        for (let x = 0; x < width; x++) {
          const u = (x + 0.5) / width;
          const phi = (u - 0.5) * Math.PI * 2.0;
          const dx = cosLat * Math.cos(phi);
          const dz = cosLat * Math.sin(phi);

          const dotS = Math.max(0, dx * sx + dy * sy + dz * sz);
          const glow = (Math.pow(dotS, 14) * 0.32 + Math.pow(dotS, 96) * 1.10) * sunStrength;

          const r = clamp01(baseR + _sun.r * glow);
          const g = clamp01(baseG + _sun.g * glow);
          const b = clamp01(baseB + _sun.b * glow);

          const idx = (y * width + x) * 4;
          data[idx] = Math.round(r * 255);
          data[idx + 1] = Math.round(g * 255);
          data[idx + 2] = Math.round(b * 255);
          data[idx + 3] = 255;
        }
      }
      equiTex.needsUpdate = true;
    }

    function update(sunDir, moodState, force) {
      if (!moodState) return;
      const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      const mins = typeof moodState.minutes === 'number' ? moodState.minutes : 600;
      const nf = typeof moodState.nightFactor === 'number' ? moodState.nightFactor : 0;
      const gf = typeof moodState.goldenFactor === 'number' ? moodState.goldenFactor : 0;
      const bf = typeof moodState.blueHourFactor === 'number' ? moodState.blueHourFactor : 0;

      const phaseJump = lastNightFactor === null ||
        Math.abs(nf - lastNightFactor) >= 0.14 ||
        Math.abs(gf - lastGoldenFactor) >= 0.22 ||
        Math.abs(bf - lastBlueHourFactor) >= 0.22;
      const minChanged = lastMinutes === null || minuteDistance(mins, lastMinutes) >= 12;

      if (!force) {
        if (!minChanged && !phaseJump) return;
        if (now - lastBakeAt < 350) return;
      }

      if (sunDir) _sunDir.copy(sunDir).normalize();
      if (moodState.topColor) _top.copy(moodState.topColor);
      if (moodState.horizonColor) _hor.copy(moodState.horizonColor);
      if (moodState.bottomColor) _bot.copy(moodState.bottomColor);
      if (moodState.sunColor) _sun.copy(moodState.sunColor);

      const sunVis = typeof moodState.sunVisibility === 'number' ? moodState.sunVisibility : (1 - nf * 0.78);
      const sunStrength = 0.14 + 1.18 * sunVis;
      paintEquirectangular(sunStrength);

      const nextRT = pmrem.fromEquirectangular(equiTex);
      const prevRT = currentRT;
      currentRT = nextRT;
      scene.environment = nextRT.texture;
      if (prevRT && typeof prevRT.dispose === 'function') prevRT.dispose();

      lastBakeAt = now;
      lastMinutes = mins;
      lastNightFactor = nf;
      lastGoldenFactor = gf;
      lastBlueHourFactor = bf;
    }

    function dispose() {
      if (currentRT) {
        currentRT.dispose();
        currentRT = null;
      }
      equiTex.dispose();
      pmrem.dispose();
    }

    return { update: update, dispose: dispose };
  }

  // ==================== 4. MẶT BIỂN VỊNH ĐÀ NẴNG – MỸ KHÊ – SÔNG HÀN v38 ====================
  // - Sóng phi tuần hoàn Domain-Warped FBM (0% vằn sọc chéo, 0% Moiré từ 26 km)
  // - Dải nước nông ngọc bích ven Mỹ Khê / Bãi Bụt / Sơn Trà -> lam thẫm ngoài khơi
  // - Phản xạ LED đổi màu tinh tế của 4 cầu: Cầu Rồng, Sông Hàn, Trần Thị Lý, Thuận Phước
  function createRealisticSeaMesh() {
    const seaGeo = new THREE.PlaneGeometry(160000, 160000, 96, 96);
    seaGeo.rotateX(-Math.PI / 2);

    const fogUniforms = THREE.UniformsUtils.clone(THREE.UniformsLib.fog);
    const customUniforms = {
      uTime: { value: 0.0 },
      uSunDir: { value: new THREE.Vector3(0.55, 0.72, 0.42).normalize() },
      uSunColor: { value: new THREE.Color(0xfff7ea) },
      uTopColor: { value: new THREE.Color(0x1d5ca6) },
      uHorizonColor: { value: new THREE.Color(0xd0e7f8) },
      uDeepColor: { value: new THREE.Color(0x052d52) },
      uShallowColor: { value: new THREE.Color(0x0fa8a8) },
      uTurquoiseColor: { value: new THREE.Color(0x18c4b4) },
      uCameraPos: { value: new THREE.Vector3(7800, 12000, 24000) },
      uNightFactor: { value: 0.0 },
      uSkyDarkness: { value: 0.0 },
      uGoldenFactor: { value: 0.0 },
      uSunSpecStrength: { value: 1.0 },
    };

    const uniforms = THREE.UniformsUtils.merge([fogUniforms, customUniforms]);

    const vertexShader = [
      '#include <common>',
      '#include <fog_pars_vertex>',
      '#include <logdepthbuf_pars_vertex>',
      'uniform float uTime;',
      'uniform vec3 uCameraPos;',
      'varying vec3 vWorldPos;',
      'varying float vWaveCrest;',
      'void main() {',
      '  vec4 worldPosition = modelMatrix * vec4(position, 1.0);',
      '  float distToCam = length(uCameraPos - worldPosition.xyz);',
      '  float waveAmp = exp(-distToCam * 0.00032);',
      '  float w1 = sin(worldPosition.x * 0.0048 + worldPosition.z * 0.0031 + uTime * 0.75) * 0.04;',
      '  float w2 = cos(worldPosition.x * 0.0035 - worldPosition.z * 0.0061 + uTime * 0.62) * 0.03;',
      '  worldPosition.y += (w1 + w2) * waveAmp;',
      '  vWorldPos = worldPosition.xyz;',
      '  vWaveCrest = (w1 + w2) * 2.4;',
      '  vec4 mvPosition = viewMatrix * worldPosition;',
      '  gl_Position = projectionMatrix * mvPosition;',
      '  #include <logdepthbuf_vertex>',
      '  #include <fog_vertex>',
      '}',
    ].join('\n');

    const fragmentShader = [
      '#include <common>',
      '#include <fog_pars_fragment>',
      '#include <logdepthbuf_pars_fragment>',
      'uniform float uTime;',
      'uniform vec3 uSunDir;',
      'uniform vec3 uSunColor;',
      'uniform vec3 uTopColor;',
      'uniform vec3 uHorizonColor;',
      'uniform vec3 uDeepColor;',
      'uniform vec3 uShallowColor;',
      'uniform vec3 uTurquoiseColor;',
      'uniform vec3 uCameraPos;',
      'uniform float uNightFactor;',
      'uniform float uSkyDarkness;',
      'uniform float uGoldenFactor;',
      'uniform float uSunSpecStrength;',
      'varying vec3 vWorldPos;',
      'varying float vWaveCrest;',
      '',
      'float hash21(vec2 p) {',
      '  p = fract(p * vec2(127.1, 311.7));',
      '  p += dot(p, p + 34.23);',
      '  return fract(p.x * p.y);',
      '}',
      '',
      'float wNoise(vec2 p) {',
      '  vec2 i = floor(p);',
      '  vec2 f = fract(p);',
      '  vec2 u = f * f * (3.0 - 2.0 * f);',
      '  return mix(',
      '    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),',
      '    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),',
      '    u.y',
      '  );',
      '}',
      '',
      'float wFbm3(vec2 p) {',
      '  float s = 0.0;',
      '  float a = 0.5;',
      '  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);',
      '  for (int i = 0; i < 3; i++) {',
      '    s += a * wNoise(p);',
      '    p = rot * p * 2.07 + vec2(11.3, 27.9);',
      '    a *= 0.5;',
      '  }',
      '  return s;',
      '}',
      '',
      'float bridgePool(vec2 p, vec2 c, vec2 rad) {',
      '  vec2 d = (p - c) / rad;',
      '  return exp(-dot(d, d));',
      '}',
      '',
      'void main() {',
      '  #include <logdepthbuf_fragment>',
      '',
      '  vec3 toCam = uCameraPos - vWorldPos;',
      '  float distToCam = length(toCam);',
      '  vec3 V = toCam / max(distToCam, 0.001);',
      '  vec3 L = normalize(uSunDir);',
      '  vec2 p = vWorldPos.xz;',
      '  float dayW = clamp(1.0 - uSkyDarkness, 0.0, 1.0);',
      '',
      '  // Suy giảm mượt theo cự ly -> 0% vân Moiré ở toàn cảnh 26 km, 0% sọc chéo ở cự ly gần',
      '  float swellFade = 1.0 - smoothstep(10000.0, 48000.0, distToCam);',
      '  float midFade = 1.0 - smoothstep(2200.0, 13000.0, distToCam);',
      '  float microFade = 1.0 - smoothstep(450.0, 3200.0, distToCam);',
      '',
      '  // Sóng phi tuần hoàn Domain-Warped FBM (ported từ HCMC pbr_studio_engine v6)',
      '  vec2 warp = vec2(',
      '    wFbm3(p * 0.0016 + vec2(uTime * 0.035, -uTime * 0.024)),',
      '    wFbm3(p * 0.0016 + vec2(-uTime * 0.029, uTime * 0.038) + vec2(4.7, 9.2))',
      '  );',
      '  vec2 pSwell = p * 0.0036 + warp * 1.45 + vec2(uTime * 0.045, uTime * 0.022);',
      '  float h0 = wFbm3(pSwell);',
      '  float hX = wFbm3(pSwell + vec2(0.085, 0.0));',
      '  float hZ = wFbm3(pSwell + vec2(0.0, 0.085));',
      '  vec2 grad = vec2(h0 - hX, h0 - hZ) * (0.28 * swellFade);',
      '',
      '  float fineR = 0.5;',
      '  if (midFade > 0.01) {',
      '    vec2 pMid = p * 0.0145 - warp * 0.85 + vec2(-uTime * 0.075, uTime * 0.055);',
      '    float m0 = wFbm3(pMid);',
      '    float mX = wFbm3(pMid + vec2(0.11, 0.0));',
      '    float mZ = wFbm3(pMid + vec2(0.0, 0.11));',
      '    grad += vec2(m0 - mX, m0 - mZ) * (0.34 * midFade);',
      '    fineR = m0;',
      '  }',
      '  if (microFade > 0.01) {',
      '    vec2 pMicro = p * 0.052 + warp * 0.5 + vec2(uTime * 0.14, -uTime * 0.11);',
      '    float r0 = wNoise(pMicro);',
      '    float rX = wNoise(pMicro + vec2(0.18, 0.0));',
      '    float rZ = wNoise(pMicro + vec2(0.0, 0.18));',
      '    grad += vec2(r0 - rX, r0 - rZ) * (0.22 * microFade);',
      '    fineR = mix(fineR, r0, 0.45);',
      '  }',
      '',
      '  vec3 N = normalize(vec3(grad.x, 1.0, grad.y));',
      '',
      '  // Fresnel Schlick dịu mắt cho biển miền Trung',
      '  float ndotv = clamp(dot(N, V), 0.001, 0.9999);',
      '  float fresnel = 0.025 + 0.975 * pow(max(1.0 - ndotv, 1e-4), 4.0);',
      '',
      '  vec3 R = reflect(-V, N);',
      '  float ry = clamp(R.y, 0.0001, 1.0);',
      '  vec3 skyReflect = mix(uHorizonColor, uTopColor, pow(ry, 0.52));',
      '',
      '  // ---- Bản đồ độ sâu nông ngọc bích ven bờ Đà Nẵng (tọa độ thực world-index.json) ----',
      '  // 1) Dải biển Mỹ Khê - Non Nước (dọc bờ Đông x ~ 10000..12400, z ~ 1400..13500)',
      '  float myKheCoast = exp(-pow((p.x - 11400.0) / 2800.0, 2.0)) * smoothstep(100.0, 2200.0, p.y) * (1.0 - smoothstep(12500.0, 17500.0, p.y));',
      '  // 2) Quanh Bán đảo Sơn Trà - Bãi Bụt - Bãi Bắc (x ~ 11500..18500, z ~ -3400..2200)',
      '  float sonTraShelf = bridgePool(p, vec2(14200.0, -500.0), vec2(5800.0, 3900.0));',
      '  float baiBacCove = bridgePool(p, vec2(16900.0, -2100.0), vec2(2600.0, 1800.0));',
      '  // 3) Vịnh Đà Nẵng nông ven bờ Nguyễn Tất Thành - Liên Chiểu',
      '  float bayInner = bridgePool(p, vec2(3200.0, -1800.0), vec2(6800.0, 4800.0)) * 0.72;',
      '  // 4) Sông Hàn chảy giữa nội đô (x ~ 7600..8900, z ~ 600..8500)',
      '  float hanRiverMask = exp(-pow((p.x - 8250.0) / 720.0, 2.0)) * smoothstep(-200.0, 1200.0, p.y) * (1.0 - smoothstep(8200.0, 11500.0, p.y));',
      '  // Rìa ngoài khơi xa hơn x > 18000 hoặc z < -9000 chuyển hẳn sang xanh lam thẫm',
      '  float offshoreFade = clamp(smoothstep(13800.0, 25000.0, p.x) + smoothstep(-5000.0, -15500.0, p.y), 0.0, 1.0);',
      '  float shallowMask = clamp(max(max(myKheCoast * 0.95, max(sonTraShelf * 0.85, baiBacCove)), bayInner), 0.0, 1.0);',
      '  shallowMask = mix(shallowMask * (1.0 - offshoreFade * 0.65), 0.65, hanRiverMask * 0.45);',
      '  float turquoiseMask = clamp(myKheCoast * 0.82 + baiBacCove * 0.90 + sonTraShelf * 0.38, 0.0, 1.0) * (0.78 + 0.22 * h0);',
      '',
      '  vec3 waterBody = mix(uDeepColor, uShallowColor, clamp(shallowMask * 0.82 + smoothstep(-0.20, 0.28, vWaveCrest) * 0.16 * swellFade, 0.0, 0.88));',
      '  waterBody = mix(waterBody, uTurquoiseColor, turquoiseMask * 0.48 * dayW);',
      '  // Nền nước Sông Hàn hơi ngả xanh ngọc đậm sâu hơn',
      '  waterBody = mix(waterBody, mix(vec3(0.012, 0.036, 0.068), vec3(0.035, 0.19, 0.24), dayW), hanRiverMask * 0.45);',
      '  // Biến thiên tự nhiên nhẹ theo FBM swell (không phẳng đơn điệu)',
      '  waterBody *= mix(0.86, 1.15, h0);',
      '',
      '  vec3 col = mix(waterBody, skyReflect, clamp(fresnel * mix(0.62, 0.82, dayW), 0.08, 0.86));',
      '',
      '  // Specular Mặt trời mượt, hạn chế nháy gắt',
      '  vec3 H = normalize(L + V);',
      '  float ndoth = max(1e-4, dot(N, H));',
      '  float specTight = pow(ndoth, 185.0) * 1.05 * (0.35 + 0.65 * midFade);',
      '  float specBroad = pow(ndoth, 28.0) * 0.20;',
      '  float sparkleMod = 0.82 + 0.18 * sin(fineR * 9.0 + uTime * 1.6);',
      '  col += uSunColor * (specTight * sparkleMod + specBroad) * uSunSpecStrength;',
      '',
      '  // ---- Ban đêm: Phản xạ ánh đèn LED 4 cầu biểu tượng Sông Hàn & bờ biển Mỹ Khê ----',
      '  if (uNightFactor > 0.02) {',
      '    float nightStr = smoothstep(0.02, 0.55, uNightFactor);',
      '    float rippleBreak = smoothstep(0.28, 0.90, fineR * 0.62 + h0 * 0.38);',
      '    float streaky = 0.35 + 0.65 * smoothstep(0.22, 0.85, wFbm3(vec2(p.x * 0.018, p.y * 0.055 + uTime * 0.45)));',
      '    float shimmer = mix(0.28, (0.28 + 0.95 * rippleBreak) * streaky, max(midFade, 0.25));',
      '    float reflBoost = 0.42 + 0.58 * fresnel;',
      '',
      '    // 1) Cầu Rồng (x=8288.7, z=4897.5): dải LED mảnh sắc nét Vàng rồng -> Xanh ngọc -> Lam/Đỏ lễ hội',
      '    float pRong = bridgePool(p, vec2(8288.7, 4897.5), vec2(390.0, 155.0));',
      '    float pRongHalo = bridgePool(p, vec2(8288.7, 4897.5), vec2(480.0, 320.0)) * 0.28;',
      '    float rPhase = 0.5 + 0.5 * sin(uTime * 0.55);',
      '    float rPhase2 = 0.5 + 0.5 * sin(uTime * 0.35 + 2.1);',
      '    vec3 cRong = mix(vec3(1.00, 0.72, 0.20), vec3(0.20, 0.82, 0.96), smoothstep(0.62, 0.92, rPhase));',
      '    cRong = mix(cRong, vec3(0.98, 0.34, 0.26), smoothstep(0.75, 0.96, rPhase2) * 0.45);',
      '    col += cRong * ((pRong + pRongHalo) * nightStr * shimmer * reflBoost * 0.78);',
      '',
      '    // 2) Cầu Sông Hàn (x=8192.4, z=3662.1): Xanh lam cyan -> Tím dịu',
      '    float pSH = bridgePool(p, vec2(8192.4, 3662.1), vec2(340.0, 140.0));',
      '    float pSHHalo = bridgePool(p, vec2(8192.4, 3662.1), vec2(420.0, 260.0)) * 0.24;',
      '    vec3 cSH = mix(vec3(0.18, 0.74, 1.00), vec3(0.62, 0.38, 0.98), 0.5 + 0.5 * sin(uTime * 0.48 + 1.2));',
      '    col += cSH * ((pSH + pSHHalo) * nightStr * shimmer * reflBoost * 0.72);',
      '',
      '    // 3) Cầu Trần Thị Lý (x=8406.3, z=6088.3): Cánh buồm hồng cánh sen / vàng kim / xanh ngọc',
      '    float pTTL = bridgePool(p, vec2(8406.3, 6088.3), vec2(400.0, 160.0));',
      '    float pTTLHalo = bridgePool(p, vec2(8406.3, 6088.3), vec2(480.0, 280.0)) * 0.24;',
      '    vec3 cTTL = mix(vec3(0.98, 0.36, 0.62), vec3(0.28, 0.88, 0.78), 0.5 + 0.5 * sin(uTime * 0.42 + 3.4));',
      '    col += cTTL * ((pTTL + pTTLHalo) * nightStr * shimmer * reflBoost * 0.70);',
      '',
      '    // 4) Cầu Thuận Phước (x=7572.1, z=1146.6): Dây văng vàng ấm -> xanh ngọc',
      '    float pTP = bridgePool(p, vec2(7572.1, 1146.6), vec2(820.0, 210.0));',
      '    vec3 cTP = mix(vec3(1.00, 0.76, 0.34), vec3(0.22, 0.76, 0.94), 0.5 + 0.5 * sin(uTime * 0.38 + 4.8));',
      '    col += cTP * (pTP * nightStr * shimmer * reflBoost * 0.68);',
      '',
      '    // Đèn đô thị ấm 2700K dọc 2 bờ Bạch Đằng - Trần Hưng Đạo & đường Võ Nguyên Giáp Mỹ Khê',
      '    float riverside = exp(-pow((p.x - 8150.0) / 560.0, 2.0)) * smoothstep(200.0, 1200.0, p.y) * (1.0 - smoothstep(7400.0, 9600.0, p.y));',
      '    float myKheGlow = exp(-pow((p.x - 10350.0) / 1150.0, 2.0)) * smoothstep(1400.0, 2600.0, p.y) * (1.0 - smoothstep(8000.0, 12500.0, p.y));',
      '    float urbanTintMix = clamp(wFbm3(p * 0.0022 + vec2(1.9, 6.4)), 0.0, 1.0);',
      '    vec3 urbanCol = mix(vec3(1.00, 0.66, 0.24), vec3(0.32, 0.74, 0.98), smoothstep(0.68, 0.95, urbanTintMix) * 0.55);',
      '    col += urbanCol * (nightStr * (riverside * 0.28 + myKheGlow * 0.20) * shimmer * reflBoost);',
      '',
      '    // Ánh trăng xanh dịu nhẹ ngoài khơi',
      '    vec3 moonDir = normalize(vec3(-0.35, 0.42, -0.55));',
      '    vec3 moonH = normalize(moonDir + V);',
      '    float moonSpec = pow(max(dot(N, moonH), 0.0), 88.0) * 0.16 + pow(max(dot(N, moonH), 0.0), 20.0) * 0.025;',
      '    col += vec3(0.42, 0.64, 0.98) * (nightStr * moonSpec * (0.55 + 0.45 * shimmer));',
      '  }',
      '',
      '  // Hòa mượt mặt biển từ 28–80 km và mép đĩa tròn vào horizonColor',
      '  float radialDist = length(vWorldPos.xz - vec2(-5000.0, 5000.0));',
      '  float distHaze = smoothstep(28000.0, 80000.0, distToCam);',
      '  float radialHaze = smoothstep(52000.0, 78000.0, radialDist);',
      '  float horizonFade = clamp(max(distHaze, radialHaze), 0.0, 1.0);',
      '  col = mix(col, uHorizonColor, horizonFade);',
      '',
      '  gl_FragColor = vec4(col, 1.0);',
      '  #include <fog_fragment>',
      '}',
    ].join('\n');

    const material = new THREE.ShaderMaterial({
      uniforms: uniforms,
      vertexShader: vertexShader,
      fragmentShader: fragmentShader,
      fog: true,
      transparent: false,
      depthWrite: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      toneMapped: false,
    });

    const mesh = new THREE.Mesh(seaGeo, material);
    mesh.name = '04_Water_Sea_DaNang';
    mesh.position.set(-5000, 0.05, 5000);
    mesh.receiveShadow = true;
    mesh.castShadow = false;

    const _dayDeep = new THREE.Color(0x052d52);
    const _goldDeep = new THREE.Color(0x0b324e);
    const _blueDeep = new THREE.Color(0x05213d);
    const _nightDeep = new THREE.Color(0x020b18);

    const _dayShallow = new THREE.Color(0x0fa8a8);
    const _goldShallow = new THREE.Color(0x165a70);
    const _nightShallow = new THREE.Color(0x061b2f);

    const _dayTurq = new THREE.Color(0x18c4b4);
    const _goldTurq = new THREE.Color(0x1e6f80);
    const _nightTurq = new THREE.Color(0x082238);

    function update(elapsedSec, sunDir, moodState, cameraPos) {
      if (typeof elapsedSec === 'number') uniforms.uTime.value = elapsedSec;
      if (sunDir) uniforms.uSunDir.value.copy(sunDir).normalize();
      if (cameraPos) uniforms.uCameraPos.value.copy(cameraPos);
      if (moodState) {
        if (moodState.topColor) uniforms.uTopColor.value.copy(moodState.topColor);
        if (moodState.horizonColor) uniforms.uHorizonColor.value.copy(moodState.horizonColor);
        if (moodState.sunColor) uniforms.uSunColor.value.copy(moodState.sunColor);

        const nf = typeof moodState.nightFactor === 'number' ? moodState.nightFactor : 0;
        const gf = typeof moodState.goldenFactor === 'number' ? moodState.goldenFactor : 0;
        const bf = typeof moodState.blueHourFactor === 'number' ? moodState.blueHourFactor : 0;
        const skyDark = typeof moodState.skyDarkness === 'number' ? moodState.skyDarkness : nf;

        uniforms.uNightFactor.value = nf;
        uniforms.uSkyDarkness.value = skyDark;
        uniforms.uGoldenFactor.value = gf;
        uniforms.uSunSpecStrength.value = 0.22 + 0.90 * (typeof moodState.sunVisibility === 'number' ? moodState.sunVisibility : (1 - skyDark * 0.78));

        uniforms.uDeepColor.value.copy(_dayDeep)
          .lerp(_goldDeep, gf * 0.72)
          .lerp(_blueDeep, bf * 0.85)
          .lerp(_nightDeep, clamp01(skyDark * 0.94));

        uniforms.uShallowColor.value.copy(_dayShallow)
          .lerp(_goldShallow, gf * 0.72)
          .lerp(_nightShallow, clamp01(skyDark * 0.92));

        uniforms.uTurquoiseColor.value.copy(_dayTurq)
          .lerp(_goldTurq, gf * 0.72)
          .lerp(_nightTurq, clamp01(skyDark * 0.92));
      }
    }

    return { mesh: mesh, material: material, update: update };
  }

  // ==================== 4B. SƯƠNG MÂY NÚI NHẸ BÀ NÀ HILLS – CẦU VÀNG – ĐÈO HẢI VÂN (v38) ====================
  function createMountainMistLayer() {
    const group = new THREE.Group();
    group.name = 'Danang_Mountain_Mist_Layer';

    const mistUniforms = {
      uTime: { value: 0.0 },
      uMistColor: { value: new THREE.Color(0xeef5fc) },
      uSunColor: { value: new THREE.Color(0xfff4df) },
      uSunDir: { value: new THREE.Vector3(0.55, 0.72, 0.42).normalize() },
      uOpacityScale: { value: 1.0 },
    };

    const vertexShader = [
      'varying vec2 vUv;',
      'varying vec3 vWorldPos;',
      'void main() {',
      '  vUv = uv;',
      '  vec4 wp = modelMatrix * vec4(position, 1.0);',
      '  vWorldPos = wp.xyz;',
      '  gl_Position = projectionMatrix * viewMatrix * wp;',
      '}',
    ].join('\n');

    const fragmentShader = [
      'uniform float uTime;',
      'uniform vec3 uMistColor;',
      'uniform vec3 uSunColor;',
      'uniform vec3 uSunDir;',
      'uniform float uOpacityScale;',
      'varying vec2 vUv;',
      'varying vec3 vWorldPos;',
      '',
      'float mHash(vec2 p) {',
      '  p = fract(p * vec2(127.1, 311.7));',
      '  p += dot(p, p + 34.5);',
      '  return fract(p.x * p.y);',
      '}',
      'float mNoise(vec2 p) {',
      '  vec2 i = floor(p);',
      '  vec2 f = fract(p);',
      '  vec2 u = f * f * (3.0 - 2.0 * f);',
      '  return mix(mix(mHash(i), mHash(i + vec2(1.0, 0.0)), u.x), mix(mHash(i + vec2(0.0, 1.0)), mHash(i + vec2(1.0, 1.0)), u.x), u.y);',
      '}',
      'float mFbm(vec2 p) {',
      '  float v = 0.0;',
      '  float a = 0.5;',
      '  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);',
      '  for (int i = 0; i < 4; i++) {',
      '    v += a * mNoise(p);',
      '    p = rot * p * 2.05 + vec2(13.7, 29.1);',
      '    a *= 0.5;',
      '  }',
      '  return v;',
      '}',
      '',
      'void main() {',
      '  vec2 c = vUv * 2.0 - 1.0;',
      '  float r = length(c);',
      '  if (r > 1.0) discard;',
      '  float radial = pow(max(1.0 - r, 0.0), 1.85);',
      '  // Để lõi trong suốt hơn ở chính giữa để không che khuất Cầu Vàng / Làng Pháp / Hải Vân Quan',
      '  float ring = smoothstep(0.06, 0.42, r) * 0.85 + 0.15;',
      '  vec2 uv = vWorldPos.xz * 0.00055 + vec2(uTime * 0.012, uTime * 0.005);',
      '  float w = mFbm(uv * 0.8 + vec2(4.2, 1.7));',
      '  float n = mFbm(uv * 1.45 + vec2(w * 0.6, -w * 0.4));',
      '  float wisp = smoothstep(0.34, 0.78, n);',
      '  float alpha = radial * ring * wisp * 0.34 * uOpacityScale;',
      '  if (alpha < 0.005) discard;',
      '  vec3 col = mix(uMistColor, uSunColor, clamp(0.18 + 0.35 * max(0.0, uSunDir.y), 0.0, 0.55) * n);',
      '  gl_FragColor = vec4(col, alpha);',
      '}',
    ].join('\n');

    const mistMat = new THREE.ShaderMaterial({
      uniforms: mistUniforms,
      vertexShader: vertexShader,
      fragmentShader: fragmentShader,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
      toneMapped: false,
    });

    // Tọa độ lấy trực tiếp từ world-index.json (đặt ôm quanh sườn dưới/trên tránh cắt ngang công trình)
    const bands = [
      // Quanh thung lũng Bà Nà Hills – Cầu Vàng (cau_vang=1405.7m, lang_phap=1453.7m)
      { x: -16850, y: 1295, z: 12120, rx: 4600, rz: 4200, rot: 0.25 },
      { x: -16150, y: 1355, z: 12850, rx: 3200, rz: 2800, rot: -0.35 },
      { x: -17850, y: 1365, z: 11250, rx: 3000, rz: 2600, rot: 0.45 },
      // Đỉnh Bà Nà xa mây mỏng
      { x: -18350, y: 1565, z: 13200, rx: 3600, rz: 3100, rot: 0.12 },
      // Đèo Hải Vân – Hải Vân Quan (hai_van_quan=467.3m)
      { x: -2032,  y: 410,  z: -9308, rx: 3400, rz: 2600, rot: 0.32 },
      { x: -750,   y: 350,  z: -8600, rx: 2800, rz: 2400, rot: -0.18 },
      // Đỉnh Bàn Cờ – Bán đảo Sơn Trà (dinh_ban_co=494.1m)
      { x: 13240,  y: 430,  z: -1725, rx: 3200, rz: 2600, rot: 0.20 },
    ];

    const planeGeo = new THREE.PlaneGeometry(2, 2, 1, 1);
    planeGeo.rotateX(-Math.PI / 2);

    bands.forEach((b, idx) => {
      const m = new THREE.Mesh(planeGeo, mistMat);
      m.name = 'DN_MOUNTAIN_MIST_' + idx;
      m.position.set(b.x, b.y, b.z);
      m.scale.set(b.rx, 1, b.rz);
      m.rotation.y = b.rot;
      m.renderOrder = 8;
      group.add(m);
    });

    const _dayMist = new THREE.Color(0xeef6ff);
    const _goldMist = new THREE.Color(0xffd2a8);
    const _blueMist = new THREE.Color(0x5274a6);
    const _nightMist = new THREE.Color(0x162844);

    function update(elapsedSec, sunDir, moodState) {
      if (typeof elapsedSec === 'number') mistUniforms.uTime.value = elapsedSec;
      if (sunDir) mistUniforms.uSunDir.value.copy(sunDir).normalize();
      if (moodState) {
        const gf = typeof moodState.goldenFactor === 'number' ? moodState.goldenFactor : 0;
        const bf = typeof moodState.blueHourFactor === 'number' ? moodState.blueHourFactor : 0;
        const skyDark = typeof moodState.skyDarkness === 'number' ? moodState.skyDarkness : 0;
        mistUniforms.uMistColor.value.copy(_dayMist)
          .lerp(_goldMist, gf * 0.85)
          .lerp(_blueMist, bf * 0.80)
          .lerp(_nightMist, clamp01(skyDark * 0.92));
        if (moodState.sunColor) mistUniforms.uSunColor.value.copy(moodState.sunColor);
        const fogBoost = 0.72 + ((typeof moodState.fogPct === 'number' ? moodState.fogPct : 12) / 100) * 0.85;
        mistUniforms.uOpacityScale.value = clamp(fogBoost * mixNum(1.0, 0.38, skyDark), 0.25, 1.35);
      }
    }

    function mixNum(a, b, t) {
      return a + (b - a) * clamp01(t);
    }

    return { mesh: group, update: update };
  }

  // ==================== 5. CÂY XANH ĐA TẦNG VERTEX AO (THUẦN R128) ====================
  function createLayeredTreeAssets() {
    const parts = [];

    const trunkGeo = new THREE.CylinderGeometry(0.30, 0.56, 4.4, 6, 1);
    trunkGeo.translate(0, 2.2, 0);
    parts.push({ geo: trunkGeo, kind: 'trunk', cy: 2.2, r: 2.2 });

    const crown1 = new THREE.IcosahedronGeometry(4.1, 1);
    crown1.scale(1.06, 0.74, 0.96);
    crown1.translate(0.42, 6.7, -0.32);
    parts.push({ geo: crown1, kind: 'canopy', cy: 6.7, r: 3.3 });

    const crown2 = new THREE.IcosahedronGeometry(3.05, 1);
    crown2.scale(0.95, 0.84, 1.04);
    crown2.translate(-0.36, 9.9, 0.28);
    parts.push({ geo: crown2, kind: 'canopy', cy: 9.9, r: 2.8 });

    const nonIdxParts = parts.map(p => {
      const g = p.geo.index ? p.geo.toNonIndexed() : p.geo;
      g.computeVertexNormals();
      return { g: g, srcGeo: p.geo, kind: p.kind, cy: p.cy, r: p.r };
    });

    let totalVerts = 0;
    for (let i = 0; i < nonIdxParts.length; i++) {
      totalVerts += nonIdxParts[i].g.attributes.position.count;
    }

    const positions = new Float32Array(totalVerts * 3);
    const normals = new Float32Array(totalVerts * 3);
    const colors = new Float32Array(totalVerts * 3);

    let offset = 0;
    for (let i = 0; i < nonIdxParts.length; i++) {
      const item = nonIdxParts[i];
      const posAttr = item.g.attributes.position;
      const normAttr = item.g.attributes.normal;
      const vCount = posAttr.count;

      for (let v = 0; v < vCount; v++) {
        const px = posAttr.getX(v);
        const py = posAttr.getY(v);
        const pz = posAttr.getZ(v);
        const nx = normAttr ? normAttr.getX(v) : 0;
        const ny = normAttr ? normAttr.getY(v) : 1;
        const nz = normAttr ? normAttr.getZ(v) : 0;

        const idx3 = (offset + v) * 3;
        positions[idx3] = px;
        positions[idx3 + 1] = py;
        positions[idx3 + 2] = pz;

        normals[idx3] = nx;
        normals[idx3 + 1] = ny;
        normals[idx3 + 2] = nz;

        if (item.kind === 'trunk') {
          const hFrac = clamp01(py / 4.4);
          const shade = 0.72 + 0.28 * hFrac;
          colors[idx3] = 1.0 * shade;
          colors[idx3 + 1] = 0.31 * shade;
          colors[idx3 + 2] = 0.22 * shade;
        } else {
          const relY = clamp01((py - (item.cy - item.r)) / (item.r * 2.0));
          const skyBounce = clamp01(ny * 0.5 + 0.5);
          const ao = 0.36 + 0.58 * clamp01(relY * 0.65 + skyBounce * 0.35);
          colors[idx3] = ao * (0.86 + 0.10 * relY);
          colors[idx3 + 1] = ao * (0.94 + 0.10 * relY);
          colors[idx3 + 2] = ao * (0.82 + 0.06 * relY);
        }
      }

      offset += vCount;
      if (item.g !== item.srcGeo) item.g.dispose();
      item.srcGeo.dispose();
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();

    const materials = [0x1b4d2b, 0x245f32, 0x2e7039, 0x1e5642].map(c =>
      new THREE.MeshStandardMaterial({
        color: c,
        vertexColors: true,
        roughness: 0.94,
        metalness: 0.0,
        envMapIntensity: 0.32,
      })
    );

    return { geometry: geometry, materials: materials };
  }

  // ==================== 6. ĐÁ KÈ GRANITE RÊU 8 CẠNH VÁT TALUY ====================
  let _plinthSharedMaterial = null;

  function getStonePlinthMaterial() {
    if (_plinthSharedMaterial) return _plinthSharedMaterial;

    const size = 256;
    const cCanvas = document.createElement('canvas');
    cCanvas.width = size;
    cCanvas.height = size;
    const cCtx = cCanvas.getContext('2d');

    const bCanvas = document.createElement('canvas');
    bCanvas.width = size;
    bCanvas.height = size;
    const bCtx = bCanvas.getContext('2d');

    cCtx.fillStyle = '#3d423e';
    cCtx.fillRect(0, 0, size, size);
    bCtx.fillStyle = '#242424';
    bCtx.fillRect(0, 0, size, size);

    let seed = 1337;
    function rnd() {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    }

    const rows = 8;
    const rowH = size / rows;
    for (let r = 0; r < rows; r++) {
      const cols = 4 + (r % 2);
      const colW = size / cols;
      const offsetX = (r % 2) * (colW * 0.45);
      for (let c = -1; c <= cols; c++) {
        const x = c * colW + offsetX + 2;
        const y = r * rowH + 2;
        const w = colW - 4;
        const h = rowH - 4;

        const tone = Math.floor(88 + rnd() * 38);
        const warm = Math.floor(rnd() * 12);
        cCtx.fillStyle = `rgb(${tone + warm}, ${tone + 4}, ${tone - 2})`;
        cCtx.fillRect(x, y, w, h);

        const bumpVal = Math.floor(155 + rnd() * 85);
        bCtx.fillStyle = `rgb(${bumpVal}, ${bumpVal}, ${bumpVal})`;
        bCtx.fillRect(x + 1, y + 1, Math.max(2, w - 2), Math.max(2, h - 2));

        for (let s = 0; s < 14; s++) {
          const sx = x + rnd() * w;
          const sy = y + rnd() * h;
          const dark = rnd() > 0.5;
          cCtx.fillStyle = dark ? 'rgba(30,34,38,0.34)' : 'rgba(210,214,218,0.22)';
          cCtx.fillRect(sx, sy, 2, 2);
        }

        if (rnd() > 0.55) {
          cCtx.fillStyle = 'rgba(62, 92, 54, 0.42)';
          cCtx.fillRect(x, y + h - 4, w * (0.4 + rnd() * 0.5), 4);
        }
      }
    }

    const colorMap = new THREE.CanvasTexture(cCanvas);
    colorMap.wrapS = THREE.RepeatWrapping;
    colorMap.wrapT = THREE.RepeatWrapping;
    colorMap.encoding = THREE.sRGBEncoding;

    const bumpMap = new THREE.CanvasTexture(bCanvas);
    bumpMap.wrapS = THREE.RepeatWrapping;
    bumpMap.wrapT = THREE.RepeatWrapping;

    _plinthSharedMaterial = new THREE.MeshStandardMaterial({
      map: colorMap,
      bumpMap: bumpMap,
      bumpScale: 0.35,
      roughness: 0.92,
      metalness: 0.0,
    });
    return _plinthSharedMaterial;
  }

  function createStoneRetainingPlinth(meshes, skirtH, lmId) {
    if (!meshes || !meshes.length || !(skirtH > 0)) return null;
    const bb = new THREE.Box3();
    for (let i = 0; i < meshes.length; i++) {
      const m = meshes[i];
      if (!m) continue;
      m.updateMatrixWorld(true);
      bb.expandByObject(m);
    }
    if (bb.isEmpty()) return null;

    const dx = Math.max(12, bb.max.x - bb.min.x);
    const dz = Math.max(12, bb.max.z - bb.min.z);
    const cx = (bb.min.x + bb.max.x) * 0.5;
    const cz = (bb.min.z + bb.max.z) * 0.5;

    const geo = new THREE.CylinderGeometry(1.0, 1.15, skirtH, 8, 1);
    geo.rotateY(Math.PI / 8);

    const rx = dx * 0.52;
    const rz = dz * 0.52;
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    const uvScaleX = Math.max(1, Math.round((dx + dz) / 14));
    const uvScaleY = Math.max(1, Math.round(skirtH / 4));

    for (let i = 0; i < pos.count; i++) {
      pos.setX(i, pos.getX(i) * rx);
      pos.setZ(i, pos.getZ(i) * rz);
      if (uv) {
        uv.setXY(i, uv.getX(i) * uvScaleX, uv.getY(i) * uvScaleY);
      }
    }
    pos.needsUpdate = true;
    if (uv) uv.needsUpdate = true;
    geo.computeVertexNormals();
    geo.computeBoundingBox();
    geo.computeBoundingSphere();

    const plinth = new THREE.Mesh(geo, getStonePlinthMaterial());
    plinth.name = 'LM_SKIRT_' + (lmId || 'PLINTH');
    plinth.position.set(cx, bb.min.y + 0.35 - skirtH * 0.5, cz);
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    return plinth;
  }

  // ==================== 7 & 8. VẬT LIỆU PBR & ĐÈN ĐÊM GLB (v38) ====================
  function addToRegistry(registry, mat) {
    if (!registry) return;
    if (typeof registry.add === 'function') {
      registry.add(mat);
    } else if (Array.isArray(registry) && registry.indexOf(mat) === -1) {
      registry.push(mat);
    }
  }

  function patchHighriseFacadeShader(mat) {
    if (!mat || !mat.name || !mat.name.includes('BM_Mat_Facade_hr_') || mat.userData._patchedFacade) return;
    mat.userData._patchedFacade = true;
    const prevCompile = mat.onBeforeCompile;
    mat.onBeforeCompile = function (shader, renderer) {
      if (typeof prevCompile === 'function') prevCompile.call(this, shader, renderer);
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        [
          '#ifdef USE_MAP',
          '  vec2 dnUv = vec2(vUv.x, vUv.y > 0.125 ? 0.125 + 0.875 * fract((vUv.y - 0.125) / 0.875) : vUv.y);',
          '  vec4 texelColor = texture2D( map, dnUv );',
          '  texelColor = mapTexelToLinear( texelColor );',
          '  diffuseColor *= texelColor;',
          '#endif',
        ].join('\n')
      );
    };
    const prevKey = mat.customProgramCacheKey;
    mat.customProgramCacheKey = function () {
      const base = typeof prevKey === 'function' ? prevKey.call(this) : '';
      return base + '|dn_facade_hr_r128';
    };
    mat.needsUpdate = true;
  }

  function configureMaterialLighting(mat, isLandmark, nightRegistry, currentNightFactor) {
    if (!mat) return;
    patchHighriseFacadeShader(mat);

    const nm = (mat.name || '').toUpperCase();
    const nf = clamp01(typeof currentNightFactor === 'number' && !isNaN(currentNightFactor) ? currentNightFactor : 0);

    if (nm.includes('WATER') || nm.includes('SEA')) {
      if (typeof mat.envMapIntensity === 'number') mat.envMapIntensity = 1.15;
      return;
    }
    if (nm.includes('TERRAIN') || nm.includes('TREE')) return;

    const isMetalOrGlass = /(GLASS|METAL|STEEL|GOLD|CHROME|IRON|ALUM|COPPER|MIRROR)/.test(nm);
    if (!isMetalOrGlass && (/(URBAN|FACADE|WALL|SHOPHOUSE|PLAZA|ROAD|ROOF|CONCRETE|STONE|PLASTER|STUCC)/.test(nm) || !isLandmark)) {
      if (typeof mat.metalness === 'number') mat.metalness = Math.min(mat.metalness, 0.25);
    }

    if (typeof mat.envMapIntensity === 'number') {
      const isReflective = (typeof mat.metalness === 'number' && mat.metalness > 0.3) ||
        nm.includes('GLASS') || nm.includes('METAL') || nm.includes('WATER');
      mat.envMapIntensity = isReflective ? 1.10 : 0.56;
    }

    if (!mat.emissive) return;

    if (mat.emissiveMap) {
      if (mat.emissive.r === 0 && mat.emissive.g === 0 && mat.emissive.b === 0) {
        mat.emissive.setHex(0xffffff);
      }
      mat.userData.hasNativeEmissiveMap = true;
      mat.userData.dayEmissive = 0.08;
      // Nâng nhẹ độ rực đèn LED cầu / landmark ban đêm nhưng không gây cháy bết
      mat.userData.nightMax = isLandmark ? 2.15 : 1.55;
      addToRegistry(nightRegistry, mat);
      mat.emissiveIntensity = Math.max(mat.userData.dayEmissive, nf * mat.userData.nightMax);
      return;
    }

    const isBrightLight = /(LED|NEON|LAMP|LIGHT|FIRE|GLOW|WINDOW|GLASS_FACADE)/.test(nm);
    const isFacade = nm.includes('FACADE');
    const isRoadOrBridge = /(ROAD|BRIDGE)/.test(nm);

    if (isBrightLight) {
      mat.userData.nightColor = new THREE.Color(0xffcd73);
      mat.userData.nightMax = isLandmark ? 1.35 : 0.62;
      mat.userData.dayEmissive = 0.0;
      mat.emissive.copy(mat.userData.nightColor);
      mat.emissiveIntensity = nf * mat.userData.nightMax;
      addToRegistry(nightRegistry, mat);
    } else if (isFacade) {
      mat.userData.nightColor = new THREE.Color(0xffd496);
      mat.userData.nightMax = 0.52;
      mat.userData.dayEmissive = 0.0;
      mat.emissive.copy(mat.userData.nightColor);
      mat.emissiveIntensity = nf * mat.userData.nightMax;
      addToRegistry(nightRegistry, mat);
    } else if (isRoadOrBridge) {
      mat.userData.nightColor = new THREE.Color(0x526580);
      mat.userData.nightMax = 0.12;
      mat.userData.dayEmissive = 0.0;
      mat.emissive.copy(mat.userData.nightColor);
      mat.emissiveIntensity = nf * mat.userData.nightMax;
      addToRegistry(nightRegistry, mat);
    } else {
      mat.emissiveIntensity = 0.0;
    }
  }

  function updateNightRegistry(nightRegistry, nightFactor) {
    if (!nightRegistry) return;
    const nf = clamp01(typeof nightFactor === 'number' && !isNaN(nightFactor) ? nightFactor : 0);
    nightRegistry.forEach(mat => {
      if (!mat || !mat.emissive) return;
      const ud = mat.userData || {};
      if (ud.hasNativeEmissiveMap) {
        if (mat.emissive.r === 0 && mat.emissive.g === 0 && mat.emissive.b === 0) {
          mat.emissive.setHex(0xffffff);
        }
        const dayEm = typeof ud.dayEmissive === 'number' ? ud.dayEmissive : 0.08;
        const maxEm = typeof ud.nightMax === 'number' ? ud.nightMax : 1.55;
        mat.emissiveIntensity = Math.max(dayEm, nf * maxEm);
      } else {
        if (ud.nightColor) mat.emissive.copy(ud.nightColor);
        const maxEm = typeof ud.nightMax === 'number' ? ud.nightMax : 0.52;
        mat.emissiveIntensity = nf * maxEm;
      }
    });
  }

  global.DanangGraphics = {
    computeAtmosphereState: computeAtmosphereState,
    createPhysicalSkyDome: createPhysicalSkyDome,
    createEnvironmentController: createEnvironmentController,
    createRealisticSeaMesh: createRealisticSeaMesh,
    createMountainMistLayer: createMountainMistLayer,
    createLayeredTreeAssets: createLayeredTreeAssets,
    createStoneRetainingPlinth: createStoneRetainingPlinth,
    configureMaterialLighting: configureMaterialLighting,
    updateNightRegistry: updateNightRegistry,
  };
})(typeof window !== 'undefined' ? window : globalThis);
