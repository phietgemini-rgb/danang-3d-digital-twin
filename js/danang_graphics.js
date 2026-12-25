/* ============================================================================
 * TP. Đà Nẵng 3D Digital Twin — Advanced WebGL Graphics Engine (Three.js r128)
 * Khí quyển vật lý, Bầu trời Rayleigh/Mie + FBM Clouds + Stars,
 * IBL PMREM động không rò rỉ VRAM, Mặt biển Fresnel + Sun/Night Sparkle,
 * Cây xanh đa tầng Vertex AO, Đá kè Granite rêu 8 cạnh & GLB v17 EmissiveMap.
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

  // ==================== 1. KHÍ QUYỂN & BẦU TRỜI THEO TỪNG PHÚT ====================
  // Bảng mốc pha ánh sáng đặc trưng vùng biển - núi Đà Nẵng (0..1440 phút)
  const ATMOS_KEYFRAMES = [
    { m: 0,    top: 0x040914, hor: 0x0e1d33, bot: 0x030710, sun: 0x89b4ea, sunI: 0.50, hSky: 0x1d385c, hGnd: 0x0c1322, hI: 0.54, gold: 0.00, blue: 0.00, night: 0.96, exp: 1.04 },
    { m: 300,  top: 0x081326, hor: 0x182c4a, bot: 0x060d1a, sun: 0x9bbbe8, sunI: 0.58, hSky: 0x254269, hGnd: 0x10192b, hI: 0.58, gold: 0.12, blue: 0.36, night: 0.72, exp: 1.02 },
    { m: 365,  top: 0x2f5a92, hor: 0xf5b887, bot: 0x16364c, sun: 0xffbe85, sunI: 1.82, hSky: 0xfbd6a8, hGnd: 0x2e3b4e, hI: 0.76, gold: 0.96, blue: 0.05, night: 0.12, exp: 1.00 },
    { m: 440,  top: 0x2a68ac, hor: 0xcde4f7, bot: 0x143a52, sun: 0xffeed9, sunI: 2.02, hSky: 0xdceeff, hGnd: 0x334155, hI: 0.84, gold: 0.18, blue: 0.00, night: 0.00, exp: 1.02 },
    { m: 600,  top: 0x2565ab, hor: 0xd3e8f8, bot: 0x12384f, sun: 0xfff7ea, sunI: 2.12, hSky: 0xe0f1fe, hGnd: 0x364457, hI: 0.88, gold: 0.00, blue: 0.00, night: 0.00, exp: 1.02 },
    { m: 780,  top: 0x1f5ea6, hor: 0xd6ebfa, bot: 0x133b54, sun: 0xfffaf0, sunI: 2.18, hSky: 0xe2f2ff, hGnd: 0x3b495e, hI: 0.90, gold: 0.00, blue: 0.00, night: 0.00, exp: 1.00 },
    { m: 960,  top: 0x2c67a6, hor: 0xdce8f2, bot: 0x15394f, sun: 0xffebd1, sunI: 1.98, hSky: 0xddebfd, hGnd: 0x334155, hI: 0.82, gold: 0.24, blue: 0.00, night: 0.00, exp: 1.02 },
    { m: 1035, top: 0x33598f, hor: 0xf4a874, bot: 0x183148, sun: 0xffb878, sunI: 1.88, hSky: 0xfcd8a4, hGnd: 0x2e394d, hI: 0.74, gold: 1.00, blue: 0.04, night: 0.34, exp: 1.01 },
    { m: 1070, top: 0x1f396b, hor: 0xd97c68, bot: 0x122338, sun: 0xff9666, sunI: 1.22, hSky: 0xb89ec9, hGnd: 0x232d40, hI: 0.66, gold: 0.65, blue: 0.55, night: 0.50, exp: 1.03 },
    { m: 1095, top: 0x0b1c3d, hor: 0x3a5e8c, bot: 0x081326, sun: 0x7da8e0, sunI: 0.72, hSky: 0x3b649c, hGnd: 0x152033, hI: 0.64, gold: 0.14, blue: 1.00, night: 0.65, exp: 1.08 },
    { m: 1135, top: 0x061024, hor: 0x162b4a, bot: 0x040a16, sun: 0x86b0e6, sunI: 0.55, hSky: 0x234169, hGnd: 0x0f182a, hI: 0.56, gold: 0.00, blue: 0.28, night: 0.88, exp: 1.05 },
    { m: 1230, top: 0x040914, hor: 0x0e1d33, bot: 0x030710, sun: 0x89b4ea, sunI: 0.50, hSky: 0x1d385c, hGnd: 0x0c1322, hI: 0.54, gold: 0.00, blue: 0.00, night: 0.95, exp: 1.04 },
    { m: 1440, top: 0x040914, hor: 0x0e1d33, bot: 0x030710, sun: 0x89b4ea, sunI: 0.50, hSky: 0x1d385c, hGnd: 0x0c1322, hI: 0.54, gold: 0.00, blue: 0.00, night: 0.96, exp: 1.04 },
  ];

  const _cA = new THREE.Color();
  const _cB = new THREE.Color();

  function lerpHexColor(hexA, hexB, t, outColor) {
    _cA.setHex(hexA);
    _cB.setHex(hexB);
    return (outColor || new THREE.Color()).copy(_cA).lerp(_cB, t);
  }

  function computeSunDirection(minutes) {
    // Mặt trời mọc hướng Đông (+X) ~05:30 (330), đỉnh thiên đỉnh ~12:00 (720), lặn hướng Tây (-X) ~18:10 (1090)
    const daySpan = 1090 - 330;
    const isDayArc = minutes >= 320 && minutes <= 1105;
    if (isDayArc) {
      const u = clamp01((minutes - 330) / daySpan);
      const elevAngle = Math.sin(u * Math.PI) * 1.18 + 0.045; // ~2.6 deg lúc chân trời -> ~70 deg giữa trưa
      const azim = Math.PI * (0.04 + u * 0.92); // Đông (+X) vòng qua Nam (+Z) sang Tây (-X)
      const cosEl = Math.cos(elevAngle);
      return new THREE.Vector3(
        Math.cos(azim) * cosEl,
        Math.max(0.055, Math.sin(elevAngle)),
        Math.sin(azim) * cosEl * 0.62
      ).normalize();
    }
    // Ban đêm: ánh trăng dịu giữ góc chiếu hợp lý để nổi khối núi Sơn Trà & Bà Nà
    const nightT = minutes > 1105 ? (minutes - 1105) / (1440 - 1105 + 320) : (minutes + (1440 - 1105)) / (1440 - 1105 + 320);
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
    // Pha trộn cosine giúp chuyển sắc thái bình minh / hoàng hôn / giờ xanh mềm mại
    const t = 0.5 - 0.5 * Math.cos(lin * Math.PI);

    const autoNight = k0.night + (k1.night - k0.night) * t;
    const hasExplicitNight = typeof nightSliderPct === 'number' && !isNaN(nightSliderPct) && nightSliderPct >= 0;
    const nightFactor = hasExplicitNight ? clamp01(nightSliderPct / 100) : clamp01(autoNight);

    const goldenFactor = clamp01(k0.gold + (k1.gold - k0.gold) * t);
    const blueHourFactor = clamp01(k0.blue + (k1.blue - k0.blue) * t);
    const sunDir = computeSunDirection(m);

    // Đĩa mặt trời ẩn dần khi bước sâu vào Giờ Xanh & Đêm
    const sunDayMask = smoothstep(322, 348, m) * (1.0 - smoothstep(1078, 1112, m));

    const topColor = lerpHexColor(k0.top, k1.top, t);
    const horizonColor = lerpHexColor(k0.hor, k1.hor, t);
    const bottomColor = lerpHexColor(k0.bot, k1.bot, t);
    const sunColor = lerpHexColor(k0.sun, k1.sun, t);
    const hemiSky = lerpHexColor(k0.hSky, k1.hSky, t);
    const hemiGround = lerpHexColor(k0.hGnd, k1.hGnd, t);

    const fogDensity = 0.0000028 + (fog / 100) * 0.0000152 + goldenFactor * 0.0000012;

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

  // ==================== 2. BẦU TRỜI VẬT LÝ (RAYLEIGH / MIE / MÂY FBM / SAO) ====================
  function createPhysicalSkyDome() {
    const uniforms = {
      topColor: { value: new THREE.Color(0x2565ab) },
      horizonColor: { value: new THREE.Color(0xd3e8f8) },
      bottomColor: { value: new THREE.Color(0x12384f) },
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
      '  float a = hash21(i);',
      '  float b = hash21(i + vec2(1.0, 0.0));',
      '  float c = hash21(i + vec2(0.0, 1.0));',
      '  float d = hash21(i + vec2(1.0, 1.0));',
      '  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);',
      '}',
      '',
      'float fbm3(vec2 p) {',
      '  float v = 0.0;',
      '  float a = 0.5;',
      '  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);',
      '  for (int i = 0; i < 3; i++) {',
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
      '',
      '  // Nền Rayleigh chuyển sắc mượt về chân trời (tránh pow(0.0, y) sinh NaN trên ANGLE D3D11)',
      '  vec3 skyCol = h >= 0.0',
      '    ? mix(horizonColor, topColor, pow(max(clamp(h, 0.0, 1.0), 1e-4), 0.54))',
      '    : mix(horizonColor, bottomColor, smoothstep(0.0, 0.28, -h));',
      '',
      '  float sunCos = max(1e-4, dot(dir, sunDir));',
      '  float aboveHor = smoothstep(-0.04, 0.08, h);',
      '',
      '  // Tán xạ chân trời ấm áp bình minh / hoàng hôn',
      '  float horBand = pow(max(1.0 - clamp(abs(h), 0.0, 1.0), 1e-4), 5.0);',
      '  float azGlow = pow(max(1e-4, dot(normalize(vec3(dir.x, 0.0, dir.z) + vec3(1e-5)), normalize(vec3(sunDir.x, 0.0, sunDir.z) + vec3(1e-5)))), 2.2);',
      '  skyCol += uSunColor * (horBand * (0.14 + 0.32 * azGlow) * uGoldenFactor * uSunVisibility);',
      '',
      '  // Tán xạ Mie + đĩa Mặt trời thật',
      '  float mieWide = pow(sunCos, 10.0) * 0.18;',
      '  float mieTight = pow(sunCos, 96.0) * 0.48;',
      '  float sunDisc = smoothstep(0.99945, 0.99982, sunCos);',
      '  vec3 sunGlow = uSunColor * (mieWide + mieTight) * aboveHor * uSunVisibility;',
      '  vec3 sunCore = mix(uSunColor, vec3(1.0, 0.98, 0.92), 0.65) * (sunDisc * 1.45 * aboveHor * uSunVisibility);',
      '  skyCol += sunGlow + sunCore;',
      '',
      '  // 2 lớp mây thủ tục FBM nhẹ trôi chậm',
      '  float cloudFade = smoothstep(0.015, 0.17, h);',
      '  float cloudMask = 0.0;',
      '  if (cloudFade > 0.001) {',
      '    vec2 cloudUv = dir.xz / (h + 0.14);',
      '    float c1 = fbm3(cloudUv * 0.72 + vec2(uTime * 0.0055, uTime * 0.0022));',
      '    float c2 = fbm3(cloudUv * 1.45 - vec2(uTime * 0.0090, -uTime * 0.0038));',
      '    float d1 = smoothstep(0.47, 0.78, c1);',
      '    float d2 = smoothstep(0.52, 0.84, c2);',
      '    float combined = clamp(d1 * 0.68 + d2 * 0.42, 0.0, 1.0) * cloudFade;',
      '    cloudMask = combined;',
      '',
      '    vec3 cloudBase = mix(vec3(0.92, 0.95, 0.99), vec3(0.82, 0.87, 0.94), d2);',
      '    vec3 cloudGold = mix(vec3(0.96, 0.62, 0.42), vec3(1.0, 0.84, 0.56), pow(sunCos, 3.0));',
      '    vec3 cloudBlue = vec3(0.20, 0.31, 0.50);',
      '    vec3 cloudNight = vec3(0.06, 0.10, 0.18);',
      '    vec3 cloudCol = mix(cloudBase, cloudGold, uGoldenFactor * 0.85);',
      '    cloudCol = mix(cloudCol, cloudBlue, uBlueHourFactor * 0.78);',
      '    cloudCol = mix(cloudCol, cloudNight, clamp(uSkyDarkness * 0.92, 0.0, 0.94));',
      '    // Viền sáng tán xạ mặt trời qua mép mây',
      '    cloudCol += uSunColor * (pow(sunCos, 12.0) * 0.42 * (1.0 - d1 * 0.5) * uSunVisibility);',
      '    skyCol = mix(skyCol, cloudCol, combined * mix(0.58, 0.34, uSkyDarkness));',
      '  }',
      '',
      '  // Bầu trời sao lấp lánh mềm mại khi nightFactor > 0.35',
      '  float starStrength = smoothstep(0.35, 0.82, max(uNightFactor, uSkyDarkness * 0.9));',
      '  if (starStrength > 0.001 && h > 0.02) {',
      '    float s1 = starLayer(dir, 145.0, 0.986, uTime);',
      '    float s2 = starLayer(dir, 240.0, 0.991, uTime * 1.25);',
      '    float stars = (s1 * 0.85 + s2 * 0.55) * smoothstep(0.03, 0.25, h) * (1.0 - cloudMask * 0.85);',
      '    skyCol += vec3(0.84, 0.91, 1.0) * stars * starStrength * 0.95;',
      '  }',
      '',
      '  // Khóa đường chân trời hòa tuyệt đối về horizonColor (khớp scene.fog.color)',
      '  float horLock = 1.0 - smoothstep(0.0, 0.028, abs(h));',
      '  skyCol = mix(skyCol, horizonColor, horLock * 0.72);',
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
      if (sunDir) {
        uniforms.uSunDir.value.copy(sunDir).normalize();
      }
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
      if (typeof elapsedSec === 'number') {
        uniforms.uTime.value = elapsedSec;
      }
    }

    return { mesh: mesh, uniforms: uniforms, update: update };
  }

  // ==================== 3. BỘ ĐIỀU KHIỂN IBL PMREM (EQUIRECTANGULAR AN TOÀN 0 NaN) ====================
  function createEnvironmentController(renderer, scene) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    if (typeof pmrem.compileEquirectangularShader === 'function') {
      try { pmrem.compileEquirectangularShader(); } catch (e) {}
    }

    // Dùng DataTexture equirectangular 128x64 kết hợp fromEquirectangular để miễn nhiễm 100% với NaN và logdepthbuf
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
    const _top = new THREE.Color(0x2565ab);
    const _hor = new THREE.Color(0xd3e8f8);
    const _bot = new THREE.Color(0x16384d);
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
        const v = (y + 0.5) / height; // 0 = đáy (-Y), 1 = đỉnh (+Y)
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
          const gndR = _hor.r * 0.55;
          const gndG = _hor.g * 0.58;
          const gndB = _hor.b * 0.62;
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
          const glow = (Math.pow(dotS, 14) * 0.35 + Math.pow(dotS, 96) * 1.15) * sunStrength;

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

      const sunVis = typeof moodState.sunVisibility === 'number' ? moodState.sunVisibility : (1 - nf * 0.7);
      const sunStrength = 0.25 + 1.15 * sunVis;
      paintEquirectangular(sunStrength);

      const nextRT = pmrem.fromEquirectangular(equiTex);
      const prevRT = currentRT;
      currentRT = nextRT;
      scene.environment = nextRT.texture;
      if (prevRT && typeof prevRT.dispose === 'function') {
        prevRT.dispose();
      }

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

  // ==================== 4. MẶT BIỂN ĐÀ NẴNG FRESNEL + SÓNG + LẤP LÁNH (CHỐNG MOIRÉ & Z-FIGHTING) ====================
  function createRealisticSeaMesh() {
    // Đĩa biển lớn 160x160 km (hòa tròn vô tận ở rìa xa) tương thích camera.far = 160000
    const seaGeo = new THREE.PlaneGeometry(160000, 160000, 96, 96);
    seaGeo.rotateX(-Math.PI / 2);

    const fogUniforms = THREE.UniformsUtils.clone(THREE.UniformsLib.fog);
    const customUniforms = {
      uTime: { value: 0.0 },
      uSunDir: { value: new THREE.Vector3(0.55, 0.72, 0.42).normalize() },
      uSunColor: { value: new THREE.Color(0xfff7ea) },
      uTopColor: { value: new THREE.Color(0x2565ab) },
      uHorizonColor: { value: new THREE.Color(0xd3e8f8) },
      uDeepColor: { value: new THREE.Color(0x094769) },
      uShallowColor: { value: new THREE.Color(0x137d9e) },
      uCameraPos: { value: new THREE.Vector3(7800, 12000, 24000) },
      uNightFactor: { value: 0.0 },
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
      '  // Giảm biên độ sóng hình học theo khoảng cách để 0% Z-fighting tại bờ biển và lòng sông hẹp',
      '  float distToCam = length(uCameraPos - worldPosition.xyz);',
      '  float waveAmp = exp(-distToCam * 0.00028);',
      '  float w1 = sin(worldPosition.x * 0.0065 + worldPosition.z * 0.0038 + uTime * 0.95) * 0.045;',
      '  float w2 = cos(worldPosition.x * 0.0042 - worldPosition.z * 0.0085 + uTime * 0.78) * 0.035;',
      '  float waveH = (w1 + w2) * waveAmp;',
      '  worldPosition.y += waveH;',
      '  vWorldPos = worldPosition.xyz;',
      '  vWaveCrest = (w1 + w2) * 2.5;',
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
      'uniform vec3 uCameraPos;',
      'uniform float uNightFactor;',
      'uniform float uGoldenFactor;',
      'uniform float uSunSpecStrength;',
      'varying vec3 vWorldPos;',
      'varying float vWaveCrest;',
      '',
      'float hash21(vec2 p) {',
      '  p = fract(p * vec2(127.1, 311.7));',
      '  p += dot(p, p + 34.5);',
      '  return fract(p.x * p.y);',
      '}',
      '',
      'float waveNoise(vec2 p) {',
      '  vec2 i = floor(p);',
      '  vec2 f = fract(p);',
      '  vec2 u = f * f * (3.0 - 2.0 * f);',
      '  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);',
      '}',
      '',
      'void main() {',
      '  #include <logdepthbuf_fragment>',
      '',
      '  vec3 toCam = uCameraPos - vWorldPos;',
      '  float distToCam = length(toCam);',
      '  vec3 V = toCam / max(distToCam, 0.001);',
      '  vec3 L = normalize(uSunDir);',
      '',
      '  // Suy giảm mạnh chi tiết gợn sóng theo cự ly để xóa sạch vân Moiré / aliasing khi nhìn toàn cảnh 26 km',
      '  float swellFade = 1.0 - smoothstep(14000.0, 52000.0, distToCam);',
      '  float detailFade = exp(-distToCam * 0.00018);',
      '  float microFade = exp(-distToCam * 0.00045);',
      '  vec2 p = vWorldPos.xz;',
      '  float dx = 0.0;',
      '  float dz = 0.0;',
      '',
      '  float p1 = p.x * 0.0055 + p.y * 0.0028 + uTime * 0.90;',
      '  dx += cos(p1) * 0.024 * swellFade;',
      '  dz += cos(p1) * 0.012 * swellFade;',
      '',
      '  float p2 = p.x * 0.0038 - p.y * 0.0072 + uTime * 0.72;',
      '  dx += -sin(p2) * 0.018 * swellFade;',
      '  dz += sin(p2) * 0.024 * swellFade;',
      '',
      '  float p3 = p.x * 0.0140 + p.y * 0.0125 - uTime * 1.25;',
      '  dx += cos(p3) * 0.016 * detailFade;',
      '  dz += cos(p3) * 0.015 * detailFade;',
      '',
      '  // Gợn vi sóng đa hướng chỉ hiện ở cự ly gần & trung (0% Moiré từ xa)',
      '  float r1 = 0.0;',
      '  if (microFade > 0.015) {',
      '    r1 = waveNoise(p * 0.042 + vec2(uTime * 0.25, -uTime * 0.16)) - 0.5;',
      '    float r2 = waveNoise(p * 0.088 + vec2(-uTime * 0.20, uTime * 0.31)) - 0.5;',
      '    dx += (r1 * 0.040 + r2 * 0.024) * microFade;',
      '    dz += (r2 * 0.040 - r1 * 0.024) * microFade;',
      '  }',
      '',
      '  vec3 N = normalize(vec3(-dx, 1.0, -dz));',
      '',
      '  // Fresnel Schlick F0 = 0.025 (mềm mại cho mặt biển nhiệt đới)',
      '  float ndotv = clamp(dot(N, V), 0.001, 0.9999);',
      '  float fresnel = 0.025 + 0.975 * pow(max(1.0 - ndotv, 1e-4), 4.6);',
      '',
      '  // Phản chiếu bầu trời đồng bộ với SkyDome',
      '  vec3 R = reflect(-V, N);',
      '  float ry = clamp(R.y, 0.0001, 1.0);',
      '  vec3 skyReflect = mix(uHorizonColor, uTopColor, pow(ry, 0.52));',
      '',
      '  // Pha sắc xanh ngọc lam vịnh Đà Nẵng – Mỹ Khê ở vùng nước nông ven bờ',
      '  float bayDx = (p.x - 4000.0) / 14500.0;',
      '  float bayDz = (p.y - 2500.0) / 11500.0;',
      '  float coastShallow = exp(-(bayDx * bayDx + bayDz * bayDz));',
      '  float crestMix = clamp(smoothstep(-0.22, 0.26, vWaveCrest) * 0.32 * swellFade + coastShallow * 0.44, 0.0, 0.72);',
      '  vec3 waterBody = mix(uDeepColor, uShallowColor, crestMix);',
      '  vec3 col = mix(waterBody, skyReflect, clamp(fresnel * 0.86, 0.06, 0.88));',
      '',
      '  // Tia lấp lánh mặt trời (Sun Specular) mượt, tránh nháy chấm trắng ở xa',
      '  vec3 H = normalize(L + V);',
      '  float ndoth = max(1e-4, dot(N, H));',
      '  float specTight = pow(ndoth, 180.0) * 1.15 * (0.35 + 0.65 * detailFade);',
      '  float specBroad = pow(ndoth, 28.0) * 0.24;',
      '  float sparkleMod = 0.80 + 0.20 * sin(r1 * 12.0 + uTime * 2.2);',
      '  col += uSunColor * (specTight * sparkleMod + specBroad) * uSunSpecStrength;',
      '',
      '  // Ánh phản chiếu vàng ấm lung linh của đô thị ven biển & Sông Hàn ban đêm',
      '  if (uNightFactor > 0.02) {',
      '    float dxShore = (p.x - 7200.0) / 8500.0;',
      '    float dzShore = (p.y - 3800.0) / 11500.0;',
      '    float shoreBand = exp(-(dxShore * dxShore)) * exp(-(dzShore * dzShore));',
      '    float shimmerWave = smoothstep(0.18, 0.85, waveNoise(vec2(p.x * 0.008 + N.x * 1.4, p.y * 0.024 + uTime * 0.65)));',
      '    float glint = pow(max(clamp(1.0 - abs(N.x * 1.4 + N.z * 1.1), 0.0, 1.0), 1e-4), 4.5);',
      '    vec3 cityWarm = mix(vec3(1.0, 0.68, 0.24), vec3(1.0, 0.86, 0.52), shimmerWave);',
      '    float nightGlow = uNightFactor * (0.08 + 0.58 * shoreBand) * (0.35 + 0.65 * fresnel) * shimmerWave * (0.45 + 0.55 * glint);',
      '    col += cityWarm * nightGlow;',
      '  }',
      '',
      '  // Hòa mượt mặt biển từ cự ly 30–84 km và rìa đĩa tròn 54–78 km vào horizonColor để nối liền vô tận tới chân trời',
      '  float radialDist = length(vWorldPos.xz - vec2(-5000.0, 5000.0));',
      '  float distHaze = smoothstep(30000.0, 84000.0, distToCam);',
      '  float radialHaze = smoothstep(54000.0, 78500.0, radialDist);',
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

    const _dayDeep = new THREE.Color(0x094769);
    const _goldDeep = new THREE.Color(0x0d3d57);
    const _blueDeep = new THREE.Color(0x072944);
    const _nightDeep = new THREE.Color(0x041322);

    const _dayShallow = new THREE.Color(0x137d9e);
    const _goldShallow = new THREE.Color(0x1a5b75);
    const _nightShallow = new THREE.Color(0x082338);

    function update(elapsedSec, sunDir, moodState, cameraPos) {
      if (typeof elapsedSec === 'number') {
        uniforms.uTime.value = elapsedSec;
      }
      if (sunDir) {
        uniforms.uSunDir.value.copy(sunDir).normalize();
      }
      if (cameraPos) {
        uniforms.uCameraPos.value.copy(cameraPos);
      }
      if (moodState) {
        if (moodState.topColor) uniforms.uTopColor.value.copy(moodState.topColor);
        if (moodState.horizonColor) uniforms.uHorizonColor.value.copy(moodState.horizonColor);
        if (moodState.sunColor) uniforms.uSunColor.value.copy(moodState.sunColor);

        const nf = typeof moodState.nightFactor === 'number' ? moodState.nightFactor : 0;
        const gf = typeof moodState.goldenFactor === 'number' ? moodState.goldenFactor : 0;
        const bf = typeof moodState.blueHourFactor === 'number' ? moodState.blueHourFactor : 0;
        const skyDark = typeof moodState.skyDarkness === 'number' ? moodState.skyDarkness : nf;

        uniforms.uNightFactor.value = nf;
        uniforms.uGoldenFactor.value = gf;
        uniforms.uSunSpecStrength.value = 0.28 + 0.92 * (typeof moodState.sunVisibility === 'number' ? moodState.sunVisibility : (1 - skyDark * 0.75));

        uniforms.uDeepColor.value.copy(_dayDeep)
          .lerp(_goldDeep, gf * 0.75)
          .lerp(_blueDeep, bf * 0.85)
          .lerp(_nightDeep, clamp01(skyDark * 0.92));

        uniforms.uShallowColor.value.copy(_dayShallow)
          .lerp(_goldShallow, gf * 0.75)
          .lerp(_nightShallow, clamp01(skyDark * 0.90));
      }
    }

    return { mesh: mesh, material: material, update: update };
  }

  // ==================== 5. CÂY XANH ĐA TẦNG VERTEX AO (THUẦN R128) ====================
  function createLayeredTreeAssets() {
    const parts = [];

    // Thân gỗ trụ thon cao 4.4 m (đáy sát y = 0)
    const trunkGeo = new THREE.CylinderGeometry(0.30, 0.56, 4.4, 6, 1);
    trunkGeo.translate(0, 2.2, 0);
    parts.push({ geo: trunkGeo, kind: 'trunk', cy: 2.2, r: 2.2 });

    // Tầng tán 1 (tán chính rộng, lệch tâm nhẹ tạo dáng tự nhiên)
    const crown1 = new THREE.IcosahedronGeometry(4.1, 1);
    crown1.scale(1.06, 0.74, 0.96);
    crown1.translate(0.42, 6.7, -0.32);
    parts.push({ geo: crown1, kind: 'canopy', cy: 6.7, r: 3.3 });

    // Tầng tán 2 (tán ngọn lệch tâm đối xứng, tạo khối tán tầng)
    const crown2 = new THREE.IcosahedronGeometry(3.05, 1);
    crown2.scale(0.95, 0.84, 1.04);
    crown2.translate(-0.36, 9.9, 0.28);
    parts.push({ geo: crown2, kind: 'canopy', cy: 9.9, r: 2.8 });

    // Chuyển toàn bộ sang non-indexed rồi gộp vào 1 BufferGeometry duy nhất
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
          // Bù sắc độ để khi nhân với màu xanh vật liệu vẫn ra tông nâu gỗ trầm tự nhiên
          const hFrac = clamp01(py / 4.4);
          const shade = 0.72 + 0.28 * hFrac;
          colors[idx3] = 1.0 * shade;
          colors[idx3 + 1] = 0.31 * shade;
          colors[idx3 + 2] = 0.22 * shade;
        } else {
          // Tạo AO tự nhiên: gầm tán sẫm màu, ngọn tán xanh dịu không cháy trắng ở xa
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

    // 4 sắc độ xanh rừng nhiệt đới Đà Nẵng trầm tự nhiên (Sơn Trà, Bà Nà, đô thị) — giữ 4 draw calls/ô
    const materials = [0x1b4d2b, 0x245f32, 0x2e7039, 0x1e5642].map(c =>
      new THREE.MeshStandardMaterial({
        color: c,
        vertexColors: true,
        roughness: 0.94,
        metalness: 0.0,
        envMapIntensity: 0.35,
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

    // Nền mạch vữa sẫm
    cCtx.fillStyle = '#3d423e';
    cCtx.fillRect(0, 0, size, size);
    bCtx.fillStyle = '#242424';
    bCtx.fillRect(0, 0, size, size);

    // Pseudo-random tất định để ảnh đá sắc nét, nhất quán
    let seed = 1337;
    function rnd() {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    }

    // Vẽ các hàng đá hộc granite so le nhau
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

        // Vân hạt granite lấm tấm
        for (let s = 0; s < 14; s++) {
          const sx = x + rnd() * w;
          const sy = y + rnd() * h;
          const dark = rnd() > 0.5;
          cCtx.fillStyle = dark ? 'rgba(30,34,38,0.34)' : 'rgba(210,214,218,0.22)';
          cCtx.fillRect(sx, sy, 2, 2);
        }

        // Mảng rêu xanh tự nhiên bám khe đá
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

    // Khối chóp cụt 8 cạnh vát taluy (nở rộng xuống đáy ~15%)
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
    // Đặt từ bb.min.y + 0.35 xuống bb.min.y + 0.35 - skirtH
    plinth.position.set(cx, bb.min.y + 0.35 - skirtH * 0.5, cz);
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    return plinth;
  }

  // ==================== 7 & 8. CẤU HÌNH VẬT LIỆU PBR & ĐÈN ĐÊM GLB v17 ====================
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
      if (typeof prevCompile === 'function') {
        prevCompile.call(this, shader, renderer);
      }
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
      if (typeof mat.envMapIntensity === 'number') {
        mat.envMapIntensity = 1.15;
      }
      return;
    }
    if (nm.includes('TERRAIN') || nm.includes('TREE')) return;

    // Tránh tường nhà phố / bê tông / đá bị đen sậm do metallicFactor=1 từ GLTF
    const isMetalOrGlass = /(GLASS|METAL|STEEL|GOLD|CHROME|IRON|ALUM|COPPER|MIRROR)/.test(nm);
    if (!isMetalOrGlass && (/(URBAN|FACADE|WALL|SHOPHOUSE|PLAZA|ROAD|ROOF|CONCRETE|STONE|PLASTER|STUCC)/.test(nm) || !isLandmark)) {
      if (typeof mat.metalness === 'number') {
        mat.metalness = Math.min(mat.metalness, 0.25);
      }
    }

    if (typeof mat.envMapIntensity === 'number') {
      const isReflective = (typeof mat.metalness === 'number' && mat.metalness > 0.3) ||
        nm.includes('GLASS') || nm.includes('METAL') || nm.includes('WATER');
      mat.envMapIntensity = isReflective ? 1.15 : 0.65;
    }

    if (!mat.emissive) return;

    // Ưu tiên emissiveMap gốc trên GLB v17 — tuyệt đối không ghi đè bằng màu xám
    if (mat.emissiveMap) {
      if (mat.emissive.r === 0 && mat.emissive.g === 0 && mat.emissive.b === 0) {
        mat.emissive.setHex(0xffffff);
      }
      mat.userData.hasNativeEmissiveMap = true;
      mat.userData.dayEmissive = 0.08;
      mat.userData.nightMax = isLandmark ? 1.75 : 1.25;
      addToRegistry(nightRegistry, mat);
      mat.emissiveIntensity = Math.max(mat.userData.dayEmissive, nf * mat.userData.nightMax);
      return;
    }

    // Không có emissiveMap: chỉ phát sáng các vật liệu đèn/cửa sổ/mặt dựng/cầu đường phù hợp
    const isBrightLight = /(LED|NEON|LAMP|LIGHT|FIRE|GLOW|WINDOW|GLASS_FACADE)/.test(nm);
    const isFacade = nm.includes('FACADE');
    const isRoadOrBridge = /(ROAD|BRIDGE)/.test(nm);

    if (isBrightLight) {
      mat.userData.nightColor = new THREE.Color(0xffcf7a);
      mat.userData.nightMax = isLandmark ? 1.1 : 0.45;
      mat.userData.dayEmissive = 0.0;
      mat.emissive.copy(mat.userData.nightColor);
      mat.emissiveIntensity = nf * mat.userData.nightMax;
      addToRegistry(nightRegistry, mat);
    } else if (isFacade) {
      mat.userData.nightColor = new THREE.Color(0xffdfb0);
      mat.userData.nightMax = 0.38;
      mat.userData.dayEmissive = 0.0;
      mat.emissive.copy(mat.userData.nightColor);
      mat.emissiveIntensity = nf * mat.userData.nightMax;
      addToRegistry(nightRegistry, mat);
    } else if (isRoadOrBridge) {
      mat.userData.nightColor = new THREE.Color(0x5c6f89);
      mat.userData.nightMax = 0.08;
      mat.userData.dayEmissive = 0.0;
      mat.emissive.copy(mat.userData.nightColor);
      mat.emissiveIntensity = nf * mat.userData.nightMax;
      addToRegistry(nightRegistry, mat);
    } else {
      // Đá, mái, đất giữ emissiveIntensity = 0 để đêm không bị bết xám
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
        const maxEm = typeof ud.nightMax === 'number' ? ud.nightMax : 1.25;
        mat.emissiveIntensity = Math.max(dayEm, nf * maxEm);
      } else {
        if (ud.nightColor) mat.emissive.copy(ud.nightColor);
        const maxEm = typeof ud.nightMax === 'number' ? ud.nightMax : 0.38;
        mat.emissiveIntensity = nf * maxEm;
      }
    });
  }

  global.DanangGraphics = {
    computeAtmosphereState: computeAtmosphereState,
    createPhysicalSkyDome: createPhysicalSkyDome,
    createEnvironmentController: createEnvironmentController,
    createRealisticSeaMesh: createRealisticSeaMesh,
    createLayeredTreeAssets: createLayeredTreeAssets,
    createStoneRetainingPlinth: createStoneRetainingPlinth,
    configureMaterialLighting: configureMaterialLighting,
    updateNightRegistry: updateNightRegistry,
  };
})(typeof window !== 'undefined' ? window : globalThis);
