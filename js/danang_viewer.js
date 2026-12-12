/* ============================================================================
 * TP. Đà Nẵng 3D Digital Twin — Studio Three.js r128 Real-Time Viewer
 * 2.400 km² (60×40 km, 24 ô 10×10 km) | 273.255 Công trình | 95.188 Cây xanh
 * Hệ quy chiếu chuẩn: +X Đông | +Y Cao độ MSL | +Z Nam (khớp 0.000 m mọi biên)
 * ============================================================================ */
(function () {
  'use strict';

  const container = document.getElementById('viewport-container');
  const subtitleEl = document.getElementById('subtitle-status');
  const fpsBadge = document.getElementById('fps-badge');
  const perfDot = document.getElementById('perf-dot');
  const qualityPillLabel = document.getElementById('quality-pill-label');
  const perfDprReadout = document.getElementById('perf-dpr-readout');
  const labelsOverlay = document.getElementById('labels-overlay');
  const deviceBadge = document.getElementById('device-badge');
  const hudHintEl = document.getElementById('hud-hint-primary');
  const focusPing = document.getElementById('focus-ping');
  const controlPanel = document.getElementById('control-panel');
  const togglePanelBtn = document.getElementById('toggle-panel-btn');
  const minimapCard = document.getElementById('minimap-card');
  const minimapFab = document.getElementById('minimap-fab');
  const minimapFabCount = document.getElementById('minimap-fab-count');
  const streamProgressWrap = document.getElementById('stream-progress-wrap');
  const streamProgressBar = document.getElementById('stream-progress-bar');
  const streamProgressText = document.getElementById('stream-progress-text');
  const compassNeedle = document.getElementById('compass-needle');
  const tiltToggleLabel = document.getElementById('tilt-toggle-label');
  const shadowResLabel = document.getElementById('shadow-res-label');

  // Hằng số chiếu tọa độ chuẩn Đà Nẵng (khớp GRID_CONTRACT.json & BlendMax GIS 3D v4.1)
  const LAT0 = 16.1050;
  const LON0 = 108.1500;
  const R_EARTH = 6378137.0;
  const COS_LAT0 = Math.max(0.15, Math.cos(LAT0 * Math.PI / 180));
  const MX0 = R_EARTH * (LON0 * Math.PI / 180);
  const MY0 = R_EARTH * Math.log(Math.tan(Math.PI / 4 + (LAT0 * Math.PI / 180) / 2));

  function worldToLatLon(x, z) {
    const mx = MX0 + x / COS_LAT0;
    const my = MY0 - z / COS_LAT0;
    const lon = (mx / R_EARTH) * 180 / Math.PI;
    const lat = (2 * Math.atan(Math.exp(my / R_EARTH)) - Math.PI / 2) * 180 / Math.PI;
    return { lat, lon };
  }

  // ==================== 1. AUTO DEVICE & QUALITY PROFILE ====================
  const deviceProfile = { type: 'desktop', input: 'mouse', isMobile: false, isTouch: false, isSoftwareGpu: false, gpuRenderer: '' };
  function detectDeviceProfile() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const shortSide = Math.min(w, h);
    const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    const fine = window.matchMedia && window.matchMedia('(any-pointer: fine)').matches;
    const hasTouch = coarse || (navigator.maxTouchPoints || 0) > 0 || ('ontouchstart' in window);
    deviceProfile.type = (shortSide < 540 || w < 768) ? 'mobile' : ((hasTouch && w <= 1180) || (w >= 768 && w <= 1024)) ? 'tablet' : 'desktop';
    deviceProfile.isMobile = deviceProfile.type === 'mobile';
    deviceProfile.isTouch = hasTouch;
    deviceProfile.input = hasTouch ? (fine ? 'hybrid' : 'touch') : 'mouse';
    document.documentElement.setAttribute('data-device', deviceProfile.type);
    document.documentElement.setAttribute('data-input', deviceProfile.input);
    if (deviceBadge) {
      deviceBadge.textContent = deviceProfile.type === 'mobile' ? 'Mobile' : deviceProfile.type === 'tablet' ? 'Tablet' : (deviceProfile.input === 'hybrid' ? 'Cảm ứng' : 'PC');
    }
    if (hudHintEl && deviceProfile.input === 'touch') {
      hudHintEl.textContent = '1 ngón: Xoay · 2 ngón: Trượt & Zoom · Chạm đúp: Bay tới';
    }
  }
  detectDeviceProfile();

  const qualityState = {
    tier: 'auto',
    adaptiveDpr: true,
    appliedDpr: 1,
    lastDprChangeAt: 0,
    isInteracting: false,
  };

  const INTERACT_RESTORE_MS = 180;

  function getTargetBaseDpr() {
    const dpr = window.devicePixelRatio || 1;
    if (qualityState.tier === 'mobile') return 1.0;
    if (qualityState.tier === 'balanced') return Math.min(dpr, 1.5);
    if (qualityState.tier === 'ultra') return Math.min(dpr, 2.0);
    if (deviceProfile.isSoftwareGpu) return 1.0;
    return deviceProfile.isMobile ? Math.min(dpr, 1.35) : Math.min(dpr, 1.85);
  }

  function getInteractiveDpr(baseDpr) {
    if (!qualityState.adaptiveDpr) return baseDpr;
    return Math.max(0.75, Math.min(baseDpr, Number((baseDpr * 0.78).toFixed(2))));
  }

  // ==================== 2. THREE.JS SCENE, SKY DOME & LIGHTING ====================
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    preserveDrawingBuffer: false,
    powerPreference: 'high-performance',
    stencil: false,
    logarithmicDepthBuffer: true,
  });
  try {
    const glCtx = renderer.getContext();
    const dbgInfo = glCtx && glCtx.getExtension('WEBGL_debug_renderer_info');
    const gpuStr = String(
      (dbgInfo ? glCtx.getParameter(dbgInfo.UNMASKED_RENDERER_WEBGL) : (glCtx ? glCtx.getParameter(glCtx.RENDERER) : '')) || ''
    );
    deviceProfile.gpuRenderer = gpuStr;
    deviceProfile.isSoftwareGpu = /SWIFTSHADER|LLVMPIPE|SOFTPIPE|MICROSOFT BASIC RENDER/i.test(gpuStr);
  } catch (_) {}
  qualityState.appliedDpr = getTargetBaseDpr();
  renderer.setPixelRatio(qualityState.appliedDpr);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = deviceProfile.isSoftwareGpu ? THREE.BasicShadowMap : THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  container.appendChild(renderer.domElement);

  function setRendererDprIfNeeded(nextDpr, force) {
    const clamped = Math.max(0.75, Math.min(2.0, nextDpr));
    if (!force && Math.abs(clamped - qualityState.appliedDpr) < 0.02) return;
    const now = performance.now();
    if (!force && now - qualityState.lastDprChangeAt < INTERACT_RESTORE_MS) return;
    if (Math.abs(clamped - qualityState.appliedDpr) < 0.01) return;
    qualityState.appliedDpr = clamped;
    qualityState.lastDprChangeAt = now;
    renderer.setPixelRatio(clamped);
    if (perfDprReadout) perfDprReadout.textContent = `DPR ${clamped.toFixed(2)}×`;
  }
  if (perfDprReadout) perfDprReadout.textContent = `DPR ${qualityState.appliedDpr.toFixed(2)}×`;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xd6ebfa);
  scene.fog = new THREE.Fog(0xd6ebfa, 2600, 62000);

  const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 3.5, 160000);

  // Sky Dome Gradient cho vùng biển núi Đà Nẵng
  const skyUniforms = {
    topColor: { value: new THREE.Color(0x1e5ca3) },
    horizonColor: { value: new THREE.Color(0xd6ebfa) },
    bottomColor: { value: new THREE.Color(0x11415e) },
  };
  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(95000, 32, 16),
    new THREE.ShaderMaterial({
      uniforms: skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
      vertexShader: 'varying vec3 vWPos; void main(){ vWPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        uniform vec3 topColor; uniform vec3 horizonColor; uniform vec3 bottomColor; varying vec3 vWPos;
        void main(){
          float h = normalize(vWPos).y;
          vec3 col = h >= 0.0
            ? mix(horizonColor, topColor, pow(clamp(h, 0.0, 1.0), 0.55))
            : mix(horizonColor, bottomColor, clamp(-h * 4.0, 0.0, 1.0));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    })
  );
  skyDome.renderOrder = -1000;
  skyDome.frustumCulled = false;
  scene.add(skyDome);

  const hemiLight = new THREE.HemisphereLight(0xd8eeff, 0x4d5e54, 0.84);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff4de, 2.15);
  sunLight.castShadow = true;
  const shadowRes = (deviceProfile.isMobile || deviceProfile.isSoftwareGpu) ? 1024 : 2048;
  sunLight.shadow.mapSize.set(shadowRes, shadowRes);
  if (shadowResLabel) shadowResLabel.textContent = `Bóng đổ thực ${shadowRes}px`;
  sunLight.shadow.camera.near = 200;
  sunLight.shadow.camera.far = 45000;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.08;
  scene.add(sunLight);
  scene.add(sunLight.target);

  const pbrStudio = window.DanangPbrStudio
    ? window.DanangPbrStudio.create(renderer, scene, { sunLight, hemiLight, skyUniforms })
    : null;

  // Nhóm phân tầng lớp dữ liệu (tĩnh toàn cục: matrixAutoUpdate = false)
  const groups = {
    terrain: new THREE.Group(),
    buildings: new THREE.Group(),
    roads: new THREE.Group(),
    water: new THREE.Group(),
    trees: new THREE.Group(),
    landmarks: new THREE.Group(),
    microblocks: new THREE.Group(),
    grid: new THREE.Group(),
    measure: new THREE.Group(),
  };
  let frozenMeshCount = 0;
  let totalStaticMeshCount = 0;
  function freezeStaticObject(obj) {
    if (!obj) return;
    obj.updateMatrix();
    obj.matrixAutoUpdate = false;
    obj.updateMatrixWorld(true);
    if (obj.isMesh && !obj.userData._countedStatic) {
      obj.userData._countedStatic = true;
      totalStaticMeshCount++;
      frozenMeshCount++;
    }
  }
  function freezeStaticTree(root) {
    if (!root) return;
    root.traverse(o => freezeStaticObject(o));
  }

  Object.entries(groups).forEach(([key, g]) => {
    scene.add(g);
    if (key !== 'measure') freezeStaticObject(g);
  });
  groups.grid.visible = false;

  const layerVisible = {
    terrain: true,
    buildings: true,
    roads: true,
    water: true,
    trees: true,
    labels: true,
    grid: false,
  };

  // ==================== 3. CAMERA CONTROLLER (SKETCHUP-STYLE ORBIT/PAN/FLY) ====================
  const WORLD_BOUNDS = { xMin: -36000, xMax: 26000, zMin: -16000, zMax: 26000 };
  const camState = {
    target: new THREE.Vector3(7800, 10, 4200),
    goalTarget: new THREE.Vector3(7800, 10, 4200),
    dist: 24000,
    goalDist: 24000,
    yaw: -0.45,
    goalYaw: -0.45,
    pitch: 0.56,
    goalPitch: 0.56,
    damping: 0.14,
    flyAnim: null,
  };

  let saved3DPitch = 0.56;
  let leftClickMode = 'orbit';
  let lastInputAt = performance.now();
  let lastMotionAt = performance.now();
  let isPointerDragging = false;
  let shadowDirty = true;
  let lastShadowUpdateAt = 0;
  let lastCompassDeg = -999;
  let lastIs2D = null;

  function noteUserInput() {
    lastInputAt = performance.now();
    lastMotionAt = lastInputAt;
  }

  function clampTargetBounds(v) {
    v.x = Math.max(WORLD_BOUNDS.xMin, Math.min(WORLD_BOUNDS.xMax, v.x));
    v.z = Math.max(WORLD_BOUNDS.zMin, Math.min(WORLD_BOUNDS.zMax, v.z));
    v.y = Math.max(-2, Math.min(1800, v.y));
  }

  const STREAM_SHADOW_COOLDOWN_MS = 5000;
  let forceShadowNextIdle = false;
  let framesSinceShadowUpdate = 0;

  function updateSunShadowBox(isMoving, forceImmediate) {
    if (qualityState.isInteracting || Boolean(camState.flyAnim)) {
      renderer.shadowMap.needsUpdate = false;
      shadowDirty = true;
      return;
    }
    if (!shadowDirty && !forceImmediate) return;
    const now = performance.now();
    if (!forceImmediate) {
      if (isMoving && now - lastShadowUpdateAt < INTERACT_RESTORE_MS) return;
      const streamingActive = activeLoads > 0 || activeHeroLoads > 0 || pendingCommitQueue.length > 0;
      if (streamingActive && lastShadowUpdateAt > 0) return;
    }
    const span = Math.max(1200, Math.min(12000, camState.dist * 0.72));
    const tx = Math.round(camState.target.x / 50) * 50;
    const ty = Math.round(camState.target.y / 10) * 10;
    const tz = Math.round(camState.target.z / 50) * 50;
    const dCam = sunLight.shadow.camera;
    dCam.left = -span;
    dCam.right = span;
    dCam.top = span;
    dCam.bottom = -span;
    dCam.updateProjectionMatrix();
    const dir = sunLight.userData.sunDir || new THREE.Vector3(0.55, 0.72, 0.42).normalize();
    sunLight.target.position.set(tx, ty, tz);
    sunLight.position.set(tx + dir.x * 16000, ty + dir.y * 16000, tz + dir.z * 16000);
    sunLight.target.updateMatrixWorld();
    sunLight.updateMatrixWorld();
    renderer.shadowMap.needsUpdate = true;
    shadowDirty = false;
    forceShadowNextIdle = false;
    lastShadowUpdateAt = now;
    framesSinceShadowUpdate = 0;
  }

  function applyCameraTransform(isMoving) {
    const nextNear = Math.max(4.0, Math.min(220.0, camState.dist * 0.01));
    if (Math.abs(nextNear - camera.near) > Math.max(0.5, camera.near * 0.08)) {
      camera.near = nextNear;
      camera.updateProjectionMatrix();
    }
    const cp = Math.cos(camState.pitch);
    const sp = Math.sin(camState.pitch);
    const sy = Math.sin(camState.yaw);
    const cy = Math.cos(camState.yaw);
    camera.position.set(
      camState.target.x + camState.dist * cp * sy,
      Math.max(4, camState.target.y + camState.dist * sp),
      camState.target.z + camState.dist * cp * cy
    );
    camera.lookAt(camState.target);
    camera.updateMatrixWorld();
    skyDome.position.copy(camera.position);

    if (pbrStudio) {
      pbrStudio.updateFogRange(camState.dist, currentFogPct);
    }

    if (compassNeedle) {
      const deg = Math.round((-camState.yaw * 180 / Math.PI) * 2) * 0.5;
      if (deg !== lastCompassDeg) {
        lastCompassDeg = deg;
        compassNeedle.style.transform = `rotate(${deg}deg)`;
      }
    }
    if (tiltToggleLabel) {
      const is2DNow = camState.pitch > 1.05;
      if (is2DNow !== lastIs2D) {
        lastIs2D = is2DNow;
        tiltToggleLabel.textContent = is2DNow ? '2D' : '3D';
      }
    }
    if (isMoving) {
      shadowDirty = true;
    }
    if (qualityState.isInteracting || Boolean(camState.flyAnim)) {
      renderer.shadowMap.needsUpdate = false;
    } else if (shadowDirty || forceShadowNextIdle) {
      updateSunShadowBox(false, forceShadowNextIdle);
    }
  }

  function flyTo(x, z, dist = 3200, y = 15, pitch = 0.50, optYaw) {
    const endDist = Math.max(80, Math.min(55000, dist));
    const rawEndYaw = typeof optYaw === 'number' ? optYaw : camState.goalYaw;
    const dYaw = ((rawEndYaw - camState.yaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    camState.flyAnim = {
      startTarget: camState.target.clone(),
      endTarget: new THREE.Vector3(x, y, z),
      startDist: camState.dist,
      endDist,
      startPitch: camState.pitch,
      endPitch: pitch,
      startYaw: camState.yaw,
      endYaw: camState.yaw + dYaw,
      elapsed: 0,
      duration: 0.92,
    };
    camState.goalTarget.set(x, y, z);
    camState.goalDist = endDist;
    camState.goalPitch = pitch;
    camState.goalYaw = camState.yaw + dYaw;
    noteUserInput();
  }

  function cancelFlyAnim() {
    if (camState.flyAnim) {
      camState.goalTarget.copy(camState.target);
      camState.goalDist = camState.dist;
      camState.goalYaw = camState.yaw;
      camState.goalPitch = camState.pitch;
      camState.flyAnim = null;
    }
  }

  function panByScreenDelta(dx, dy) {
    const panScale = camState.goalDist * 0.00145;
    const fx = -Math.sin(camState.yaw);
    const fz = -Math.cos(camState.yaw);
    const rx = Math.cos(camState.yaw);
    const rz = -Math.sin(camState.yaw);
    camState.goalTarget.x -= (dx * rx - dy * fx) * panScale;
    camState.goalTarget.z -= (dx * rz - dy * fz) * panScale;
    clampTargetBounds(camState.goalTarget);
  }

  const raycaster = new THREE.Raycaster();
  const tmpVec2 = new THREE.Vector2();
  const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const tmpHit = new THREE.Vector3();
  const _sphereW = new THREE.Sphere();

  function pickWorldPoint(clientX, clientY) {
    tmpVec2.set((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
    raycaster.setFromCamera(tmpVec2, camera);
    const candidates = [];
    [groups.landmarks, groups.microblocks, groups.buildings, groups.terrain].forEach(root => {
      if (!root.visible) return;
      root.traverse(obj => {
        if (!obj.isMesh || !obj.visible || !obj.geometry) return;
        const bs = obj.geometry.boundingSphere;
        if (!bs) { candidates.push(obj); return; }
        _sphereW.copy(bs).applyMatrix4(obj.matrixWorld);
        if (raycaster.ray.intersectsSphere(_sphereW)) candidates.push(obj);
      });
    });
    if (candidates.length > 0 && candidates.length <= 48) {
      const hits = raycaster.intersectObjects(candidates, false);
      if (hits.length > 0) return { point: hits[0].point.clone(), mesh: hits[0].object };
    }
    if (raycaster.ray.intersectPlane(groundPlane, tmpHit)) {
      return { point: tmpHit.clone(), mesh: null };
    }
    return null;
  }

  function zoomTowardPoint(scaleFactor, clientX, clientY) {
    cancelFlyAnim();
    noteUserInput();
    const prev = camState.goalDist;
    const next = Math.max(70, Math.min(58000, prev * scaleFactor));
    const ratio = 1 - next / prev;
    if (Math.abs(ratio) > 0.0001) {
      tmpVec2.set((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
      raycaster.setFromCamera(tmpVec2, camera);
      if (raycaster.ray.intersectPlane(groundPlane, tmpHit)) {
        const hd = Math.hypot(tmpHit.x - camState.goalTarget.x, tmpHit.z - camState.goalTarget.z);
        if (hd < camState.goalDist * 3.8) {
          const pull = Math.max(-0.55, Math.min(0.55, ratio));
          camState.goalTarget.x += (tmpHit.x - camState.goalTarget.x) * pull * 0.85;
          camState.goalTarget.z += (tmpHit.z - camState.goalTarget.z) * pull * 0.85;
          clampTargetBounds(camState.goalTarget);
        }
      }
    }
    camState.goalDist = next;
  }

  // Pointer, Wheel, Touch & Keyboard Controls
  const canvas = renderer.domElement;
  let dragBtn = -1;
  let lastPX = 0;
  let lastPY = 0;
  let downPX = 0;
  let downPY = 0;
  let activePointers = new Map();
  let pinchDist0 = 0;
  let pinchDistGoal0 = 0;

  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('pointerdown', e => {
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePointers.size === 2) {
      const pts = Array.from(activePointers.values());
      pinchDist0 = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      pinchDistGoal0 = camState.goalDist;
      return;
    }
    isPointerDragging = true;
    dragBtn = e.button;
    lastPX = downPX = e.clientX;
    lastPY = downPY = e.clientY;
    cancelFlyAnim();
    noteUserInput();
  });

  window.addEventListener('pointermove', e => {
    if (activePointers.has(e.pointerId)) {
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    if (activePointers.size === 2) {
      const pts = Array.from(activePointers.values());
      const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (pinchDist0 > 10) {
        camState.goalDist = Math.max(70, Math.min(58000, pinchDistGoal0 * (pinchDist0 / d)));
        noteUserInput();
      }
      return;
    }
    if (!isPointerDragging) return;
    const dx = e.clientX - lastPX;
    const dy = e.clientY - lastPY;
    lastPX = e.clientX;
    lastPY = e.clientY;
    noteUserInput();
    const doPan = (dragBtn === 2 || dragBtn === 1 || e.shiftKey || leftClickMode === 'pan');
    if (doPan) {
      panByScreenDelta(dx, dy);
    } else {
      camState.goalYaw -= dx * 0.0052;
      camState.goalPitch = Math.max(0.08, Math.min(1.52, camState.goalPitch + dy * 0.0048));
    }
  });

  window.addEventListener('pointerup', e => {
    activePointers.delete(e.pointerId);
    if (!isPointerDragging) return;
    const moved = Math.hypot(e.clientX - downPX, e.clientY - downPY);
    isPointerDragging = false;
    if (moved < 5 && dragBtn === 0 && measureActive) {
      handleMeasureClick(e.clientX, e.clientY);
    }
    dragBtn = -1;
  });

  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    const factor = e.deltaY > 0 ? 1.13 : 0.885;
    zoomTowardPoint(factor, e.clientX, e.clientY);
  }, { passive: false });

  canvas.addEventListener('dblclick', e => {
    const hit = pickWorldPoint(e.clientX, e.clientY);
    if (!hit) return;
    if (focusPing) {
      focusPing.hidden = false;
      focusPing.style.left = `${e.clientX}px`;
      focusPing.style.top = `${e.clientY}px`;
      setTimeout(() => { focusPing.hidden = true; }, 520);
    }
    flyTo(hit.point.x, hit.point.z, Math.max(320, camState.dist * 0.42), hit.point.y);
  });

  const pressedKeys = new Set();
  window.addEventListener('keydown', e => {
    if (document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) {
      if (e.key === 'Escape') document.activeElement.blur();
      return;
    }
    pressedKeys.add(e.key.toLowerCase());
    if (e.key === '/') {
      e.preventDefault();
      document.getElementById('search-input')?.focus();
    } else if (e.key.toLowerCase() === 'r') {
      flyToPreset('overview');
    } else if (e.key.toLowerCase() === 'b') {
      controlPanel?.classList.toggle('collapsed');
    } else if (e.key.toLowerCase() === 'h') {
      document.body.classList.toggle('cinema-mode');
      const exitBtn = document.getElementById('exit-cinema-btn');
      if (exitBtn) exitBtn.hidden = !document.body.classList.contains('cinema-mode');
    } else if (e.key.toLowerCase() === 'g') {
      toggleTilt2D3D();
    } else if (e.key.toLowerCase() === 'k') {
      toggleMeasureMode();
    } else if (e.key.toLowerCase() === 'p') {
      captureScreenshot();
    }
  });
  window.addEventListener('keyup', e => pressedKeys.delete(e.key.toLowerCase()));

  // ==================== 4. 3D MEASURE TOOL ====================
  let measureActive = false;
  let measurePts = [];
  const measureBtn = document.getElementById('measure-btn');
  const measureHud = document.getElementById('measure-hud');
  const measureReadout = document.getElementById('measure-readout');

  function clearMeasure() {
    measurePts = [];
    while (groups.measure.children.length) groups.measure.remove(groups.measure.children[0]);
    if (measureReadout) measureReadout.textContent = 'Chọn điểm thứ 1 trên địa hình hoặc công trình…';
  }
  function toggleMeasureMode() {
    measureActive = !measureActive;
    measureBtn?.classList.toggle('active', measureActive);
    if (measureHud) measureHud.hidden = !measureActive;
    if (!measureActive) clearMeasure();
  }
  function handleMeasureClick(cx, cy) {
    const hit = pickWorldPoint(cx, cy);
    if (!hit) return;
    if (measurePts.length >= 2) clearMeasure();
    measurePts.push(hit.point);
    const pin = new THREE.Mesh(
      new THREE.SphereGeometry(Math.max(4, camState.dist * 0.004), 12, 12),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
    );
    pin.position.copy(hit.point);
    groups.measure.add(pin);
    if (measurePts.length === 1) {
      if (measureReadout) measureReadout.textContent = `Điểm A (${hit.point.y.toFixed(1)} m). Chọn tiếp điểm B…`;
    } else {
      const a = measurePts[0];
      const b = measurePts[1];
      const geo = new THREE.BufferGeometry().setFromPoints([a, b]);
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xfacc15 }));
      groups.measure.add(line);
      const horiz = Math.hypot(b.x - a.x, b.z - a.z);
      const dist3d = a.distanceTo(b);
      const dy = b.y - a.y;
      if (measureReadout) {
        measureReadout.textContent = `Ngang: ${horiz.toFixed(1)} m · 3D: ${dist3d.toFixed(1)} m · Chênh cao: ${dy >= 0 ? '+' : ''}${dy.toFixed(1)} m`;
      }
    }
  }
  measureBtn?.addEventListener('click', toggleMeasureMode);
  document.getElementById('measure-clear-btn')?.addEventListener('click', clearMeasure);
  document.getElementById('measure-close-btn')?.addEventListener('click', () => {
    measureActive = false;
    measureBtn?.classList.remove('active');
    if (measureHud) measureHud.hidden = true;
    clearMeasure();
  });

  // ==================== 5. TIME OF DAY, ATMOSPHERE & NIGHT GLOW ====================
  const nightGlowMats = new Set();
  let currentNightFactor = 0.0;
  let currentMinutes = 600;
  let currentFogPct = 12;

  function patchHighriseFacadeShader(mat) {
    if (!mat || !mat.name || !mat.name.includes('BM_Mat_Facade_hr_') || mat.userData._patchedFacade) return;
    mat.userData._patchedFacade = true;
    mat.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
          vec2 dnUv = vec2(vUv.x, vUv.y > 0.125 ? 0.125 + 0.875 * fract((vUv.y - 0.125) / 0.875) : vUv.y);
          vec4 sampledDiffuseColor = texture2D( map, dnUv );
          #ifdef DECODE_VIDEO_TEXTURE
            sampledDiffuseColor = sRGBTransferEOTF( sampledDiffuseColor );
          #endif
          diffuseColor *= sampledDiffuseColor;
        #endif`
      );
    };
    mat.needsUpdate = true;
  }

  function registerMaterialFeatures(mat, isLandmark, assetId, meshName, isMicroblock) {
    if (!mat) return;
    patchHighriseFacadeShader(mat);
    if (pbrStudio) {
      pbrStudio.enhanceMaterial(mat, { isLandmark: Boolean(isLandmark), isMicroblock: Boolean(isMicroblock), assetId, meshName });
      return;
    }
    const nm = (mat.name || '').toUpperCase();
    if (nm.includes('TERRAIN') || nm.includes('WATER') || nm.includes('TREE')) return;
    if (mat.emissive && !nightGlowMats.has(mat)) {
      const emSum = mat.emissive.r + mat.emissive.g + mat.emissive.b;
      if (mat.emissiveMap || emSum > 0.05) {
        mat.userData.nightColor = mat.emissive.clone();
        mat.userData.nightMax = isLandmark ? 1.45 : 1.15;
      } else {
        const isFacade = nm.includes('FACADE');
        const isRoad = nm.includes('ROAD');
        mat.userData.nightColor = new THREE.Color(isFacade ? 0xffdfb0 : isRoad ? 0x64748b : 0x3b485e);
        mat.userData.nightMax = isLandmark ? 0.55 : isFacade ? 0.42 : isRoad ? 0.10 : 0.03;
      }
      nightGlowMats.add(mat);
      mat.emissive.copy(mat.userData.nightColor);
      mat.emissiveIntensity = currentNightFactor * mat.userData.nightMax;
    }
  }

  function updateAtmosphere() {
    if (pbrStudio) {
      pbrStudio.applyAtmosphere(currentMinutes, currentFogPct, currentNightFactor, camState.dist);
      shadowDirty = true;
      forceShadowNextIdle = true;
      return;
    }
    const t = currentMinutes / 1440; // 0..1
    const sunAngle = (t - 0.25) * Math.PI * 2;
    const elev = Math.sin(sunAngle);
    const az = 0.72 + t * 1.4;
    const dir = new THREE.Vector3(Math.cos(az) * Math.cos(Math.max(0.08, elev)), Math.max(0.12, elev), Math.sin(az) * Math.cos(Math.max(0.08, elev))).normalize();
    sunLight.userData.sunDir = dir;

    const isNight = currentMinutes < 330 || currentMinutes > 1110;
    const isGolden = (currentMinutes >= 330 && currentMinutes <= 430) || (currentMinutes >= 1000 && currentMinutes <= 1110);
    if (isNight) {
      skyUniforms.topColor.value.setHex(0x050b16);
      skyUniforms.horizonColor.value.setHex(0x0f1f36);
      skyUniforms.bottomColor.value.setHex(0x030812);
      sunLight.color.setHex(0x8bb4e8);
      sunLight.intensity = 0.52;
      hemiLight.color.setHex(0x1e3a5f);
      hemiLight.groundColor.setHex(0x0f172a);
      hemiLight.intensity = 0.58;
    } else if (isGolden) {
      skyUniforms.topColor.value.setHex(0x3a6499);
      skyUniforms.horizonColor.value.setHex(0xf4b686);
      skyUniforms.bottomColor.value.setHex(0x17374b);
      sunLight.color.setHex(0xffcb96);
      sunLight.intensity = 1.95;
      hemiLight.color.setHex(0xfde68a);
      hemiLight.groundColor.setHex(0x334155);
      hemiLight.intensity = 0.75;
    } else {
      skyUniforms.topColor.value.setHex(0x2867a8);
      skyUniforms.horizonColor.value.setHex(0xd4e8f8);
      skyUniforms.bottomColor.value.setHex(0x12384f);
      sunLight.color.setHex(0xfff7ea);
      sunLight.intensity = 2.08;
      hemiLight.color.setHex(0xdbeafe);
      hemiLight.groundColor.setHex(0x334155);
      hemiLight.intensity = 0.85;
    }
    if (scene.fog && scene.fog.isFog) {
      scene.fog.color.copy(skyUniforms.horizonColor.value);
      scene.fog.near = Math.max(1800, Math.min(9500, camState.dist * 1.1));
      scene.fog.far = scene.fog.near + Math.max(14000, 56000 - (currentFogPct / 100) * 38000);
    }
    nightGlowMats.forEach(m => {
      m.emissive.copy(m.userData.nightColor);
      m.emissiveIntensity = currentNightFactor * m.userData.nightMax;
    });
    if (seaMaterial) {
      seaMaterial.color.setHex(isNight ? 0x092438 : isGolden ? 0x1d526b : 0x155d7d);
    }
    shadowDirty = true;
    forceShadowNextIdle = true;
  }

  // ==================== 6. GLTF / DRACO STREAMER & TREE INSTANCES ====================
  const dracoLoader = new THREE.DRACOLoader();
  dracoLoader.setDecoderPath('./js/vendor/draco/');
  dracoLoader.setWorkerLimit(deviceProfile.isMobile ? 2 : Math.min(4, Math.max(2, (navigator.hardwareConcurrency || 4) - 1)));
  const gltfLoader = new THREE.GLTFLoader();
  gltfLoader.setDRACOLoader(dracoLoader);

  // Cây xanh 2-tier InstancedMesh chia 4 sắc độ nhiệt đới Sơn Trà / Bà Nà / đường phố
  const treeCanopyGeo = new THREE.ConeGeometry(4.8, 12.0, 5);
  treeCanopyGeo.translate(0, 10.0, 0);
  const treeCanopyMats = [0x1c4f2c, 0x2a6936, 0x357b3d, 0x225a44].map(
    c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.88, metalness: 0.0 })
  );

  let worldData = null;
  const loadedTiles = new Map();
  const loadedLandmarks = new Map();
  const loadedMicroblocks = new Map();
  const queuedIds = new Set();
  const tileQueue = [];
  const heroAssetQueue = [];
  const pendingCommitQueue = [];
  const labelEntries = [];
  let activeLoads = 0;
  let activeHeroLoads = 0;
  let totalTreesRendered = 0;
  let seaLoaded = false;
  let seaMaterial = null;
  let readyLandmarkCutouts = [];
  let readyMicroblockCutouts = [];
  let orbitalHideLowrise = true;

  function classifyMeshLayer(name) {
    const s = (name || '').toUpperCase();
    if (s.includes('TERRAIN')) return 'terrain';
    if (s.includes('WATER') || s.includes('SEA')) return 'water';
    if (s.includes('ROAD')) return 'roads';
    return 'buildings';
  }

  function getLodBias() {
    return (deviceProfile.isMobile || deviceProfile.isSoftwareGpu) ? 0.65 : 1.0;
  }

  function updateTileDistanceLod(entry, hideLowriseFlag) {
    if (!entry || !entry.tile) return;
    const dCam = camState.dist;
    const dTile = Math.hypot(entry.tile.center_x - camState.target.x, entry.tile.center_z - camState.target.z);
    if (entry.treeGroup) {
      const showTrees = layerVisible.trees && dCam < 17500 && dTile < Math.max(14500, dCam * 1.15);
      if (entry.treeGroup.visible !== showTrees) entry.treeGroup.visible = showTrees;
    }
    if (entry.lowriseMeshes && entry.lowriseMeshes.length) {
      const maxLowriseDist = Math.max(7800, Math.min(14500, dCam * 2.4));
      const showLowrise = !hideLowriseFlag && dTile < maxLowriseDist;
      for (let i = 0; i < entry.lowriseMeshes.length; i++) {
        const m = entry.lowriseMeshes[i];
        if (m.visible !== showLowrise) m.visible = showLowrise;
      }
    }
    if (entry.roadMeshes && entry.roadMeshes.length) {
      const showRoads = layerVisible.roads && dTile < Math.max(9500, dCam * 1.4);
      for (let i = 0; i < entry.roadMeshes.length; i++) {
        if (entry.roadMeshes[i].visible !== showRoads) entry.roadMeshes[i].visible = showRoads;
      }
    }
    if (entry.lowriseChunks && entry.lowriseChunks.length) {
      const lb = getLodBias();
      const maxChunkDist = qualityState.isInteracting
        ? Math.max(1300, Math.min(7500, dCam * 0.90 * lb))
        : Math.max(1800, Math.min(10500, dCam * 1.35 * lb));
      const allowParapet = !qualityState.isInteracting && dCam < 1800;
      for (let i = 0; i < entry.lowriseChunks.length; i++) {
        const ch = entry.lowriseChunks[i];
        const dc = Math.hypot(ch.cx - camState.target.x, ch.cz - camState.target.z);
        const show = !hideLowriseFlag && (ch.isParapet ? (allowParapet && dc < 2400) : (dc < maxChunkDist));
        if (ch.mesh.visible !== show) ch.mesh.visible = show;
      }
    }
  }

  function updateHeroVisibilityLod(entry, maxDist) {
    if (!entry || !entry.meshes || typeof entry.x !== 'number') return;
    const d = Math.hypot(entry.x - camState.target.x, entry.z - camState.target.z);
    const vis = d <= maxDist;
    for (let i = 0; i < entry.meshes.length; i++) {
      if (entry.meshes[i].visible !== vis) entry.meshes[i].visible = vis;
    }
  }

  function updateDistanceLods(force) {
    const dCam = camState.dist;
    if (orbitalHideLowrise && dCam <= 19500) {
      orbitalHideLowrise = false;
    } else if (!orbitalHideLowrise && dCam > 21000) {
      orbitalHideLowrise = true;
    } else if (!force && loadedTiles.size === 0 && loadedLandmarks.size === 0 && loadedMicroblocks.size === 0) {
      return;
    }
    loadedTiles.forEach(entry => updateTileDistanceLod(entry, orbitalHideLowrise));
    const lb = getLodBias();
    const interacting = qualityState.isInteracting;
    const maxLmDist = interacting
      ? Math.max(1200, Math.min(24000, dCam * 0.95 * lb))
      : Math.max(1800, Math.min(34000, dCam * 1.45 * lb));
    const maxMbDist = interacting
      ? Math.max(900, Math.min(10000, dCam * 0.65 * lb))
      : Math.max(1150, Math.min(14000, dCam * 0.90 * lb));
    loadedLandmarks.forEach(e => updateHeroVisibilityLod(e, maxLmDist));
    loadedMicroblocks.forEach(e => updateHeroVisibilityLod(e, maxMbDist));
  }

  function updateStatsUI() {
    const readyCount = loadedTiles.size;
    const total = worldData ? worldData.tiles.length : 24;
    const elTiles = document.getElementById('stat-tiles');
    if (elTiles) elTiles.textContent = `${readyCount} / ${total}`;
    const elLm = document.getElementById('stat-landmarks');
    if (elLm) elLm.textContent = `${loadedLandmarks.size} / ${worldData ? worldData.landmarks.length : 36}`;
    const elMb = document.getElementById('stat-microblocks');
    if (elMb) elMb.textContent = `${loadedMicroblocks.size} / ${worldData ? worldData.microblocks.length : 22}`;
    const elTrees = document.getElementById('stat-trees');
    if (elTrees) elTrees.textContent = totalTreesRendered.toLocaleString('vi-VN');
    const mpProg = document.getElementById('minimap-progress');
    if (mpProg) mpProg.textContent = `${readyCount}/${total}`;
    if (minimapFabCount) minimapFabCount.textContent = `${readyCount}/${total}`;
    if (streamProgressWrap && streamProgressBar && streamProgressText) {
      const pendingTiles = pendingCommitQueue.some(c => c.kind === 'tile');
      const busy = activeLoads > 0 || tileQueue.length > 0 || pendingTiles;
      streamProgressWrap.hidden = !busy;
      if (busy) {
        const pct = Math.min(100, Math.round((readyCount / total) * 100));
        streamProgressBar.style.width = `${pct}%`;
        streamProgressText.textContent = `Đang nạp địa hình Đà Nẵng (${readyCount}/${total} ô)…`;
      }
    }
    if (subtitleEl && worldData) {
      subtitleEl.textContent = `${readyCount}/${total} ô 3D · 273.255 công trình · ${totalTreesRendered.toLocaleString('vi-VN')} cây`;
    }
  }

  function loadTreesForTile(tile, entry) {
    if (!tile.trees_url) return;
    fetch(tile.trees_url)
      .then(r => (r.ok ? r.arrayBuffer() : null))
      .then(buf => {
        if (!buf || !loadedTiles.has(tile.tile_id)) return;
        const count = Math.floor(buf.byteLength / 20);
        if (!count) return;
        const f = new Float32Array(buf);
        const buckets = [[], [], [], []];
        for (let i = 0; i < count; i++) {
          const b = i * 5;
          const tx = f[b];
          const tz = f[b + 2];
          if (pointInBoxes(tx, tz, readyMicroblockCutouts) || pointInCircles(tx, tz, readyLandmarkCutouts, 0.92)) {
            continue;
          }
          buckets[i & 3].push(tx, f[b + 1], tz, f[b + 3], f[b + 4]);
        }
        const tGroup = new THREE.Group();
        const dummy = new THREE.Object3D();
        buckets.forEach((arr, sp) => {
          const n = arr.length / 5;
          if (!n) return;
          const inst = new THREE.InstancedMesh(treeCanopyGeo, treeCanopyMats[sp], n);
          inst.castShadow = false;
          inst.receiveShadow = false;
          for (let j = 0; j < n; j++) {
            const p = j * 5;
            dummy.position.set(arr[p], arr[p + 1], arr[p + 2]);
            dummy.rotation.set(0, arr[p + 4], 0);
            dummy.scale.setScalar(arr[p + 3]);
            dummy.updateMatrix();
            inst.setMatrixAt(j, dummy.matrix);
          }
          inst.instanceMatrix.needsUpdate = true;
          tGroup.add(inst);
        });
        groups.trees.add(tGroup);
        freezeStaticTree(tGroup);
        entry.treeGroup = tGroup;
        entry.treeCount = count;
        totalTreesRendered += count;
        updateTileDistanceLod(entry, orbitalHideLowrise);
        updateStatsUI();
      })
      .catch(() => {});
  }

  const _cutBox = new THREE.Box3();

  function buildActiveCutouts() {
    readyLandmarkCutouts = [];
    readyMicroblockCutouts = [];
    if (!worldData) return;
    (worldData.landmarks || []).forEach(lm => {
      if (lm.status === 'ready' || lm.glb_ready) {
        const s0 = (lm.span_m && lm.span_m[0]) || 80;
        const s1 = (lm.span_m && lm.span_m[1]) || 80;
        const r = Math.max(28, lm.cutout_radius_m || (Math.max(s0, s1) * 0.52));
        readyLandmarkCutouts.push({ x: lm.x, z: lm.z, r });
      }
    });
    (worldData.microblocks || []).forEach(mb => {
      if (mb.status === 'ready' || mb.glb_ready) {
        const b = mb.bounds || {
          x_min: mb.center_x - 500,
          x_max: mb.center_x + 500,
          z_min: mb.center_z - 500,
          z_max: mb.center_z + 500,
        };
        readyMicroblockCutouts.push({
          xMin: b.x_min,
          xMax: b.x_max,
          zMin: b.z_min,
          zMax: b.z_max,
        });
      }
    });
  }

  function pointInBoxes(x, z, boxes) {
    if (!boxes || !boxes.length) return false;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (x >= b.xMin && x <= b.xMax && z >= b.zMin && z <= b.zMax) return true;
    }
    return false;
  }

  function pointInCircles(x, z, circles, scale) {
    if (!circles || !circles.length) return false;
    const sc = scale || 1.0;
    for (let i = 0; i < circles.length; i++) {
      const c = circles[i];
      const dx = x - c.x;
      const dz = z - c.z;
      const rr = c.r * sc;
      if (dx * dx + dz * dz <= rr * rr) return true;
    }
    return false;
  }

  function cutoutMeshTriangles(mesh, boxes, circles, requireAllVertsInBox) {
    const hasBoxes = boxes && boxes.length > 0;
    const hasCircles = circles && circles.length > 0;
    if (!hasBoxes && !hasCircles) return;
    const geo = mesh && mesh.geometry;
    const pos = geo && geo.attributes && geo.attributes.position;
    if (!pos || pos.count < 3) return;

    if (!geo.boundingBox) geo.computeBoundingBox();
    _cutBox.copy(geo.boundingBox).applyMatrix4(mesh.matrixWorld);

    const localBoxes = [];
    if (hasBoxes) {
      for (let i = 0; i < boxes.length; i++) {
        const b = boxes[i];
        if (_cutBox.max.x >= b.xMin && _cutBox.min.x <= b.xMax && _cutBox.max.z >= b.zMin && _cutBox.min.z <= b.zMax) {
          localBoxes.push(b);
        }
      }
    }
    const localCircles = [];
    if (hasCircles) {
      for (let i = 0; i < circles.length; i++) {
        const c = circles[i];
        if (_cutBox.max.x >= c.x - c.r && _cutBox.min.x <= c.x + c.r && _cutBox.max.z >= c.z - c.r && _cutBox.min.z <= c.z + c.r) {
          localCircles.push(c);
        }
      }
    }
    const nBoxes = localBoxes.length;
    const nCircles = localCircles.length;
    if (nBoxes === 0 && nCircles === 0) return;

    const idxAttr = geo.index;
    const triCount = idxAttr ? Math.floor(idxAttr.count / 3) : Math.floor(pos.count / 3);
    if (triCount <= 0) return;

    const kept = pos.count > 65535 ? new Uint32Array(triCount * 3) : new Uint16Array(triCount * 3);
    let keptLen = 0;
    let dropped = 0;

    const isDirectF32 = !pos.isInterleavedBufferAttribute && pos.itemSize === 3 && pos.array instanceof Float32Array;
    const pa = isDirectF32 ? pos.array : null;
    const idxArr = idxAttr && !idxAttr.isInterleavedBufferAttribute ? idxAttr.array : null;

    const me = mesh.matrixWorld.elements;
    const m0 = me[0], m4 = me[4], m8 = me[8], m12 = me[12];
    const m2 = me[2], m6 = me[6], m10 = me[10], m14 = me[14];
    const isIdentity = m0 === 1 && m4 === 0 && m8 === 0 && m12 === 0 && m2 === 0 && m6 === 0 && m10 === 1 && m14 === 0;

    for (let t = 0; t < triCount; t++) {
      const b3 = t * 3;
      const i0 = idxArr ? idxArr[b3] : (idxAttr ? idxAttr.getX(b3) : b3);
      const i1 = idxArr ? idxArr[b3 + 1] : (idxAttr ? idxAttr.getX(b3 + 1) : b3 + 1);
      const i2 = idxArr ? idxArr[b3 + 2] : (idxAttr ? idxAttr.getX(b3 + 2) : b3 + 2);

      let x0, z0, x1, z1, x2, z2;
      if (isDirectF32) {
        const p0 = i0 * 3, p1 = i1 * 3, p2 = i2 * 3;
        if (isIdentity) {
          x0 = pa[p0]; z0 = pa[p0 + 2];
          x1 = pa[p1]; z1 = pa[p1 + 2];
          x2 = pa[p2]; z2 = pa[p2 + 2];
        } else {
          x0 = m0 * pa[p0] + m4 * pa[p0 + 1] + m8 * pa[p0 + 2] + m12;
          z0 = m2 * pa[p0] + m6 * pa[p0 + 1] + m10 * pa[p0 + 2] + m14;
          x1 = m0 * pa[p1] + m4 * pa[p1 + 1] + m8 * pa[p1 + 2] + m12;
          z1 = m2 * pa[p1] + m6 * pa[p1 + 1] + m10 * pa[p1 + 2] + m14;
          x2 = m0 * pa[p2] + m4 * pa[p2 + 1] + m8 * pa[p2 + 2] + m12;
          z2 = m2 * pa[p2] + m6 * pa[p2 + 1] + m10 * pa[p2 + 2] + m14;
        }
      } else {
        const ax0 = pos.getX(i0), ay0 = pos.getY(i0), az0 = pos.getZ(i0);
        const ax1 = pos.getX(i1), ay1 = pos.getY(i1), az1 = pos.getZ(i1);
        const ax2 = pos.getX(i2), ay2 = pos.getY(i2), az2 = pos.getZ(i2);
        x0 = m0 * ax0 + m4 * ay0 + m8 * az0 + m12;
        z0 = m2 * ax0 + m6 * ay0 + m10 * az0 + m14;
        x1 = m0 * ax1 + m4 * ay1 + m8 * az1 + m12;
        z1 = m2 * ax1 + m6 * ay1 + m10 * az1 + m14;
        x2 = m0 * ax2 + m4 * ay2 + m8 * az2 + m12;
        z2 = m2 * ax2 + m6 * ay2 + m10 * az2 + m14;
      }

      let skip = false;
      if (requireAllVertsInBox && nBoxes > 0) {
        for (let k = 0; k < nBoxes; k++) {
          const b = localBoxes[k];
          if (
            x0 >= b.xMin && x0 <= b.xMax && z0 >= b.zMin && z0 <= b.zMax &&
            x1 >= b.xMin && x1 <= b.xMax && z1 >= b.zMin && z1 <= b.zMax &&
            x2 >= b.xMin && x2 <= b.xMax && z2 >= b.zMin && z2 <= b.zMax
          ) {
            skip = true;
            break;
          }
        }
      } else {
        const cx = (x0 + x1 + x2) / 3;
        const cz = (z0 + z1 + z2) / 3;
        for (let k = 0; k < nBoxes; k++) {
          const b = localBoxes[k];
          if (cx >= b.xMin && cx <= b.xMax && cz >= b.zMin && cz <= b.zMax) {
            skip = true;
            break;
          }
        }
        if (!skip) {
          for (let k = 0; k < nCircles; k++) {
            const c = localCircles[k];
            const dx = cx - c.x;
            const dz = cz - c.z;
            if (dx * dx + dz * dz <= c.r * c.r) {
              skip = true;
              break;
            }
          }
        }
      }

      if (skip) {
        dropped++;
      } else {
        kept[keptLen++] = i0;
        kept[keptLen++] = i1;
        kept[keptLen++] = i2;
      }
    }

    if (dropped > 0) {
      const sliced = kept.slice(0, keptLen);
      geo.setIndex(new THREE.BufferAttribute(sliced, 1));
      geo.computeBoundingBox();
      geo.computeBoundingSphere();
    }
  }

  function depressSeaFloorVertices(mesh) {
    const pos = mesh && mesh.geometry && mesh.geometry.attributes && mesh.geometry.attributes.position;
    if (!pos) return;
    let changed = false;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getY(i) <= -0.25) {
        pos.setY(i, -6.50);
        changed = true;
      }
    }
    if (changed) {
      pos.needsUpdate = true;
      mesh.geometry.computeBoundingBox();
      mesh.geometry.computeBoundingSphere();
    }
  }

  function splitLowriseMeshToSpatialChunks(obj, matNameUpper) {
    const geo = obj && obj.geometry;
    const pos = geo && geo.attributes && geo.attributes.position;
    const idxAttr = geo && geo.index;
    if (!geo || !pos || !idxAttr || pos.itemSize !== 3 || !(pos.array instanceof Float32Array)) return null;
    const triCount = Math.floor(idxAttr.count / 3);
    if (triCount <= 80000) return null;

    if (!geo.boundingBox) geo.computeBoundingBox();
    const bb = geo.boundingBox;
    if (!bb) return null;
    const bMinX = bb.min.x, bMaxX = bb.max.x;
    const bMinZ = bb.min.z, bMaxZ = bb.max.z;
    const spanX = bMaxX - bMinX;
    const spanZ = bMaxZ - bMinZ;
    if (spanX < 500 || spanZ < 500) return null;

    const GRID = 4;
    const NCELLS = GRID * GRID;
    const pa = pos.array;
    const idxArr = !idxAttr.isInterleavedBufferAttribute ? idxAttr.array : null;
    const counts = new Int32Array(NCELLS);
    const triCells = new Uint8Array(triCount);

    for (let t = 0; t < triCount; t++) {
      const b3 = t * 3;
      const i0 = idxArr ? idxArr[b3] : idxAttr.getX(b3);
      const i1 = idxArr ? idxArr[b3 + 1] : idxAttr.getX(b3 + 1);
      const i2 = idxArr ? idxArr[b3 + 2] : idxAttr.getX(b3 + 2);
      const cx = (pa[i0 * 3] + pa[i1 * 3] + pa[i2 * 3]) / 3;
      const cz = (pa[i0 * 3 + 2] + pa[i1 * 3 + 2] + pa[i2 * 3 + 2]) / 3;
      const gx = Math.max(0, Math.min(GRID - 1, Math.floor(((cx - bMinX) / spanX) * GRID)));
      const gz = Math.max(0, Math.min(GRID - 1, Math.floor(((cz - bMinZ) / spanZ) * GRID)));
      const c = gz * GRID + gx;
      triCells[t] = c;
      counts[c]++;
    }

    const useU32 = pos.count > 65535;
    const cellIdx = new Array(NCELLS);
    const cellCursor = new Int32Array(NCELLS);
    const cMinX = new Float32Array(NCELLS).fill(Infinity);
    const cMinY = new Float32Array(NCELLS).fill(Infinity);
    const cMinZ = new Float32Array(NCELLS).fill(Infinity);
    const cMaxX = new Float32Array(NCELLS).fill(-Infinity);
    const cMaxY = new Float32Array(NCELLS).fill(-Infinity);
    const cMaxZ = new Float32Array(NCELLS).fill(-Infinity);

    for (let c = 0; c < NCELLS; c++) {
      if (counts[c] > 0) {
        cellIdx[c] = useU32 ? new Uint32Array(counts[c] * 3) : new Uint16Array(counts[c] * 3);
      }
    }

    for (let t = 0; t < triCount; t++) {
      const c = triCells[t];
      const out = cellIdx[c];
      const w = cellCursor[c];
      const b3 = t * 3;
      const i0 = idxArr ? idxArr[b3] : idxAttr.getX(b3);
      const i1 = idxArr ? idxArr[b3 + 1] : idxAttr.getX(b3 + 1);
      const i2 = idxArr ? idxArr[b3 + 2] : idxAttr.getX(b3 + 2);
      out[w] = i0; out[w + 1] = i1; out[w + 2] = i2;
      cellCursor[c] = w + 3;

      const p0 = i0 * 3, p1 = i1 * 3, p2 = i2 * 3;
      const x0 = pa[p0], y0 = pa[p0 + 1], z0 = pa[p0 + 2];
      const x1 = pa[p1], y1 = pa[p1 + 1], z1 = pa[p1 + 2];
      const x2 = pa[p2], y2 = pa[p2 + 1], z2 = pa[p2 + 2];
      if (x0 < cMinX[c]) cMinX[c] = x0; if (x0 > cMaxX[c]) cMaxX[c] = x0;
      if (y0 < cMinY[c]) cMinY[c] = y0; if (y0 > cMaxY[c]) cMaxY[c] = y0;
      if (z0 < cMinZ[c]) cMinZ[c] = z0; if (z0 > cMaxZ[c]) cMaxZ[c] = z0;
      if (x1 < cMinX[c]) cMinX[c] = x1; if (x1 > cMaxX[c]) cMaxX[c] = x1;
      if (y1 < cMinY[c]) cMinY[c] = y1; if (y1 > cMaxY[c]) cMaxY[c] = y1;
      if (z1 < cMinZ[c]) cMinZ[c] = z1; if (z1 > cMaxZ[c]) cMaxZ[c] = z1;
      if (x2 < cMinX[c]) cMinX[c] = x2; if (x2 > cMaxX[c]) cMaxX[c] = x2;
      if (y2 < cMinY[c]) cMinY[c] = y2; if (y2 > cMaxY[c]) cMaxY[c] = y2;
      if (z2 < cMinZ[c]) cMinZ[c] = z2; if (z2 > cMaxZ[c]) cMaxZ[c] = z2;
    }

    const wPos = new THREE.Vector3();
    const wQuat = new THREE.Quaternion();
    const wScale = new THREE.Vector3();
    obj.matrixWorld.decompose(wPos, wQuat, wScale);
    const isParapet = (matNameUpper || '').includes('PARAPET');
    const chunks = [];

    for (let c = 0; c < NCELLS; c++) {
      if (!cellIdx[c]) continue;
      const cGeo = new THREE.BufferGeometry();
      for (const k of Object.keys(geo.attributes)) {
        cGeo.setAttribute(k, geo.attributes[k]);
      }
      cGeo.setIndex(new THREE.BufferAttribute(cellIdx[c], 1));
      cGeo.boundingBox = new THREE.Box3(
        new THREE.Vector3(cMinX[c], cMinY[c], cMinZ[c]),
        new THREE.Vector3(cMaxX[c], cMaxY[c], cMaxZ[c])
      );
      cGeo.boundingSphere = new THREE.Sphere();
      cGeo.boundingBox.getBoundingSphere(cGeo.boundingSphere);

      const chunk = new THREE.Mesh(cGeo, obj.material);
      chunk.name = `${obj.name || 'LOWRISE'}_C${c}`;
      chunk.position.copy(wPos);
      chunk.quaternion.copy(wQuat);
      chunk.scale.copy(wScale);
      chunk.castShadow = false;
      chunk.receiveShadow = true;

      const wCenter = cGeo.boundingSphere.center.clone().applyMatrix4(obj.matrixWorld);
      chunks.push({ mesh: chunk, cx: wCenter.x, cz: wCenter.z, isParapet });
    }
    return chunks;
  }

  function ingestGltfMeshes(gltfScene, entry, kind, assetId) {
    const maxAniso = renderer.capabilities.getMaxAnisotropy
      ? Math.min(deviceProfile.isMobile ? 2 : 4, renderer.capabilities.getMaxAnisotropy())
      : 2;
    const mode = kind === true ? 'landmark' : (kind === false ? 'tile' : (kind || 'tile'));
    const isLandmark = mode === 'landmark';
    const isMicroblock = mode === 'microblock';
    gltfScene.updateMatrixWorld(true);
    const collected = [];
    gltfScene.traverse(o => {
      if (o.isMesh) collected.push(o);
    });
    for (const obj of collected) {
      const objName = obj.name || (obj.parent && obj.parent.name) || '';
      const nm = objName.toUpperCase();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      let targetGroup = groups.buildings;

      if (isLandmark) {
        targetGroup = groups.landmarks;
        const isLmFlat = /TERRAIN|WATER|SEA|RIVER|ROAD|ASPHALT|PLAZA|PROMENADE|GROUND|GRASS|SAND|LAWN|SIDEWALK|MARKING/.test(nm);
        obj.castShadow = !isLmFlat;
        obj.receiveShadow = true;
        mats.forEach(m => {
          if (!m) return;
          if (m.map) m.map.anisotropy = maxAniso;
          registerMaterialFeatures(m, true, assetId, objName, false);
        });
      } else if (isMicroblock) {
        targetGroup = groups.microblocks;
        const isMbTerrain = nm.includes('TERRAIN');
        const isMbWater = nm.includes('WATER') || nm.includes('SEA');
        if (isMbTerrain) {
          depressSeaFloorVertices(obj);
        } else if (!isMbWater) {
          cutoutMeshTriangles(obj, [], readyLandmarkCutouts, false);
        }
        obj.castShadow = !isMbTerrain && !isMbWater && /BLDG|TOWER|HIGHRISE|DOME|BRIDGE|ROOF|SHOPHOUSE|HOTEL|VILLA/.test(nm);
        obj.receiveShadow = true;
        mats.forEach(m => {
          if (!m) return;
          if (m.map) m.map.anisotropy = maxAniso;
          if (isMbTerrain) {
            m.polygonOffset = true;
            m.polygonOffsetFactor = -1;
            m.polygonOffsetUnits = -1;
          } else if (isMbWater) {
            m.roughness = 0.14;
            m.metalness = 0.18;
            m.polygonOffset = true;
            m.polygonOffsetFactor = -3;
            m.polygonOffsetUnits = -3;
            if (nm.includes('SEA')) {
              m.transparent = false;
              m.opacity = 1.0;
              m.depthWrite = true;
            }
          }
          registerMaterialFeatures(m, false, assetId, objName, true);
        });
      } else {
        const layer = classifyMeshLayer(objName);
        targetGroup = groups[layer];
        const isHighrise = nm.includes('HIGHRISE');
        const isLowrise = layer === 'buildings' && nm.includes('LOWRISE');
        if (layer === 'terrain') {
          depressSeaFloorVertices(obj);
        } else if (layer === 'buildings') {
          cutoutMeshTriangles(obj, readyMicroblockCutouts, readyLandmarkCutouts, false);
        } else if (layer === 'roads') {
          cutoutMeshTriangles(obj, readyMicroblockCutouts, [], false);
          if (entry && entry.roadMeshes) entry.roadMeshes.push(obj);
        }
        obj.castShadow = isHighrise;
        obj.receiveShadow = true;
        mats.forEach(m => {
          if (!m) return;
          if (m.map) m.map.anisotropy = maxAniso;
          if (layer === 'terrain') {
            m.polygonOffset = true;
            m.polygonOffsetFactor = 2;
            m.polygonOffsetUnits = 2;
          } else if (layer === 'roads') {
            m.polygonOffset = true;
            m.polygonOffsetFactor = -1;
            m.polygonOffsetUnits = -1;
          } else if (layer === 'water') {
            m.roughness = 0.14;
            m.metalness = 0.18;
            m.polygonOffset = true;
            m.polygonOffsetFactor = -2;
            m.polygonOffsetUnits = -2;
            if (nm.includes('SEA')) {
              m.transparent = false;
              m.opacity = 1.0;
              m.depthWrite = true;
            }
          }
          registerMaterialFeatures(m, false, assetId, objName, false);
        });
        if (isLowrise) {
          const matNameUpper = mats.map(m => (m && m.name) ? m.name.toUpperCase() : '').join(' ');
          const chunks = splitLowriseMeshToSpatialChunks(obj, matNameUpper);
          if (chunks && chunks.length) {
            for (let ci = 0; ci < chunks.length; ci++) {
              const ch = chunks[ci];
              targetGroup.add(ch.mesh);
              freezeStaticObject(ch.mesh);
              entry.meshes.push(ch.mesh);
              if (entry.lowriseChunks) entry.lowriseChunks.push(ch);
            }
            continue;
          }
          if (entry && entry.lowriseChunks) {
            entry.lowriseChunks.push({
              mesh: obj,
              cx: entry.tile ? entry.tile.center_x : 0,
              cz: entry.tile ? entry.tile.center_z : 0,
              isParapet: matNameUpper.includes('PARAPET'),
            });
          } else if (entry && entry.lowriseMeshes) {
            entry.lowriseMeshes.push(obj);
          }
        }
      }

      targetGroup.attach(obj);
      freezeStaticObject(obj);
      entry.meshes.push(obj);
    }
  }

  function enqueueCommit(job) {
    pendingCommitQueue.push(job);
    pendingCommitQueue.sort((a, b) => (a.priority - b.priority));
  }

  function drainCommitQueue(interactingNow) {
    if (interactingNow || pendingCommitQueue.length === 0) return;
    const maxCommits = 2;
    const maxBudgetMs = 24.0;
    const tStart = performance.now();
    let committed = 0;

    while (committed < maxCommits && pendingCommitQueue.length > 0) {
      const job = pendingCommitQueue.shift();
      if (!job) break;
      if (job.kind === 'tile') {
        const tile = job.tile;
        if (!loadedTiles.has(tile.tile_id)) {
          const entry = { tile, meshes: [], lowriseMeshes: [], lowriseChunks: [], roadMeshes: [], treeGroup: null, treeCount: 0 };
          ingestGltfMeshes(job.gltf.scene, entry, 'tile', tile.tile_id);
          loadedTiles.set(tile.tile_id, entry);
          const extraUrls = Array.isArray(tile.extra_glb_urls)
            ? tile.extra_glb_urls
            : (tile.extra_glb_url ? [tile.extra_glb_url] : []);
          loadExtraGlbs(extraUrls, entry);
          loadTreesForTile(tile, entry);
          updateTileDistanceLod(entry, orbitalHideLowrise);
          updateMinimapHighlight();
          updateStatsUI();
          shadowDirty = true;
        }
      } else if (job.kind === 'extra') {
        const entry = loadedTiles.get(job.tileId);
        if (entry) {
          ingestGltfMeshes(job.gltf.scene, entry, 'tile', job.tileId);
          updateTileDistanceLod(entry, orbitalHideLowrise);
          shadowDirty = true;
        }
      } else if (job.kind === 'landmark') {
        const lm = job.item;
        if (!loadedLandmarks.has(lm.id)) {
          job.gltf.scene.position.set(lm.x, lm.ground_y || 0, lm.z);
          const entry = { x: lm.x, z: lm.z, meshes: [] };
          ingestGltfMeshes(job.gltf.scene, entry, 'landmark', lm.id);
          if (lm.foundation_skirt_m > 0) {
            attachFoundationSkirt(entry.meshes, lm.foundation_skirt_m, lm.id);
          }
          const maxLmDist = Math.max(1800, Math.min(34000, camState.dist * 1.45 * getLodBias()));
          updateHeroVisibilityLod(entry, maxLmDist);
          loadedLandmarks.set(lm.id, entry);
          updateStatsUI();
          shadowDirty = true;
        }
      } else if (job.kind === 'microblock') {
        const mb = job.item;
        if (!loadedMicroblocks.has(mb.block_id)) {
          const entry = { x: mb.center_x, z: mb.center_z, meshes: [] };
          ingestGltfMeshes(job.gltf.scene, entry, 'microblock', mb.block_id);
          const maxMbDist = Math.max(1150, Math.min(14000, camState.dist * 0.90 * getLodBias()));
          updateHeroVisibilityLod(entry, maxMbDist);
          loadedMicroblocks.set(mb.block_id, entry);
          updateStatsUI();
          shadowDirty = true;
        }
      }
      committed++;
      if (performance.now() - tStart >= maxBudgetMs) break;
    }

    pumpTileQueue();
    pumpHeroAssetQueue();
  }

  function loadExtraGlbs(urls, entry) {
    if (!urls || !urls.length) return;
    urls.forEach(url => {
      gltfLoader.load(url, gltf => {
        if (!loadedTiles.has(entry.tile.tile_id)) return;
        enqueueCommit({ kind: 'extra', priority: 3, tileId: entry.tile.tile_id, gltf });
      });
    });
  }

  function countPendingByKinds(kindsSet) {
    let c = 0;
    for (let i = 0; i < pendingCommitQueue.length; i++) {
      if (kindsSet.has(pendingCommitQueue[i].kind)) c++;
    }
    return c;
  }

  function pumpTileQueue() {
    const maxConc = deviceProfile.isMobile ? 2 : 3;
    const tileKinds = new Set(['tile']);
    while (activeLoads < maxConc && tileQueue.length > 0 && countPendingByKinds(tileKinds) < 4) {
      const tile = tileQueue.shift();
      if (!tile || loadedTiles.has(tile.tile_id)) continue;
      activeLoads++;
      gltfLoader.load(
        tile.glb_url,
        gltf => {
          activeLoads = Math.max(0, activeLoads - 1);
          queuedIds.delete(tile.tile_id);
          if (!loadedTiles.has(tile.tile_id)) {
            enqueueCommit({ kind: 'tile', priority: 0, tile, gltf });
          }
          pumpTileQueue();
        },
        undefined,
        () => {
          activeLoads = Math.max(0, activeLoads - 1);
          queuedIds.delete(tile.tile_id);
          pumpTileQueue();
        }
      );
    }
  }

  function scheduleTileStreaming() {
    if (!worldData) return;
    const loadR = deviceProfile.isMobile ? 34000 : 56000;
    const candidates = [];
    for (const tile of worldData.tiles) {
      if (loadedTiles.has(tile.tile_id) || queuedIds.has(tile.tile_id)) continue;
      const d = Math.hypot(tile.center_x - camState.goalTarget.x, tile.center_z - camState.goalTarget.z);
      if (d <= loadR) candidates.push({ tile, d });
    }
    candidates.sort((a, b) => a.d - b.d);
    for (const c of candidates) {
      queuedIds.add(c.tile.tile_id);
      tileQueue.push(c.tile);
    }
    pumpTileQueue();
  }

  function loadSeaSurface() {
    if (seaLoaded || !worldData) return;
    seaLoaded = true;
    const isNight = currentMinutes < 330 || currentMinutes > 1110;
    const isGolden = (currentMinutes >= 330 && currentMinutes <= 430) || (currentMinutes >= 1000 && currentMinutes <= 1110);
    const seaGeo = new THREE.PlaneGeometry(60000, 40000, 60, 40);
    seaGeo.rotateX(-Math.PI / 2);
    seaMaterial = new THREE.MeshStandardMaterial({
      color: isNight ? 0x071a2e : isGolden ? 0x1d506b : 0x0f6385,
      roughness: 0.14,
      metalness: 0.22,
      transparent: false,
      depthWrite: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    if (pbrStudio) {
      pbrStudio.enhanceWaterMaterial(seaMaterial, true);
    }
    const seaMesh = new THREE.Mesh(seaGeo, seaMaterial);
    seaMesh.name = '04_Water_Sea_DaNang';
    seaMesh.position.set(-5000, 0.08, 5000);
    seaMesh.receiveShadow = false;
    seaMesh.castShadow = false;
    groups.water.add(seaMesh);
    freezeStaticObject(seaMesh);
  }

  const landmarkSkirtMat = new THREE.MeshStandardMaterial({
    color: 0x4f594d,
    roughness: 0.94,
    metalness: 0.0,
  });

  function attachFoundationSkirt(meshes, skirtH, lmId) {
    if (!meshes || !meshes.length || !(skirtH > 0)) return;
    const bb = new THREE.Box3();
    for (let i = 0; i < meshes.length; i++) {
      meshes[i].updateMatrixWorld(true);
      bb.expandByObject(meshes[i]);
    }
    if (bb.isEmpty()) return;
    const dx = Math.max(12, bb.max.x - bb.min.x);
    const dz = Math.max(12, bb.max.z - bb.min.z);
    const cx = (bb.min.x + bb.max.x) * 0.5;
    const cz = (bb.min.z + bb.max.z) * 0.5;
    const geo = new THREE.BoxGeometry(dx * 0.92, skirtH, dz * 0.92);
    const skirt = new THREE.Mesh(geo, landmarkSkirtMat);
    skirt.name = `LM_SKIRT_${lmId}`;
    skirt.position.set(cx, bb.min.y + 0.8 - skirtH * 0.5, cz);
    skirt.castShadow = true;
    skirt.receiveShadow = true;
    groups.landmarks.add(skirt);
    freezeStaticObject(skirt);
    meshes.push(skirt);
  }

  function pumpHeroAssetQueue() {
    const maxConc = deviceProfile.isMobile ? 2 : 3;
    const heroKinds = new Set(['landmark', 'microblock']);
    while (activeHeroLoads < maxConc && heroAssetQueue.length > 0 && countPendingByKinds(heroKinds) < 4) {
      const job = heroAssetQueue.shift();
      if (!job) continue;
      if (job.kind === 'landmark' && loadedLandmarks.has(job.item.id)) continue;
      if (job.kind === 'microblock' && loadedMicroblocks.has(job.item.block_id)) continue;
      activeHeroLoads++;
      gltfLoader.load(
        job.url,
        gltf => {
          activeHeroLoads = Math.max(0, activeHeroLoads - 1);
          enqueueCommit({
            kind: job.kind,
            priority: job.kind === 'landmark' ? 1 : 2,
            item: job.item,
            gltf,
          });
          pumpHeroAssetQueue();
        },
        undefined,
        () => {
          activeHeroLoads = Math.max(0, activeHeroLoads - 1);
          pumpHeroAssetQueue();
        }
      );
    }
  }

  function loadAvailableHeroAssets() {
    if (!worldData) return;
    heroAssetQueue.length = 0;
    const jobs = [];
    (worldData.landmarks || []).forEach(lm => {
      if ((lm.status === 'ready' || lm.glb_ready) && !loadedLandmarks.has(lm.id)) {
        const url = lm.glb_url || `./assets/${lm.glb_rel}`;
        const d = Math.hypot(lm.x - camState.target.x, lm.z - camState.target.z);
        jobs.push({ kind: 'landmark', item: lm, url, score: d - 1500, dist: d });
      }
    });
    (worldData.microblocks || []).forEach(mb => {
      if ((mb.status === 'ready' || mb.glb_ready) && !loadedMicroblocks.has(mb.block_id)) {
        const url = mb.glb_url || `./assets/microblocks/${mb.block_id}.glb`;
        const d = Math.hypot(mb.center_x - camState.target.x, mb.center_z - camState.target.z);
        jobs.push({ kind: 'microblock', item: mb, url, score: d, dist: d });
      }
    });
    jobs.sort((a, b) => (a.score - b.score) || (a.dist - b.dist));
    jobs.forEach(j => heroAssetQueue.push(j));
    pumpHeroAssetQueue();
  }

  // ==================== 7. UI BUILDERS (MINIMAP, LABELS, SEARCH, STUDIO) ====================
  const minimapCells = new Map();
  function buildMinimap() {
    const gridEl = document.getElementById('minimap-grid');
    if (!gridEl || !worldData) return;
    gridEl.innerHTML = '';
    minimapCells.clear();
    // Thứ tự hiển thị: gy từ Bắc (+1) xuống Nam (-2), gx từ Tây (-3) sang Đông (+2)
    const byGxy = new Map();
    worldData.tiles.forEach(t => byGxy.set(`${t.gx},${t.gy}`, t));
    for (let gy = 1; gy >= -2; gy--) {
      for (let gx = -3; gx <= 2; gx++) {
        const tile = byGxy.get(`${gx},${gy}`);
        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'mini-cell ready';
        if (!tile) {
          cell.classList.add('empty');
        } else {
          cell.textContent = tile.tile_id.replace('T_', '').replace('_', '');
          cell.style.fontSize = '6.5px';
          cell.title = `${tile.tile_id} (${tile.elevation_m.min_y_m}..${tile.elevation_m.max_y_m} m)`;
          cell.addEventListener('click', () => {
            flyTo(tile.center_x, tile.center_z, 8500, Math.max(20, tile.elevation_m.median_y_m));
          });
          minimapCells.set(tile.tile_id, cell);
        }
        gridEl.appendChild(cell);
      }
    }
    updateMinimapHighlight();
  }

  function updateMinimapHighlight() {
    minimapCells.forEach((cell, tid) => {
      cell.classList.toggle('streamed', loadedTiles.has(tid));
    });
  }

  function buildGridWireframes() {
    if (!worldData) return;
    worldData.tiles.forEach(t => {
      const b = t.bounds_gltf;
      const pts = [
        new THREE.Vector3(b.x_min, 5, b.z_min),
        new THREE.Vector3(b.x_max, 5, b.z_min),
        new THREE.Vector3(b.x_max, 5, b.z_max),
        new THREE.Vector3(b.x_min, 5, b.z_max),
        new THREE.Vector3(b.x_min, 5, b.z_min),
      ];
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.45 }));
      groups.grid.add(line);
      freezeStaticObject(line);
    });
  }

  function buildLandmarkLabels() {
    if (!labelsOverlay || !worldData) return;
    labelsOverlay.innerHTML = '';
    labelEntries.length = 0;
    (worldData.landmarks || []).forEach(lm => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'landmark-tag hero';
      el.textContent = lm.name;
      el.style.pointerEvents = 'auto';
      el.addEventListener('click', () => {
        flyTo(lm.x, lm.z, Math.max(650, Math.min(2600, (lm.span_m?.[0] || 200) * 3.5)), lm.ground_y + (lm.height_m || 20) * 0.3);
      });
      labelsOverlay.appendChild(el);
      labelEntries.push({
        el,
        pos: new THREE.Vector3(lm.x, (lm.ground_y || 0) + (lm.height_m || 25) + 18, lm.z),
        priority: lm.priority || 2,
        _vis: null,
        _sx: -9999,
        _sy: -9999,
      });
    });
  }

  const _projV = new THREE.Vector3();
  let lastOverlayVisible = null;
  function updateLandmarkLabels() {
    if (!layerVisible.labels || !labelEntries.length) {
      if (labelsOverlay && lastOverlayVisible !== false) {
        labelsOverlay.style.display = 'none';
        lastOverlayVisible = false;
      }
      return;
    }
    if (labelsOverlay && lastOverlayVisible !== true) {
      labelsOverlay.style.display = 'block';
      lastOverlayVisible = true;
    }
    const w = window.innerWidth;
    const h = window.innerHeight;
    const placed = [];
    const items = labelEntries.map(it => {
      _projV.copy(it.pos).project(camera);
      const d = camera.position.distanceTo(it.pos);
      return { it, ndcX: _projV.x, ndcY: _projV.y, ndcZ: _projV.z, d };
    });
    items.sort((a, b) => (a.it.priority - b.it.priority) || (a.d - b.d));
    for (const row of items) {
      const { it, ndcX, ndcY, ndcZ } = row;
      if (ndcZ < -1 || ndcZ > 1 || Math.abs(ndcX) > 0.92 || ndcY < -0.82 || ndcY > 0.78) {
        if (it._vis !== false) {
          it.el.style.opacity = '0';
          it.el.style.visibility = 'hidden';
          it._vis = false;
        }
        continue;
      }
      const sx = Math.round((ndcX * 0.5 + 0.5) * w);
      const sy = Math.round((-ndcY * 0.5 + 0.5) * h);
      let overlap = false;
      for (const p of placed) {
        if (Math.abs(sx - p.x) < 135 && Math.abs(sy - p.y) < 28) { overlap = true; break; }
      }
      if (overlap) {
        if (it._vis !== false) {
          it.el.style.opacity = '0';
          it.el.style.visibility = 'hidden';
          it._vis = false;
        }
      } else {
        placed.push({ x: sx, y: sy });
        if (it._vis !== true) {
          it.el.style.visibility = 'visible';
          it.el.style.opacity = '1';
          it._vis = true;
        }
        if (Math.abs(sx - it._sx) >= 1 || Math.abs(sy - it._sy) >= 1) {
          it._sx = sx;
          it._sy = sy;
          it.el.style.transform = `translate3d(${sx}px, ${sy}px, 0) translate(-50%, -100%)`;
        }
      }
    }
  }

  function flyToPreset(presetId) {
    if (!worldData || !worldData.camera_presets) return;
    const p = worldData.camera_presets.find(x => x.id === presetId) || worldData.camera_presets[0];
    if (p) flyTo(p.x, p.z, p.dist, p.y, p.pitch, p.yaw);
  }

  function buildPlacesLists(filterText = '') {
    if (!worldData) return;
    const q = filterText.trim().toLowerCase();

    const pList = document.getElementById('presets-list');
    if (pList) {
      pList.innerHTML = '';
      (worldData.camera_presets || []).filter(p => !q || p.label.toLowerCase().includes(q)).forEach(p => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'item-btn';
        btn.innerHTML = `<span>${p.label}</span><span class="badge lod3">Góc nhìn</span>`;
        btn.addEventListener('click', () => flyTo(p.x, p.z, p.dist, p.y, p.pitch, p.yaw));
        pList.appendChild(btn);
      });
    }

    const lmList = document.getElementById('landmarks-list');
    if (lmList) {
      lmList.innerHTML = '';
      (worldData.landmarks || []).filter(l => !q || l.name.toLowerCase().includes(q) || l.tile_id.toLowerCase().includes(q)).forEach(l => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'item-btn';
        const st = (l.status === 'ready' || l.glb_ready) ? '<span class="badge ready">1:1 GLB</span>' : `<span class="badge pending">${l.tile_id}</span>`;
        btn.innerHTML = `<span>${l.name}</span>${st}`;
        btn.addEventListener('click', () => flyTo(l.x, l.z, 1400, l.ground_y + 20));
        lmList.appendChild(btn);
      });
    }

    const mbList = document.getElementById('lod3-zones-list');
    if (mbList) {
      mbList.innerHTML = '';
      (worldData.microblocks || []).filter(m => !q || m.title.toLowerCase().includes(q) || m.block_id.toLowerCase().includes(q)).forEach(m => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'item-btn';
        const st = (m.status === 'ready' || m.glb_ready) ? '<span class="badge ready">1:1 GLB</span>' : `<span class="badge pending">${m.parent_tile_id}</span>`;
        btn.innerHTML = `<span>${m.title}</span>${st}`;
        btn.addEventListener('click', () => flyTo(m.center_x, m.center_z, 1800, Math.max(10, m.ground_y)));
        mbList.appendChild(btn);
      });
    }

    const tList = document.getElementById('tiles-list');
    if (tList) {
      tList.innerHTML = '';
      worldData.tiles.filter(t => !q || t.tile_id.toLowerCase().includes(q)).forEach(t => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'item-btn';
        btn.innerHTML = `<span>${t.tile_id} (${t.elevation_m.min_y_m.toFixed(0)}..${t.elevation_m.max_y_m.toFixed(0)} m)</span><span class="badge ready">${t.trees_count} cây</span>`;
        btn.addEventListener('click', () => flyTo(t.center_x, t.center_z, 8500, Math.max(20, t.elevation_m.median_y_m)));
        tList.appendChild(btn);
      });
    }
  }

  function setupSearch() {
    const input = document.getElementById('search-input');
    const results = document.getElementById('search-results');
    if (!input || !results) return;
    input.addEventListener('input', () => {
      const q = input.value.trim().toLowerCase();
      if (!q || !worldData) { results.hidden = true; return; }
      const matches = [];
      (worldData.landmarks || []).forEach(l => {
        if (l.name.toLowerCase().includes(q)) matches.push({ label: l.name, sub: `Địa danh · ${l.tile_id}`, fn: () => flyTo(l.x, l.z, 1400, l.ground_y + 20) });
      });
      (worldData.microblocks || []).forEach(m => {
        if (m.title.toLowerCase().includes(q)) matches.push({ label: m.title, sub: `Tiểu khu · ${m.parent_tile_id}`, fn: () => flyTo(m.center_x, m.center_z, 1800, Math.max(10, m.ground_y)) });
      });
      (worldData.tiles || []).forEach(t => {
        if (t.tile_id.toLowerCase().includes(q)) matches.push({ label: t.tile_id, sub: `Ô 10×10 km (${t.elevation_m.max_y_m.toFixed(0)} m)`, fn: () => flyTo(t.center_x, t.center_z, 8500, Math.max(20, t.elevation_m.median_y_m)) });
      });
      results.innerHTML = '';
      if (!matches.length) { results.hidden = true; return; }
      matches.slice(0, 8).forEach(m => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'search-item';
        b.innerHTML = `<strong>${m.label}</strong><small>${m.sub}</small>`;
        b.addEventListener('click', () => { m.fn(); results.hidden = true; input.blur(); });
        results.appendChild(b);
      });
      results.hidden = false;
    });
    document.addEventListener('click', e => {
      if (!e.target.closest('#search-wrap')) results.hidden = true;
    });
  }

  function alignNorth() {
    cancelFlyAnim();
    noteUserInput();
    camState.goalYaw = Math.round(camState.yaw / (Math.PI * 2)) * (Math.PI * 2);
  }
  function toggleTilt2D3D() {
    cancelFlyAnim();
    noteUserInput();
    if (camState.goalPitch > 1.05) {
      camState.goalPitch = saved3DPitch;
    } else {
      saved3DPitch = Math.max(0.25, Math.min(0.95, camState.pitch));
      camState.goalPitch = 1.44;
    }
  }
  function captureScreenshot() {
    renderer.render(scene, camera);
    const url = renderer.domElement.toDataURL('image/jpeg', 0.94);
    const a = document.createElement('a');
    a.href = url;
    a.download = `DaNang_3D_${Date.now()}.jpg`;
    a.click();
  }

  // ==================== 8. EVENT BINDINGS & ANIMATION LOOP ====================
  function bindUI() {
    togglePanelBtn?.addEventListener('click', () => controlPanel?.classList.toggle('collapsed'));
    document.getElementById('panel-close-mobile')?.addEventListener('click', () => controlPanel?.classList.add('collapsed'));
    document.getElementById('reset-cam-btn')?.addEventListener('click', () => flyToPreset('overview'));
    document.getElementById('compass-btn')?.addEventListener('click', alignNorth);
    document.getElementById('tilt-toggle-btn')?.addEventListener('click', toggleTilt2D3D);
    document.getElementById('photo-btn')?.addEventListener('click', captureScreenshot);
    document.getElementById('refresh-btn')?.addEventListener('click', () => location.reload());
    document.getElementById('cinema-btn')?.addEventListener('click', () => {
      document.body.classList.add('cinema-mode');
      const exitBtn = document.getElementById('exit-cinema-btn');
      if (exitBtn) exitBtn.hidden = false;
    });
    document.getElementById('exit-cinema-btn')?.addEventListener('click', () => {
      document.body.classList.remove('cinema-mode');
      const exitBtn = document.getElementById('exit-cinema-btn');
      if (exitBtn) exitBtn.hidden = true;
    });

    const navModeBtn = document.getElementById('nav-mode-btn');
    navModeBtn?.addEventListener('click', () => {
      leftClickMode = leftClickMode === 'orbit' ? 'pan' : 'orbit';
      navModeBtn.classList.toggle('active', leftClickMode === 'pan');
    });

    document.getElementById('zoom-in-btn')?.addEventListener('click', () => {
      cancelFlyAnim(); noteUserInput();
      camState.goalDist = Math.max(70, camState.goalDist * 0.72);
    });
    document.getElementById('zoom-out-btn')?.addEventListener('click', () => {
      cancelFlyAnim(); noteUserInput();
      camState.goalDist = Math.min(58000, camState.goalDist * 1.38);
    });

    minimapFab?.addEventListener('click', () => {
      minimapCard?.classList.toggle('open');
      minimapFab.classList.toggle('active', minimapCard?.classList.contains('open'));
    });
    document.getElementById('minimap-close-btn')?.addEventListener('click', () => {
      minimapCard?.classList.remove('open');
      minimapFab?.classList.remove('active');
    });

    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
        btn.classList.add('active');
        document.getElementById(`pane-${btn.dataset.tab}`)?.classList.add('active');
      });
    });

    document.querySelectorAll('.dock-jump-btn').forEach(btn => {
      btn.addEventListener('click', () => flyToPreset(btn.dataset.preset));
    });

    const timeSlider = document.getElementById('time-slider');
    const timeValue = document.getElementById('time-value');
    const fogSlider = document.getElementById('fog-slider');
    const fogVal = document.getElementById('fog-val');
    const nightSlider = document.getElementById('night-slider');
    const nightVal = document.getElementById('night-val');

    let applyMoodRef = null;
    function applyMood(mins, fog, night) {
      currentMinutes = mins;
      currentFogPct = fog;
      currentNightFactor = night / 100;
      if (timeSlider) timeSlider.value = mins;
      if (timeValue) timeValue.textContent = `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
      if (fogSlider) fogSlider.value = fog;
      if (fogVal) fogVal.textContent = `${fog}%`;
      if (nightSlider) nightSlider.value = night;
      if (nightVal) nightVal.textContent = `${night}%`;
      updateAtmosphere();
    }
    applyMoodRef = applyMood;
    window.__DANANG_APPLY_MOOD__ = applyMoodRef;

    document.querySelectorAll('.dock-mood-btn, .preset-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.dock-mood-btn, .preset-btn').forEach(x => x.classList.remove('active'));
        btn.classList.add('active');
        applyMood(Number(btn.dataset.minutes), Number(btn.dataset.fog), Number(btn.dataset.night));
      });
    });

    timeSlider?.addEventListener('input', () => applyMood(Number(timeSlider.value), Number(fogSlider?.value || 12), Number(nightSlider?.value || 0)));
    fogSlider?.addEventListener('input', () => applyMood(Number(timeSlider?.value || 600), Number(fogSlider.value), Number(nightSlider?.value || 0)));
    nightSlider?.addEventListener('input', () => applyMood(Number(timeSlider?.value || 600), Number(fogSlider?.value || 12), Number(nightSlider.value)));

    document.querySelectorAll('input[data-layer]').forEach(cb => {
      cb.addEventListener('change', () => {
        const k = cb.dataset.layer;
        layerVisible[k] = cb.checked;
        if (groups[k]) groups[k].visible = cb.checked;
        if (k === 'trees' || k === 'buildings') updateDistanceLods(true);
      });
    });

    const tierSelect = document.getElementById('quality-tier-select');
    tierSelect?.addEventListener('change', () => {
      qualityState.tier = tierSelect.value || 'auto';
      setRendererDprIfNeeded(getTargetBaseDpr(), true);
    });
    const adaptiveToggle = document.getElementById('toggle-adaptive-dpr');
    adaptiveToggle?.addEventListener('change', () => {
      qualityState.adaptiveDpr = Boolean(adaptiveToggle.checked);
      setRendererDprIfNeeded(getTargetBaseDpr(), true);
    });

    const perfBtn = document.getElementById('perf-pill-btn');
    const perfPop = document.getElementById('quality-popover');
    perfBtn?.addEventListener('click', () => { if (perfPop) perfPop.hidden = !perfPop.hidden; });
    document.querySelectorAll('.q-opt').forEach(opt => {
      opt.addEventListener('click', () => {
        document.querySelectorAll('.q-opt').forEach(o => o.classList.remove('active'));
        opt.classList.add('active');
        qualityState.tier = opt.dataset.tier;
        if (tierSelect) tierSelect.value = qualityState.tier;
        if (qualityPillLabel) qualityPillLabel.textContent = opt.querySelector('strong')?.textContent || qualityState.tier;
        setRendererDprIfNeeded(getTargetBaseDpr(), true);
        if (perfPop) perfPop.hidden = true;
      });
    });

    document.getElementById('places-filter-input')?.addEventListener('input', e => buildPlacesLists(e.target.value));
    setupSearch();
  }

  let lastFrameAt = performance.now();
  let fpsCounter = 0;
  let fpsLastCheck = performance.now();
  let lastStreamCheck = 0;
  let lastCoordsText = '';
  let renderPaused = false;

  function animate(now) {
    requestAnimationFrame(animate);
    if (renderPaused) { lastFrameAt = now; return; }
    const dt = Math.min(0.12, (now - lastFrameAt) / 1000);
    lastFrameAt = now;

    // Fly animation
    let isMoving = isPointerDragging;
    if (camState.flyAnim) {
      const a = camState.flyAnim;
      a.elapsed += dt;
      const u = Math.min(1, a.elapsed / a.duration);
      const ease = 1 - Math.pow(1 - u, 3);
      camState.target.lerpVectors(a.startTarget, a.endTarget, ease);
      camState.goalTarget.copy(camState.target);
      camState.dist = a.startDist + (a.endDist - a.startDist) * ease;
      camState.goalDist = camState.dist;
      camState.pitch = a.startPitch + (a.endPitch - a.startPitch) * ease;
      camState.goalPitch = camState.pitch;
      camState.yaw = a.startYaw + (a.endYaw - a.startYaw) * ease;
      camState.goalYaw = camState.yaw;
      isMoving = true;
      if (u >= 1) {
        camState.flyAnim = null;
        shadowDirty = true;
        updateDistanceLods(true);
      }
    } else {
      // WASD movement
      const speed = Math.max(20, camState.dist * 0.65) * dt;
      const fx = -Math.sin(camState.yaw);
      const fz = -Math.cos(camState.yaw);
      const rx = Math.cos(camState.yaw);
      const rz = -Math.sin(camState.yaw);
      if (pressedKeys.has('w') || pressedKeys.has('arrowup')) { camState.goalTarget.x += fx * speed; camState.goalTarget.z += fz * speed; noteUserInput(); }
      if (pressedKeys.has('s') || pressedKeys.has('arrowdown')) { camState.goalTarget.x -= fx * speed; camState.goalTarget.z -= fz * speed; noteUserInput(); }
      if (pressedKeys.has('a') || pressedKeys.has('arrowleft')) { camState.goalTarget.x -= rx * speed; camState.goalTarget.z -= rz * speed; noteUserInput(); }
      if (pressedKeys.has('d') || pressedKeys.has('arrowright')) { camState.goalTarget.x += rx * speed; camState.goalTarget.z += rz * speed; noteUserInput(); }
      clampTargetBounds(camState.goalTarget);

      const dF = 1 - Math.exp(-12 * dt);
      camState.target.lerp(camState.goalTarget, dF);
      camState.dist += (camState.goalDist - camState.dist) * dF;
      camState.yaw += (camState.goalYaw - camState.yaw) * dF;
      camState.pitch += (camState.goalPitch - camState.pitch) * dF;
      if (camState.target.distanceTo(camState.goalTarget) > 0.5 || Math.abs(camState.dist - camState.goalDist) > 0.5) {
        isMoving = true;
      }
    }

    const interactingNow = isPointerDragging || activePointers.size >= 2 || (now - lastInputAt < INTERACT_RESTORE_MS);
    const wasInteracting = qualityState.isInteracting;
    qualityState.isInteracting = interactingNow;
    const baseDpr = getTargetBaseDpr();

    if (interactingNow !== wasInteracting) {
      document.body.classList.toggle('is-interacting', interactingNow);
      if (wasInteracting && !interactingNow) {
        shadowDirty = true;
        forceShadowNextIdle = true;
      }
      setRendererDprIfNeeded(interactingNow ? getInteractiveDpr(baseDpr) : baseDpr, true);
      updateDistanceLods(true);
    } else {
      setRendererDprIfNeeded(interactingNow ? getInteractiveDpr(baseDpr) : baseDpr, false);
    }

    drainCommitQueue(interactingNow);
    framesSinceShadowUpdate++;
    applyCameraTransform(isMoving);
    if (interactingNow || Boolean(camState.flyAnim)) {
      renderer.shadowMap.needsUpdate = false;
    }
    if (pbrStudio && !interactingNow) {
      pbrStudio.tick(dt);
    }
    updateLandmarkLabels();
    renderer.render(scene, camera);

    if (now - lastStreamCheck > 420) {
      lastStreamCheck = now;
      scheduleTileStreaming();
      pumpHeroAssetQueue();
      updateDistanceLods(false);
      const ll = worldToLatLon(camState.target.x, camState.target.z);
      const kmStr = camState.dist >= 1000 ? `${(camState.dist / 1000).toFixed(1)} km` : `${Math.round(camState.dist)} m`;
      const txt = `${ll.lat.toFixed(3)}°N, ${ll.lon.toFixed(3)}°E · ${kmStr}`;
      if (txt !== lastCoordsText) {
        lastCoordsText = txt;
        const ce = document.getElementById('cursor-coords');
        if (ce) ce.textContent = txt;
      }
    }

    fpsCounter++;
    if (now - fpsLastCheck >= 600) {
      const fps = Math.round((fpsCounter * 1000) / (now - fpsLastCheck));
      if (fpsBadge) fpsBadge.textContent = `${fps} FPS`;
      if (perfDot) perfDot.className = `perf-dot ${fps >= 45 ? 'good' : fps >= 25 ? 'warn' : 'bad'}`;
      const elCalls = document.getElementById('stat-calls');
      if (elCalls) elCalls.textContent = String(renderer.info.render.calls);
      const elTris = document.getElementById('stat-tris');
      if (elTris) elTris.textContent = renderer.info.render.triangles.toLocaleString('vi-VN');
      fpsCounter = 0;
      fpsLastCheck = now;
    }
  }

  window.addEventListener('resize', () => {
    detectDeviceProfile();
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    setRendererDprIfNeeded(getTargetBaseDpr(), true);
  });

  window.__DANANG_VIEWER_DEBUG__ = {
    getMetrics: () => ({
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      dpr: qualityState.appliedDpr,
      isInteracting: qualityState.isInteracting,
      isFlying: Boolean(camState.flyAnim),
      shadowNeedsUpdate: renderer.shadowMap.needsUpdate,
      loadedTiles: loadedTiles.size,
      loadedLandmarks: loadedLandmarks.size,
      loadedMicroblocks: loadedMicroblocks.size,
      pendingCommits: pendingCommitQueue.length,
      frozenMeshCount,
      totalStaticMeshCount,
      fogNear: scene.fog ? scene.fog.near : null,
      fogFar: scene.fog ? scene.fog.far : null,
      hasEnvMap: Boolean(scene.environment || (pbrStudio && pbrStudio.hasEnvMap())),
      reflectiveMaterialCount: pbrStudio ? pbrStudio.getReflectiveCount() : 0,
      exposure: renderer.toneMappingExposure,
      orbitalHideLowrise,
      isSoftwareGpu: deviceProfile.isSoftwareGpu,
      gpuRenderer: deviceProfile.gpuRenderer,
    }),
    flyToPreset,
    snapPreset: (presetId) => {
      if (!worldData || !worldData.camera_presets) return;
      const p = worldData.camera_presets.find(x => x.id === presetId) || worldData.camera_presets[0];
      if (!p) return;
      camState.flyAnim = null;
      camState.target.set(p.x, p.y, p.z);
      camState.goalTarget.set(p.x, p.y, p.z);
      camState.dist = camState.goalDist = p.dist;
      camState.pitch = camState.goalPitch = p.pitch;
      camState.yaw = camState.goalYaw = p.yaw;
      shadowDirty = true;
      forceShadowNextIdle = true;
      updateDistanceLods(true);
      applyCameraTransform(false);
    },
    setMood: (mins, fog, night) => {
      if (typeof window.__DANANG_APPLY_MOOD__ === 'function') {
        window.__DANANG_APPLY_MOOD__(mins, fog, night);
      }
    },
    setPaused: (flag) => { renderPaused = Boolean(flag); },
    captureJpeg: () => {
      qualityState.isInteracting = false;
      camState.flyAnim = null;
      updateDistanceLods(true);
      applyCameraTransform(false);
      renderer.render(scene, camera);
      return renderer.domElement.toDataURL('image/jpeg', 0.92);
    },
  };

  // Khởi chạy
  bindUI();
  updateAtmosphere();
  fetch('./api/world-index.json?v=' + Date.now())
    .then(r => r.json())
    .then(data => {
      worldData = data;
      buildActiveCutouts();
      buildMinimap();
      buildGridWireframes();
      buildLandmarkLabels();
      buildPlacesLists();
      loadSeaSurface();
      flyToPreset('overview');
      loadAvailableHeroAssets();
      scheduleTileStreaming();
      updateStatsUI();
      requestAnimationFrame(animate);
    })
    .catch(err => {
      if (subtitleEl) subtitleEl.textContent = 'Lỗi tải dữ liệu Đà Nẵng 3D: ' + err.message;
    });
})();
