import * as THREE from 'three';
import type {WeatherCondition, WeatherMode} from '../types/driving';

export interface WeatherFrameState {
  condition: WeatherCondition;
  wetness: number;
  snowAmount: number;
  fogDensityBoost: number;
  skyDarken: number;
  sunDim: number;
  lightningFlash: number;
  thunderTriggered: boolean;
  tireGripMult: number;
}

export interface WeatherSystem {
  root: THREE.Group;
  update: (
    dt: number,
    elapsed: number,
    mode: WeatherMode,
    focusX: number,
    focusY: number,
    focusZ: number,
    isIndoors: boolean
  ) => WeatherFrameState;
  dispose: () => void;
}

const AUTO_SEQUENCE: WeatherCondition[] = [
  'clear',
  'fog',
  'rain',
  'storm',
  'rain',
  'clear',
  'snow',
];

const RAIN_COUNT = 1500;
const SNOW_COUNT = 850;
const VOLUME_HALF_XZ = 28;
const VOLUME_HEIGHT = 28;

const _dummy = new THREE.Object3D();

export function createWeatherSystem(): WeatherSystem {
  const root = new THREE.Group();

  const rainGeo = new THREE.BoxGeometry(0.026, 0.95, 0.026);
  const rainMat = new THREE.MeshBasicMaterial({
    color: 0xcbe4ff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const rainMesh = new THREE.InstancedMesh(rainGeo, rainMat, RAIN_COUNT);
  rainMesh.frustumCulled = false;
  rainMesh.visible = false;

  const snowGeo = new THREE.OctahedronGeometry(0.075, 0);
  const snowMat = new THREE.MeshBasicMaterial({
    color: 0xf8fafc,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const snowMesh = new THREE.InstancedMesh(snowGeo, snowMat, SNOW_COUNT);
  snowMesh.frustumCulled = false;
  snowMesh.visible = false;

  root.add(rainMesh, snowMesh);

  // Typed particle offsets inside wrapping box [-VOLUME_HALF_XZ, VOLUME_HALF_XZ]
  const rainX = new Float32Array(RAIN_COUNT);
  const rainY = new Float32Array(RAIN_COUNT);
  const rainZ = new Float32Array(RAIN_COUNT);
  const rainSpeed = new Float32Array(RAIN_COUNT);
  for (let i = 0; i < RAIN_COUNT; i++) {
    rainX[i] = (Math.random() * 2 - 1) * VOLUME_HALF_XZ;
    rainY[i] = Math.random() * VOLUME_HEIGHT;
    rainZ[i] = (Math.random() * 2 - 1) * VOLUME_HALF_XZ;
    rainSpeed[i] = 24 + Math.random() * 10;
  }

  const snowX = new Float32Array(SNOW_COUNT);
  const snowY = new Float32Array(SNOW_COUNT);
  const snowZ = new Float32Array(SNOW_COUNT);
  const snowSpeed = new Float32Array(SNOW_COUNT);
  const snowPhase = new Float32Array(SNOW_COUNT);
  for (let i = 0; i < SNOW_COUNT; i++) {
    snowX[i] = (Math.random() * 2 - 1) * VOLUME_HALF_XZ;
    snowY[i] = Math.random() * VOLUME_HEIGHT;
    snowZ[i] = (Math.random() * 2 - 1) * VOLUME_HALF_XZ;
    snowSpeed[i] = 2.4 + Math.random() * 1.8;
    snowPhase[i] = Math.random() * Math.PI * 2;
  }

  let rainIntensity = 0;
  let snowIntensity = 0;
  let fogBlend = 0;
  let skyDarken = 0;
  let sunDim = 0;
  let wetness = 0;
  let snowAmount = 0;
  let lightningFlash = 0;
  let nextLightningIn = 5.5 + Math.random() * 6.5;

  const wrapCoord = (val: number, center: number, halfSpan: number): number => {
    const span = halfSpan * 2;
    let rel = (val - (center - halfSpan)) % span;
    if (rel < 0) rel += span;
    return center - halfSpan + rel;
  };

  const resolveAutoCondition = (elapsed: number): WeatherCondition => {
    if (elapsed < 22) return 'clear';
    const slot = Math.floor((elapsed - 22) / 38) % AUTO_SEQUENCE.length;
    return AUTO_SEQUENCE[slot];
  };

  const update = (
    dt: number,
    elapsed: number,
    mode: WeatherMode,
    focusX: number,
    focusY: number,
    focusZ: number,
    isIndoors: boolean
  ): WeatherFrameState => {
    const condition: WeatherCondition =
      mode === 'auto' ? resolveAutoCondition(elapsed) : mode;

    const targetRain =
      condition === 'storm' ? 1.0 : condition === 'rain' ? 0.72 : 0;
    const targetSnow = condition === 'snow' ? 1.0 : 0;
    const targetFog =
      condition === 'fog'
        ? 1.0
        : condition === 'storm'
          ? 0.45
          : condition === 'rain'
            ? 0.25
            : condition === 'snow'
              ? 0.28
              : 0;
    const targetDark =
      condition === 'storm'
        ? 0.65
        : condition === 'rain'
          ? 0.36
          : condition === 'fog'
            ? 0.2
            : condition === 'snow'
              ? 0.14
              : 0;
    const targetSunDim =
      condition === 'storm'
        ? 0.72
        : condition === 'rain'
          ? 0.45
          : condition === 'fog'
            ? 0.38
            : condition === 'snow'
              ? 0.3
              : 0;

    const blendFast = 1 - Math.exp(-1.4 * dt);
    rainIntensity += (targetRain - rainIntensity) * blendFast;
    snowIntensity += (targetSnow - snowIntensity) * blendFast;
    fogBlend += (targetFog - fogBlend) * blendFast;
    skyDarken += (targetDark - skyDarken) * blendFast;
    sunDim += (targetSunDim - sunDim) * blendFast;

    const wetnessRate = targetRain > 0.1 ? 0.35 : -0.14;
    wetness = Math.max(
      0,
      Math.min(1, wetness + wetnessRate * dt * (targetRain > 0.1 ? targetRain : 1))
    );
    const snowRate = targetSnow > 0.1 ? 0.28 : -0.22;
    snowAmount = Math.max(0, Math.min(1, snowAmount + snowRate * dt));

    // Storm lightning & thunder trigger
    let thunderTriggered = false;
    if (condition === 'storm') {
      nextLightningIn -= dt;
      if (nextLightningIn <= 0) {
        lightningFlash = 1.0;
        thunderTriggered = true;
        nextLightningIn = 7 + Math.random() * 7;
      }
    } else {
      nextLightningIn = Math.min(nextLightningIn, 4.5);
    }
    lightningFlash *= Math.exp(-8.5 * dt);
    if (lightningFlash < 0.005) lightningFlash = 0;

    if (isIndoors) {
      root.visible = false;
    } else {
      root.visible = true;

      if (rainIntensity > 0.02) {
        rainMesh.visible = true;
        rainMat.opacity = Math.min(0.62, rainIntensity * 0.62);
        const activeCount = Math.max(
          1,
          Math.floor(RAIN_COUNT * Math.min(1, rainIntensity * 1.15))
        );
        rainMesh.count = activeCount;

        const windX = condition === 'storm' ? 4.8 : 1.9;
        const windZ = condition === 'storm' ? 2.4 : 0.8;
        const minY = focusY - 3;

        for (let i = 0; i < activeCount; i++) {
          rainX[i] += windX * dt;
          rainY[i] -= rainSpeed[i] * dt;
          rainZ[i] += windZ * dt;

          if (rainY[i] < 0) {
            rainY[i] += VOLUME_HEIGHT;
          }

          const wx = wrapCoord(rainX[i], focusX, VOLUME_HALF_XZ);
          const wz = wrapCoord(rainZ[i], focusZ, VOLUME_HALF_XZ);
          const wy = minY + rainY[i];

          _dummy.position.set(wx, wy, wz);
          _dummy.rotation.set(windZ * 0.035, 0, -windX * 0.045);
          _dummy.scale.set(
            1,
            condition === 'storm' ? 1.28 : 0.95,
            1
          );
          _dummy.updateMatrix();
          rainMesh.setMatrixAt(i, _dummy.matrix);
        }
        rainMesh.instanceMatrix.needsUpdate = true;
      } else {
        rainMesh.visible = false;
      }

      if (snowIntensity > 0.02) {
        snowMesh.visible = true;
        snowMat.opacity = Math.min(0.85, snowIntensity * 0.85);
        const activeCount = Math.max(
          1,
          Math.floor(SNOW_COUNT * Math.min(1, snowIntensity * 1.15))
        );
        snowMesh.count = activeCount;
        const minY = focusY - 2;

        for (let i = 0; i < activeCount; i++) {
          const ph = snowPhase[i] + elapsed * 1.4;
          snowX[i] += (Math.sin(ph) * 1.35 + 0.6) * dt;
          snowY[i] -= snowSpeed[i] * dt;
          snowZ[i] += Math.cos(ph * 0.8) * 1.1 * dt;

          if (snowY[i] < 0) {
            snowY[i] += VOLUME_HEIGHT;
          }

          const wx = wrapCoord(snowX[i], focusX, VOLUME_HALF_XZ);
          const wz = wrapCoord(snowZ[i], focusZ, VOLUME_HALF_XZ);
          const wy = minY + snowY[i];

          _dummy.position.set(wx, wy, wz);
          _dummy.rotation.set(ph * 0.4, ph * 0.6, 0);
          _dummy.scale.setScalar(0.8 + (i % 4) * 0.18);
          _dummy.updateMatrix();
          snowMesh.setMatrixAt(i, _dummy.matrix);
        }
        snowMesh.instanceMatrix.needsUpdate = true;
      } else {
        snowMesh.visible = false;
      }
    }

    const fogDensityBoost = fogBlend * 0.0085;
    const tireGripMult = Math.max(
      0.64,
      1.0 - wetness * 0.24 - snowAmount * 0.3
    );

    return {
      condition,
      wetness,
      snowAmount,
      fogDensityBoost,
      skyDarken,
      sunDim,
      lightningFlash,
      thunderTriggered,
      tireGripMult,
    };
  };

  return {
    root,
    update,
    dispose: () => {
      rainGeo.dispose();
      rainMat.dispose();
      snowGeo.dispose();
      snowMat.dispose();
    },
  };
}
