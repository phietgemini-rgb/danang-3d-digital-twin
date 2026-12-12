/* ============================================================================
 * pbr_studio_engine.js — Đà Nẵng 3D Digital Twin Coastal PBR & IBL Studio
 *  - Procedural Coastal Sky + PMREMGenerator Environment IBL (Mỹ Khê – Sông Hàn)
 *  - Phase-Adaptive ACESFilmic Exposure & Warm/Cool Hemisphere Lighting
 *  - Linear Coastal Depth Fog (Crystal-clear foreground, atmospheric mountains)
 *  - PBR Glass & Metal Tuning for 6 Sông Hàn Bridges & Riverside Skyscrapers
 *  - Authored Night/Sunset Emissive Preservation + Procedural Water Ripples
 * ============================================================================ */
(function () {
  'use strict';

  const BRIDGE_IDS = new Set([
    'cau_rong',
    'cau_tran_thi_ly',
    'cau_song_han',
    'cau_thuan_phuoc',
    'cau_nguyen_van_troi',
    'cau_tuyen_son',
    'cau_vang_bana',
    'cau_vom_don_ca_haivan',
  ]);

  const TOWER_IDS = new Set([
    'novotel_han_river',
    'trung_tam_hanh_chinh_danang',
    'wyndham_soleil_my_khe',
    'hilton_azura_song_han',
    'filmore_the_royal_bach_dang',
    'm_landmark_times_square',
    'furama_ariyana_my_khe',
  ]);

  function clamp01(v) {
    return v < 0 ? 0 : (v > 1 ? 1 : v);
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function createSeamlessWaterNormalTexture() {
    const size = 256;
    const heights = new Float32Array(size * size);
    const twoPi = Math.PI * 2;
    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const h =
          0.34 * Math.sin(twoPi * (u * 3 + v * 2) + 0.4) +
          0.26 * Math.cos(twoPi * (u * 5 - v * 4) + 1.1) +
          0.22 * Math.sin(twoPi * (u * 9 + v * 7) + 2.3) +
          0.18 * Math.cos(twoPi * (u * 14 - v * 11) + 0.7);
        heights[y * size + x] = h;
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(size, size);
    const strength = 0.85;
    for (let y = 0; y < size; y++) {
      const ym = (y - 1 + size) % size;
      const yp = (y + 1) % size;
      for (let x = 0; x < size; x++) {
        const xm = (x - 1 + size) % size;
        const xp = (x + 1) % size;
        const dx = (heights[y * size + xp] - heights[y * size + xm]) * strength;
        const dy = (heights[yp * size + x] - heights[ym * size + x]) * strength;
        let nx = -dx;
        let ny = -dy;
        let nz = 1.0;
        const inv = 1.0 / Math.hypot(nx, ny, nz);
        nx *= inv;
        ny *= inv;
        nz *= inv;
        const p = (y * size + x) * 4;
        img.data[p] = Math.round((nx * 0.5 + 0.5) * 255);
        img.data[p + 1] = Math.round((ny * 0.5 + 0.5) * 255);
        img.data[p + 2] = Math.round((nz * 0.5 + 0.5) * 255);
        img.data[p + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(96, 64);
    tex.encoding = THREE.LinearEncoding;
    return tex;
  }

  function createDanangPbrStudio(renderer, scene, refs) {
    const sunLight = refs.sunLight;
    const hemiLight = refs.hemiLight;
    const skyUniforms = refs.skyUniforms;

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    pmremGenerator.compileEquirectangularShader();

    const envCanvas = document.createElement('canvas');
    envCanvas.width = 256;
    envCanvas.height = 128;
    const envCtx = envCanvas.getContext('2d');
    const envTex = new THREE.CanvasTexture(envCanvas);
    envTex.mapping = THREE.EquirectangularReflectionMapping;
    envTex.encoding = THREE.sRGBEncoding;
    envTex.minFilter = THREE.LinearFilter;
    envTex.magFilter = THREE.LinearFilter;

    let currentEnvRT = null;
    let currentEnvTex = null;
    let lastPmremBucket = '';

    const waterNormalTex = createSeamlessWaterNormalTexture();
    const riverNormalTex = waterNormalTex.clone();
    riverNormalTex.needsUpdate = true;
    riverNormalTex.repeat.set(16, 16);
    const maxAniso = (renderer && renderer.capabilities && renderer.capabilities.getMaxAnisotropy)
      ? Math.min(4, renderer.capabilities.getMaxAnisotropy())
      : 4;
    waterNormalTex.anisotropy = maxAniso;
    riverNormalTex.anisotropy = maxAniso;

    const trackedMaterials = new Set();
    const reflectiveMaterials = new Set();
    const waterMaterials = new Set();
    let seaRefMaterial = null;

    const cTop = new THREE.Color();
    const cHorizon = new THREE.Color();
    const cBottom = new THREE.Color();
    const cSun = new THREE.Color();
    const cHemiSky = new THREE.Color();
    const cHemiGround = new THREE.Color();
    const cSea = new THREE.Color();
    const cAux = new THREE.Color();

    const PALETTES = {
      night: {
        top: new THREE.Color(0x050b18),
        horizon: new THREE.Color(0x10223d),
        bottom: new THREE.Color(0x030812),
        sun: new THREE.Color(0x7aa7e0),
        sunInt: 0.48,
        hemiSky: new THREE.Color(0x1f3f6c),
        hemiGround: new THREE.Color(0x0b1526),
        hemiInt: 0.56,
        sea: new THREE.Color(0x071a2e),
        exposure: 1.14,
      },
      golden: {
        top: new THREE.Color(0x2d548a),
        horizon: new THREE.Color(0xf2a76f),
        bottom: new THREE.Color(0x163952),
        sun: new THREE.Color(0xffb86c),
        sunInt: 1.98,
        hemiSky: new THREE.Color(0xffdfb2),
        hemiGround: new THREE.Color(0x3a4859),
        hemiInt: 0.78,
        sea: new THREE.Color(0x163d57),
        exposure: 1.04,
      },
      day: {
        top: new THREE.Color(0x1e5ca3),
        horizon: new THREE.Color(0xd6ebfa),
        bottom: new THREE.Color(0x11415e),
        sun: new THREE.Color(0xfff4de),
        sunInt: 2.15,
        hemiSky: new THREE.Color(0xd8eeff),
        hemiGround: new THREE.Color(0x4d5e54),
        hemiInt: 0.84,
        sea: new THREE.Color(0x0b4c6e),
        exposure: 1.08,
      },
    };

    function sampleAtmospherePalette(minutes) {
      // Smooth transitions between night, dawn (320..440), day (440..990), sunset (990..1120)
      let pA = PALETTES.day;
      let pB = PALETTES.day;
      let blend = 0;

      if (minutes < 310 || minutes > 1135) {
        pA = PALETTES.night;
        pB = PALETTES.night;
      } else if (minutes < 380) {
        pA = PALETTES.night;
        pB = PALETTES.golden;
        blend = clamp01((minutes - 310) / 70);
      } else if (minutes < 450) {
        pA = PALETTES.golden;
        pB = PALETTES.day;
        blend = clamp01((minutes - 380) / 70);
      } else if (minutes < 980) {
        pA = PALETTES.day;
        pB = PALETTES.day;
      } else if (minutes < 1055) {
        pA = PALETTES.day;
        pB = PALETTES.golden;
        blend = clamp01((minutes - 980) / 75);
      } else {
        pA = PALETTES.golden;
        pB = PALETTES.night;
        blend = clamp01((minutes - 1055) / 80);
      }

      cTop.copy(pA.top).lerp(pB.top, blend);
      cHorizon.copy(pA.horizon).lerp(pB.horizon, blend);
      cBottom.copy(pA.bottom).lerp(pB.bottom, blend);
      cSun.copy(pA.sun).lerp(pB.sun, blend);
      cHemiSky.copy(pA.hemiSky).lerp(pB.hemiSky, blend);
      cHemiGround.copy(pA.hemiGround).lerp(pB.hemiGround, blend);
      cSea.copy(pA.sea).lerp(pB.sea, blend);

      return {
        sunIntensity: lerp(pA.sunInt, pB.sunInt, blend),
        hemiIntensity: lerp(pA.hemiInt, pB.hemiInt, blend),
        exposure: lerp(pA.exposure, pB.exposure, blend),
        isNightLike: minutes < 340 || minutes > 1100,
      };
    }

    function rebuildPMREM(sunDir, isNightLike) {
      const w = envCanvas.width;
      const h = envCanvas.height;
      const skyGrad = envCtx.createLinearGradient(0, 0, 0, h * 0.52);
      skyGrad.addColorStop(0.0, '#' + cTop.getHexString());
      skyGrad.addColorStop(0.68, '#' + cAux.copy(cTop).lerp(cHorizon, 0.55).getHexString());
      skyGrad.addColorStop(1.0, '#' + cHorizon.getHexString());
      envCtx.fillStyle = skyGrad;
      envCtx.fillRect(0, 0, w, h * 0.52);

      const seaGrad = envCtx.createLinearGradient(0, h * 0.50, 0, h);
      seaGrad.addColorStop(0.0, '#' + cHorizon.getHexString());
      seaGrad.addColorStop(0.18, '#' + cSea.getHexString());
      seaGrad.addColorStop(1.0, '#' + cBottom.getHexString());
      envCtx.fillStyle = seaGrad;
      envCtx.fillRect(0, h * 0.50, w, h * 0.50);

      // Solar / lunar specular reflection lobe in IBL equirectangular map
      if (sunDir) {
        const az = Math.atan2(sunDir.z, sunDir.x);
        const u = ((az / (Math.PI * 2)) + 1.0) % 1.0;
        const elev = Math.asin(Math.max(-0.98, Math.min(0.98, sunDir.y)));
        const v = 0.5 - elev / Math.PI;
        const sx = u * w;
        const sy = clamp01(v) * h;
        const rHalo = isNightLike ? 18 : 34;
        const halo = envCtx.createRadialGradient(sx, sy, 1, sx, sy, rHalo);
        if (isNightLike) {
          halo.addColorStop(0.0, 'rgba(200, 224, 255, 0.72)');
          halo.addColorStop(0.4, 'rgba(130, 175, 235, 0.24)');
          halo.addColorStop(1.0, 'rgba(130, 175, 235, 0.0)');
        } else {
          halo.addColorStop(0.0, 'rgba(255, 250, 235, 0.96)');
          halo.addColorStop(0.32, 'rgba(255, 224, 178, 0.45)');
          halo.addColorStop(1.0, 'rgba(255, 210, 160, 0.0)');
        }
        envCtx.fillStyle = halo;
        envCtx.beginPath();
        envCtx.arc(sx, sy, rHalo, 0, Math.PI * 2);
        envCtx.fill();
      }

      envTex.needsUpdate = true;
      const nextRT = pmremGenerator.fromEquirectangular(envTex);
      currentEnvTex = nextRT.texture;
      reflectiveMaterials.forEach(m => {
        if (!m) return;
        const had = Boolean(m.envMap);
        m.envMap = currentEnvTex;
        if (!had) m.needsUpdate = true;
      });
      if (currentEnvRT) {
        currentEnvRT.dispose();
      }
      currentEnvRT = nextRT;
    }

    function updateFogRange(camDist, fogPct) {
      if (!scene.fog || !scene.fog.isFog) {
        scene.fog = new THREE.Fog(cHorizon.getHex(), 2600, 62000);
      }
      scene.fog.color.copy(cHorizon);
      const pct = Math.max(0, Math.min(100, Number(fogPct || 0)));
      if (pct <= 0.5) {
        scene.fog.near = 28000;
        scene.fog.far = 140000;
        return;
      }
      const fogFrac = pct / 100;
      const dist = Math.max(400, Number(camDist || 2200));
      const near = Math.max(1800, Math.min(9800, dist * (1.22 - fogFrac * 0.44)));
      const span = Math.max(14000, 58000 - fogFrac * 38000);
      scene.fog.near = Math.round(near);
      scene.fog.far = Math.round(near + span);
    }

    function applyMaterialLighting(mat, nightFactor, minutes) {
      if (!mat || !mat.userData) return;
      const isNightWindow = minutes < 340 || minutes > 1065;
      const effNight = Math.max(nightFactor, isNightWindow ? 0.55 : 0.0);
      const goldenGlow = (minutes >= 985 && minutes <= 1120) || (minutes >= 325 && minutes <= 425) ? 0.35 : 0.0;
      const glowDrive = Math.max(effNight, goldenGlow);

      if (mat.userData._authoredEmissive) {
        const baseInt = mat.userData._baseEmissiveIntensity || 1.0;
        const dayFloor = mat.userData._dayEmissiveFloor || 0.12;
        const nightPeak = mat.userData._nightEmissivePeak || 1.55;
        mat.emissiveIntensity = baseInt * lerp(dayFloor, nightPeak, glowDrive);
      } else if (mat.userData._nightGlowColor && mat.emissive) {
        mat.emissive.copy(mat.userData._nightGlowColor);
        mat.emissiveIntensity = effNight * (mat.userData._nightGlowMax || 0.35);
      }
    }

    function enhanceWaterMaterial(mat, isOceanSea) {
      if (!mat) return;
      if (isOceanSea) seaRefMaterial = mat;
      if (!waterMaterials.has(mat)) {
        waterMaterials.add(mat);
      }
      reflectiveMaterials.add(mat);
      if (currentEnvTex) {
        mat.envMap = currentEnvTex;
      }
      mat.roughness = isOceanSea ? 0.24 : 0.20;
      mat.metalness = isOceanSea ? 0.14 : 0.12;
      if ('envMapIntensity' in mat) mat.envMapIntensity = isOceanSea ? 0.82 : 0.92;
      if (!mat.normalMap) {
        mat.normalMap = isOceanSea ? waterNormalTex : riverNormalTex;
        if (mat.normalScale) {
          mat.normalScale.set(isOceanSea ? 0.16 : 0.12, isOceanSea ? 0.16 : 0.12);
        }
      }
      if (mat.color) mat.color.copy(cSea);
      mat.needsUpdate = true;
    }

    function enhanceMaterial(mat, opts) {
      if (!mat) return;
      const info = opts || {};
      const isLandmark = Boolean(info.isLandmark);
      const isMicroblock = Boolean(info.isMicroblock);
      const assetId = String(info.assetId || '').toLowerCase();
      const meshName = String(info.meshName || '').toUpperCase();
      const matName = String(mat.name || '').toUpperCase();
      const combined = `${matName} ${meshName}`;

      if (combined.includes('TERRAIN') || combined.includes('SKIRT')) {
        return;
      }
      if (combined.includes('TREE') || combined.includes('FOLIAGE') || combined.includes('CANOPY')) {
        return;
      }
      if (combined.includes('WATER') || combined.includes('SEA')) {
        enhanceWaterMaterial(mat, combined.includes('SEA'));
        return;
      }

      if (!mat.userData._pbrUpgraded) {
        mat.userData._pbrUpgraded = true;
        const isBridgeAsset = BRIDGE_IDS.has(assetId);
        const isTowerAsset = TOWER_IDS.has(assetId);
        const hasPbrMap = Boolean(mat.metalnessMap || mat.roughnessMap);

        const targetName = (!matName || /^(MATERIAL|DEFAULT|MAT_\d+)$/.test(matName)) ? `${matName} ${meshName}` : matName;
        const isMatte = /CONCRETE|STONE|GRANITE|PLAZA|PROMENADE|PIER|EARTH|ROCK|SAND|ROOF|TERRACOTTA|BRICK|WOOD|ASPHALT|ROAD|RUBBER|TREE|GRASS|FOLIAGE|FABRIC|PAINT|BUS|CAR|VEHICLE/.test(targetName);
        const isEmissiveName = /EMISSIVE|LED|NEON|SIGN|LAMP|LIGHT|GLOW|FLAME|FIRE|HALO|LIT/.test(targetName);
        const isGlass = !isMatte && !isEmissiveName && (/GLASS|CURTAIN|GLAZING|FACADE_HR|MIRROR/.test(targetName) || (isTowerAsset && /WINDOW/.test(targetName)));
        const isMetal = !isMatte && !isEmissiveName && /GOLD|CHROME|STEEL|ALUMIN|COPPER|BRONZE|METAL|CABLE|HANGER|TUBE/.test(targetName);
        const isRoad = /ROAD|ASPHALT|HIGHWAY|AVENUE/.test(targetName);

        const wantsEnvMap = isGlass || isMetal;
        if (wantsEnvMap) {
          reflectiveMaterials.add(mat);
          if (currentEnvTex) {
            mat.envMap = currentEnvTex;
          }
          if ('envMapIntensity' in mat) {
            if (isGlass) {
              mat.envMapIntensity = Math.max(mat.envMapIntensity || 1.0, 1.72);
            } else {
              mat.envMapIntensity = Math.max(mat.envMapIntensity || 1.0, isBridgeAsset ? 1.65 : 1.50);
            }
          }
          mat.needsUpdate = true;
        }

        if (isGlass) {
          if (!hasPbrMap) {
            mat.metalness = Math.max(mat.metalness || 0, 0.44);
            mat.roughness = Math.min(typeof mat.roughness === 'number' ? mat.roughness : 0.4, 0.18);
          } else if (typeof mat.roughness === 'number') {
            mat.roughness = Math.max(0.14, Math.min(0.86, mat.roughness * 0.85));
          }
        } else if (isMetal) {
          if (!hasPbrMap) {
            mat.metalness = Math.max(mat.metalness || 0, 0.80);
            mat.roughness = Math.min(typeof mat.roughness === 'number' ? mat.roughness : 0.4, 0.26);
          } else if (isBridgeAsset && typeof mat.roughness === 'number') {
            mat.roughness = Math.max(0.16, Math.min(1.0, mat.roughness * 0.92));
          }
        }

        // Preserve authored emissive colors/maps vs synthetic night glow
        const emSum = mat.emissive ? (mat.emissive.r + mat.emissive.g + mat.emissive.b) : 0;
        const authoredName = /EMISSIVE|LED|NEON|SIGN|LAMP|LIGHT|GLOW|FLAME|FIRE|HALO/.test(combined);
        if (mat.emissive && (mat.emissiveMap || emSum > 0.05 || authoredName)) {
          mat.userData._authoredEmissive = true;
          mat.userData._baseEmissiveIntensity = Math.max(0.45, typeof mat.emissiveIntensity === 'number' ? mat.emissiveIntensity : 1.0);
          mat.userData._dayEmissiveFloor = /LED|NEON|SIGN|FLAME|FIRE/.test(combined) ? 0.35 : 0.12;
          mat.userData._nightEmissivePeak = /LED|NEON|SIGN|HALO|FLAME|FIRE/.test(combined) ? 1.85 : isLandmark ? 1.55 : 1.25;
        } else if (mat.emissive) {
          const isFacade = combined.includes('FACADE') || combined.includes('HIGHRISE') || combined.includes('SHOPHOUSE') || combined.includes('APARTMENT') || combined.includes('BLDG');
          if (isFacade) {
            const isHr = combined.includes('FACADE_HR') || combined.includes('HIGHRISE') || isTowerAsset;
            mat.userData._nightGlowColor = new THREE.Color(isHr ? 0xffd28a : 0xffc675);
            mat.userData._nightGlowMax = isLandmark ? 0.48 : isHr ? 0.44 : 0.34;
          } else if (isRoad) {
            mat.userData._nightGlowColor = new THREE.Color(0x7c6848);
            mat.userData._nightGlowMax = 0.08;
          } else if (isBridgeAsset && !isMatte) {
            mat.userData._nightGlowColor = new THREE.Color(0xffd27d);
            mat.userData._nightGlowMax = 0.24;
          }
        }

        trackedMaterials.add(mat);
      }

      applyMaterialLighting(mat, lastNightFactor, lastMinutes);
    }

    let lastMinutes = 600;
    let lastFogPct = 12;
    let lastNightFactor = 0.0;

    function applyAtmosphere(minutes, fogPct, nightFactor, camDist) {
      lastMinutes = Number(minutes);
      lastFogPct = Number(fogPct);
      lastNightFactor = Number(nightFactor);

      const t = lastMinutes / 1440;
      const sunAngle = (t - 0.25) * Math.PI * 2;
      const elev = Math.sin(sunAngle);
      const az = 0.72 + t * 1.4;
      const cosE = Math.cos(Math.max(0.08, elev));
      const dir = new THREE.Vector3(
        Math.cos(az) * cosE,
        Math.max(0.14, elev),
        Math.sin(az) * cosE
      ).normalize();
      sunLight.userData.sunDir = dir;

      const pal = sampleAtmospherePalette(lastMinutes);
      skyUniforms.topColor.value.copy(cTop);
      skyUniforms.horizonColor.value.copy(cHorizon);
      skyUniforms.bottomColor.value.copy(cBottom);
      if (scene.background && scene.background.isColor) {
        scene.background.copy(cHorizon);
      }

      sunLight.color.copy(cSun);
      sunLight.intensity = pal.sunIntensity;
      hemiLight.color.copy(cHemiSky);
      hemiLight.groundColor.copy(cHemiGround);
      hemiLight.intensity = pal.hemiIntensity;
      renderer.toneMappingExposure = pal.exposure;

      updateFogRange(camDist, lastFogPct);

      waterMaterials.forEach(m => {
        if (m && m.color) m.color.copy(cSea);
      });
      if (seaRefMaterial && seaRefMaterial.color) {
        seaRefMaterial.color.copy(cSea);
      }

      trackedMaterials.forEach(m => applyMaterialLighting(m, lastNightFactor, lastMinutes));

      const bucket = `${pal.isNightLike ? 'N' : 'D'}_${Math.round(lastMinutes / 15)}`;
      if (bucket !== lastPmremBucket) {
        lastPmremBucket = bucket;
        rebuildPMREM(dir, pal.isNightLike);
      }
    }

    function tick(dt) {
      const step = Math.min(0.08, dt || 0);
      waterNormalTex.offset.x = (waterNormalTex.offset.x + step * 0.018) % 1.0;
      waterNormalTex.offset.y = (waterNormalTex.offset.y + step * 0.011) % 1.0;
      riverNormalTex.offset.x = (riverNormalTex.offset.x + step * 0.024) % 1.0;
      riverNormalTex.offset.y = (riverNormalTex.offset.y + step * 0.014) % 1.0;
    }

    return {
      applyAtmosphere,
      updateFogRange,
      enhanceMaterial,
      enhanceWaterMaterial,
      tick,
      hasEnvMap: () => Boolean(currentEnvTex),
      getReflectiveCount: () => reflectiveMaterials.size,
    };
  }

  window.DanangPbrStudio = { create: createDanangPbrStudio };
})();
