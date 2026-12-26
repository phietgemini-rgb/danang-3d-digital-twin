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

  function getGraphics() {
    return window.DanangGraphics || null;
  }

  function getAssetVer(item) {
    if (!item) return 17;
    if (typeof item.version === 'number' && item.version >= 16) return item.version;
    if (typeof item.asset_version === 'number' && item.asset_version >= 16) return item.asset_version;
    return 17;
  }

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
  const deviceProfile = { type: 'desktop', input: 'mouse', isMobile: false, isTouch: false };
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

  function getTargetBaseDpr() {
    const dpr = window.devicePixelRatio || 1;
    if (qualityState.tier === 'mobile') return 1.0;
    if (qualityState.tier === 'balanced') return Math.min(dpr, 1.5);
    if (qualityState.tier === 'ultra') return Math.min(dpr, 2.0);
    return deviceProfile.isMobile ? Math.min(dpr, 1.35) : Math.min(dpr, 1.85);
  }

  function getInteractiveDpr(baseDpr) {
    if (!qualityState.adaptiveDpr) return baseDpr;
    return deviceProfile.isMobile ? Math.min(baseDpr, 0.85) : Math.min(1.15, Math.max(0.85, baseDpr * 0.72));
  }

  // ==================== 2. THREE.JS SCENE, SKY DOME & LIGHTING ====================
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    preserveDrawingBuffer: false,
    powerPreference: 'high-performance',
    stencil: false,
    logarithmicDepthBuffer: true,
  });
  qualityState.appliedDpr = getTargetBaseDpr();
  renderer.setPixelRatio(qualityState.appliedDpr);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  container.appendChild(renderer.domElement);

  function setRendererDprIfNeeded(nextDpr, force) {
    const clamped = Math.max(0.7, Math.min(2.0, nextDpr));
    if (!force && Math.abs(clamped - qualityState.appliedDpr) < 0.06) return;
    const now = performance.now();
    if (!force && now - qualityState.lastDprChangeAt < 180) return;
    qualityState.appliedDpr = clamped;
    qualityState.lastDprChangeAt = now;
    renderer.setPixelRatio(clamped);
    if (perfDprReadout) perfDprReadout.textContent = `DPR ${clamped.toFixed(2)}×`;
  }
  if (perfDprReadout) perfDprReadout.textContent = `DPR ${qualityState.appliedDpr.toFixed(2)}×`;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xcce4f7);
  scene.fog = new THREE.FogExp2(0xcce4f7, 0.000016);

  const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 3.5, 160000);

  // Sky Dome & IBL Environment qua window.DanangGraphics (kèm fallback an toàn)
  const G0 = getGraphics();
  let skyObj = null;
  let skyDome = null;
  let skyUniforms = null;
  if (G0 && typeof G0.createPhysicalSkyDome === 'function') {
    skyObj = G0.createPhysicalSkyDome();
    skyDome = (skyObj && skyObj.mesh) ? skyObj.mesh : skyObj;
    skyUniforms = (skyObj && skyObj.uniforms) ? skyObj.uniforms : null;
  } else {
    skyUniforms = {
      topColor: { value: new THREE.Color(0x2867a8) },
      horizonColor: { value: new THREE.Color(0xd5e8f8) },
      bottomColor: { value: new THREE.Color(0x13384f) },
    };
    skyDome = new THREE.Mesh(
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
  }
  if (skyDome) scene.add(skyDome);

  const envCtrl = (G0 && typeof G0.createEnvironmentController === 'function')
    ? G0.createEnvironmentController(renderer, scene)
    : null;

  const hemiLight = new THREE.HemisphereLight(0xe0f2fe, 0x334155, 0.85);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff6e5, 2.05);
  sunLight.castShadow = true;
  const baseShadowRes = deviceProfile.isMobile ? 1024 : 2048;
  sunLight.shadow.mapSize.set(baseShadowRes, baseShadowRes);
  if (shadowResLabel) shadowResLabel.textContent = `Bóng đổ thực ${baseShadowRes}px`;
  sunLight.shadow.camera.near = 200;
  sunLight.shadow.camera.far = 45000;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.08;
  scene.add(sunLight);
  scene.add(sunLight.target);

  // Nhóm phân tầng lớp dữ liệu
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
  Object.values(groups).forEach(g => scene.add(g));
  groups.grid.visible = false;

  const layerVisible = {
    terrain: true,
    landmarks: true,
    microblocks: true,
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
    dampingRate: 12.0,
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

  function updateSunShadowBox(isMoving) {
    const now = performance.now();
    if (!shadowDirty) return;
    if (isMoving && now - lastShadowUpdateAt < 180) return;
    const span = Math.max(1200, Math.min(16000, camState.dist * 0.85));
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
    lastShadowUpdateAt = now;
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
    if (skyDome) skyDome.position.copy(camera.position);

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
    updateSunShadowBox(isMoving);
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
    if (typeof prioritizeHeroNear === 'function') prioritizeHeroNear(x, z);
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

    const collectHits = (roots, maxCount) => {
      const list = [];
      for (let r = 0; r < roots.length; r++) {
        const root = roots[r];
        if (!root || !root.visible) continue;
        root.traverse(obj => {
          if (!obj.isMesh || !obj.visible || !obj.geometry) return;
          const bs = obj.geometry.boundingSphere;
          if (!bs) {
            list.push({ obj, d: 0 });
            return;
          }
          _sphereW.copy(bs).applyMatrix4(obj.matrixWorld);
          if (raycaster.ray.intersectsSphere(_sphereW)) {
            list.push({ obj, d: _sphereW.center.distanceToSquared(camera.position) });
          }
        });
      }
      if (!list.length) return null;
      if (list.length > maxCount) {
        list.sort((a, b) => a.d - b.d);
        list.length = maxCount;
      }
      const hits = raycaster.intersectObjects(list.map(it => it.obj), false);
      return hits.length > 0 ? { point: hits[0].point.clone(), mesh: hits[0].object } : null;
    };

    const heroHit = collectHits([groups.landmarks, groups.microblocks], 120);
    if (heroHit) return heroHit;

    const baseHit = collectHits([groups.buildings, groups.terrain], 64);
    if (baseHit) return baseHit;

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

  function setPointerDragging(val) {
    isPointerDragging = val;
    container?.classList.toggle('dragging', val);
  }

  let clickInspectTimer = null;
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('pointerdown', e => {
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePointers.size === 2) {
      const pts = Array.from(activePointers.values());
      pinchDist0 = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      pinchDistGoal0 = camState.goalDist;
      return;
    }
    setPointerDragging(true);
    dragBtn = e.button;
    lastPX = downPX = e.clientX;
    lastPY = downPY = e.clientY;
    cancelFlyAnim();
    if (typeof stopTour === 'function' && tourActive) stopTour();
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
    setPointerDragging(false);
    if (moved < 5 && dragBtn === 0) {
      if (measureActive) {
        handleMeasureClick(e.clientX, e.clientY);
      } else {
        const cx = e.clientX;
        const cy = e.clientY;
        if (clickInspectTimer) clearTimeout(clickInspectTimer);
        clickInspectTimer = setTimeout(() => {
          clickInspectTimer = null;
          if (typeof handleSingleCanvasClick === 'function') handleSingleCanvasClick(cx, cy);
        }, 210);
      }
    }
    dragBtn = -1;
  });
  window.addEventListener('pointercancel', e => {
    activePointers.delete(e.pointerId);
    if (isPointerDragging) {
      setPointerDragging(false);
      dragBtn = -1;
    }
  });

  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    if (typeof stopTour === 'function' && tourActive) stopTour();
    const factor = e.deltaY > 0 ? 1.13 : 0.885;
    zoomTowardPoint(factor, e.clientX, e.clientY);
  }, { passive: false });

  canvas.addEventListener('dblclick', e => {
    if (clickInspectTimer) {
      clearTimeout(clickInspectTimer);
      clickInspectTimer = null;
    }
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
      if (e.key === 'Escape') {
        document.activeElement.blur();
        document.getElementById('search-wrap')?.classList.remove('mobile-open');
        const sr = document.getElementById('search-results');
        if (sr) sr.hidden = true;
      }
      return;
    }
    const kl = e.key.toLowerCase();
    pressedKeys.add(kl);
    if (e.key === '/') {
      e.preventDefault();
      const sw = document.getElementById('search-wrap');
      if (deviceProfile.isMobile && sw) sw.classList.add('mobile-open');
      document.getElementById('search-input')?.focus();
    } else if (kl === 'r') {
      flyToPreset('overview');
    } else if (kl === 'b') {
      setStudioPanelOpen(controlPanel?.classList.contains('collapsed'));
    } else if (kl === 'h') {
      document.body.classList.toggle('cinema-mode');
      const exitBtn = document.getElementById('exit-cinema-btn');
      if (exitBtn) exitBtn.hidden = !document.body.classList.contains('cinema-mode');
    } else if (kl === 'g') {
      toggleTilt2D3D();
    } else if (kl === 'k') {
      toggleMeasureMode();
    } else if (kl === 'p') {
      captureScreenshot();
    } else if (kl === 't') {
      if (typeof toggleTour === 'function') toggleTour();
    } else if (e.key >= '1' && e.key <= '5') {
      const idx = Number(e.key) - 1;
      const btns = document.querySelectorAll('.dock-mood-btn');
      if (btns[idx]) btns[idx].click();
    } else if (e.key === 'Escape') {
      const perfPop = document.getElementById('quality-popover');
      if (perfPop) perfPop.hidden = true;
      if (typeof hideInspectCard === 'function') hideInspectCard();
      if (measureActive) {
        measureActive = false;
        measureBtn?.classList.remove('active');
        document.body.classList.remove('measure-active');
        if (measureHud) measureHud.hidden = true;
        clearMeasure();
      }
      if (document.body.classList.contains('cinema-mode')) {
        document.body.classList.remove('cinema-mode');
        const exitBtn = document.getElementById('exit-cinema-btn');
        if (exitBtn) exitBtn.hidden = true;
      }
      document.getElementById('search-wrap')?.classList.remove('mobile-open');
      const sr = document.getElementById('search-results');
      if (sr) sr.hidden = true;
      if (typeof stopTour === 'function' && tourActive) stopTour();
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
    document.body.classList.toggle('measure-active', measureActive);
    if (measureHud) measureHud.hidden = !measureActive;
    if (!measureActive) clearMeasure();
  }
  function addMeasurePoint(point) {
    if (measurePts.length >= 2) clearMeasure();
    measurePts.push(point);
    const pin = new THREE.Mesh(
      new THREE.SphereGeometry(Math.max(4, camState.dist * 0.004), 12, 12),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
    );
    pin.position.copy(point);
    groups.measure.add(pin);
    if (measurePts.length === 1) {
      if (measureReadout) measureReadout.textContent = `Điểm A (${point.y.toFixed(1)} m). Chọn tiếp điểm B…`;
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
  function handleMeasureClick(cx, cy) {
    const hit = pickWorldPoint(cx, cy);
    if (!hit) return;
    addMeasurePoint(hit.point);
  }
  measureBtn?.addEventListener('click', toggleMeasureMode);
  document.getElementById('measure-clear-btn')?.addEventListener('click', clearMeasure);
  document.getElementById('measure-close-btn')?.addEventListener('click', () => {
    measureActive = false;
    measureBtn?.classList.remove('active');
    document.body.classList.remove('measure-active');
    if (measureHud) measureHud.hidden = true;
    clearMeasure();
  });

  // ==================== 5. TIME OF DAY, ATMOSPHERE & NIGHT GLOW ====================
  const nightGlowMats = new Set();
  let currentNightFactor = 0.0;
  let currentMinutes = 600;
  let currentFogPct = 12;
  let manualExposure = null;
  let manualNightOverride = false;
  let timelapseActive = false;
  const currentSunDir = new THREE.Vector3(0.55, 0.72, 0.42).normalize();
  let currentMoodState = null;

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

  function registerMaterialFeatures(mat, isLandmark) {
    if (!mat) return;
    const G = getGraphics();
    if (G && typeof G.configureMaterialLighting === 'function') {
      G.configureMaterialLighting(mat, isLandmark, nightGlowMats, currentNightFactor);
      return;
    }
    patchHighriseFacadeShader(mat);
    const nm = (mat.name || '').toUpperCase();
    if (nm.includes('TERRAIN') || nm.includes('WATER') || nm.includes('TREE')) return;
    if (mat.emissive && !nightGlowMats.has(mat)) {
      const isFacade = nm.includes('FACADE');
      const isRoad = nm.includes('ROAD');
      mat.userData.nightColor = new THREE.Color(isFacade ? 0xffdfb0 : isRoad ? 0x64748b : 0x3b485e);
      mat.userData.nightMax = isLandmark ? 0.55 : isFacade ? 0.42 : isRoad ? 0.10 : 0.03;
      nightGlowMats.add(mat);
      mat.emissive.copy(mat.userData.nightColor);
      mat.emissiveIntensity = currentNightFactor * mat.userData.nightMax;
    }
  }

  function updateAtmosphere(forceEnv) {
    const G = getGraphics();
    if (G && typeof G.computeAtmosphereState === 'function') {
      const mood = G.computeAtmosphereState(currentMinutes, currentFogPct, currentNightFactor * 100);
      currentMoodState = mood;
      if (mood.sunDir) currentSunDir.copy(mood.sunDir);
      sunLight.userData.sunDir = currentSunDir;
      if (mood.sunColor) sunLight.color.copy(mood.sunColor);
      if (typeof mood.sunIntensity === 'number') sunLight.intensity = mood.sunIntensity;
      if (mood.hemiSky) hemiLight.color.copy(mood.hemiSky);
      if (mood.hemiGround) hemiLight.groundColor.copy(mood.hemiGround);
      if (typeof mood.hemiIntensity === 'number') hemiLight.intensity = mood.hemiIntensity;
      if (mood.horizonColor) {
        scene.fog.color.copy(mood.horizonColor);
        scene.background.copy(mood.horizonColor);
      }
      if (typeof mood.fogDensity === 'number') scene.fog.density = mood.fogDensity;

      const targetExp = manualExposure !== null ? manualExposure : (typeof mood.exposure === 'number' ? mood.exposure : 1.02);
      renderer.toneMappingExposure = targetExp;
      if (manualExposure === null) {
        const expEl = document.getElementById('exposure-slider');
        const expVal = document.getElementById('exposure-val');
        if (expEl) expEl.value = targetExp.toFixed(2);
        if (expVal) expVal.textContent = targetExp.toFixed(2);
      }

      if (skyObj && typeof skyObj.update === 'function') {
        skyObj.update(currentSunDir, mood, performance.now() * 0.001);
      }
      if (envCtrl && typeof envCtrl.update === 'function') {
        envCtrl.update(currentSunDir, mood, Boolean(forceEnv));
      }
      if (typeof G.updateNightRegistry === 'function') {
        G.updateNightRegistry(nightGlowMats, currentNightFactor);
      }
      shadowDirty = true;
      return;
    }

    const t = currentMinutes / 1440;
    const sunAngle = (t - 0.25) * Math.PI * 2;
    const elev = Math.sin(sunAngle);
    const az = 0.72 + t * 1.4;
    currentSunDir.set(Math.cos(az) * Math.cos(Math.max(0.08, elev)), Math.max(0.12, elev), Math.sin(az) * Math.cos(Math.max(0.08, elev))).normalize();
    sunLight.userData.sunDir = currentSunDir;

    const isNight = currentMinutes < 330 || currentMinutes > 1110;
    const isGolden = (currentMinutes >= 330 && currentMinutes <= 430) || (currentMinutes >= 1000 && currentMinutes <= 1110);
    if (isNight) {
      if (skyUniforms) {
        skyUniforms.topColor.value.setHex(0x050b16);
        skyUniforms.horizonColor.value.setHex(0x0f1f36);
        skyUniforms.bottomColor.value.setHex(0x030812);
      }
      sunLight.color.setHex(0x8bb4e8);
      sunLight.intensity = 0.52;
      hemiLight.color.setHex(0x1e3a5f);
      hemiLight.groundColor.setHex(0x0f172a);
      hemiLight.intensity = 0.58;
    } else if (isGolden) {
      if (skyUniforms) {
        skyUniforms.topColor.value.setHex(0x3a6499);
        skyUniforms.horizonColor.value.setHex(0xf4b686);
        skyUniforms.bottomColor.value.setHex(0x17374b);
      }
      sunLight.color.setHex(0xffcb96);
      sunLight.intensity = 1.95;
      hemiLight.color.setHex(0xfde68a);
      hemiLight.groundColor.setHex(0x334155);
      hemiLight.intensity = 0.75;
    } else {
      if (skyUniforms) {
        skyUniforms.topColor.value.setHex(0x2867a8);
        skyUniforms.horizonColor.value.setHex(0xd4e8f8);
        skyUniforms.bottomColor.value.setHex(0x12384f);
      }
      sunLight.color.setHex(0xfff7ea);
      sunLight.intensity = 2.08;
      hemiLight.color.setHex(0xdbeafe);
      hemiLight.groundColor.setHex(0x334155);
      hemiLight.intensity = 0.85;
    }
    if (skyUniforms) scene.fog.color.copy(skyUniforms.horizonColor.value);
    scene.fog.density = 0.000004 + (currentFogPct / 100) * 0.000045;
    nightGlowMats.forEach(m => {
      if (m.userData && m.userData.nightColor) {
        m.emissive.copy(m.userData.nightColor);
        m.emissiveIntensity = currentNightFactor * m.userData.nightMax;
      }
    });
    if (seaMaterial && seaMaterial.color) {
      seaMaterial.color.setHex(isNight ? 0x092438 : isGolden ? 0x1d526b : 0x155d7d);
    }
    if (manualExposure !== null) renderer.toneMappingExposure = manualExposure;
    shadowDirty = true;
  }

  // ==================== 6. GLTF / DRACO STREAMER & TREE INSTANCES ====================
  const dracoLoader = new THREE.DRACOLoader();
  dracoLoader.setDecoderPath('./js/vendor/draco/');
  dracoLoader.setWorkerLimit(deviceProfile.isMobile ? 2 : 4);
  const gltfLoader = new THREE.GLTFLoader();
  gltfLoader.setDRACOLoader(dracoLoader);

  // Cây xanh 2-tier InstancedMesh qua window.DanangGraphics (kèm fallback an toàn)
  const treeAssets = (G0 && typeof G0.createLayeredTreeAssets === 'function') ? G0.createLayeredTreeAssets() : null;
  const fallbackTreeGeo = new THREE.ConeGeometry(4.8, 12.0, 5);
  fallbackTreeGeo.translate(0, 10.0, 0);
  const fallbackTreeMats = [0x1c4f2c, 0x2a6936, 0x357b3d, 0x225a44].map(
    c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.88, metalness: 0.0 })
  );
  const treeCanopyGeo = (treeAssets && treeAssets.geometry) ? treeAssets.geometry : fallbackTreeGeo;
  const treeCanopyMats = (treeAssets && Array.isArray(treeAssets.materials) && treeAssets.materials.length >= 4)
    ? treeAssets.materials
    : fallbackTreeMats;
  if (treeCanopyGeo && treeCanopyGeo.userData) treeCanopyGeo.userData.isSharedAsset = true;
  treeCanopyMats.forEach(m => { if (m && m.userData) m.userData.isSharedAsset = true; });

  let worldData = null;
  const loadedTiles = new Map();
  const loadedLandmarks = new Map();
  const loadedMicroblocks = new Map();
  const queuedIds = new Set();
  const queuedHeroIds = new Set();
  const loadingHeroIds = new Set();
  const tileQueue = [];
  const heroAssetQueue = [];
  const labelEntries = [];
  let activeLoads = 0;
  let activeHeroLoads = 0;
  let totalTreesRendered = 0;
  let seaLoaded = false;
  let seaObj = null;
  let seaMaterial = null;
  let mistObj = null;
  let readyLandmarkCutouts = [];
  let readyMicroblockCutouts = [];
  let activeLandmarkCategory = 'all';

  function classifyMeshLayer(name) {
    const s = (name || '').toUpperCase();
    if (s.includes('TERRAIN')) return 'terrain';
    if (s.includes('WATER') || s.includes('SEA')) return 'water';
    if (s.includes('ROAD')) return 'roads';
    return 'buildings';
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
    const elVram = document.getElementById('stat-vram');
    if (elVram && renderer && renderer.info && renderer.info.memory) {
      const mem = renderer.info.memory;
      const estMb = Math.round(loadedTiles.size * 12 + (mem.textures || 0) * 0.45 + (mem.geometries || 0) * 0.18);
      elVram.textContent = `~${estMb} MB`;
    }
    const mpProg = document.getElementById('minimap-progress');
    if (mpProg) mpProg.textContent = `${readyCount}/${total}`;
    if (minimapFabCount) minimapFabCount.textContent = `${readyCount}/${total}`;
    if (streamProgressWrap && streamProgressBar && streamProgressText) {
      const busy = activeLoads > 0 || tileQueue.length > 0;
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
        let keptCount = 0;
        for (let i = 0; i < count; i++) {
          const b = i * 5;
          const tx = f[b];
          const tz = f[b + 2];
          if (pointInBoxes(tx, tz, readyMicroblockCutouts) || pointInCircles(tx, tz, readyLandmarkCutouts, 0.92)) {
            continue;
          }
          buckets[i & 3].push(tx, f[b + 1], tz, f[b + 3], f[b + 4]);
          keptCount++;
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
        entry.treeGroup = tGroup;
        entry.treeCount = keptCount;
        totalTreesRendered += keptCount;
        updateStatsUI();
      })
      .catch(() => {});
  }

  const _cutV0 = new THREE.Vector3();
  const _cutV1 = new THREE.Vector3();
  const _cutV2 = new THREE.Vector3();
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
    let hitsAny = false;
    if (hasBoxes) {
      for (let i = 0; i < boxes.length; i++) {
        const b = boxes[i];
        if (_cutBox.max.x >= b.xMin && _cutBox.min.x <= b.xMax && _cutBox.max.z >= b.zMin && _cutBox.min.z <= b.zMax) {
          hitsAny = true;
          break;
        }
      }
    }
    if (!hitsAny && hasCircles) {
      for (let i = 0; i < circles.length; i++) {
        const c = circles[i];
        if (_cutBox.max.x >= c.x - c.r && _cutBox.min.x <= c.x + c.r && _cutBox.max.z >= c.z - c.r && _cutBox.min.z <= c.z + c.r) {
          hitsAny = true;
          break;
        }
      }
    }
    if (!hitsAny) return;

    const idxAttr = geo.index;
    const triCount = idxAttr ? Math.floor(idxAttr.count / 3) : Math.floor(pos.count / 3);
    const kept = [];
    let dropped = 0;
    const mw = mesh.matrixWorld;

    for (let t = 0; t < triCount; t++) {
      const i0 = idxAttr ? idxAttr.getX(t * 3) : t * 3;
      const i1 = idxAttr ? idxAttr.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = idxAttr ? idxAttr.getX(t * 3 + 2) : t * 3 + 2;
      _cutV0.fromBufferAttribute(pos, i0).applyMatrix4(mw);
      _cutV1.fromBufferAttribute(pos, i1).applyMatrix4(mw);
      _cutV2.fromBufferAttribute(pos, i2).applyMatrix4(mw);

      let skip = false;
      if (requireAllVertsInBox && hasBoxes) {
        for (let k = 0; k < boxes.length; k++) {
          const b = boxes[k];
          if (
            _cutV0.x >= b.xMin && _cutV0.x <= b.xMax && _cutV0.z >= b.zMin && _cutV0.z <= b.zMax &&
            _cutV1.x >= b.xMin && _cutV1.x <= b.xMax && _cutV1.z >= b.zMin && _cutV1.z <= b.zMax &&
            _cutV2.x >= b.xMin && _cutV2.x <= b.xMax && _cutV2.z >= b.zMin && _cutV2.z <= b.zMax
          ) {
            skip = true;
            break;
          }
        }
      } else {
        const cx = (_cutV0.x + _cutV1.x + _cutV2.x) / 3;
        const cz = (_cutV0.z + _cutV1.z + _cutV2.z) / 3;
        if ((hasBoxes && pointInBoxes(cx, cz, boxes)) || (hasCircles && pointInCircles(cx, cz, circles, 1.0))) {
          skip = true;
        }
      }

      if (skip) {
        dropped++;
      } else {
        kept.push(i0, i1, i2);
      }
    }

    if (dropped > 0) {
      const arr = pos.count > 65535 ? new Uint32Array(kept) : new Uint16Array(kept);
      geo.setIndex(new THREE.BufferAttribute(arr, 1));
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
        pos.setY(i, -1.60);
        changed = true;
      }
    }
    if (changed) {
      pos.needsUpdate = true;
      mesh.geometry.computeBoundingBox();
      mesh.geometry.computeBoundingSphere();
    }
  }

  function ingestGltfMeshes(gltfScene, entry, kind, meta) {
    const maxAniso = renderer.capabilities.getMaxAnisotropy ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;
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
      if (meta) obj.userData.meta = meta;

      if (isLandmark) {
        targetGroup = groups.landmarks;
        obj.castShadow = true;
        obj.receiveShadow = true;
        mats.forEach(m => {
          if (!m) return;
          if (m.map) m.map.anisotropy = maxAniso;
          registerMaterialFeatures(m, true);
        });
      } else if (isMicroblock) {
        targetGroup = groups.microblocks;
        const isMbTerrain = nm.includes('TERRAIN');
        const isMbWater = nm.includes('WATER') || nm.includes('SEA');
        if (isMbWater && (nm.includes('SONG_HAN') || nm.includes('HAN_RIVER') || nm.includes('HOA_XUAN') || nm.includes('CAM_LE') || nm.includes('SEA') || nm.includes('BAY'))) {
          continue;
        }
        const isMbUrbanWall = nm.includes('URBAN') || nm.includes('LOWRISE') || nm.includes('SHOPHOUSE') || nm.includes('WALL');
        if (isMbTerrain) {
          depressSeaFloorVertices(obj);
        } else if (!isMbWater) {
          cutoutMeshTriangles(obj, [], readyLandmarkCutouts, false);
        }
        obj.castShadow = !isMbTerrain && !isMbWater;
        obj.receiveShadow = true;
        mats.forEach(m => {
          if (!m) return;
          if (m.map) m.map.anisotropy = maxAniso;
          if (isMbUrbanWall && !m.transparent) {
            m.side = THREE.DoubleSide;
          }
          if (isMbTerrain) {
            m.polygonOffset = true;
            m.polygonOffsetFactor = -1;
            m.polygonOffsetUnits = -1;
          } else if (isMbWater) {
            m.roughness = 0.14;
            m.metalness = 0.15;
            m.polygonOffset = true;
            m.polygonOffsetFactor = -3;
            m.polygonOffsetUnits = -3;
            if (nm.includes('SEA')) {
              m.transparent = false;
              m.opacity = 1.0;
              m.depthWrite = true;
            }
          }
          registerMaterialFeatures(m, false);
        });
      } else {
        const layer = classifyMeshLayer(objName);
        targetGroup = groups[layer];
        const isHighrise = nm.includes('HIGHRISE');
        if (layer === 'terrain') {
          depressSeaFloorVertices(obj);
        } else if (layer === 'buildings') {
          cutoutMeshTriangles(obj, readyMicroblockCutouts, readyLandmarkCutouts, false);
        } else if (layer === 'roads') {
          cutoutMeshTriangles(obj, readyMicroblockCutouts, [], false);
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
            m.metalness = 0.15;
            m.polygonOffset = true;
            m.polygonOffsetFactor = -2;
            m.polygonOffsetUnits = -2;
            if (nm.includes('SEA')) {
              m.transparent = false;
              m.opacity = 1.0;
              m.depthWrite = true;
            }
          }
          registerMaterialFeatures(m, false);
        });
      }

      targetGroup.attach(obj);
      entry.meshes.push(obj);
    }
  }

  function makeTileMeta(tile) {
    const polys = (tile.lowrise_polys || 0) + (tile.highrise_polys || 0);
    return {
      kind: 'tile',
      id: tile.tile_id,
      name: `Ô địa hình ${tile.tile_id}`,
      sub: 'Lưới quy hoạch 10×10 km',
      ver: 17,
      desc: `Cao độ ${tile.elevation_m.min_y_m.toFixed(0)}–${tile.elevation_m.max_y_m.toFixed(0)} m · ${polys.toLocaleString('vi-VN')} khối công trình.`,
      x: tile.center_x,
      y: Math.max(15, tile.elevation_m.median_y_m || 15),
      z: tile.center_z,
      dist: 6800,
    };
  }

  function loadExtraGlbs(urls, entry) {
    if (!urls || !urls.length) return;
    const meta = makeTileMeta(entry.tile);
    urls.forEach(url => {
      gltfLoader.load(url, gltf => {
        if (!loadedTiles.has(entry.tile.tile_id)) return;
        ingestGltfMeshes(gltf.scene, entry, 'tile', meta);
        shadowDirty = true;
      });
    });
  }

  function pumpTileQueue() {
    const maxConc = deviceProfile.isMobile ? 3 : 4;
    while (activeLoads < maxConc && tileQueue.length > 0) {
      const tile = tileQueue.shift();
      if (!tile || loadedTiles.has(tile.tile_id)) continue;
      activeLoads++;
      let settled = false;
      const finishTile = () => {
        if (settled) return false;
        settled = true;
        clearTimeout(tileTimer);
        activeLoads = Math.max(0, activeLoads - 1);
        queuedIds.delete(tile.tile_id);
        pumpTileQueue();
        return true;
      };
      const tileTimer = setTimeout(() => {
        finishTile();
      }, 25000);
      gltfLoader.load(
        tile.glb_url,
        gltf => {
          if (settled) return;
          try {
            if (!loadedTiles.has(tile.tile_id)) {
              const entry = { tile, meshes: [], treeGroup: null, treeCount: 0 };
              ingestGltfMeshes(gltf.scene, entry, 'tile', makeTileMeta(tile));
              loadedTiles.set(tile.tile_id, entry);
              const extraUrls = Array.isArray(tile.extra_glb_urls)
                ? tile.extra_glb_urls
                : (tile.extra_glb_url ? [tile.extra_glb_url] : []);
              loadExtraGlbs(extraUrls, entry);
              loadTreesForTile(tile, entry);
              updateMinimapHighlight();
              updateStatsUI();
              shadowDirty = true;
            }
          } finally {
            finishTile();
          }
        },
        undefined,
        () => {
          finishTile();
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
    const G = getGraphics();
    if (G && typeof G.createMountainMistLayer === 'function' && !mistObj) {
      mistObj = G.createMountainMistLayer();
      if (mistObj && mistObj.mesh) scene.add(mistObj.mesh);
    }
    if (G && typeof G.createRealisticSeaMesh === 'function') {
      seaObj = G.createRealisticSeaMesh();
      const seaMesh = (seaObj && seaObj.mesh) ? seaObj.mesh : seaObj;
      seaMaterial = (seaObj && seaObj.material) ? seaObj.material : (seaMesh && seaMesh.material);
      if (seaMesh) {
        seaMesh.receiveShadow = true;
        seaMesh.castShadow = false;
        groups.water.add(seaMesh);
      }
      return;
    }
    const isNight = currentMinutes < 330 || currentMinutes > 1110;
    const isGolden = (currentMinutes >= 330 && currentMinutes <= 430) || (currentMinutes >= 1000 && currentMinutes <= 1110);
    const seaGeo = new THREE.PlaneGeometry(60000, 40000, 60, 40);
    seaGeo.rotateX(-Math.PI / 2);
    seaMaterial = new THREE.MeshStandardMaterial({
      color: isNight ? 0x092438 : isGolden ? 0x1d526b : 0x155d7d,
      roughness: 0.16,
      metalness: 0.14,
      transparent: false,
      depthWrite: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const seaMesh = new THREE.Mesh(seaGeo, seaMaterial);
    seaMesh.name = '04_Water_Sea_DaNang';
    seaMesh.position.set(-5000, 0.05, 5000);
    seaMesh.receiveShadow = true;
    seaMesh.castShadow = false;
    groups.water.add(seaMesh);
  }

  function disposeMeshSafe(mesh) {
    if (!mesh) return;
    if (mesh.parent) mesh.parent.remove(mesh);
    if (mesh.geometry && !(mesh.geometry.userData && mesh.geometry.userData.isSharedAsset)) {
      mesh.geometry.dispose();
    }
    const isSharedPlinth = Boolean(mesh.userData && mesh.userData.isSharedPlinthMat);
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    mats.forEach(m => {
      if (!m || isSharedPlinth || (m.userData && m.userData.isSharedAsset) || treeCanopyMats.includes(m)) return;
      nightGlowMats.delete(m);
      const texKeys = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'bumpMap', 'alphaMap'];
      texKeys.forEach(k => {
        if (m[k] && typeof m[k].dispose === 'function') m[k].dispose();
      });
      if (typeof m.dispose === 'function') m.dispose();
    });
  }

  function evictDistantMicroblocks() {
    const maxKeep = deviceProfile.isMobile ? 5 : 12;
    const minEvictDist = deviceProfile.isMobile ? 9000 : 16000;
    while (loadedMicroblocks.size > maxKeep) {
      let furthestId = null;
      let furthestDist = -1;
      loadedMicroblocks.forEach((entry, blockId) => {
        const mb = entry.item;
        if (!mb) return;
        const d = Math.hypot(mb.center_x - camState.goalTarget.x, mb.center_z - camState.goalTarget.z);
        if (d > furthestDist) {
          furthestDist = d;
          furthestId = blockId;
        }
      });
      if (!furthestId || furthestDist <= minEvictDist) break;
      const victim = loadedMicroblocks.get(furthestId);
      if (victim && victim.meshes) {
        victim.meshes.forEach(m => disposeMeshSafe(m));
      }
      loadedMicroblocks.delete(furthestId);
      updateStatsUI();
    }
  }

  function makeLandmarkMeta(lm) {
    return {
      kind: 'landmark',
      id: lm.id,
      name: lm.name,
      sub: `Công trình 1:1 · ${lm.tile_id || 'Đà Nẵng'}`,
      ver: getAssetVer(lm),
      desc: lm.arch_spec_summary || '',
      x: lm.x,
      y: (lm.ground_y || 0) + 15,
      z: lm.z,
      dist: Math.max(650, Math.min(2600, ((lm.span_m && lm.span_m[0]) || 200) * 3.5)),
    };
  }

  function makeMicroblockMeta(mb) {
    return {
      kind: 'microblock',
      id: mb.block_id,
      name: mb.title,
      sub: `Tiểu khu LOD3 · ${mb.parent_tile_id || 'Đà Nẵng'}`,
      ver: getAssetVer(mb),
      desc: mb.description || '',
      x: mb.center_x,
      y: Math.max(10, mb.ground_y || 10),
      z: mb.center_z,
      dist: 1700,
    };
  }

  function sortHeroQueue() {
    heroAssetQueue.sort((a, b) => (a.boost - b.boost) || (a.rank - b.rank) || (a.dist - b.dist));
  }

  const heroFailCount = new Map();

  function pumpHeroAssetQueue() {
    const maxConc = deviceProfile.isMobile ? 2 : 4;
    while (activeHeroLoads < maxConc && heroAssetQueue.length > 0) {
      const job = heroAssetQueue.shift();
      if (!job) continue;
      queuedHeroIds.delete(job.key);
      if (job.kind === 'landmark' && loadedLandmarks.has(job.item.id)) continue;
      if (job.kind === 'microblock' && loadedMicroblocks.has(job.item.block_id)) continue;
      if (loadingHeroIds.has(job.key)) continue;
      if ((heroFailCount.get(job.key) || 0) >= 2) continue;
      loadingHeroIds.add(job.key);
      activeHeroLoads++;
      let settled = false;
      const finishHero = (failed) => {
        if (settled) return false;
        settled = true;
        clearTimeout(heroTimer);
        if (failed) {
          heroFailCount.set(job.key, (heroFailCount.get(job.key) || 0) + 1);
        } else {
          heroFailCount.delete(job.key);
        }
        loadingHeroIds.delete(job.key);
        activeHeroLoads = Math.max(0, activeHeroLoads - 1);
        pumpHeroAssetQueue();
        return true;
      };
      const heroTimer = setTimeout(() => {
        finishHero(true);
      }, 20000);
      gltfLoader.load(
        job.url,
        gltf => {
          if (settled) return;
          let ok = false;
          try {
            if (job.kind === 'landmark') {
              if (!loadedLandmarks.has(job.item.id)) {
                gltf.scene.position.set(job.item.x, job.item.ground_y || 0, job.item.z);
                gltf.scene.rotation.y = THREE.MathUtils.degToRad(job.item.yaw_deg || 0);
                const meta = makeLandmarkMeta(job.item);
                const entry = { meshes: [], item: job.item };
                ingestGltfMeshes(gltf.scene, entry, 'landmark', meta);
                if (job.item.foundation_skirt_m > 0) {
                  const G = getGraphics();
                  if (G && typeof G.createStoneRetainingPlinth === 'function') {
                    const plinth = G.createStoneRetainingPlinth(entry.meshes, job.item.foundation_skirt_m, job.item.id);
                    if (plinth) {
                      plinth.userData.meta = meta;
                      plinth.userData.isSharedPlinthMat = true;
                      groups.landmarks.add(plinth);
                      entry.meshes.push(plinth);
                    }
                  }
                }
                loadedLandmarks.set(job.item.id, entry);
              }
            } else {
              if (!loadedMicroblocks.has(job.item.block_id)) {
                const meta = makeMicroblockMeta(job.item);
                const entry = { meshes: [], item: job.item };
                ingestGltfMeshes(gltf.scene, entry, 'microblock', meta);
                loadedMicroblocks.set(job.item.block_id, entry);
                evictDistantMicroblocks();
              }
            }
            updateStatsUI();
            shadowDirty = true;
            ok = true;
          } finally {
            finishHero(!ok);
          }
        },
        undefined,
        () => {
          finishHero(true);
        }
      );
    }
  }

  function scheduleHeroStreaming() {
    if (!worldData) return;
    const tx = camState.goalTarget.x;
    const tz = camState.goalTarget.z;
    const lmR1 = deviceProfile.isMobile ? 12000 : 28000;
    const lmR2 = deviceProfile.isMobile ? 12000 : 18000;
    const mbR = deviceProfile.isMobile ? 7000 : 12000;
    let added = false;

    (worldData.landmarks || []).forEach(lm => {
      if (!(lm.status === 'ready' || lm.glb_ready)) return;
      const key = `lm:${lm.id}`;
      if (loadedLandmarks.has(lm.id) || queuedHeroIds.has(key) || loadingHeroIds.has(key)) return;
      const d = Math.hypot(lm.x - tx, lm.z - tz);
      const maxR = (lm.priority === 1) ? lmR1 : lmR2;
      if (d <= maxR) {
        queuedHeroIds.add(key);
        heroAssetQueue.push({
          key,
          kind: 'landmark',
          item: lm,
          url: lm.glb_url || `./assets/${lm.glb_rel}`,
          rank: lm.priority === 1 ? 0 : 1,
          boost: 0,
          dist: d,
        });
        added = true;
      }
    });

    (worldData.microblocks || []).forEach(mb => {
      if (!(mb.status === 'ready' || mb.glb_ready)) return;
      const key = `mb:${mb.block_id}`;
      if (loadedMicroblocks.has(mb.block_id) || queuedHeroIds.has(key) || loadingHeroIds.has(key)) return;
      const d = Math.hypot(mb.center_x - tx, mb.center_z - tz);
      if (d <= mbR) {
        queuedHeroIds.add(key);
        heroAssetQueue.push({
          key,
          kind: 'microblock',
          item: mb,
          url: mb.glb_url || `./assets/microblocks/${mb.block_id}.glb`,
          rank: 2,
          boost: 0,
          dist: d,
        });
        added = true;
      }
    });

    evictDistantMicroblocks();
    if (added) {
      sortHeroQueue();
    }
    pumpHeroAssetQueue();
  }

  function prioritizeHeroNear(x, z) {
    if (!worldData) return;
    const nearR = 3200;
    let changed = false;
    (worldData.landmarks || []).forEach(lm => {
      if (!(lm.status === 'ready' || lm.glb_ready) || loadedLandmarks.has(lm.id)) return;
      const d = Math.hypot(lm.x - x, lm.z - z);
      if (d <= nearR) {
        const key = `lm:${lm.id}`;
        const existing = heroAssetQueue.find(j => j.key === key);
        if (existing) {
          existing.boost = -100000;
          existing.dist = d;
          changed = true;
        } else if (!loadingHeroIds.has(key)) {
          queuedHeroIds.add(key);
          heroAssetQueue.unshift({
            key,
            kind: 'landmark',
            item: lm,
            url: lm.glb_url || `./assets/${lm.glb_rel}`,
            rank: 0,
            boost: -100000,
            dist: d,
          });
          changed = true;
        }
      }
    });
    (worldData.microblocks || []).forEach(mb => {
      if (!(mb.status === 'ready' || mb.glb_ready) || loadedMicroblocks.has(mb.block_id)) return;
      const d = Math.hypot(mb.center_x - x, mb.center_z - z);
      if (d <= nearR) {
        const key = `mb:${mb.block_id}`;
        const existing = heroAssetQueue.find(j => j.key === key);
        if (existing) {
          existing.boost = -50000;
          existing.dist = d;
          changed = true;
        } else if (!loadingHeroIds.has(key)) {
          queuedHeroIds.add(key);
          heroAssetQueue.unshift({
            key,
            kind: 'microblock',
            item: mb,
            url: mb.glb_url || `./assets/microblocks/${mb.block_id}.glb`,
            rank: 2,
            boost: -50000,
            dist: d,
          });
          changed = true;
        }
      }
    });
    if (changed) sortHeroQueue();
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
      groups.grid.add(new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.45 })));
    });
  }

  function shortenLandmarkLabel(rawName) {
    let s = String(rawName || '').trim();
    // Bỏ chú thích trong ngoặc quá dài trên tag nổi (tên đầy đủ vẫn hiển thị trong title & Inspect Card)
    s = s.replace(/\s*\([^)]*\)/g, '').trim();
    if (/cáp treo bà nà/i.test(s)) return 'Cáp Treo Bà Nà';
    if (/intercontinental/i.test(s)) return 'InterContinental';
    if (/wyndham soleil/i.test(s)) return 'Wyndham Soleil';
    if (/công viên biển đông/i.test(s)) return 'CV Biển Đông';
    // Rút gọn một số cụm dài đặc thù
    const parts = s.split(/\s*&\s*/);
    if (parts.length > 1 && s.length > 26 && parts[0].trim().length >= 5) {
      s = parts[0].trim();
    }
    s = s.replace(/^Di tích\s+/i, '');
    s = s.replace(/^Cảng Nước Sâu\s+/i, 'Cảng ');
    s = s.replace(/^Nút Giao Khác Mức\s+/i, 'Nút giao ');
    s = s.replace(/^Sân Vận Động\s+/i, 'SVĐ ');
    s = s.replace(/^Trung tâm Hành chính\s+/i, 'TTHC ');
    s = s.replace(/,\s*Hải đăng.*$/i, '');
    s = s.replace(/\s+Bãi Bụt.*$/i, ' Bãi Bụt');
    if (s.length > 24) s = s.slice(0, 22).trim() + '…';
    return s;
  }

  const HERO_LABEL_RANK = {
    cau_rong: 0,
    chua_linh_ung_son_tra: 1,
    hai_van_quan: 2,
    ngu_hanh_son_thuy_son: 3,
    cau_vang_bana: 4,
    lang_phap_bana: 5,
    cau_thuan_phuoc: 6,
    cang_lien_chieu: 7,
    san_bay_quoc_te_danang: 8,
    nut_giao_nga_ba_hue: 9,
    dinh_ban_co_tram_rada: 10,
    svd_hoa_xuan_cung_the_thao: 11,
    cau_tran_thi_ly: 12,
    cau_song_han: 13,
    cang_tien_sa_hai_dang_son_tra: 14,
    chua_quan_the_am_hoa_hai: 15,
  };

  function buildLandmarkLabels() {
    if (!labelsOverlay || !worldData) return;
    labelsOverlay.innerHTML = '';
    labelEntries.length = 0;
    (worldData.landmarks || []).forEach(lm => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'landmark-tag hero';
      const shortText = shortenLandmarkLabel(lm.name);
      el.textContent = shortText;
      el.title = lm.name;
      el.style.pointerEvents = 'auto';
      el.addEventListener('click', () => {
        flyTo(lm.x, lm.z, Math.max(650, Math.min(2600, (lm.span_m?.[0] || 200) * 3.5)), lm.ground_y + (lm.height_m || 20) * 0.3);
      });
      labelsOverlay.appendChild(el);
      const heroRank = Object.prototype.hasOwnProperty.call(HERO_LABEL_RANK, lm.id) ? HERO_LABEL_RANK[lm.id] : 50;
      labelEntries.push({
        id: lm.id,
        el,
        w: 0,
        h: 24,
        pos: new THREE.Vector3(lm.x, (lm.ground_y || 0) + (lm.height_m || 25) + 18, lm.z),
        priority: lm.priority || 2,
        heroRank,
      });
    });
  }

  const _projV = new THREE.Vector3();
  function updateLandmarkLabels() {
    if (!layerVisible.labels || !labelEntries.length) {
      if (labelsOverlay) labelsOverlay.style.display = 'none';
      return;
    }
    if (labelsOverlay) labelsOverlay.style.display = 'block';
    const w = window.innerWidth;
    const h = window.innerHeight;
    const isMob = w < 768;
    const safeTop = isMob ? 64 : 74;
    const safeBottom = isMob ? 104 : 78;
    const safeX = isMob ? 12 : 18;
    const safeRight = isMob ? 56 : 66; // tránh nav-rail bên phải
    const maxLabels = isMob ? 5 : 12;
    const gapX = isMob ? 14 : 16;
    const gapY = isMob ? 18 : 16; // tính thêm 5px pin ::after nhô dưới
    const pinH = 6;

    const placed = [];
    const items = labelEntries.map(it => {
      _projV.copy(it.pos).project(camera);
      const d = camera.position.distanceTo(it.pos);
      return { it, ndcX: _projV.x, ndcY: _projV.y, ndcZ: _projV.z, d };
    });
    // Toàn cảnh: ưu tiên biểu tượng nổi bật (Cầu Rồng trước tiên); phóng gần: ưu tiên theo priority + khoảng cách
    const isWide = camState.dist > 11000;
    items.sort((a, b) => isWide
      ? (a.it.heroRank - b.it.heroRank) || (a.it.priority - b.it.priority) || (a.d - b.d)
      : (a.it.priority - b.it.priority) || (a.d - b.d)
    );

    for (const row of items) {
      const { it, ndcX, ndcY, ndcZ } = row;
      if (placed.length >= maxLabels || ndcZ < -1 || ndcZ > 1 || Math.abs(ndcX) > 0.96 || Math.abs(ndcY) > 0.95) {
        it.el.style.opacity = '0';
        it.el.style.visibility = 'hidden';
        continue;
      }
      if (!it.w) {
        const rect = it.el.getBoundingClientRect();
        it.w = Math.max(58, Math.min(isMob ? 148 : 210, Math.ceil(rect.width || it.el.offsetWidth || (it.el.textContent.length * 7.2 + 20))));
        it.h = Math.max(22, Math.ceil(rect.height || it.el.offsetHeight || 24));
      }
      const halfW = it.w * 0.5;
      let sx = (ndcX * 0.5 + 0.5) * w;
      const sy = (-ndcY * 0.5 + 0.5) * h;

      // Ẩn nếu nằm dưới thanh HUD trên/dưới hoặc đè rail phải
      if (sy - it.h < safeTop || sy + pinH > h - safeBottom || sx < -halfW || sx > w + halfW) {
        it.el.style.opacity = '0';
        it.el.style.visibility = 'hidden';
        continue;
      }

      // Kẹp sx gọn trong khung nhìn an toàn để không bao giờ tràn mép trái/phải
      const minCx = safeX + halfW;
      const maxCx = w - safeRight - halfW;
      if (maxCx <= minCx) {
        it.el.style.opacity = '0';
        it.el.style.visibility = 'hidden';
        continue;
      }
      sx = Math.max(minCx, Math.min(maxCx, sx));

      const left = sx - halfW;
      const right = sx + halfW;
      const top = sy - it.h;
      const bottom = sy + pinH;

      let overlap = false;
      for (let i = 0; i < placed.length; i++) {
        const p = placed[i];
        if (left < p.right + gapX && right > p.left - gapX && top < p.bottom + gapY && bottom > p.top - gapY) {
          overlap = true;
          break;
        }
      }
      if (overlap) {
        it.el.style.opacity = '0';
        it.el.style.visibility = 'hidden';
      } else {
        placed.push({ left, right, top, bottom });
        it.el.style.visibility = 'visible';
        it.el.style.opacity = '1';
        it.el.style.transform = `translate3d(${Math.round(sx)}px, ${Math.round(sy)}px, 0) translate(-50%, -100%)`;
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
      (worldData.landmarks || []).filter(l => {
        const matchText = !q || l.name.toLowerCase().includes(q) || l.tile_id.toLowerCase().includes(q);
        const matchCat = activeLandmarkCategory === 'all' || l.category === activeLandmarkCategory;
        return matchText && matchCat;
      }).forEach(l => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'item-btn';
        const ver = getAssetVer(l);
        const st = (l.status === 'ready' || l.glb_ready)
          ? `<span class="badge ver">v${ver}</span><span class="badge ready">1:1 GLB</span>`
          : `<span class="badge ver">v${ver}</span><span class="badge pending">${l.tile_id}</span>`;
        btn.innerHTML = `<span class="item-btn-label">${l.name}</span><span class="item-badges">${st}</span>`;
        btn.addEventListener('click', () => flyTo(l.x, l.z, 1400, (l.ground_y || 0) + 20));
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
        const ver = getAssetVer(m);
        const st = (m.status === 'ready' || m.glb_ready)
          ? `<span class="badge ver">v${ver}</span><span class="badge ready">1:1 GLB</span>`
          : `<span class="badge ver">v${ver}</span><span class="badge pending">${m.parent_tile_id}</span>`;
        btn.innerHTML = `<span class="item-btn-label">${m.title}</span><span class="item-badges">${st}</span>`;
        btn.addEventListener('click', () => flyTo(m.center_x, m.center_z, 1800, Math.max(10, m.ground_y || 10)));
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
        btn.innerHTML = `<span class="item-btn-label">${t.tile_id} (${t.elevation_m.min_y_m.toFixed(0)}..${t.elevation_m.max_y_m.toFixed(0)} m)</span><span class="badge ready">${t.trees_count} cây</span>`;
        btn.addEventListener('click', () => flyTo(t.center_x, t.center_z, 8500, Math.max(20, t.elevation_m.median_y_m)));
        tList.appendChild(btn);
      });
    }
  }

  function setupSearch() {
    const input = document.getElementById('search-input');
    const results = document.getElementById('search-results');
    const searchWrap = document.getElementById('search-wrap');
    if (!input || !results) return;
    input.addEventListener('input', () => {
      const q = input.value.trim().toLowerCase();
      if (!q || !worldData) { results.hidden = true; return; }
      const matches = [];
      (worldData.landmarks || []).forEach(l => {
        if (l.name.toLowerCase().includes(q)) matches.push({ label: l.name, sub: `Địa danh · v${getAssetVer(l)}`, fn: () => flyTo(l.x, l.z, 1400, (l.ground_y || 0) + 20) });
      });
      (worldData.microblocks || []).forEach(m => {
        if (m.title.toLowerCase().includes(q)) matches.push({ label: m.title, sub: `Tiểu khu · v${getAssetVer(m)}`, fn: () => flyTo(m.center_x, m.center_z, 1800, Math.max(10, m.ground_y || 10)) });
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
        b.addEventListener('click', () => {
          m.fn();
          results.hidden = true;
          searchWrap?.classList.remove('mobile-open');
          input.blur();
        });
        results.appendChild(b);
      });
      results.hidden = false;
    });
    document.addEventListener('click', e => {
      if (!e.target.closest('#search-wrap')) results.hidden = true;
    });
  }

  // ==================== INSPECT CARD & GUIDED TOUR ====================
  const inspectCard = document.getElementById('inspect-card');
  const inspectTitle = document.getElementById('inspect-title');
  const inspectSub = document.getElementById('inspect-sub');
  const inspectVerBadge = document.getElementById('inspect-ver-badge');
  const inspectDesc = document.getElementById('inspect-desc');
  const inspectCoords = document.getElementById('inspect-coords');
  let activeInspectTarget = null;

  function hideInspectCard() {
    if (inspectCard) inspectCard.hidden = true;
    activeInspectTarget = null;
  }

  function showInspectCard(point, meta) {
    if (!inspectCard || !point) return;
    const ll = worldToLatLon(point.x, point.z);
    if (meta) {
      if (inspectTitle) inspectTitle.textContent = meta.name || 'Công trình Đà Nẵng';
      if (inspectSub) inspectSub.textContent = meta.sub || 'Bản sao số 3D';
      if (inspectVerBadge) {
        inspectVerBadge.textContent = `v${meta.ver || 17}`;
        inspectVerBadge.hidden = false;
      }
      if (inspectDesc) {
        inspectDesc.textContent = meta.desc || '';
        inspectDesc.hidden = !meta.desc;
      }
    } else {
      if (inspectTitle) inspectTitle.textContent = 'Điểm địa hình Đà Nẵng';
      if (inspectSub) inspectSub.textContent = 'Bản sao số 3D · 2.400 km²';
      if (inspectVerBadge) inspectVerBadge.hidden = true;
      if (inspectDesc) inspectDesc.hidden = true;
    }
    if (inspectCoords) {
      inspectCoords.textContent = `${ll.lat.toFixed(4)}°N, ${ll.lon.toFixed(4)}°E · Cao độ ${point.y.toFixed(1)} m`;
    }
    activeInspectTarget = { point: point.clone(), meta: meta || null };
    inspectCard.hidden = false;
  }

  function handleSingleCanvasClick(cx, cy) {
    const hit = pickWorldPoint(cx, cy);
    if (!hit) {
      hideInspectCard();
      return;
    }
    const meta = (hit.mesh && hit.mesh.userData && hit.mesh.userData.meta) ? hit.mesh.userData.meta : null;
    showInspectCard(hit.point, meta);
  }

  let tourActive = false;
  let tourIndex = 0;
  let tourElapsed = 0;
  const tourBtn = document.getElementById('tour-btn');
  const tourStatusPill = document.getElementById('tour-status-pill');
  const tourStatusText = document.getElementById('tour-status-text');

  function updateTourBanner(preset, idx, total) {
    if (tourStatusText && preset) {
      tourStatusText.textContent = `Tham quan (${idx + 1}/${total}): ${preset.label}`;
    }
  }

  function startTour() {
    const presets = worldData && Array.isArray(worldData.camera_presets) ? worldData.camera_presets : [];
    if (!presets.length) return;
    tourActive = true;
    tourIndex = 0;
    tourElapsed = 0;
    tourBtn?.classList.add('active');
    if (tourStatusPill) tourStatusPill.hidden = false;
    const p = presets[tourIndex];
    updateTourBanner(p, tourIndex, presets.length);
    flyTo(p.x, p.z, p.dist, p.y, p.pitch, p.yaw);
  }

  function stopTour() {
    if (!tourActive) return;
    tourActive = false;
    tourBtn?.classList.remove('active');
    if (tourStatusPill) tourStatusPill.hidden = true;
  }

  function toggleTour() {
    if (tourActive) stopTour();
    else startTour();
  }

  function setStudioPanelOpen(open) {
    if (!controlPanel) return;
    controlPanel.classList.toggle('collapsed', !open);
    document.body.classList.toggle('panel-open', Boolean(open));
    togglePanelBtn?.classList.toggle('active', Boolean(open));
  }

  const flypadInput = { x: 0, y: 0, v: 0 };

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
    togglePanelBtn?.addEventListener('click', () => setStudioPanelOpen(controlPanel?.classList.contains('collapsed')));
    document.getElementById('panel-close-mobile')?.addEventListener('click', () => setStudioPanelOpen(false));
    document.getElementById('reset-cam-btn')?.addEventListener('click', () => { stopTour(); flyToPreset('overview'); });
    tourBtn?.addEventListener('click', toggleTour);
    document.getElementById('tour-stop-btn')?.addEventListener('click', stopTour);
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

    // Mobile search open/close
    const searchWrap = document.getElementById('search-wrap');
    const searchInput = document.getElementById('search-input');
    document.getElementById('mobile-search-btn')?.addEventListener('click', () => {
      searchWrap?.classList.add('mobile-open');
      setTimeout(() => searchInput?.focus(), 30);
    });
    document.getElementById('search-close-btn')?.addEventListener('click', () => {
      searchWrap?.classList.remove('mobile-open');
      const sr = document.getElementById('search-results');
      if (sr) sr.hidden = true;
      searchInput?.blur();
    });

    // Mobile sheet drag handle
    const sheetHandle = document.getElementById('sheet-drag-handle');
    if (sheetHandle && controlPanel) {
      let handleDownY = 0;
      let handleDownAt = 0;
      let handleActive = false;
      sheetHandle.addEventListener('pointerdown', e => {
        handleActive = true;
        handleDownY = e.clientY;
        handleDownAt = performance.now();
        sheetHandle.setPointerCapture?.(e.pointerId);
      });
      sheetHandle.addEventListener('pointerup', e => {
        if (!handleActive) return;
        handleActive = false;
        const dy = e.clientY - handleDownY;
        const dtMs = performance.now() - handleDownAt;
        if (dy > 42 || (Math.abs(dy) < 10 && dtMs < 260)) {
          setStudioPanelOpen(false);
        }
      });
      sheetHandle.addEventListener('pointercancel', () => { handleActive = false; });
    }

    // Inspect Card buttons
    document.getElementById('inspect-close-btn')?.addEventListener('click', hideInspectCard);
    document.getElementById('inspect-fly-btn')?.addEventListener('click', () => {
      if (!activeInspectTarget) return;
      const { point, meta } = activeInspectTarget;
      if (meta && typeof meta.x === 'number') {
        flyTo(meta.x, meta.z, meta.dist || 1400, meta.y || point.y);
      } else {
        flyTo(point.x, point.z, Math.max(420, Math.min(2400, camState.dist * 0.45)), point.y);
      }
    });
    document.getElementById('inspect-measure-btn')?.addEventListener('click', () => {
      if (!activeInspectTarget) return;
      const pt = activeInspectTarget.point.clone();
      if (!measureActive) toggleMeasureMode();
      clearMeasure();
      addMeasurePoint(pt);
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
      btn.addEventListener('click', () => { stopTour(); flyToPreset(btn.dataset.preset); });
    });

    const timeSlider = document.getElementById('time-slider');
    const timeValue = document.getElementById('time-value');
    const fogSlider = document.getElementById('fog-slider');
    const fogVal = document.getElementById('fog-val');
    const nightSlider = document.getElementById('night-slider');
    const nightVal = document.getElementById('night-val');
    const timelapseBtn = document.getElementById('timelapse-btn');
    const dampingSlider = document.getElementById('damping-slider');
    const dampingVal = document.getElementById('damping-val');
    const exposureSlider = document.getElementById('exposure-slider');
    const exposureVal = document.getElementById('exposure-val');

    function syncTimeDisplay(mins, fog, night) {
      const m = ((Math.round(mins) % 1440) + 1440) % 1440;
      if (timeSlider) timeSlider.value = m;
      if (timeValue) timeValue.textContent = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
      if (fogSlider) fogSlider.value = fog;
      if (fogVal) fogVal.textContent = `${fog}%`;
      if (nightSlider) nightSlider.value = night;
      if (nightVal) nightVal.textContent = `${night}%`;
    }

    function applyMood(mins, fog, night, forceEnv) {
      currentMinutes = ((mins % 1440) + 1440) % 1440;
      currentFogPct = fog;
      currentNightFactor = night / 100;
      syncTimeDisplay(currentMinutes, fog, night);
      updateAtmosphere(Boolean(forceEnv));
    }

    document.querySelectorAll('.dock-mood-btn, .preset-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const mins = Number(btn.dataset.minutes);
        const fog = Number(btn.dataset.fog);
        const night = Number(btn.dataset.night);
        manualNightOverride = false;
        document.querySelectorAll('.dock-mood-btn, .preset-btn').forEach(x => {
          x.classList.toggle('active', Number(x.dataset.minutes) === mins && Number(x.dataset.night) === night);
        });
        applyMood(mins, fog, night, true);
      });
    });

    timeSlider?.addEventListener('input', () => {
      applyMood(Number(timeSlider.value), Number(fogSlider?.value || 12), Number(nightSlider?.value || 0), false);
    });
    fogSlider?.addEventListener('input', () => {
      applyMood(Number(timeSlider?.value || 600), Number(fogSlider.value), Number(nightSlider?.value || 0), false);
    });
    nightSlider?.addEventListener('input', () => {
      manualNightOverride = true;
      applyMood(Number(timeSlider?.value || 600), Number(fogSlider?.value || 12), Number(nightSlider.value), false);
    });

    timelapseBtn?.addEventListener('click', () => {
      timelapseActive = !timelapseActive;
      if (timelapseActive) manualNightOverride = false;
      timelapseBtn.classList.toggle('active', timelapseActive);
      timelapseBtn.textContent = timelapseActive ? '⏸ Dừng tua' : '▶ Tua ngày đêm';
    });

    dampingSlider?.addEventListener('input', () => {
      const val = Number(dampingSlider.value);
      const norm = Math.max(0, Math.min(1, (val - 20) / 80));
      camState.dampingRate = 4.5 + norm * 11.54;
      camState.damping = 0.06 + norm * 0.16;
      if (dampingVal) dampingVal.textContent = val < 45 ? 'Mượt êm' : val <= 80 ? 'Chuẩn' : 'Nhạy';
    });

    exposureSlider?.addEventListener('input', () => {
      const val = Number(exposureSlider.value);
      manualExposure = val;
      renderer.toneMappingExposure = val;
      if (exposureVal) exposureVal.textContent = val.toFixed(2);
    });

    document.querySelectorAll('input[data-layer]').forEach(cb => {
      cb.addEventListener('change', () => {
        const k = cb.dataset.layer;
        layerVisible[k] = cb.checked;
        if (groups[k]) groups[k].visible = cb.checked;
      });
    });

    // Quality tier 2-way sync (#quality-popover <-> #quality-tier-select) & shadow resolution
    const perfBtn = document.getElementById('perf-pill-btn');
    const perfPop = document.getElementById('quality-popover');
    const qualitySelect = document.getElementById('quality-tier-select');
    const adaptiveDprCb = document.getElementById('toggle-adaptive-dpr');
    const tierShortNames = { auto: 'Tự động', ultra: 'Ultra', balanced: 'Cân bằng', mobile: 'Mượt' };

    function applyQualityTier(tier) {
      qualityState.tier = tier || 'auto';
      document.querySelectorAll('.q-opt').forEach(o => o.classList.toggle('active', o.dataset.tier === qualityState.tier));
      if (qualitySelect && qualitySelect.value !== qualityState.tier) qualitySelect.value = qualityState.tier;
      if (qualityPillLabel) qualityPillLabel.textContent = tierShortNames[qualityState.tier] || qualityState.tier;

      const maxTex = (renderer.capabilities && renderer.capabilities.maxTextureSize) || 2048;
      const targetShadow = (qualityState.tier === 'ultra' && maxTex >= 4096) ? 4096 : (deviceProfile.isMobile ? 1024 : 2048);
      if (sunLight.shadow.mapSize.x !== targetShadow) {
        sunLight.shadow.mapSize.set(targetShadow, targetShadow);
        if (sunLight.shadow.map) {
          sunLight.shadow.map.dispose();
          sunLight.shadow.map = null;
        }
        shadowDirty = true;
      }
      if (shadowResLabel) shadowResLabel.textContent = `Bóng đổ thực ${targetShadow}px`;
      setRendererDprIfNeeded(getTargetBaseDpr(), true);
    }

    perfBtn?.addEventListener('click', e => {
      e.stopPropagation();
      if (perfPop) perfPop.hidden = !perfPop.hidden;
    });
    document.querySelectorAll('.q-opt').forEach(opt => {
      opt.addEventListener('click', () => {
        applyQualityTier(opt.dataset.tier);
        if (perfPop) perfPop.hidden = true;
      });
    });
    qualitySelect?.addEventListener('change', () => applyQualityTier(qualitySelect.value));
    adaptiveDprCb?.addEventListener('change', () => {
      qualityState.adaptiveDpr = Boolean(adaptiveDprCb.checked);
      setRendererDprIfNeeded(getTargetBaseDpr(), true);
    });
    document.addEventListener('click', e => {
      if (perfPop && !perfPop.hidden && !e.target.closest('.quality-pill-wrap')) {
        perfPop.hidden = true;
      }
    });

    // Virtual Flypad (Joystick 2D + Vertical buttons)
    const flypadBtn = document.getElementById('flypad-toggle-btn');
    const virtualFlypad = document.getElementById('virtual-flypad');
    const joyZone = document.getElementById('joy-move-zone');
    const joyKnob = document.getElementById('joy-move-knob');
    const joyUpBtn = document.getElementById('joy-up-btn');
    const joyDownBtn = document.getElementById('joy-down-btn');

    flypadBtn?.addEventListener('click', () => {
      if (!virtualFlypad) return;
      const nextOpen = virtualFlypad.hidden;
      virtualFlypad.hidden = !nextOpen;
      flypadBtn.classList.toggle('active', nextOpen);
      document.body.classList.toggle('flypad-open', nextOpen);
    });

    if (joyZone && joyKnob) {
      let joyActiveId = null;
      const maxR = 34;
      const updateJoy = (clientX, clientY) => {
        const rect = joyZone.getBoundingClientRect();
        const cx = rect.left + rect.width * 0.5;
        const cy = rect.top + rect.height * 0.5;
        let dx = clientX - cx;
        let dy = clientY - cy;
        const dist = Math.hypot(dx, dy);
        if (dist > maxR) {
          dx = (dx / dist) * maxR;
          dy = (dy / dist) * maxR;
        }
        joyKnob.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
        flypadInput.x = dx / maxR;
        flypadInput.y = dy / maxR;
        noteUserInput();
      };
      const resetJoy = () => {
        joyActiveId = null;
        joyKnob.style.transform = 'translate3d(0px, 0px, 0)';
        flypadInput.x = 0;
        flypadInput.y = 0;
      };
      joyZone.addEventListener('pointerdown', e => {
        e.stopPropagation();
        joyActiveId = e.pointerId;
        joyZone.setPointerCapture?.(e.pointerId);
        updateJoy(e.clientX, e.clientY);
      });
      joyZone.addEventListener('pointermove', e => {
        if (joyActiveId !== e.pointerId) return;
        updateJoy(e.clientX, e.clientY);
      });
      joyZone.addEventListener('pointerup', e => { if (joyActiveId === e.pointerId) resetJoy(); });
      joyZone.addEventListener('pointercancel', resetJoy);
    }

    const bindVertBtn = (btn, dir) => {
      if (!btn) return;
      btn.addEventListener('pointerdown', e => { e.stopPropagation(); flypadInput.v = dir; noteUserInput(); });
      btn.addEventListener('pointerup', () => { if (flypadInput.v === dir) flypadInput.v = 0; });
      btn.addEventListener('pointercancel', () => { if (flypadInput.v === dir) flypadInput.v = 0; });
      btn.addEventListener('pointerleave', () => { if (flypadInput.v === dir) flypadInput.v = 0; });
    };
    bindVertBtn(joyUpBtn, 1);
    bindVertBtn(joyDownBtn, -1);

    // Category filter chips
    document.querySelectorAll('#landmark-category-chips .cat-chip').forEach(chip => {
      chip.addEventListener('click', () => {
        document.querySelectorAll('#landmark-category-chips .cat-chip').forEach(c => {
          c.classList.remove('active');
          c.setAttribute('aria-selected', 'false');
        });
        chip.classList.add('active');
        chip.setAttribute('aria-selected', 'true');
        activeLandmarkCategory = chip.dataset.cat || 'all';
        buildPlacesLists(document.getElementById('places-filter-input')?.value || '');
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

  function computeAutoNightForMinutes(mins) {
    if (mins >= 1050 && mins <= 1140) return ((mins - 1050) / 90) * 95;
    if (mins > 1140 || mins < 285) return 95;
    if (mins >= 285 && mins <= 375) return (1 - (mins - 285) / 90) * 95;
    return 0;
  }

  function animate(now) {
    requestAnimationFrame(animate);
    const dt = Math.min(0.08, (now - lastFrameAt) / 1000);
    lastFrameAt = now;
    const elapsedSec = now * 0.001;

    // Timelapse auto-advance
    if (timelapseActive) {
      currentMinutes = (currentMinutes + 42 * dt) % 1440;
      if (!manualNightOverride) {
        currentNightFactor = computeAutoNightForMinutes(currentMinutes) / 100;
      }
      const ts = document.getElementById('time-slider');
      const tv = document.getElementById('time-value');
      const ns = document.getElementById('night-slider');
      const nv = document.getElementById('night-val');
      const mRound = Math.floor(currentMinutes) % 1440;
      const nPct = Math.round(currentNightFactor * 100);
      if (ts) ts.value = mRound;
      if (tv) tv.textContent = `${String(Math.floor(mRound / 60)).padStart(2, '0')}:${String(mRound % 60).padStart(2, '0')}`;
      if (ns) ns.value = nPct;
      if (nv) nv.textContent = `${nPct}%`;
      updateAtmosphere(false);
    }

    // Guided Tour advance
    if (tourActive && worldData && Array.isArray(worldData.camera_presets) && worldData.camera_presets.length) {
      if (!camState.flyAnim) {
        tourElapsed += dt;
        if (tourElapsed >= 4.4) {
          tourElapsed = 0;
          const presets = worldData.camera_presets;
          tourIndex = (tourIndex + 1) % presets.length;
          const p = presets[tourIndex];
          updateTourBanner(p, tourIndex, presets.length);
          flyTo(p.x, p.z, p.dist, p.y, p.pitch, p.yaw);
        }
      }
    }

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
      if (u >= 1) camState.flyAnim = null;
    } else {
      // WASD + Virtual Flypad movement
      const speed = Math.max(20, camState.dist * 0.65) * dt;
      const fx = -Math.sin(camState.yaw);
      const fz = -Math.cos(camState.yaw);
      const rx = Math.cos(camState.yaw);
      const rz = -Math.sin(camState.yaw);
      if (pressedKeys.has('w') || pressedKeys.has('arrowup')) { camState.goalTarget.x += fx * speed; camState.goalTarget.z += fz * speed; noteUserInput(); }
      if (pressedKeys.has('s') || pressedKeys.has('arrowdown')) { camState.goalTarget.x -= fx * speed; camState.goalTarget.z -= fz * speed; noteUserInput(); }
      if (pressedKeys.has('a') || pressedKeys.has('arrowleft')) { camState.goalTarget.x -= rx * speed; camState.goalTarget.z -= rz * speed; noteUserInput(); }
      if (pressedKeys.has('d') || pressedKeys.has('arrowright')) { camState.goalTarget.x += rx * speed; camState.goalTarget.z += rz * speed; noteUserInput(); }
      if (Math.abs(flypadInput.x) > 0.04 || Math.abs(flypadInput.y) > 0.04) {
        camState.goalTarget.x += (rx * flypadInput.x - fx * flypadInput.y) * speed * 1.15;
        camState.goalTarget.z += (rz * flypadInput.x - fz * flypadInput.y) * speed * 1.15;
        noteUserInput();
      }
      if (flypadInput.v !== 0) {
        camState.goalDist = Math.max(70, Math.min(58000, camState.goalDist * (1 - flypadInput.v * dt * 0.85)));
        noteUserInput();
      }
      clampTargetBounds(camState.goalTarget);

      const dF = 1 - Math.exp(-camState.dampingRate * dt);
      camState.target.lerp(camState.goalTarget, dF);
      camState.dist += (camState.goalDist - camState.dist) * dF;
      camState.yaw += (camState.goalYaw - camState.yaw) * dF;
      camState.pitch += (camState.goalPitch - camState.pitch) * dF;
      if (camState.target.distanceTo(camState.goalTarget) > 0.5 || Math.abs(camState.dist - camState.goalDist) > 0.5) {
        isMoving = true;
      }
    }

    const interactingNow = isPointerDragging || (now - lastInputAt < 220);
    document.body.classList.toggle('is-interacting', interactingNow);
    const baseDpr = getTargetBaseDpr();
    setRendererDprIfNeeded(interactingNow ? getInteractiveDpr(baseDpr) : baseDpr, false);

    if (skyObj && typeof skyObj.update === 'function') {
      skyObj.update(currentSunDir, currentMoodState, elapsedSec);
    }
    if (seaObj && typeof seaObj.update === 'function' && layerVisible.water) {
      seaObj.update(elapsedSec, currentSunDir, currentMoodState, camera.position);
    }
    if (mistObj && typeof mistObj.update === 'function') {
      mistObj.update(elapsedSec, currentSunDir, currentMoodState);
    }

    applyCameraTransform(isMoving);
    updateLandmarkLabels();
    renderer.render(scene, camera);

    if (now - lastStreamCheck > 420) {
      lastStreamCheck = now;
      scheduleTileStreaming();
      scheduleHeroStreaming();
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
      if (fpsBadge) fpsBadge.textContent = fps >= 1 ? `${fps} FPS` : '-- FPS';
      if (perfDot) perfDot.className = `perf-dot ${fps >= 45 ? 'good' : fps >= 20 ? 'mid' : fps >= 1 ? 'low' : 'idle'}`;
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
    labelEntries.forEach(it => { it.w = 0; });
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    setRendererDprIfNeeded(getTargetBaseDpr(), true);
  });

  function updateVersionStat() {
    const elVer = document.getElementById('stat-version');
    if (!elVer || !worldData) return;
    const vers = [];
    (worldData.landmarks || []).forEach(l => { const v = getAssetVer(l); if (v) vers.push(v); });
    (worldData.microblocks || []).forEach(m => { const v = getAssetVer(m); if (v) vers.push(v); });
    if (vers.length) {
      const mn = Math.min(...vers);
      const mx = Math.max(...vers);
      elVer.textContent = mn === mx ? `v${mx}` : `v${mn}–v${mx}`;
    }
  }

  // Telemetry gọn cho kiểm định tự động
  window.__DANANG_VIEWER__ = {
    get loadedTilesCount() { return loadedTiles.size; },
    get loadedLandmarksCount() { return loadedLandmarks.size; },
    get loadedMicroblocksCount() { return loadedMicroblocks.size; },
    get totalTrees() { return totalTreesRendered; },
  };

  // Khởi chạy
  bindUI();
  updateAtmosphere(true);
  fetch('./api/world-index.json?v=' + Date.now())
    .then(r => r.json())
    .then(data => {
      worldData = data;
      updateVersionStat();
      buildActiveCutouts();
      buildMinimap();
      buildGridWireframes();
      buildLandmarkLabels();
      buildPlacesLists();
      loadSeaSurface();
      flyToPreset('overview');
      scheduleTileStreaming();
      scheduleHeroStreaming();
      updateStatsUI();
      requestAnimationFrame(animate);
    })
    .catch(err => {
      if (subtitleEl) subtitleEl.textContent = 'Lỗi tải dữ liệu Đà Nẵng 3D: ' + err.message;
    });
})();
