import * as THREE from 'three';
import {sampleWorldSeedHeight} from '../services/terrainGenerator';
import type {HouseDoorPoint, RoutePlaceLandmark, WorldSeedData} from '../types/driving';
import type {ProceduralTexturePack} from './textures';
import {
  getIntersectionSignalState,
  OPEN_WORLD_CHUNK_SIZE,
} from './trafficSignals';

export interface BuildingAABB {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface OpenWorldLandmarkVisual {
  landmarkId: string;
  group: THREE.Group;
  beacon: THREE.Mesh;
  beam: THREE.Mesh;
  ringMat: THREE.MeshStandardMaterial;
  collected: boolean;
}

export interface DriveThruPoint {
  id: string;
  label: string;
  x: number;
  y: number;
  z: number;
}

export interface OpenWorldManager {
  root: THREE.Group;
  buildingMat: THREE.MeshStandardMaterial;
  lampBulbMat: THREE.MeshStandardMaterial;
  groundMat: THREE.MeshStandardMaterial;
  landmarkGates: OpenWorldLandmarkVisual[];
  updateAround: (playerX: number, playerZ: number) => void;
  syncLandmarks: (landmarks: RoutePlaceLandmark[]) => void;
  resolveCollision: (
    x: number,
    z: number,
    radius: number
  ) => {x: number; z: number; nx: number; nz: number; hit: boolean};
  groundHeightAt: (x: number, z: number) => number;
  getSurfaceAt: (x: number, z: number) => 'road' | 'sidewalk' | 'grass';
  getNearestHouseDoor: (
    x: number,
    z: number,
    maxDist?: number
  ) => (HouseDoorPoint & {dist: number}) | null;
  getNearestDriveThru: (
    x: number,
    z: number,
    maxDist?: number
  ) => (DriveThruPoint & {dist: number}) | null;
  updateEffects: (dt: number, elapsed: number) => void;
  setWetness: (wetness: number) => void;
  dispose: () => void;
}

const CHUNK_SIZE = OPEN_WORLD_CHUNK_SIZE; // 160m x 160m urban/park chunk
const CHUNK_RADIUS = 2; // 5x5 chunk grid = 25 active chunks (800m x 800m draw radius)
const ROAD_WIDTH = 20;

function hash2D(ix: number, iz: number, salt = 0): number {
  let n =
    Math.imul(ix, 374761393) +
    Math.imul(iz, 668265263) +
    Math.imul(salt, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function hashSeedString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 9973;
}

export function openWorldGroundHeight(_x: number, _z: number): number {
  return 0;
}

interface ChunkData {
  key: string;
  cx: number;
  cz: number;
  group: THREE.Group;
  colliders: BuildingAABB[];
  houseDoors: HouseDoorPoint[];
  driveThruPoints: DriveThruPoint[];
  chunkGeometries: THREE.BufferGeometry[];
}

export function createOpenWorldManager(
  textures: ProceduralTexturePack,
  worldSeed?: WorldSeedData
): OpenWorldManager {
  const root = new THREE.Group();
  const chunksGroup = new THREE.Group();
  const landmarksGroup = new THREE.Group();
  root.add(chunksGroup);
  root.add(landmarksGroup);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const loadedTextures: THREE.Texture[] = [];
  let isDisposed = false;

  const seedSalt = hashSeedString(worldSeed?.seedString ?? 'apex-default');
  const terrainBaseY = (x: number, z: number): number =>
    sampleWorldSeedHeight(worldSeed, x, z);

  const getSurfaceAt = (x: number, z: number): 'road' | 'sidewalk' | 'grass' => {
    const cx = Math.round(x / CHUNK_SIZE);
    const cz = Math.round(z / CHUNK_SIZE);
    const lx = x - cx * CHUNK_SIZE;
    const lz = z - cz * CHUNK_SIZE;
    if (Math.abs(lx) <= ROAD_WIDTH * 0.5 || Math.abs(lz) <= ROAD_WIDTH * 0.5) {
      return 'road';
    }
    const sx = lx >= 0 ? 1 : -1;
    const sz = lz >= 0 ? 1 : -1;
    const qHash = hash2D(
      cx * 2 + (sx > 0 ? 1 : 0),
      cz * 2 + (sz > 0 ? 1 : 0),
      seedSalt + 7
    );
    const isPark = qHash < 0.24;
    if (
      isPark &&
      Math.abs(lx) >= 13 &&
      Math.abs(lx) <= 77 &&
      Math.abs(lz) >= 13 &&
      Math.abs(lz) <= 77
    ) {
      return 'grass';
    }
    return 'sidewalk';
  };

  const groundHeightAt = (x: number, z: number): number => {
    const base = terrainBaseY(x, z);
    const surface = getSurfaceAt(x, z);
    if (surface === 'grass') return base + 0.17;
    if (surface === 'sidewalk') return base + 0.14;
    return base + 0.02;
  };

  // Repeat-configured textures for open world streets
  const nsAsphaltMap = textures.asphaltMap.clone();
  nsAsphaltMap.needsUpdate = true;
  nsAsphaltMap.repeat.set(1, 8);

  const ewArmAsphaltMap = textures.asphaltMap.clone();
  ewArmAsphaltMap.needsUpdate = true;
  ewArmAsphaltMap.repeat.set(1, 3.5);

  const nsRoughMap = textures.asphaltRoughnessMap.clone();
  nsRoughMap.needsUpdate = true;
  nsRoughMap.repeat.set(1, 8);

  // Materials
  const groundMat = new THREE.MeshStandardMaterial({
    color: 0x1a2634,
    roughness: 0.94,
    metalness: 0.02,
  });
  const parkTurfMat = new THREE.MeshStandardMaterial({
    color: 0x1b3a2b,
    roughness: 0.92,
    metalness: 0.02,
  });
  const sidewalkMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.86,
    metalness: 0.06,
  });
  const roadNSMat = new THREE.MeshStandardMaterial({
    map: nsAsphaltMap,
    roughnessMap: nsRoughMap,
    roughness: 0.82,
    metalness: 0.05,
  });
  const roadEWArmMat = new THREE.MeshStandardMaterial({
    map: ewArmAsphaltMap,
    roughnessMap: nsRoughMap,
    roughness: 0.82,
    metalness: 0.05,
  });
  const intersectionMat = new THREE.MeshStandardMaterial({
    color: 0x232830,
    roughness: 0.82,
    metalness: 0.05,
  });
  const buildingMat = new THREE.MeshStandardMaterial({
    map: textures.buildingMap,
    emissiveMap: textures.buildingEmissiveMap,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0.55,
    roughness: 0.45,
    metalness: 0.3,
  });

  // Clean architectural materials for towers and residential houses (Satellite texture still drapes ground)
  const texLoader = new THREE.TextureLoader();
  texLoader.setCrossOrigin('anonymous');

  const svBuildingMats: THREE.MeshStandardMaterial[] = [buildingMat];

  const defaultHouseMat = new THREE.MeshStandardMaterial({
    map: textures.houseMap,
    roughness: 0.78,
    metalness: 0.05,
    color: 0xf8fafc,
  });
  materials.push(defaultHouseMat);

  const svHouseMats: THREE.MeshStandardMaterial[] = [defaultHouseMat];

  const houseRoofMat = new THREE.MeshStandardMaterial({
    map: textures.houseRoofMap,
    roughness: 0.85,
    metalness: 0.06,
    color: 0xd6d3d1,
  });

  const trunkMat = new THREE.MeshStandardMaterial({
    color: 0x452b1a,
    roughness: 0.9,
  });
  const foliageMat = new THREE.MeshStandardMaterial({
    color: 0x1e4d2b,
    roughness: 0.82,
    metalness: 0.02,
  });
  const lampPoleMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    metalness: 0.72,
    roughness: 0.35,
  });
  const lampBulbMat = new THREE.MeshStandardMaterial({
    color: 0xfef08a,
    emissive: 0xfde047,
    emissiveIntensity: 1.6,
    roughness: 0.2,
  });
  const crosswalkPaintMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    roughness: 0.72,
    metalness: 0.02,
  });
  const centerLinePaintMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    roughness: 0.7,
    metalness: 0.04,
  });
  const signalHousingMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    metalness: 0.65,
    roughness: 0.35,
  });
  const signalBackplateMat = new THREE.MeshStandardMaterial({
    color: 0xeab308,
    metalness: 0.25,
    roughness: 0.5,
  });
  const hydrantMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    metalness: 0.42,
    roughness: 0.35,
  });
  const signYellowMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    roughness: 0.35,
    metalness: 0.12,
  });

  // McDonald's Brand Materials & Procedural Signage
  const mcdRedMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    roughness: 0.42,
    metalness: 0.1,
  });
  const mcdDarkBrickMat = new THREE.MeshStandardMaterial({
    color: 0x3b1f1a,
    roughness: 0.85,
    metalness: 0.05,
  });
  const mcdGoldMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    emissive: 0xeab308,
    emissiveIntensity: 1.45,
    roughness: 0.25,
    metalness: 0.3,
  });
  const mcdGlassMat = new THREE.MeshStandardMaterial({
    color: 0x7dd3fc,
    emissive: 0xfef08a,
    emissiveIntensity: 0.25,
    transparent: true,
    opacity: 0.72,
    roughness: 0.12,
    metalness: 0.2,
  });
  const mcdDriveThruRingMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    emissive: 0xef4444,
    emissiveIntensity: 1.2,
    roughness: 0.3,
    transparent: true,
    opacity: 0.85,
  });

  const makeMcdSignTex = (title: string, subtitle: string, bg: string, fg: string) => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 256);
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 10;
    ctx.strokeRect(8, 8, 496, 240);
    // Golden Arches 'M'
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 16;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(42, 130);
    ctx.quadraticCurveTo(64, 34, 86, 120);
    ctx.quadraticCurveTo(108, 34, 130, 130);
    ctx.stroke();

    ctx.fillStyle = fg;
    ctx.font = '900 46px Arial, sans-serif';
    ctx.fillText(title, 154, 96);
    ctx.fillStyle = '#fde047';
    ctx.font = 'bold 28px Arial, sans-serif';
    ctx.fillText(subtitle, 154, 146);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 22px Arial, sans-serif';
    ctx.fillText('BIG MAC · FRIES · McFLURRY · DRIVE-THRU 24H', 36, 214);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    loadedTextures.push(tex);
    return tex;
  };

  const mcdSignBoardMat = new THREE.MeshStandardMaterial({
    map: makeMcdSignTex("McDonald's", 'OPEN 24 HOURS', '#b91c1c', '#ffffff'),
    emissive: new THREE.Color(0x450a0a),
    emissiveIntensity: 0.45,
    roughness: 0.35,
  });
  const mcdMenuBoardMat = new THREE.MeshStandardMaterial({
    map: makeMcdSignTex('DRIVE-THRU', 'PRESS E TO ORDER · +350 NITRO', '#1e293b', '#facc15'),
    emissive: new THREE.Color(0x334155),
    emissiveIntensity: 0.55,
    roughness: 0.35,
  });

  // Draped Google Maps Satellite Terrain Surface across WorldSeed bounds
  if (worldSeed) {
    const spanW = Math.max(800, worldSeed.bounds.widthMeters);
    const spanD = Math.max(800, worldSeed.bounds.depthMeters);
    const satGeo = new THREE.PlaneGeometry(spanW, spanD, 63, 63);
    satGeo.rotateX(-Math.PI / 2);
    const pos = satGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vz = pos.getZ(i);
      pos.setY(i, terrainBaseY(vx, vz) - 0.14);
    }
    satGeo.computeVertexNormals();
    geometries.push(satGeo);

    const satMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.94,
      metalness: 0.02,
    });
    materials.push(satMat);

    texLoader.load(
      worldSeed.satelliteImageUrl,
      (tex) => {
        if (isDisposed) {
          tex.dispose();
          return;
        }
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = THREE.ClampToEdgeWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.needsUpdate = true;
        loadedTextures.push(tex);
        satMat.map = tex;
        satMat.color.setHex(0xffffff);
        satMat.needsUpdate = true;
      },
      undefined,
      () => {
        // Keep base terrain color if satellite image load blocked
      }
    );

    const satMesh = new THREE.Mesh(satGeo, satMat);
    satMesh.receiveShadow = true;
    root.add(satMesh);
  }

  // Two checkerboard signal phase buckets
  const makeBulbMat = () =>
    new THREE.MeshStandardMaterial({
      color: 0x111827,
      emissive: 0x000000,
      emissiveIntensity: 0.08,
      roughness: 0.2,
    });
  const signalBuckets = [0, 1].map(() => ({
    nsRed: makeBulbMat(),
    nsYellow: makeBulbMat(),
    nsGreen: makeBulbMat(),
    ewRed: makeBulbMat(),
    ewYellow: makeBulbMat(),
    ewGreen: makeBulbMat(),
    nsPed: makeBulbMat(),
    ewPed: makeBulbMat(),
  }));

  materials.push(
    groundMat,
    parkTurfMat,
    sidewalkMat,
    roadNSMat,
    roadEWArmMat,
    intersectionMat,
    buildingMat,
    houseRoofMat,
    trunkMat,
    foliageMat,
    lampPoleMat,
    lampBulbMat,
    crosswalkPaintMat,
    centerLinePaintMat,
    signalHousingMat,
    signalBackplateMat,
    hydrantMat,
    signYellowMat,
    mcdRedMat,
    mcdDarkBrickMat,
    mcdGoldMat,
    mcdGlassMat,
    mcdDriveThruRingMat,
    mcdSignBoardMat,
    mcdMenuBoardMat,
    ...signalBuckets.flatMap((b) => [
      b.nsRed,
      b.nsYellow,
      b.nsGreen,
      b.ewRed,
      b.ewYellow,
      b.ewGreen,
      b.nsPed,
      b.ewPed,
    ])
  );

  // Shared Geometries
  const ewArmLen = (CHUNK_SIZE - ROAD_WIDTH) * 0.5; // 70m
  const blockPadSize = (CHUNK_SIZE - ROAD_WIDTH) * 0.5; // 70m

  const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  unitBoxGeo.translate(0, 0.5, 0);

  // Pitched 4-sided pyramid hip roof for 2-story residential houses (unit 1x1x1 base)
  const houseRoofGeo = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4);
  houseRoofGeo.rotateY(Math.PI / 4);
  houseRoofGeo.translate(0, 0.5, 0);

  const flatStripeGeo = new THREE.PlaneGeometry(1, 1);
  flatStripeGeo.rotateX(-Math.PI / 2);

  const trunkGeo = new THREE.CylinderGeometry(0.28, 0.42, 3.0, 7);
  trunkGeo.translate(0, 1.5, 0);
  const foliageGeo = new THREE.IcosahedronGeometry(2.35, 1);
  foliageGeo.translate(0, 4.3, 0);

  const poleGeo = new THREE.CylinderGeometry(0.11, 0.16, 6.8, 8);
  poleGeo.translate(0, 3.4, 0);
  const armGeo = new THREE.BoxGeometry(1.7, 0.12, 0.12);
  const bulbGeo = new THREE.BoxGeometry(0.65, 0.14, 0.34);

  // Cantilevered Traffic Signal Geometries
  const trafficPoleGeo = new THREE.CylinderGeometry(0.13, 0.18, 6.4, 8);
  trafficPoleGeo.translate(0, 3.2, 0);
  const trafficArmGeo = new THREE.BoxGeometry(6.7, 0.16, 0.16);
  trafficArmGeo.translate(3.35, 0, 0);
  const signalHeadGeo = new THREE.BoxGeometry(0.54, 1.52, 0.38);
  const signalBackGeo = new THREE.BoxGeometry(0.68, 1.66, 0.08);
  const signalLensGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.12, 12);
  signalLensGeo.rotateX(Math.PI / 2);
  const pedBoxGeo = new THREE.BoxGeometry(0.36, 0.44, 0.3);
  const pedFaceGeo = new THREE.BoxGeometry(0.24, 0.28, 0.06);
  const signPostGeo = new THREE.CylinderGeometry(0.06, 0.07, 2.8, 6);
  signPostGeo.translate(0, 1.4, 0);
  const crossSignBoardGeo = new THREE.BoxGeometry(0.68, 0.68, 0.06);
  crossSignBoardGeo.rotateZ(Math.PI / 4);
  const hydrantGeo = new THREE.CylinderGeometry(0.16, 0.2, 0.78, 8);
  hydrantGeo.translate(0, 0.39, 0);

  const ringGeo = new THREE.TorusGeometry(4.2, 0.24, 12, 36);
  const diamondGeo = new THREE.OctahedronGeometry(1.3, 0);
  const beamGeo = new THREE.CylinderGeometry(0.55, 1.8, 36, 12, 1, true);
  beamGeo.translate(0, 18, 0);

  geometries.push(
    unitBoxGeo,
    houseRoofGeo,
    flatStripeGeo,
    trunkGeo,
    foliageGeo,
    poleGeo,
    armGeo,
    bulbGeo,
    trafficPoleGeo,
    trafficArmGeo,
    signalHeadGeo,
    signalBackGeo,
    signalLensGeo,
    pedBoxGeo,
    pedFaceGeo,
    signPostGeo,
    crossSignBoardGeo,
    hydrantGeo,
    ringGeo,
    diamondGeo,
    beamGeo
  );

  // Helper: creates a plane conformed to world terrain height at (worldX + localOffsetX, worldZ + localOffsetZ)
  const makeTerrainPlane = (
    width: number,
    depth: number,
    segX: number,
    segZ: number,
    worldX: number,
    worldZ: number,
    offsetX: number,
    offsetZ: number,
    yOffset: number,
    rotateYaw90 = false
  ): THREE.BufferGeometry => {
    const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
    geo.rotateX(-Math.PI / 2);
    if (rotateYaw90) {
      geo.rotateY(Math.PI / 2);
    }
    if (worldSeed) {
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i) + offsetX;
        const vz = pos.getZ(i) + offsetZ;
        pos.setY(i, terrainBaseY(worldX + vx, worldZ + vz) + yOffset);
      }
      geo.computeVertexNormals();
    } else {
      geo.translate(0, yOffset, 0);
    }
    return geo;
  };

  const activeChunks = new Map<string, ChunkData>();
  let lastCenterCx = Number.NaN;
  let lastCenterCz = Number.NaN;

  const buildChunk = (cx: number, cz: number): ChunkData => {
    const key = `${cx},${cz}`;
    const group = new THREE.Group();
    const worldX = cx * CHUNK_SIZE;
    const worldZ = cz * CHUNK_SIZE;
    group.position.set(worldX, 0, worldZ);

    const colliders: BuildingAABB[] = [];
    const chunkGeos: THREE.BufferGeometry[] = [];

    // Ground substrate only needed when no Satellite drape covers this chunk, or outside satellite bounds
    const inSatelliteCoverage =
      worldSeed &&
      Math.abs(worldX) <= worldSeed.bounds.widthMeters * 0.45 &&
      Math.abs(worldZ) <= worldSeed.bounds.depthMeters * 0.45;
    if (!inSatelliteCoverage) {
      const groundTileGeo = makeTerrainPlane(
        CHUNK_SIZE,
        CHUNK_SIZE,
        8,
        8,
        worldX,
        worldZ,
        0,
        0,
        -0.02
      );
      chunkGeos.push(groundTileGeo);
      const groundMesh = new THREE.Mesh(groundTileGeo, groundMat);
      groundMesh.receiveShadow = true;
      group.add(groundMesh);
    }

    // North-South & East-West terrain-conformed asphalt avenues
    const nsRoadGeo = makeTerrainPlane(
      ROAD_WIDTH,
      CHUNK_SIZE,
      2,
      16,
      worldX,
      worldZ,
      0,
      0,
      0.015
    );
    const westArmGeo = makeTerrainPlane(
      ROAD_WIDTH,
      ewArmLen,
      2,
      8,
      worldX,
      worldZ,
      -(ROAD_WIDTH * 0.5 + ewArmLen * 0.5),
      0,
      0.018,
      true
    );
    const eastArmGeo = makeTerrainPlane(
      ROAD_WIDTH,
      ewArmLen,
      2,
      8,
      worldX,
      worldZ,
      ROAD_WIDTH * 0.5 + ewArmLen * 0.5,
      0,
      0.018,
      true
    );
    const intersectionGeo = makeTerrainPlane(
      ROAD_WIDTH,
      ROAD_WIDTH,
      4,
      4,
      worldX,
      worldZ,
      0,
      0,
      0.022
    );
    chunkGeos.push(nsRoadGeo, westArmGeo, eastArmGeo, intersectionGeo);

    const nsStrip = new THREE.Mesh(nsRoadGeo, roadNSMat);
    nsStrip.receiveShadow = true;
    group.add(nsStrip);

    const westArm = new THREE.Mesh(westArmGeo, roadEWArmMat);
    westArm.position.set(-(ROAD_WIDTH * 0.5 + ewArmLen * 0.5), 0, 0);
    westArm.receiveShadow = true;
    group.add(westArm);

    const eastArm = new THREE.Mesh(eastArmGeo, roadEWArmMat);
    eastArm.position.set(ROAD_WIDTH * 0.5 + ewArmLen * 0.5, 0, 0);
    eastArm.receiveShadow = true;
    group.add(eastArm);

    const centerSquare = new THREE.Mesh(intersectionGeo, intersectionMat);
    centerSquare.receiveShadow = true;
    group.add(centerSquare);

    // Painted Zebra Crosswalks + Stop Bars + Dashed Yellow Center Lane Lines
    const dummyRoad = new THREE.Object3D();
    const whiteMarkTransforms: THREE.Matrix4[] = [];
    const yellowMarkTransforms: THREE.Matrix4[] = [];

    for (const sideSign of [-1, 1]) {
      for (let s = -3; s <= 3; s++) {
        const cx1 = s * 2.4;
        const cz1 = sideSign * 11.6;
        dummyRoad.position.set(
          cx1,
          terrainBaseY(worldX + cx1, worldZ + cz1) + 0.04,
          cz1
        );
        dummyRoad.rotation.set(0, 0, 0);
        dummyRoad.scale.set(0.95, 1, 3.1);
        dummyRoad.updateMatrix();
        whiteMarkTransforms.push(dummyRoad.matrix.clone());

        const cx2 = sideSign * 11.6;
        const cz2 = s * 2.4;
        dummyRoad.position.set(
          cx2,
          terrainBaseY(worldX + cx2, worldZ + cz2) + 0.04,
          cz2
        );
        dummyRoad.scale.set(3.1, 1, 0.95);
        dummyRoad.updateMatrix();
        whiteMarkTransforms.push(dummyRoad.matrix.clone());
      }
    }

    const stopBars: Array<[number, number, number, number]> = [
      [-4.8, -14.2, 8.6, 0.55],
      [4.8, 14.2, 8.6, 0.55],
      [-14.2, 4.8, 0.55, 8.6],
      [14.2, -4.8, 0.55, 8.6],
    ];
    for (const [sx, sz, sw, sd] of stopBars) {
      dummyRoad.position.set(
        sx,
        terrainBaseY(worldX + sx, worldZ + sz) + 0.04,
        sz
      );
      dummyRoad.rotation.set(0, 0, 0);
      dummyRoad.scale.set(sw, 1, sd);
      dummyRoad.updateMatrix();
      whiteMarkTransforms.push(dummyRoad.matrix.clone());
    }

    for (const armSign of [-1, 1]) {
      for (let d = 19; d <= 75; d += 8) {
        dummyRoad.position.set(
          0,
          terrainBaseY(worldX, worldZ + armSign * d) + 0.04,
          armSign * d
        );
        dummyRoad.rotation.set(0, 0, 0);
        dummyRoad.scale.set(0.24, 1, 3.6);
        dummyRoad.updateMatrix();
        yellowMarkTransforms.push(dummyRoad.matrix.clone());

        dummyRoad.position.set(
          armSign * d,
          terrainBaseY(worldX + armSign * d, worldZ) + 0.04,
          0
        );
        dummyRoad.scale.set(3.6, 1, 0.24);
        dummyRoad.updateMatrix();
        yellowMarkTransforms.push(dummyRoad.matrix.clone());
      }

      for (const edgeSign of [-1, 1]) {
        for (let seg = 20; seg <= 72; seg += 16) {
          const ex = edgeSign * 9.5;
          const ez = armSign * seg;
          dummyRoad.position.set(
            ex,
            terrainBaseY(worldX + ex, worldZ + ez) + 0.04,
            ez
          );
          dummyRoad.rotation.set(0, 0, 0);
          dummyRoad.scale.set(0.2, 1, 15.6);
          dummyRoad.updateMatrix();
          whiteMarkTransforms.push(dummyRoad.matrix.clone());

          const fx = armSign * seg;
          const fz = edgeSign * 9.5;
          dummyRoad.position.set(
            fx,
            terrainBaseY(worldX + fx, worldZ + fz) + 0.04,
            fz
          );
          dummyRoad.scale.set(15.6, 1, 0.2);
          dummyRoad.updateMatrix();
          whiteMarkTransforms.push(dummyRoad.matrix.clone());
        }
      }
    }

    if (whiteMarkTransforms.length > 0) {
      const whiteInst = new THREE.InstancedMesh(
        flatStripeGeo,
        crosswalkPaintMat,
        whiteMarkTransforms.length
      );
      for (let i = 0; i < whiteMarkTransforms.length; i++) {
        whiteInst.setMatrixAt(i, whiteMarkTransforms[i]);
      }
      whiteInst.instanceMatrix.needsUpdate = true;
      group.add(whiteInst);
    }
    if (yellowMarkTransforms.length > 0) {
      const yellowInst = new THREE.InstancedMesh(
        flatStripeGeo,
        centerLinePaintMat,
        yellowMarkTransforms.length
      );
      for (let i = 0; i < yellowMarkTransforms.length; i++) {
        yellowInst.setMatrixAt(i, yellowMarkTransforms[i]);
      }
      yellowInst.instanceMatrix.needsUpdate = true;
      group.add(yellowInst);
    }

    // 4 Corner Traffic Light Mast Arms + Pedestrian Walk/Wait Boxes
    const bucket = signalBuckets[Math.abs(cx + cz) & 1];
    const cornerSignals: Array<{
      px: number;
      pz: number;
      armYaw: number;
      headYaw: number;
      isNs: boolean;
      pedYawA: number;
      pedYawB: number;
    }> = [
      {px: 11.4, pz: -11.4, armYaw: Math.PI, headYaw: 0, isNs: true, pedYawA: -Math.PI * 0.5, pedYawB: 0},
      {px: -11.4, pz: 11.4, armYaw: 0, headYaw: Math.PI, isNs: true, pedYawA: Math.PI * 0.5, pedYawB: Math.PI},
      {px: 11.4, pz: 11.4, armYaw: Math.PI * 0.5, headYaw: -Math.PI * 0.5, isNs: false, pedYawA: Math.PI, pedYawB: -Math.PI * 0.5},
      {px: -11.4, pz: -11.4, armYaw: -Math.PI * 0.5, headYaw: Math.PI * 0.5, isNs: false, pedYawA: 0, pedYawB: Math.PI * 0.5},
    ];

    const poleTransforms: THREE.Matrix4[] = [];
    const armTransforms: THREE.Matrix4[] = [];
    const headTransforms: THREE.Matrix4[] = [];
    const backTransforms: THREE.Matrix4[] = [];
    const pedHousingTransforms: THREE.Matrix4[] = [];
    const nsRedTransforms: THREE.Matrix4[] = [];
    const nsYellowTransforms: THREE.Matrix4[] = [];
    const nsGreenTransforms: THREE.Matrix4[] = [];
    const ewRedTransforms: THREE.Matrix4[] = [];
    const ewYellowTransforms: THREE.Matrix4[] = [];
    const ewGreenTransforms: THREE.Matrix4[] = [];
    const nsPedTransforms: THREE.Matrix4[] = [];
    const ewPedTransforms: THREE.Matrix4[] = [];

    for (const cs of cornerSignals) {
      const baseY = terrainBaseY(worldX + cs.px, worldZ + cs.pz) + 0.14;
      dummyRoad.position.set(cs.px, baseY, cs.pz);
      dummyRoad.rotation.set(0, 0, 0);
      dummyRoad.scale.setScalar(1);
      dummyRoad.updateMatrix();
      poleTransforms.push(dummyRoad.matrix.clone());

      colliders.push({
        minX: worldX + cs.px - 0.3,
        maxX: worldX + cs.px + 0.3,
        minZ: worldZ + cs.pz - 0.3,
        maxZ: worldZ + cs.pz + 0.3,
      });

      dummyRoad.position.set(cs.px, baseY + 6.12, cs.pz);
      dummyRoad.rotation.set(0, cs.armYaw, 0);
      dummyRoad.scale.setScalar(1);
      dummyRoad.updateMatrix();
      armTransforms.push(dummyRoad.matrix.clone());

      const hx = cs.px + Math.cos(cs.armYaw) * 6.5;
      const hz = cs.pz - Math.sin(cs.armYaw) * 6.5;
      const hy = baseY + 5.45;

      dummyRoad.position.set(hx, hy, hz);
      dummyRoad.rotation.set(0, cs.headYaw, 0);
      dummyRoad.scale.setScalar(1);
      dummyRoad.updateMatrix();
      headTransforms.push(dummyRoad.matrix.clone());

      const fwdX = Math.sin(cs.headYaw);
      const fwdZ = Math.cos(cs.headYaw);
      dummyRoad.position.set(hx - fwdX * 0.16, hy, hz - fwdZ * 0.16);
      dummyRoad.rotation.set(0, cs.headYaw, 0);
      dummyRoad.updateMatrix();
      backTransforms.push(dummyRoad.matrix.clone());

      const lensX = hx + fwdX * 0.18;
      const lensZ = hz + fwdZ * 0.18;
      for (const [dy, targetArr] of [
        [0.46, cs.isNs ? nsRedTransforms : ewRedTransforms],
        [0, cs.isNs ? nsYellowTransforms : ewYellowTransforms],
        [-0.46, cs.isNs ? nsGreenTransforms : ewGreenTransforms],
      ] as Array<[number, THREE.Matrix4[]]>) {
        dummyRoad.position.set(lensX, hy + dy, lensZ);
        dummyRoad.rotation.set(0, cs.headYaw, 0);
        dummyRoad.updateMatrix();
        targetArr.push(dummyRoad.matrix.clone());
      }

      for (const [pedYaw, isNsWalk] of [
        [cs.pedYawA, cs.isNs ? false : true],
        [cs.pedYawB, cs.isNs ? true : false],
      ] as Array<[number, boolean]>) {
        const pxDir = Math.sin(pedYaw);
        const pzDir = Math.cos(pedYaw);
        dummyRoad.position.set(cs.px + pxDir * 0.24, baseY + 2.65, cs.pz + pzDir * 0.24);
        dummyRoad.rotation.set(0, pedYaw, 0);
        dummyRoad.updateMatrix();
        pedHousingTransforms.push(dummyRoad.matrix.clone());

        dummyRoad.position.set(cs.px + pxDir * 0.39, baseY + 2.65, cs.pz + pzDir * 0.39);
        dummyRoad.rotation.set(0, pedYaw, 0);
        dummyRoad.updateMatrix();
        if (isNsWalk) {
          nsPedTransforms.push(dummyRoad.matrix.clone());
        } else {
          ewPedTransforms.push(dummyRoad.matrix.clone());
        }
      }
    }

    const addInst = (
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      mats: THREE.Matrix4[],
      shadow = false,
      receive = false
    ) => {
      if (mats.length === 0) return;
      const mesh = new THREE.InstancedMesh(geo, mat, mats.length);
      mesh.castShadow = shadow;
      mesh.receiveShadow = receive;
      for (let i = 0; i < mats.length; i++) mesh.setMatrixAt(i, mats[i]);
      mesh.instanceMatrix.needsUpdate = true;
      group.add(mesh);
    };

    addInst(trafficPoleGeo, lampPoleMat, poleTransforms, true);
    addInst(trafficArmGeo, lampPoleMat, armTransforms);
    addInst(signalHeadGeo, signalHousingMat, headTransforms);
    addInst(signalBackGeo, signalBackplateMat, backTransforms);
    addInst(pedBoxGeo, signalHousingMat, pedHousingTransforms);
    addInst(signalLensGeo, bucket.nsRed, nsRedTransforms);
    addInst(signalLensGeo, bucket.nsYellow, nsYellowTransforms);
    addInst(signalLensGeo, bucket.nsGreen, nsGreenTransforms);
    addInst(signalLensGeo, bucket.ewRed, ewRedTransforms);
    addInst(signalLensGeo, bucket.ewYellow, ewYellowTransforms);
    addInst(signalLensGeo, bucket.ewGreen, ewGreenTransforms);
    addInst(pedFaceGeo, bucket.nsPed, nsPedTransforms);
    addInst(pedFaceGeo, bucket.ewPed, ewPedTransforms);

    // Signs & Fire Hydrants
    const signPostTransforms: THREE.Matrix4[] = [];
    const signBoardTransforms: THREE.Matrix4[] = [];
    const hydrantTransforms: THREE.Matrix4[] = [];

    const signPlacements: Array<[number, number, number]> = [
      [11.2, 22.0, 0],
      [-11.2, -22.0, Math.PI],
      [-22.0, 11.2, -Math.PI * 0.5],
      [22.0, -11.2, Math.PI * 0.5],
    ];
    for (const [sx, sz, sYaw] of signPlacements) {
      const sy = terrainBaseY(worldX + sx, worldZ + sz) + 0.14;
      dummyRoad.position.set(sx, sy, sz);
      dummyRoad.rotation.set(0, sYaw, 0);
      dummyRoad.scale.setScalar(1);
      dummyRoad.updateMatrix();
      signPostTransforms.push(dummyRoad.matrix.clone());

      colliders.push({
        minX: worldX + sx - 0.22,
        maxX: worldX + sx + 0.22,
        minZ: worldZ + sz - 0.22,
        maxZ: worldZ + sz + 0.22,
      });

      dummyRoad.position.set(sx, sy + 2.45, sz);
      dummyRoad.rotation.set(0, sYaw, 0);
      dummyRoad.updateMatrix();
      signBoardTransforms.push(dummyRoad.matrix.clone());
    }

    for (const [hx, hz] of [
      [12.6, -15.5],
      [-12.6, 15.5],
    ] as Array<[number, number]>) {
      const hy = terrainBaseY(worldX + hx, worldZ + hz) + 0.14;
      dummyRoad.position.set(hx, hy, hz);
      dummyRoad.rotation.set(0, 0, 0);
      dummyRoad.scale.setScalar(1);
      dummyRoad.updateMatrix();
      hydrantTransforms.push(dummyRoad.matrix.clone());

      colliders.push({
        minX: worldX + hx - 0.28,
        maxX: worldX + hx + 0.28,
        minZ: worldZ + hz - 0.28,
        maxZ: worldZ + hz + 0.28,
      });
    }

    addInst(signPostGeo, lampPoleMat, signPostTransforms);
    addInst(crossSignBoardGeo, signYellowMat, signBoardTransforms);
    addInst(hydrantGeo, hydrantMat, hydrantTransforms, true);

    // Quadrant blocks (4 per chunk at ±45m): Commercial Buildings, 2-Story Houses & Parks
    const buildingBatches: THREE.Matrix4[][] = svBuildingMats.map(() => []);
    const houseBatches: THREE.Matrix4[][] = svHouseMats.map(() => []);
    const houseRoofTransforms: THREE.Matrix4[] = [];
    const houseDoorTransforms: THREE.Matrix4[] = [];
    const houseDoors: HouseDoorPoint[] = [];
    const driveThruPoints: DriveThruPoint[] = [];
    const curbRimTransforms: THREE.Matrix4[] = [];
    const treeTransforms: THREE.Matrix4[] = [];
    const lampTransforms: {x: number; y: number; z: number; rotY: number}[] = [];

    const dummy = new THREE.Object3D();

    const lampOffsets: Array<[number, number, number]> = [
      [-11.5, -18, Math.PI / 2],
      [11.5, 18, -Math.PI / 2],
      [-48, -11.5, 0],
      [48, 11.5, Math.PI],
    ];
    for (const [lx, lz, rot] of lampOffsets) {
      lampTransforms.push({
        x: lx,
        y: terrainBaseY(worldX + lx, worldZ + lz) + 0.14,
        z: lz,
        rotY: rot,
      });
      colliders.push({
        minX: worldX + lx - 0.25,
        maxX: worldX + lx + 0.25,
        minZ: worldZ + lz - 0.25,
        maxZ: worldZ + lz + 0.25,
      });
    }

    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const qCenterX = sx * 45;
        const qCenterZ = sz * 45;
        const qHash = hash2D(
          cx * 2 + (sx > 0 ? 1 : 0),
          cz * 2 + (sz > 0 ? 1 : 0),
          seedSalt + 7
        );

        // Terrain-conformed Sidewalk Pad (14cm raised curb height) + physical 3D curb edges
        const swGeo = makeTerrainPlane(
          blockPadSize,
          blockPadSize,
          8,
          8,
          worldX,
          worldZ,
          qCenterX,
          qCenterZ,
          0.14
        );
        chunkGeos.push(swGeo);
        const sw = new THREE.Mesh(swGeo, sidewalkMat);
        sw.position.set(qCenterX, 0, qCenterZ);
        sw.receiveShadow = true;
        group.add(sw);

        // Raised concrete curb faces along the inner road edges of each block
        const innerEdgeX = sx * (ROAD_WIDTH * 0.5 + 0.15);
        const innerEdgeZ = sz * (ROAD_WIDTH * 0.5 + 0.15);
        dummy.position.set(
          innerEdgeX,
          terrainBaseY(worldX + innerEdgeX, worldZ + qCenterZ) - 0.02,
          qCenterZ
        );
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(0.32, 0.16, blockPadSize);
        dummy.updateMatrix();
        curbRimTransforms.push(dummy.matrix.clone());

        dummy.position.set(
          qCenterX,
          terrainBaseY(worldX + qCenterX, worldZ + innerEdgeZ) - 0.02,
          innerEdgeZ
        );
        dummy.scale.set(blockPadSize, 0.16, 0.32);
        dummy.updateMatrix();
        curbRimTransforms.push(dummy.matrix.clone());

        const distBlockCenter = Math.hypot(worldX + qCenterX, worldZ + qCenterZ);
        const isMcDonaldsBlock =
          sx === -1 &&
          sz === -1 &&
          Math.abs(cx) % 2 === 0 &&
          Math.abs(cz) % 2 === 0;
        const isPark = !isMcDonaldsBlock && qHash < 0.24;
        const isResidentialZone =
          !isMcDonaldsBlock && !isPark && (distBlockCenter > 220 || qHash > 0.56);

        if (isMcDonaldsBlock) {
          // Iconic McDonald's Restaurant + Golden Arches Pylon + 24h Drive-Thru Lane
          const bx = qCenterX + 8; // -37 (close to N-S intersection)
          const bz = qCenterZ + 9; // -36 (front faces +Z toward main E-W road)
          const gy = groundHeightAt(worldX + bx, worldZ + bz);
          const w = 18;
          const d = 14;
          const h = 5.6;

          // Asphalt Drive-Thru Parking Pad under entire McDonald's lot
          const lotPad = new THREE.Mesh(flatStripeGeo, roadNSMat);
          lotPad.position.set(qCenterX + 5, gy + 0.155, qCenterZ + 5);
          lotPad.scale.set(36, 1, 32);
          lotPad.receiveShadow = true;
          group.add(lotPad);

          // Main McDonald's Building (Dark brick lower + Signature Red upper fascia + Golden Roof Trim)
          const bodyMesh = new THREE.Mesh(unitBoxGeo, mcdDarkBrickMat);
          bodyMesh.position.set(bx, gy - 2.0, bz);
          bodyMesh.scale.set(w, h + 2.0, d);
          bodyMesh.castShadow = true;
          bodyMesh.receiveShadow = true;
          group.add(bodyMesh);

          const fasciaMesh = new THREE.Mesh(unitBoxGeo, mcdRedMat);
          fasciaMesh.position.set(bx, gy + h - 1.35, bz);
          fasciaMesh.scale.set(w + 0.6, 1.45, d + 0.6);
          fasciaMesh.castShadow = true;
          group.add(fasciaMesh);

          const goldTrimMesh = new THREE.Mesh(unitBoxGeo, mcdGoldMat);
          goldTrimMesh.position.set(bx, gy + h + 0.1, bz);
          goldTrimMesh.scale.set(w + 0.75, 0.24, d + 0.75);
          group.add(goldTrimMesh);

          // Front Glass Storefront + Entrance Double Door
          const storefrontGlass = new THREE.Mesh(unitBoxGeo, mcdGlassMat);
          storefrontGlass.position.set(bx, gy + 0.3, bz + d * 0.5 + 0.06);
          storefrontGlass.scale.set(11.5, 3.2, 0.12);
          group.add(storefrontGlass);

          const doorFrame = new THREE.Mesh(unitBoxGeo, mcdRedMat);
          doorFrame.position.set(bx, gy + 0.15, bz + d * 0.5 + 0.12);
          doorFrame.scale.set(2.8, 2.7, 0.18);
          group.add(doorFrame);

          // Front Illuminated McDonald's Signboard
          const frontSign = new THREE.Mesh(unitBoxGeo, mcdSignBoardMat);
          frontSign.position.set(bx, gy + h - 1.3, bz + d * 0.5 + 0.36);
          frontSign.scale.set(8.2, 2.4, 0.16);
          group.add(frontSign);

          // Rooftop 3D Golden Arches ('M')
          const buildGoldenArches = (ax: number, ay: number, az: number, scale: number, rotY = 0) => {
            const archGroup = new THREE.Group();
            archGroup.position.set(ax, ay, az);
            archGroup.rotation.y = rotY;
            archGroup.scale.setScalar(scale);
            const archGeo = new THREE.TorusGeometry(0.95, 0.2, 10, 22, Math.PI);
            chunkGeos.push(archGeo);
            const leftArch = new THREE.Mesh(archGeo, mcdGoldMat);
            leftArch.position.set(-0.78, 0, 0);
            leftArch.scale.set(0.85, 1.85, 1);
            const rightArch = new THREE.Mesh(archGeo, mcdGoldMat);
            rightArch.position.set(0.78, 0, 0);
            rightArch.scale.set(0.85, 1.85, 1);
            archGroup.add(leftArch, rightArch);
            group.add(archGroup);
          };

          buildGoldenArches(bx, gy + h + 0.35, bz + d * 0.5 - 0.5, 1.25, 0);

          // Roadside Giant Golden Arches Pylon Sign near the intersection corner (-16, -15)
          const pylonX = -16.5;
          const pylonZ = -15.5;
          const pylonY = groundHeightAt(worldX + pylonX, worldZ + pylonZ);
          const pylonPole = new THREE.Mesh(unitBoxGeo, lampPoleMat);
          pylonPole.position.set(pylonX, pylonY, pylonZ);
          pylonPole.scale.set(0.65, 10.5, 0.65);
          pylonPole.castShadow = true;
          group.add(pylonPole);

          const pylonBoard = new THREE.Mesh(unitBoxGeo, mcdSignBoardMat);
          pylonBoard.position.set(pylonX, pylonY + 7.2, pylonZ);
          pylonBoard.scale.set(4.6, 2.3, 0.55);
          group.add(pylonBoard);

          buildGoldenArches(pylonX, pylonY + 9.8, pylonZ, 1.35, Math.PI * 0.25);

          colliders.push({
            minX: worldX + pylonX - 0.5,
            maxX: worldX + pylonX + 0.5,
            minZ: worldZ + pylonZ - 0.5,
            maxZ: worldZ + pylonZ + 0.5,
          });

          // Building AABB Collider
          colliders.push({
            minX: worldX + bx - w * 0.5,
            maxX: worldX + bx + w * 0.5,
            minZ: worldZ + bz - d * 0.5,
            maxZ: worldZ + bz + d * 0.5,
          });

          // Drive-Thru Pickup Window + Menu Board on East side of restaurant (x = bx + w/2 + 0.4)
          const dtWinX = bx + w * 0.5 + 0.2;
          const dtWinZ = bz - 1.5;
          const dtWindow = new THREE.Mesh(unitBoxGeo, mcdGlassMat);
          dtWindow.position.set(dtWinX, gy + 1.1, dtWinZ);
          dtWindow.scale.set(0.25, 1.8, 2.6);
          group.add(dtWindow);

          const dtAwning = new THREE.Mesh(unitBoxGeo, mcdRedMat);
          dtAwning.position.set(dtWinX + 0.9, gy + 2.8, dtWinZ);
          dtAwning.scale.set(2.0, 0.24, 3.8);
          group.add(dtAwning);

          // Menu Board along Drive-Thru Lane
          const menuX = bx + w * 0.5 + 5.6;
          const menuZ = bz + 3.8;
          const menuBoard = new THREE.Mesh(unitBoxGeo, mcdMenuBoardMat);
          menuBoard.position.set(menuX, gy + 0.6, menuZ);
          menuBoard.rotation.y = -Math.PI * 0.5;
          menuBoard.scale.set(3.4, 2.0, 0.35);
          group.add(menuBoard);

          colliders.push({
            minX: worldX + menuX - 0.4,
            maxX: worldX + menuX + 0.4,
            minZ: worldZ + menuZ - 1.7,
            maxZ: worldZ + menuZ + 1.7,
          });

          // Glowing Drive-Thru Order Zone Ring on the asphalt lane
          const dtSpotX = bx + w * 0.5 + 2.9;
          const dtSpotZ = bz - 0.5;
          const dtRingGeo = new THREE.RingGeometry(1.8, 2.35, 32);
          dtRingGeo.rotateX(-Math.PI / 2);
          chunkGeos.push(dtRingGeo);
          const dtRing = new THREE.Mesh(dtRingGeo, mcdDriveThruRingMat);
          dtRing.position.set(dtSpotX, gy + 0.22, dtSpotZ);
          group.add(dtRing);

          driveThruPoints.push({
            id: `mcd-drivethru-${cx}-${cz}`,
            label: "McDonald's Drive-Thru",
            x: worldX + dtSpotX,
            y: gy + 0.16,
            z: worldZ + dtSpotZ,
          });

          // Storefront Entry Door Point (Press E on foot to walk inside McDonald's!)
          const doorWorldX = worldX + bx;
          const doorWorldZ = worldZ + bz + d * 0.5 + 1.65;
          houseDoors.push({
            id: `mcdonalds-${cx}-${cz}`,
            label: "McDonald's Restaurant",
            doorX: doorWorldX,
            doorY: groundHeightAt(doorWorldX, doorWorldZ),
            doorZ: doorWorldZ,
            facingHeadingRad: 0,
          });
        } else if (isPark) {
          if (!inSatelliteCoverage) {
            const turfGeo = makeTerrainPlane(
              blockPadSize - 6,
              blockPadSize - 6,
              8,
              8,
              worldX,
              worldZ,
              qCenterX,
              qCenterZ,
              0.17
            );
            chunkGeos.push(turfGeo);
            const turf = new THREE.Mesh(turfGeo, parkTurfMat);
            turf.position.set(qCenterX, 0, qCenterZ);
            turf.receiveShadow = true;
            group.add(turf);
          }

          for (let t = 0; t < 7; t++) {
            const rx = (hash2D(cx * 11 + t, cz * 13 + sx, seedSalt + 21) - 0.5) * 52;
            const rz = (hash2D(cx * 17 + sz, cz * 19 + t, seedSalt + 31) - 0.5) * 52;
            const tx = qCenterX + rx;
            const tz = qCenterZ + rz;
            const sc = 0.85 + hash2D(cx + t, cz + sz, seedSalt + 41) * 0.55;
            const ty = groundHeightAt(worldX + tx, worldZ + tz);
            dummy.position.set(tx, ty, tz);
            dummy.rotation.set(0, t * 1.1, 0);
            dummy.scale.setScalar(sc);
            dummy.updateMatrix();
            treeTransforms.push(dummy.matrix.clone());

            colliders.push({
              minX: worldX + tx - 0.65,
              maxX: worldX + tx + 0.65,
              minZ: worldZ + tz - 0.65,
              maxZ: worldZ + tz + 0.65,
            });
          }
        } else if (isResidentialZone) {
          // 2-Story Residential Houses with Street View Housing Facade Textures & Pitched Roofs
          const houseOffsets: Array<[number, number]> = [
            [-17, -17],
            [17, -17],
            [-17, 17],
            [17, 17],
          ];
          for (let i = 0; i < houseOffsets.length; i++) {
            const [ox, oz] = houseOffsets[i];
            const seedH = hash2D(cx * 5 + sx * 3 + i, cz * 7 + sz * 2, seedSalt + 211);
            const bx = qCenterX + ox;
            const bz = qCenterZ + oz;
            const gy = groundHeightAt(worldX + bx, worldZ + bz);

            if (seedH < 0.14) {
              dummy.position.set(bx, gy, bz);
              dummy.rotation.set(0, seedH * 6.28, 0);
              dummy.scale.setScalar(1.0);
              dummy.updateMatrix();
              treeTransforms.push(dummy.matrix.clone());
              colliders.push({
                minX: worldX + bx - 0.65,
                maxX: worldX + bx + 0.65,
                minZ: worldZ + bz - 0.65,
                maxZ: worldZ + bz + 0.65,
              });
              continue;
            }

            const w = 10 + hash2D(cx + i, cz + sx, seedSalt + 73) * 4.5;
            const d = 10 + hash2D(cx + sz, cz + i, seedSalt + 79) * 4.5;
            const wallH = 6.2 + seedH * 3.4;
            const foundationDepth = 3.0; // Sink into hillsides so houses never float on slopes
            const yaw = (Math.floor(seedH * 4) % 4) * (Math.PI * 0.5);

            dummy.position.set(bx, gy - foundationDepth, bz);
            dummy.rotation.set(0, yaw, 0);
            dummy.scale.set(w, wallH + foundationDepth, d);
            dummy.updateMatrix();
            const matIdx = Math.floor(seedH * 97) % svHouseMats.length;
            houseBatches[matIdx].push(dummy.matrix.clone());

            // Pitched Roof directly atop the house walls
            dummy.position.set(bx, gy + wallH - 0.05, bz);
            dummy.rotation.set(0, yaw, 0);
            dummy.scale.set(w + 1.2, 2.8 + seedH * 1.4, d + 1.2);
            dummy.updateMatrix();
            houseRoofTransforms.push(dummy.matrix.clone());

            // Yard tree next to house (with collider)
            if (seedH > 0.55) {
              const treeX = bx + w * 0.65;
              const ty = groundHeightAt(worldX + treeX, worldZ + bz);
              dummy.position.set(treeX, ty, bz);
              dummy.rotation.set(0, i * 1.5, 0);
              dummy.scale.setScalar(0.85);
              dummy.updateMatrix();
              treeTransforms.push(dummy.matrix.clone());
              colliders.push({
                minX: worldX + treeX - 0.6,
                maxX: worldX + treeX + 0.6,
                minZ: worldZ + bz - 0.6,
                maxZ: worldZ + bz + 0.6,
              });
            }

            const halfW = yaw % Math.PI === 0 ? w * 0.5 : d * 0.5;
            const halfD = yaw % Math.PI === 0 ? d * 0.5 : w * 0.5;
            colliders.push({
              minX: worldX + bx - halfW,
              maxX: worldX + bx + halfW,
              minZ: worldZ + bz - halfD,
              maxZ: worldZ + bz + halfD,
            });

            // Front doorway threshold along +Z local face rotated by yaw
            const sinY = Math.sin(yaw);
            const cosY = Math.cos(yaw);
            const doorOffset = d * 0.5 + 1.25;
            const doorWorldX = worldX + bx + sinY * doorOffset;
            const doorWorldZ = worldZ + bz + cosY * doorOffset;
            const doorY = groundHeightAt(doorWorldX, doorWorldZ);
            const houseNum = Math.abs((cx * 31 + cz * 17 + sx * 7 + sz * 3 + i) % 899) + 100;

            houseDoors.push({
              id: `ow-house-${cx}-${cz}-${sx}-${sz}-${i}`,
              label: `${houseNum} Maple St Residence`,
              doorX: doorWorldX,
              doorY,
              doorZ: doorWorldZ,
              facingHeadingRad: yaw,
            });

            // Small wooden front door panel attached flush to the front facade
            dummy.position.set(
              bx + sinY * (d * 0.5 + 0.08),
              gy,
              bz + cosY * (d * 0.5 + 0.08)
            );
            dummy.rotation.set(0, yaw, 0);
            dummy.scale.set(1.35, 2.35, 0.22);
            dummy.updateMatrix();
            houseDoorTransforms.push(dummy.matrix.clone());
          }
        } else {
          // Downtown / Commercial Towers Textured with Google Street View Building Shots
          const subOffsets: Array<[number, number]> = [
            [-14, -14],
            [14, -14],
            [-14, 14],
            [14, 14],
          ];
          for (let i = 0; i < subOffsets.length; i++) {
            const [ox, oz] = subOffsets[i];
            const seedA = hash2D(cx * 5 + sx * 2 + i, cz * 5 + sz * 3, seedSalt + 101);
            const bx = qCenterX + ox;
            const bz = qCenterZ + oz;
            const gy = groundHeightAt(worldX + bx, worldZ + bz);

            if (seedA < 0.16) {
              dummy.position.set(bx, gy, bz);
              dummy.rotation.set(0, seedA * 6.28, 0);
              dummy.scale.setScalar(1.0);
              dummy.updateMatrix();
              treeTransforms.push(dummy.matrix.clone());
              colliders.push({
                minX: worldX + bx - 0.65,
                maxX: worldX + bx + 0.65,
                minZ: worldZ + bz - 0.65,
                maxZ: worldZ + bz + 0.65,
              });
              continue;
            }

            const w = 13 + hash2D(cx + i, cz + sx, seedSalt + 53) * 8.5;
            const d = 13 + hash2D(cx + sz, cz + i, seedSalt + 59) * 8.5;
            const distFromOrigin = Math.hypot(worldX + bx, worldZ + bz);
            const downtownBoost = distFromOrigin < 380 ? 1.45 : 1.0;
            const h = (15 + Math.pow(seedA, 1.3) * 46) * downtownBoost;
            const foundationDepth = 3.5;

            dummy.position.set(bx, gy - foundationDepth, bz);
            dummy.rotation.set(0, 0, 0);
            dummy.scale.set(w, h + foundationDepth, d);
            dummy.updateMatrix();
            const bIdx = Math.floor(seedA * 89) % svBuildingMats.length;
            buildingBatches[bIdx].push(dummy.matrix.clone());

            colliders.push({
              minX: worldX + bx - w * 0.5,
              maxX: worldX + bx + w * 0.5,
              minZ: worldZ + bz - d * 0.5,
              maxZ: worldZ + bz + d * 0.5,
            });
          }
        }
      }
    }

    for (let i = 0; i < svBuildingMats.length; i++) {
      addInst(unitBoxGeo, svBuildingMats[i], buildingBatches[i], true, true);
    }
    for (let i = 0; i < svHouseMats.length; i++) {
      addInst(unitBoxGeo, svHouseMats[i], houseBatches[i], true, true);
    }
    addInst(houseRoofGeo, houseRoofMat, houseRoofTransforms, true, true);
    addInst(unitBoxGeo, trunkMat, houseDoorTransforms, true, true);
    addInst(unitBoxGeo, sidewalkMat, curbRimTransforms, false, true);

    if (treeTransforms.length > 0) {
      const trunkInst = new THREE.InstancedMesh(
        trunkGeo,
        trunkMat,
        treeTransforms.length
      );
      const foliageInst = new THREE.InstancedMesh(
        foliageGeo,
        foliageMat,
        treeTransforms.length
      );
      foliageInst.castShadow = true;
      for (let i = 0; i < treeTransforms.length; i++) {
        trunkInst.setMatrixAt(i, treeTransforms[i]);
        foliageInst.setMatrixAt(i, treeTransforms[i]);
      }
      trunkInst.instanceMatrix.needsUpdate = true;
      foliageInst.instanceMatrix.needsUpdate = true;
      group.add(trunkInst, foliageInst);
    }

    if (lampTransforms.length > 0) {
      const poleInst = new THREE.InstancedMesh(
        poleGeo,
        lampPoleMat,
        lampTransforms.length
      );
      const armInst = new THREE.InstancedMesh(
        armGeo,
        lampPoleMat,
        lampTransforms.length
      );
      const bulbInst = new THREE.InstancedMesh(
        bulbGeo,
        lampBulbMat,
        lampTransforms.length
      );
      for (let i = 0; i < lampTransforms.length; i++) {
        const l = lampTransforms[i];
        dummy.position.set(l.x, l.y, l.z);
        dummy.rotation.set(0, l.rotY, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        poleInst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(
          l.x + Math.cos(l.rotY) * 0.75,
          l.y + 6.65,
          l.z - Math.sin(l.rotY) * 0.75
        );
        dummy.updateMatrix();
        armInst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(
          l.x + Math.cos(l.rotY) * 1.35,
          l.y + 6.52,
          l.z - Math.sin(l.rotY) * 1.35
        );
        dummy.updateMatrix();
        bulbInst.setMatrixAt(i, dummy.matrix);
      }
      poleInst.instanceMatrix.needsUpdate = true;
      armInst.instanceMatrix.needsUpdate = true;
      bulbInst.instanceMatrix.needsUpdate = true;
      group.add(poleInst, armInst, bulbInst);
    }

    chunksGroup.add(group);
    return {
      key,
      cx,
      cz,
      group,
      colliders,
      houseDoors,
      driveThruPoints,
      chunkGeometries: chunkGeos,
    };
  };

  const getNearestHouseDoor = (
    x: number,
    z: number,
    maxDist = 4.8
  ): (HouseDoorPoint & {dist: number}) | null => {
    const pCx = Math.round(x / CHUNK_SIZE);
    const pCz = Math.round(z / CHUNK_SIZE);
    let best: (HouseDoorPoint & {dist: number}) | null = null;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const chunk = activeChunks.get(`${pCx + dx},${pCz + dz}`);
        if (!chunk) continue;
        for (const hd of chunk.houseDoors) {
          const dist = Math.hypot(hd.doorX - x, hd.doorZ - z);
          if (dist <= maxDist && (!best || dist < best.dist)) {
            best = {...hd, dist};
          }
        }
      }
    }
    return best;
  };

  const getNearestDriveThru = (
    x: number,
    z: number,
    maxDist = 6.2
  ): (DriveThruPoint & {dist: number}) | null => {
    const pCx = Math.round(x / CHUNK_SIZE);
    const pCz = Math.round(z / CHUNK_SIZE);
    let best: (DriveThruPoint & {dist: number}) | null = null;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const chunk = activeChunks.get(`${pCx + dx},${pCz + dz}`);
        if (!chunk) continue;
        for (const dt of chunk.driveThruPoints) {
          const dist = Math.hypot(dt.x - x, dt.z - z);
          if (dist <= maxDist && (!best || dist < best.dist)) {
            best = {...dt, dist};
          }
        }
      }
    }
    return best;
  };

  const resolveCollision = (x: number, z: number, radius: number) => {
    let rx = x;
    let rz = z;
    let hit = false;
    let outNx = 0;
    let outNz = 0;

    const pCx = Math.round(rx / CHUNK_SIZE);
    const pCz = Math.round(rz / CHUNK_SIZE);

    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const chunk = activeChunks.get(`${pCx + dx},${pCz + dz}`);
        if (!chunk) continue;

        for (const box of chunk.colliders) {
          const closestX = Math.max(box.minX, Math.min(rx, box.maxX));
          const closestZ = Math.max(box.minZ, Math.min(rz, box.maxZ));
          const distX = rx - closestX;
          const distZ = rz - closestZ;
          const distSq = distX * distX + distZ * distZ;

          if (distSq < radius * radius) {
            hit = true;
            if (distSq > 0.00001) {
              const dist = Math.sqrt(distSq);
              const nx = distX / dist;
              const nz = distZ / dist;
              const pen = radius - dist;
              rx += nx * pen;
              rz += nz * pen;
              outNx = nx;
              outNz = nz;
            } else {
              const dLeft = Math.abs(rx - box.minX);
              const dRight = Math.abs(box.maxX - rx);
              const dTop = Math.abs(rz - box.minZ);
              const dBottom = Math.abs(box.maxZ - rz);
              const m = Math.min(dLeft, dRight, dTop, dBottom);
              if (m === dLeft) {
                rx = box.minX - radius;
                outNx = -1;
                outNz = 0;
              } else if (m === dRight) {
                rx = box.maxX + radius;
                outNx = 1;
                outNz = 0;
              } else if (m === dTop) {
                rz = box.minZ - radius;
                outNx = 0;
                outNz = -1;
              } else {
                rz = box.maxZ + radius;
                outNx = 0;
                outNz = 1;
              }
            }
          }
        }
      }
    }

    return {x: rx, z: rz, nx: outNx, nz: outNz, hit};
  };

  const updateAround = (playerX: number, playerZ: number) => {
    const centerCx = Math.round(playerX / CHUNK_SIZE);
    const centerCz = Math.round(playerZ / CHUNK_SIZE);
    if (centerCx === lastCenterCx && centerCz === lastCenterCz) return;

    lastCenterCx = centerCx;
    lastCenterCz = centerCz;

    const needed = new Set<string>();
    for (let dx = -CHUNK_RADIUS; dx <= CHUNK_RADIUS; dx++) {
      for (let dz = -CHUNK_RADIUS; dz <= CHUNK_RADIUS; dz++) {
        const cx = centerCx + dx;
        const cz = centerCz + dz;
        const key = `${cx},${cz}`;
        needed.add(key);
        if (!activeChunks.has(key)) {
          activeChunks.set(key, buildChunk(cx, cz));
        }
      }
    }

    for (const [key, chunk] of activeChunks.entries()) {
      if (!needed.has(key)) {
        chunksGroup.remove(chunk.group);
        chunk.chunkGeometries.forEach((g) => g.dispose());
        activeChunks.delete(key);
      }
    }
  };

  const landmarkGates: OpenWorldLandmarkVisual[] = [];
  const landmarkGateMap = new Map<string, OpenWorldLandmarkVisual>();

  const syncLandmarks = (landmarks: RoutePlaceLandmark[]) => {
    for (const lm of landmarks) {
      let existing = landmarkGateMap.get(lm.id);
      if (!existing) {
        updateAround(lm.x, lm.z);
        const clear = resolveCollision(lm.x, lm.z, 7.5);
        if (clear.hit) {
          lm.x = clear.x;
          lm.z = clear.z;
        }
        lm.y = groundHeightAt(lm.x, lm.z);

        const g = new THREE.Group();
        g.position.set(lm.x, lm.y, lm.z);

        const ringMat = new THREE.MeshStandardMaterial({
          color: lm.collected ? 0x10b981 : 0x38bdf8,
          emissive: lm.collected ? 0x34d399 : 0x0ea5e9,
          emissiveIntensity: lm.collected ? 0.6 : 1.85,
          roughness: 0.25,
          metalness: 0.5,
        });
        const beamMat = new THREE.MeshBasicMaterial({
          color: lm.collected ? 0x34d399 : 0x38bdf8,
          transparent: true,
          opacity: lm.collected ? 0.08 : 0.22,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        materials.push(ringMat, beamMat);

        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.position.y = 3.2;
        g.add(ring);

        const beacon = new THREE.Mesh(diamondGeo, ringMat);
        beacon.position.y = 3.2;
        g.add(beacon);

        const beam = new THREE.Mesh(beamGeo, beamMat);
        g.add(beam);

        landmarksGroup.add(g);

        existing = {
          landmarkId: lm.id,
          group: g,
          beacon,
          beam,
          ringMat,
          collected: lm.collected,
        };
        landmarkGates.push(existing);
        landmarkGateMap.set(lm.id, existing);
      }

      if (lm.collected && !existing.collected) {
        existing.collected = true;
        existing.ringMat.color.setHex(0x10b981);
        existing.ringMat.emissive.setHex(0x34d399);
        existing.ringMat.emissiveIntensity = 0.6;
        (existing.beam.material as THREE.MeshBasicMaterial).opacity = 0.07;
      }
    }
  };

  updateAround(0, 0);

  return {
    root,
    buildingMat,
    lampBulbMat,
    groundMat,
    landmarkGates,
    updateAround,
    syncLandmarks,
    resolveCollision,
    groundHeightAt,
    getSurfaceAt,
    getNearestHouseDoor,
    getNearestDriveThru,
    updateEffects: (_dt: number, elapsed: number) => {
      for (let i = 0; i < landmarkGates.length; i++) {
        const lg = landmarkGates[i];
        lg.beacon.rotation.y = elapsed * 2.0 + i;
        lg.beacon.position.y = 3.2 + Math.sin(elapsed * 2.8 + i) * 0.45;
      }

      for (let p = 0; p < 2; p++) {
        const sig = getIntersectionSignalState(p, 0, elapsed);
        const b = signalBuckets[p];

        const applyBulb = (
          mat: THREE.MeshStandardMaterial,
          on: boolean,
          onHex: number
        ) => {
          if (on) {
            mat.color.setHex(onHex);
            mat.emissive.setHex(onHex);
            mat.emissiveIntensity = 3.6;
          } else {
            mat.color.setHex(0x111827);
            mat.emissive.setHex(0x000000);
            mat.emissiveIntensity = 0.06;
          }
        };

        applyBulb(b.nsRed, sig.ns === 'red', 0xff2a2a);
        applyBulb(b.nsYellow, sig.ns === 'yellow', 0xfacc15);
        applyBulb(b.nsGreen, sig.ns === 'green', 0x22c55e);

        applyBulb(b.ewRed, sig.ew === 'red', 0xff2a2a);
        applyBulb(b.ewYellow, sig.ew === 'yellow', 0xfacc15);
        applyBulb(b.ewGreen, sig.ew === 'green', 0x22c55e);

        if (sig.nsPedWalk) {
          b.nsPed.color.setHex(0xf8fafc);
          b.nsPed.emissive.setHex(0x38bdf8);
          b.nsPed.emissiveIntensity = 2.6;
        } else {
          b.nsPed.color.setHex(0xf97316);
          b.nsPed.emissive.setHex(0xef4444);
          b.nsPed.emissiveIntensity = 2.0;
        }

        if (sig.ewPedWalk) {
          b.ewPed.color.setHex(0xf8fafc);
          b.ewPed.emissive.setHex(0x38bdf8);
          b.ewPed.emissiveIntensity = 2.6;
        } else {
          b.ewPed.color.setHex(0xf97316);
          b.ewPed.emissive.setHex(0xef4444);
          b.ewPed.emissiveIntensity = 2.0;
        }
      }
    },
    setWetness: (wetness: number) => {
      const r = 0.82 - wetness * 0.56;
      const m = 0.05 + wetness * 0.24;
      roadNSMat.roughness = r;
      roadNSMat.metalness = m;
      roadEWArmMat.roughness = r;
      roadEWArmMat.metalness = m;
      intersectionMat.roughness = r;
      intersectionMat.metalness = m;
    },
    dispose: () => {
      isDisposed = true;
      geometries.forEach((g) => g.dispose());
      for (const chunk of activeChunks.values()) {
        chunk.chunkGeometries.forEach((g) => g.dispose());
      }
      materials.forEach((m) => m.dispose());
      loadedTextures.forEach((t) => t.dispose());
      nsAsphaltMap.dispose();
      ewArmAsphaltMap.dispose();
      nsRoughMap.dispose();
      activeChunks.clear();
    },
  };
}

