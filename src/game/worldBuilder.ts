import * as THREE from 'three';
import {latLngToLocalXZ, sampleRouteAtPosition} from './geoMath';
import {sampleWorldSeedHeight} from '../services/terrainGenerator';
import type {ComputedDriveRoute, HouseDoorPoint, RouteNode} from '../types/driving';
import type {ProceduralTexturePack} from './textures';

export interface LandmarkGateVisual {
  landmarkId: string;
  group: THREE.Group;
  beacon: THREE.Mesh;
  ringMat: THREE.MeshStandardMaterial;
  collected: boolean;
}

export interface BuiltRouteWorld {
  root: THREE.Group;
  landmarkGates: LandmarkGateVisual[];
  buildingMat: THREE.MeshStandardMaterial;
  lampBulbMat: THREE.MeshStandardMaterial;
  groundMat: THREE.MeshStandardMaterial;
  groundHeightAt: (x: number, z: number) => number;
  getSurfaceAt: (x: number, z: number) => 'road' | 'sidewalk' | 'grass';
  resolveCollision: (
    x: number,
    z: number,
    radius: number
  ) => {x: number; z: number; nx: number; nz: number; hit: boolean};
  getNearestHouseDoor: (
    x: number,
    z: number,
    maxDist?: number
  ) => (HouseDoorPoint & {dist: number}) | null;
  updateEffects: (dt: number, elapsed: number) => void;
  setWetness: (wetness: number) => void;
  dispose: () => void;
}

function buildRibbonGeometry(
  nodes: RouteNode[],
  leftOffset: number,
  rightOffset: number,
  yOffset: number,
  uvWidthScale = 1,
  uvLengthDivisor = 18
): THREE.BufferGeometry {
  const count = nodes.length;
  const positions = new Float32Array(count * 2 * 3);
  const normals = new Float32Array(count * 2 * 3);
  const uvs = new Float32Array(count * 2 * 2);
  const indices: number[] = [];

  for (let i = 0; i < count; i++) {
    const n = nodes[i];
    // Right vector in XZ when forward = (tangentX, tangentZ)
    const rx = -n.tangentZ;
    const rz = n.tangentX;

    const lx = n.x + rx * leftOffset;
    const lz = n.z + rz * leftOffset;
    const rrx = n.x + rx * rightOffset;
    const rrz = n.z + rz * rightOffset;
    const y = n.y + yOffset;

    const vi = i * 6;
    positions[vi] = lx;
    positions[vi + 1] = y;
    positions[vi + 2] = lz;

    positions[vi + 3] = rrx;
    positions[vi + 4] = y;
    positions[vi + 5] = rrz;

    normals[vi] = 0;
    normals[vi + 1] = 1;
    normals[vi + 2] = 0;
    normals[vi + 3] = 0;
    normals[vi + 4] = 1;
    normals[vi + 5] = 0;

    const ui = i * 4;
    const vCoord = n.distanceFromStart / uvLengthDivisor;
    uvs[ui] = 0;
    uvs[ui + 1] = vCoord;
    uvs[ui + 2] = uvWidthScale;
    uvs[ui + 3] = vCoord;

    if (i < count - 1) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      // CCW winding for upward (+Y) normal in right-handed Three.js space
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildBarrierWallGeometry(
  nodes: RouteNode[],
  offset: number,
  height: number,
  thickness: number
): THREE.BufferGeometry {
  const count = nodes.length;
  const positions = new Float32Array(count * 4 * 3);
  const uvs = new Float32Array(count * 4 * 2);
  const indices: number[] = [];

  for (let i = 0; i < count; i++) {
    const n = nodes[i];
    const rx = -n.tangentZ;
    const rz = n.tangentX;
    const inner = offset - thickness * 0.5;
    const outer = offset + thickness * 0.5;

    const ix = n.x + rx * inner;
    const iz = n.z + rz * inner;
    const ox = n.x + rx * outer;
    const oz = n.z + rz * outer;
    const y0 = n.y;
    const y1 = n.y + height;

    const base = i * 12;
    // 0: inner bottom, 1: inner top, 2: outer top, 3: outer bottom
    positions[base] = ix;
    positions[base + 1] = y0;
    positions[base + 2] = iz;
    positions[base + 3] = ix;
    positions[base + 4] = y1;
    positions[base + 5] = iz;
    positions[base + 6] = ox;
    positions[base + 7] = y1;
    positions[base + 8] = oz;
    positions[base + 9] = ox;
    positions[base + 10] = y0;
    positions[base + 11] = oz;

    const v = n.distanceFromStart / 8;
    const ub = i * 8;
    uvs[ub] = 0;
    uvs[ub + 1] = v;
    uvs[ub + 2] = 1;
    uvs[ub + 3] = v;
    uvs[ub + 4] = 0;
    uvs[ub + 5] = v;
    uvs[ub + 6] = 1;
    uvs[ub + 7] = v;

    if (i < count - 1) {
      const a = i * 4;
      const b = (i + 1) * 4;
      // Inner face (-X outward)
      indices.push(a, a + 1, b, a + 1, b + 1, b);
      // Top face (+Y outward)
      indices.push(a + 1, a + 2, b + 1, a + 2, b + 2, b + 1);
      // Outer face (+X outward)
      indices.push(a + 2, a + 3, b + 2, a + 3, b + 3, b + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildEmbankmentGeometry(
  nodes: RouteNode[],
  baseFloorY: number
): THREE.BufferGeometry {
  const count = nodes.length;
  const positions = new Float32Array(count * 4 * 3);
  const indices: number[] = [];

  for (let i = 0; i < count; i++) {
    const n = nodes[i];
    const rx = -n.tangentZ;
    const rz = n.tangentX;
    const topY = n.y - 0.14;
    const skirtY = Math.min(baseFloorY, topY - 0.8);

    const b = i * 12;
    // 0: left toe, 1: left plateau, 2: right plateau, 3: right toe
    positions[b] = n.x + rx * -34;
    positions[b + 1] = skirtY;
    positions[b + 2] = n.z + rz * -34;

    positions[b + 3] = n.x + rx * -23.5;
    positions[b + 4] = topY;
    positions[b + 5] = n.z + rz * -23.5;

    positions[b + 6] = n.x + rx * 23.5;
    positions[b + 7] = topY;
    positions[b + 8] = n.z + rz * 23.5;

    positions[b + 9] = n.x + rx * 34;
    positions[b + 10] = skirtY;
    positions[b + 11] = n.z + rz * 34;

    if (i < count - 1) {
      const a = i * 4;
      const c = (i + 1) * 4;
      // Left slope
      indices.push(a, a + 1, c, a + 1, c + 1, c);
      // Top plateau
      indices.push(a + 1, a + 2, c + 1, a + 2, c + 2, c + 1);
      // Right slope
      indices.push(a + 2, a + 3, c + 2, a + 3, c + 3, c + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createGateBannerTexture(title: string, subtitle: string, accent: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 504, 120);

  ctx.fillStyle = accent;
  ctx.font = 'bold 20px Outfit, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(subtitle.toUpperCase().slice(0, 32), 256, 40);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 34px Outfit, sans-serif';
  ctx.fillText(title.slice(0, 26), 256, 88);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function buildRouteWorld(
  route: ComputedDriveRoute,
  textures: ProceduralTexturePack
): BuiltRouteWorld {
  const root = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const extraTextures: THREE.Texture[] = [];
  let isDisposed = false;

  const texLoader = new THREE.TextureLoader();
  texLoader.setCrossOrigin('anonymous');

  const nodes = route.nodes;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let minY = Infinity;

  for (const n of nodes) {
    if (n.x < minX) minX = n.x;
    if (n.x > maxX) maxX = n.x;
    if (n.z < minZ) minZ = n.z;
    if (n.z > maxZ) maxZ = n.z;
    if (n.y < minY) minY = n.y;
  }

  const worldSeed = route.worldSeed;
  const seedOffsetXZ = worldSeed
    ? latLngToLocalXZ(route.originLatLng, worldSeed.center)
    : {x: 0, z: 0};
  const baseRoadY = nodes[0]?.y ?? 0;

  const sampleCorridorGroundY = (wx: number, wz: number): number => {
    if (!worldSeed) return minY - 1.2;
    return (
      baseRoadY +
      sampleWorldSeedHeight(worldSeed, wx - seedOffsetXZ.x, wz - seedOffsetXZ.z)
    );
  };

  // 1. Extensive Ground Terrain Skirt + WorldSeed Google Maps Satellite Mesh
  const centerX = (minX + maxX) * 0.5;
  const centerZ = (minZ + maxZ) * 0.5;
  const spanX = Math.max(2400, maxX - minX + 1800);
  const spanZ = Math.max(2400, maxZ - minZ + 1800);

  const groundGeo = new THREE.PlaneGeometry(spanX, spanZ, 1, 1);
  groundGeo.rotateX(-Math.PI / 2);
  const groundMat = new THREE.MeshStandardMaterial({
    color: 0x1a2433,
    roughness: 0.94,
    metalness: 0.04,
  });
  geometries.push(groundGeo);
  materials.push(groundMat);
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.position.set(centerX, minY - 1.6, centerZ);
  ground.receiveShadow = true;
  root.add(ground);

  if (worldSeed && worldSeed.bounds.widthMeters > 50) {
    const segs = 48;
    const satGeo = new THREE.PlaneGeometry(
      worldSeed.bounds.widthMeters,
      worldSeed.bounds.depthMeters,
      segs,
      segs
    );
    satGeo.rotateX(-Math.PI / 2);
    const pos = satGeo.attributes.position as THREE.BufferAttribute;
    const halfW = worldSeed.bounds.widthMeters * 0.5;
    const halfD = worldSeed.bounds.depthMeters * 0.5;
    const nodeStride = Math.max(1, Math.floor(nodes.length / 110));

    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const lz = pos.getZ(i);
      const wx = lx + seedOffsetXZ.x;
      const wz = lz + seedOffsetXZ.z;

      let nearDist2 = Infinity;
      let nearY = baseRoadY;
      for (let ni = 0; ni < nodes.length; ni += nodeStride) {
        const nd = nodes[ni];
        const dx = wx - nd.x;
        const dz = wz - nd.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < nearDist2) {
          nearDist2 = d2;
          nearY = nd.y;
        }
      }
      const nearDist = Math.sqrt(nearDist2);
      const terrainY = baseRoadY + sampleWorldSeedHeight(worldSeed, lx, lz) - 0.65;
      const roadCutY = nearY - 1.55;
      const corridorBlend = Math.min(1, Math.max(0, (nearDist - 22) / 32));
      const edgeNorm = Math.max(Math.abs(lx / halfW), Math.abs(lz / halfD));
      const skirtBlend =
        edgeNorm <= 0.85 ? 1 : Math.max(0, 1 - (edgeNorm - 0.85) / 0.15);
      const blendedY = roadCutY + (terrainY - roadCutY) * corridorBlend;
      pos.setY(i, minY - 1.5 + (blendedY - (minY - 1.5)) * skirtBlend);
    }
    satGeo.computeVertexNormals();

    const satMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.92,
      metalness: 0.03,
    });
    geometries.push(satGeo);
    materials.push(satMat);

    texLoader.load(
      worldSeed.satelliteImageUrl,
      (tex) => {
        if (isDisposed) {
          tex.dispose();
          return;
        }
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
        satMat.map = tex;
        satMat.needsUpdate = true;
        extraTextures.push(tex);
      },
      undefined,
      () => {
        satMat.color.setHex(0x1f2d3d);
      }
    );

    const satMesh = new THREE.Mesh(satGeo, satMat);
    satMesh.position.set(seedOffsetXZ.x, 0, seedOffsetXZ.z);
    satMesh.receiveShadow = true;
    root.add(satMesh);
  }

  // 2. Road Sub-base Embankment & Roadside Berm (supports elevated hills & roadside trees)
  const baseGeo = buildEmbankmentGeometry(nodes, minY - 1.6);
  const baseMat = new THREE.MeshStandardMaterial({
    color: 0x263142,
    roughness: 0.92,
    metalness: 0.04,
  });
  geometries.push(baseGeo);
  materials.push(baseMat);
  const baseMesh = new THREE.Mesh(baseGeo, baseMat);
  baseMesh.receiveShadow = true;
  root.add(baseMesh);

  // 3. Multi-lane Asphalt Road Ribbon
  const roadGeo = buildRibbonGeometry(nodes, -8.5, 8.5, 0.0, 1, 18);
  const roadMat = new THREE.MeshStandardMaterial({
    map: textures.asphaltMap,
    roughnessMap: textures.asphaltRoughnessMap,
    roughness: 0.82,
    metalness: 0.08,
  });
  geometries.push(roadGeo);
  materials.push(roadMat);
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  root.add(roadMesh);

  // 4. Left & Right Paved Shoulders / Curbs (raised 14cm sidewalk step)
  const leftShoulderGeo = buildRibbonGeometry(nodes, -11.5, -8.5, 0.14, 1, 12);
  const rightShoulderGeo = buildRibbonGeometry(nodes, 8.5, 11.5, 0.14, 1, 12);
  const shoulderMat = new THREE.MeshStandardMaterial({
    map: textures.curbMap,
    roughness: 0.85,
    metalness: 0.06,
  });
  geometries.push(leftShoulderGeo, rightShoulderGeo);
  materials.push(shoulderMat);
  const lShoulder = new THREE.Mesh(leftShoulderGeo, shoulderMat);
  const rShoulder = new THREE.Mesh(rightShoulderGeo, shoulderMat);
  lShoulder.receiveShadow = true;
  rShoulder.receiveShadow = true;
  root.add(lShoulder, rShoulder);

  // 5. Sleek Low Guardrails along outer corridor
  const leftRailGeo = buildBarrierWallGeometry(nodes, -11.35, 0.65, 0.28);
  const rightRailGeo = buildBarrierWallGeometry(nodes, 11.35, 0.65, 0.28);
  const railMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    metalness: 0.65,
    roughness: 0.42,
  });
  geometries.push(leftRailGeo, rightRailGeo);
  materials.push(railMat);
  root.add(
    new THREE.Mesh(leftRailGeo, railMat),
    new THREE.Mesh(rightRailGeo, railMat)
  );

  // 6. Instanced Holographic Route Guide Chevrons along Centerline
  const chevronShape = new THREE.Shape();
  chevronShape.moveTo(0, 1.3);
  chevronShape.lineTo(1.25, -0.5);
  chevronShape.lineTo(0.7, -0.5);
  chevronShape.lineTo(0, 0.55);
  chevronShape.lineTo(-0.7, -0.5);
  chevronShape.lineTo(-1.25, -0.5);
  chevronShape.closePath();
  const chevronGeo = new THREE.ShapeGeometry(chevronShape);
  chevronGeo.rotateX(-Math.PI / 2);
  const chevronMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.55,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  geometries.push(chevronGeo);
  materials.push(chevronMat);

  const chevronIndices: number[] = [];
  let lastChevronDist = 25;
  for (let i = 1; i < nodes.length - 1; i++) {
    if (nodes[i].distanceFromStart - lastChevronDist >= 55) {
      chevronIndices.push(i);
      lastChevronDist = nodes[i].distanceFromStart;
    }
  }
  if (chevronIndices.length > 0) {
    const chevInst = new THREE.InstancedMesh(
      chevronGeo,
      chevronMat,
      chevronIndices.length
    );
    const dummy = new THREE.Object3D();
    chevronIndices.forEach((ni, idx) => {
      const n = nodes[ni];
      dummy.position.set(n.x, n.y + 0.04, n.z);
      dummy.rotation.set(0, -n.headingRad, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      chevInst.setMatrixAt(idx, dummy.matrix);
    });
    chevInst.instanceMatrix.needsUpdate = true;
    chevInst.computeBoundingSphere();
    root.add(chevInst);
  }

  // 7. Instanced Streetlamps along both shoulders
  const lampPoleGeo = new THREE.CylinderGeometry(0.09, 0.13, 6.2, 8);
  lampPoleGeo.translate(0, 3.1, 0);
  const lampBulbGeo = new THREE.BoxGeometry(0.85, 0.14, 0.35);
  const lampPoleMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    metalness: 0.78,
    roughness: 0.32,
  });
  const lampBulbMat = new THREE.MeshStandardMaterial({
    color: 0xfef3c7,
    emissive: 0xfde68a,
    emissiveIntensity: 1.5,
    roughness: 0.2,
  });
  geometries.push(lampPoleGeo, lampBulbGeo);
  materials.push(lampPoleMat, lampBulbMat);

  const lampTransforms: {x: number; y: number; z: number; rotY: number; side: number}[] = [];
  let lastLampDist = 18;
  for (let i = 1; i < nodes.length - 1; i++) {
    if (nodes[i].distanceFromStart - lastLampDist >= 46) {
      const n = nodes[i];
      const rx = -n.tangentZ;
      const rz = n.tangentX;
      const side = lampTransforms.length % 2 === 0 ? 1 : -1;
      lampTransforms.push({
        x: n.x + rx * 10.6 * side,
        y: n.y,
        z: n.z + rz * 10.6 * side,
        rotY: -n.headingRad + (side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5),
        side,
      });
      lastLampDist = n.distanceFromStart;
    }
  }
  if (lampTransforms.length > 0) {
    const poleInst = new THREE.InstancedMesh(
      lampPoleGeo,
      lampPoleMat,
      lampTransforms.length
    );
    const bulbInst = new THREE.InstancedMesh(
      lampBulbGeo,
      lampBulbMat,
      lampTransforms.length
    );
    const dummy = new THREE.Object3D();
    lampTransforms.forEach((lt, idx) => {
      dummy.position.set(lt.x, lt.y, lt.z);
      dummy.rotation.set(0, lt.rotY, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      poleInst.setMatrixAt(idx, dummy.matrix);

      // Extend arm inward toward road
      const inward = 0.9;
      dummy.position.set(
        lt.x - Math.sin(lt.rotY) * inward,
        lt.y + 6.15,
        lt.z - Math.cos(lt.rotY) * inward
      );
      dummy.updateMatrix();
      bulbInst.setMatrixAt(idx, dummy.matrix);
    });
    poleInst.instanceMatrix.needsUpdate = true;
    bulbInst.instanceMatrix.needsUpdate = true;
    poleInst.computeBoundingSphere();
    bulbInst.computeBoundingSphere();
    root.add(poleInst, bulbInst);
  }

  // 8. Spatial clearance grid so procedural buildings & trees NEVER overlap any road segment
  const cellSize = 24;
  const occupiedCells: Record<string, boolean> = {};
  for (const n of nodes) {
    const cx = Math.round(n.x / cellSize);
    const cz = Math.round(n.z / cellSize);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        occupiedCells[`${cx + dx},${cz + dz}`] = true;
      }
    }
  }
  const isClearOfRoad = (px: number, pz: number, minClearance: number): boolean => {
    const cx = Math.round(px / cellSize);
    const cz = Math.round(pz / cellSize);
    if (occupiedCells[`${cx},${cz}`]) {
      // Exact check only when near road grid cell
      for (let i = 0; i < nodes.length; i += 2) {
        const d = Math.hypot(px - nodes[i].x, pz - nodes[i].z);
        if (d < minClearance) return false;
      }
    }
    return true;
  };

  // 9. Street View Textured Commercial Buildings, 2-Story Residential Houses & Trees
  const rand = seededRandom(Math.abs(Math.round(route.originLatLng.lat * 10000)) + 42);
  const buildingPlacements: {
    x: number;
    y: number;
    z: number;
    w: number;
    h: number;
    d: number;
    rotY: number;
    tint: THREE.Color;
    batchIdx: number;
  }[] = [];
  const housePlacements: {
    x: number;
    y: number;
    z: number;
    w: number;
    h: number;
    d: number;
    rotY: number;
    roofH: number;
    tint: THREE.Color;
    batchIdx: number;
  }[] = [];
  const treePlacements: {
    x: number;
    y: number;
    z: number;
    scale: number;
    tint: THREE.Color;
  }[] = [];

  const buildingMat = new THREE.MeshStandardMaterial({
    map: textures.buildingMap,
    emissiveMap: textures.buildingEmissiveMap,
    emissive: new THREE.Color(0xfffbeb),
    emissiveIntensity: 0.35,
    roughness: 0.55,
    metalness: 0.25,
  });
  materials.push(buildingMat);

  const svBuildingMats: THREE.MeshStandardMaterial[] = [buildingMat];

  const defaultHouseMat = new THREE.MeshStandardMaterial({
    map: textures.houseMap,
    roughness: 0.78,
    metalness: 0.06,
  });
  materials.push(defaultHouseMat);
  const svHouseMats: THREE.MeshStandardMaterial[] = [defaultHouseMat];

  const placedGrid: Record<string, boolean> = {};
  for (let i = 0; i < nodes.length; i += 2) {
    const n = nodes[i];
    const rx = -n.tangentZ;
    const rz = n.tangentX;
    const corridorProgress = i / Math.max(1, nodes.length - 1);

    for (const side of [-1, 1]) {
      // Roadside trees
      if (rand() > 0.35) {
        const distOut = 15 + rand() * 8;
        const tx = n.x + rx * distOut * side;
        const tz = n.z + rz * distOut * side;
        if (isClearOfRoad(tx, tz, 13.8)) {
          const gKey = `T:${Math.round(tx / 9)},${Math.round(tz / 9)}`;
          if (!placedGrid[gKey]) {
            placedGrid[gKey] = true;
            const c = new THREE.Color().setHSL(
              0.27 + (rand() - 0.5) * 0.08,
              0.42 + rand() * 0.16,
              0.28 + rand() * 0.14
            );
            treePlacements.push({
              x: tx,
              y: n.y,
              z: tz,
              scale: 0.85 + rand() * 0.3,
              tint: c,
            });
          }
        }
      }

      // Roadside commercial towers & residential houses along the route
      for (let tier = 0; tier < 2; tier++) {
        const distOut = (tier === 0 ? 34 : 74) + rand() * 24;
        const bx = n.x + rx * distOut * side + (rand() - 0.5) * 14;
        const bz = n.z + rz * distOut * side + (rand() - 0.5) * 14;
        const bKey = `B:${Math.round(bx / 26)},${Math.round(bz / 26)}`;
        if (placedGrid[bKey]) continue;
        if (!isClearOfRoad(bx, bz, 23)) continue;

        placedGrid[bKey] = true;
        const baseGroundY = Math.min(
          n.y - 0.4,
          Math.max(minY - 1.5, sampleCorridorGroundY(bx, bz))
        );
        const shade = 0.78 + rand() * 0.22;
        const isResidentialLot =
          tier === 1 && (corridorProgress > 0.35 || rand() > 0.58);

        if (isResidentialLot) {
          const w = 10.5 + rand() * 5.0;
          const d = 10.5 + rand() * 5.0;
          const h = 6.0 + rand() * 3.2;
          housePlacements.push({
            x: bx,
            y: baseGroundY,
            z: bz,
            w,
            h,
            d,
            rotY: -n.headingRad + (side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5),
            roofH: 2.8 + rand() * 1.3,
            tint: new THREE.Color(shade, shade * 0.98, shade * 0.95),
            batchIdx: Math.floor(rand() * svHouseMats.length),
          });
        } else {
          const w = 14 + rand() * 18;
          const d = 14 + rand() * 18;
          const h = (tier === 0 ? 14 : 22) + rand() * (tier === 0 ? 30 : 54);
          buildingPlacements.push({
            x: bx,
            y: baseGroundY,
            z: bz,
            w,
            h,
            d,
            rotY: -n.headingRad + (rand() > 0.5 ? 0 : Math.PI / 2),
            tint: new THREE.Color(shade * 0.85, shade * 0.88, shade),
            batchIdx: Math.floor(rand() * svBuildingMats.length),
          });
        }
      }
    }
  }

  const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  unitBoxGeo.translate(0, 0.5, 0); // bottom-center pivot
  geometries.push(unitBoxGeo);

  if (buildingPlacements.length > 0) {
    const grouped: Array<typeof buildingPlacements> = svBuildingMats.map(() => []);
    for (const bp of buildingPlacements) {
      grouped[bp.batchIdx % svBuildingMats.length].push(bp);
    }
    const dummy = new THREE.Object3D();
    grouped.forEach((batch, bIdx) => {
      if (batch.length === 0) return;
      const bInst = new THREE.InstancedMesh(
        unitBoxGeo,
        svBuildingMats[bIdx],
        batch.length
      );
      bInst.receiveShadow = true;
      bInst.castShadow = true;
      batch.forEach((bp, idx) => {
        const foundation = 3.5;
        dummy.position.set(bp.x, bp.y - foundation, bp.z);
        dummy.rotation.set(0, bp.rotY, 0);
        dummy.scale.set(bp.w, bp.h + foundation, bp.d);
        dummy.updateMatrix();
        bInst.setMatrixAt(idx, dummy.matrix);
        bInst.setColorAt(idx, bp.tint);
      });
      bInst.instanceMatrix.needsUpdate = true;
      if (bInst.instanceColor) bInst.instanceColor.needsUpdate = true;
      bInst.computeBoundingSphere();
      root.add(bInst);
    });
  }

  if (housePlacements.length > 0) {
    const roofGeo = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4);
    roofGeo.rotateY(Math.PI / 4);
    roofGeo.translate(0, 0.5, 0);
    const roofMat = new THREE.MeshStandardMaterial({
      map: textures.houseRoofMap,
      roughness: 0.84,
      metalness: 0.06,
    });
    geometries.push(roofGeo);
    materials.push(roofMat);

    const hGrouped: Array<typeof housePlacements> = svHouseMats.map(() => []);
    for (const hp of housePlacements) {
      hGrouped[hp.batchIdx % svHouseMats.length].push(hp);
    }

    const dummy = new THREE.Object3D();
    hGrouped.forEach((batch, hIdx) => {
      if (batch.length === 0) return;
      const hInst = new THREE.InstancedMesh(
        unitBoxGeo,
        svHouseMats[hIdx],
        batch.length
      );
      hInst.receiveShadow = true;
      hInst.castShadow = true;
      batch.forEach((hp, idx) => {
        const foundation = 3.0;
        dummy.position.set(hp.x, hp.y - foundation, hp.z);
        dummy.rotation.set(0, hp.rotY, 0);
        dummy.scale.set(hp.w, hp.h + foundation, hp.d);
        dummy.updateMatrix();
        hInst.setMatrixAt(idx, dummy.matrix);
        hInst.setColorAt(idx, hp.tint);
      });
      hInst.instanceMatrix.needsUpdate = true;
      if (hInst.instanceColor) hInst.instanceColor.needsUpdate = true;
      hInst.computeBoundingSphere();
      root.add(hInst);
    });

    const roofInst = new THREE.InstancedMesh(
      roofGeo,
      roofMat,
      housePlacements.length
    );
    roofInst.castShadow = true;
    roofInst.receiveShadow = true;
    housePlacements.forEach((hp, idx) => {
      dummy.position.set(hp.x, hp.y + hp.h - 0.05, hp.z);
      dummy.rotation.set(0, hp.rotY, 0);
      dummy.scale.set(hp.w + 1.2, hp.roofH, hp.d + 1.2);
      dummy.updateMatrix();
      roofInst.setMatrixAt(idx, dummy.matrix);
    });
    roofInst.instanceMatrix.needsUpdate = true;
    roofInst.computeBoundingSphere();
    root.add(roofInst);
  }

  if (treePlacements.length > 0) {
    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 2.6, 7);
    trunkGeo.translate(0, 1.3, 0);
    const canopyGeo = new THREE.ConeGeometry(1.8, 4.4, 8);
    canopyGeo.translate(0, 4.2, 0);

    const trunkMat = new THREE.MeshStandardMaterial({
      color: 0x4b3621,
      roughness: 0.9,
      metalness: 0.02,
    });
    const canopyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.78,
      metalness: 0.04,
    });
    geometries.push(trunkGeo, canopyGeo);
    materials.push(trunkMat, canopyMat);

    const trunkInst = new THREE.InstancedMesh(
      trunkGeo,
      trunkMat,
      treePlacements.length
    );
    const canopyInst = new THREE.InstancedMesh(
      canopyGeo,
      canopyMat,
      treePlacements.length
    );
    trunkInst.castShadow = true;
    canopyInst.castShadow = true;
    const dummy = new THREE.Object3D();

    treePlacements.forEach((tp, idx) => {
      dummy.position.set(tp.x, tp.y - 0.1, tp.z);
      dummy.rotation.set(0, idx * 1.1, 0);
      dummy.scale.setScalar(tp.scale);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(idx, dummy.matrix);
      canopyInst.setMatrixAt(idx, dummy.matrix);
      canopyInst.setColorAt(idx, tp.tint);
    });
    trunkInst.instanceMatrix.needsUpdate = true;
    canopyInst.instanceMatrix.needsUpdate = true;
    if (canopyInst.instanceColor) canopyInst.instanceColor.needsUpdate = true;
    trunkInst.computeBoundingSphere();
    canopyInst.computeBoundingSphere();
    root.add(trunkInst, canopyInst);
  }

  // 10. Start & Finish Gantry Arches
  const buildGantry = (
    node: RouteNode,
    title: string,
    subtitle: string,
    accentHex: string
  ) => {
    const g = new THREE.Group();
    g.position.set(node.x, node.y, node.z);
    g.rotation.y = -node.headingRad;

    const pillarGeo = new THREE.BoxGeometry(0.6, 7.2, 0.6);
    const crossGeo = new THREE.BoxGeometry(19.2, 1.5, 0.7);
    const signGeo = new THREE.PlaneGeometry(13.5, 2.8);
    geometries.push(pillarGeo, crossGeo, signGeo);

    const pillarMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      metalness: 0.75,
      roughness: 0.3,
    });
    const bannerTex = createGateBannerTexture(title, subtitle, accentHex);
    extraTextures.push(bannerTex);
    const signMat = new THREE.MeshBasicMaterial({map: bannerTex});
    materials.push(pillarMat, signMat);

    const lPillar = new THREE.Mesh(pillarGeo, pillarMat);
    lPillar.position.set(-9.4, 3.6, 0);
    const rPillar = new THREE.Mesh(pillarGeo, pillarMat);
    rPillar.position.set(9.4, 3.6, 0);
    const cross = new THREE.Mesh(crossGeo, pillarMat);
    cross.position.set(0, 7.2, 0);

    const signFront = new THREE.Mesh(signGeo, signMat);
    signFront.position.set(0, 7.2, 0.38);
    const signBack = new THREE.Mesh(signGeo, signMat);
    signBack.position.set(0, 7.2, -0.38);
    signBack.rotation.y = Math.PI;

    g.add(lPillar, rPillar, cross, signFront, signBack);
    root.add(g);
  };

  if (nodes.length >= 2) {
    buildGantry(nodes[0], route.originLabel, 'Starting Grid', '#38bdf8');
    buildGantry(
      nodes[nodes.length - 1],
      route.destinationLabel,
      'Finish Line',
      '#10b981'
    );
  }

  // 11. Real Google Places Landmark Discovery Checkpoints
  const landmarkGates: LandmarkGateVisual[] = [];
  const pylonGeo = new THREE.CylinderGeometry(0.22, 0.32, 4.6, 12);
  const ringGeo = new THREE.TorusGeometry(6.8, 0.16, 10, 36, Math.PI);
  const beaconGeo = new THREE.OctahedronGeometry(0.9, 0);
  geometries.push(pylonGeo, ringGeo, beaconGeo);

  for (const lm of route.landmarks) {
    const g = new THREE.Group();
    const nearest = nodes.reduce((best, cur) =>
      Math.abs(cur.distanceFromStart - lm.distanceAlongRoute) <
      Math.abs(best.distanceFromStart - lm.distanceAlongRoute)
        ? cur
        : best
    );
    g.position.set(lm.x, lm.y, lm.z);
    g.rotation.y = -nearest.headingRad;

    const ringMat = new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.4,
      roughness: 0.25,
      metalness: 0.5,
    });
    const pylonMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      metalness: 0.7,
      roughness: 0.35,
    });
    const bannerTex = createGateBannerTexture(lm.name, lm.category, '#38bdf8');
    const bannerGeo = new THREE.PlaneGeometry(8.5, 1.9);
    const bannerMat = new THREE.MeshBasicMaterial({map: bannerTex});
    geometries.push(bannerGeo);
    extraTextures.push(bannerTex);
    materials.push(ringMat, pylonMat, bannerMat);

    const lp = new THREE.Mesh(pylonGeo, pylonMat);
    lp.position.set(-6.8, 2.3, 0);
    const rp = new THREE.Mesh(pylonGeo, pylonMat);
    rp.position.set(6.8, 2.3, 0);

    const arch = new THREE.Mesh(ringGeo, ringMat);
    arch.position.set(0, 4.4, 0);

    const beacon = new THREE.Mesh(beaconGeo, ringMat);
    beacon.position.set(0, 6.4, 0);

    const sign = new THREE.Mesh(bannerGeo, bannerMat);
    sign.position.set(0, 8.6, 0);
    const signBack = new THREE.Mesh(bannerGeo, bannerMat);
    signBack.position.set(0, 8.6, 0);
    signBack.rotation.y = Math.PI;

    g.add(lp, rp, arch, beacon, sign, signBack);
    root.add(g);

    landmarkGates.push({
      landmarkId: lm.id,
      group: g,
      beacon,
      ringMat,
      collected: lm.collected,
    });
  }

  // Exact terrain, sidewalk curb, embankment slope, and grass surface queries
  const getSurfaceAt = (x: number, z: number): 'road' | 'sidewalk' | 'grass' => {
    const sample = sampleRouteAtPosition(x, z, nodes, 0);
    const absLat = Math.abs(sample.lateralOffset);
    if (absLat <= 8.5) return 'road';
    if (absLat <= 11.5) return 'sidewalk';
    return 'grass';
  };

  const groundHeightAt = (x: number, z: number): number => {
    const sample = sampleRouteAtPosition(x, z, nodes, 0);
    const absLat = Math.abs(sample.lateralOffset);
    if (absLat <= 8.5) return sample.projY;
    if (absLat <= 11.5) return sample.projY + 0.14;
    const plateauY = sample.projY - 0.14;
    if (absLat <= 23.5) return plateauY;
    const outerY = worldSeed
      ? baseRoadY +
        sampleWorldSeedHeight(worldSeed, x - seedOffsetXZ.x, z - seedOffsetXZ.z) -
        0.65
      : Math.min(minY - 1.6, plateauY - 0.8);
    if (absLat >= 34) return outerY;
    const t = (absLat - 23.5) / (34 - 23.5);
    return plateauY + (outerY - plateauY) * t;
  };

  interface RouteOBB {
    x: number;
    z: number;
    halfW: number;
    halfD: number;
    cosR: number;
    sinR: number;
  }
  const routeColliders: RouteOBB[] = [];
  for (const bp of buildingPlacements) {
    routeColliders.push({
      x: bp.x,
      z: bp.z,
      halfW: bp.w * 0.5,
      halfD: bp.d * 0.5,
      cosR: Math.cos(bp.rotY),
      sinR: Math.sin(bp.rotY),
    });
  }
  for (const hp of housePlacements) {
    routeColliders.push({
      x: hp.x,
      z: hp.z,
      halfW: hp.w * 0.5,
      halfD: hp.d * 0.5,
      cosR: Math.cos(hp.rotY),
      sinR: Math.sin(hp.rotY),
    });
  }
  for (const tp of treePlacements) {
    routeColliders.push({
      x: tp.x,
      z: tp.z,
      halfW: 0.55 * tp.scale,
      halfD: 0.55 * tp.scale,
      cosR: 1,
      sinR: 0,
    });
  }

  const resolveCollision = (x: number, z: number, radius: number) => {
    let rx = x;
    let rz = z;
    let hit = false;
    let outNx = 0;
    let outNz = 0;

    for (const b of routeColliders) {
      const dx = rx - b.x;
      const dz = rz - b.z;
      const maxSpan = b.halfW + b.halfD + radius;
      if (Math.abs(dx) > maxSpan || Math.abs(dz) > maxSpan) continue;

      // Transform into OBB local frame (rotated by rotY around Y)
      const lx = dx * b.cosR - dz * b.sinR;
      const lz = dx * b.sinR + dz * b.cosR;
      const cx = Math.max(-b.halfW, Math.min(lx, b.halfW));
      const cz = Math.max(-b.halfD, Math.min(lz, b.halfD));
      const dlx = lx - cx;
      const dlz = lz - cz;
      const dSq = dlx * dlx + dlz * dlz;

      if (dSq < radius * radius) {
        hit = true;
        let lnx = 0;
        let lnz = 0;
        let pen = 0;
        if (dSq > 0.00001) {
          const d = Math.sqrt(dSq);
          lnx = dlx / d;
          lnz = dlz / d;
          pen = radius - d;
        } else {
          const dL = Math.abs(lx + b.halfW);
          const dR = Math.abs(b.halfW - lx);
          const dT = Math.abs(lz + b.halfD);
          const dB = Math.abs(b.halfD - lz);
          const m = Math.min(dL, dR, dT, dB);
          if (m === dL) {
            lnx = -1;
            pen = dL + radius;
          } else if (m === dR) {
            lnx = 1;
            pen = dR + radius;
          } else if (m === dT) {
            lnz = -1;
            pen = dT + radius;
          } else {
            lnz = 1;
            pen = dB + radius;
          }
        }
        // Rotate normal back into world XZ
        const wnx = lnx * b.cosR + lnz * b.sinR;
        const wnz = -lnx * b.sinR + lnz * b.cosR;
        rx += wnx * pen;
        rz += wnz * pen;
        outNx = wnx;
        outNz = wnz;
      }
    }

    return {x: rx, z: rz, nx: outNx, nz: outNz, hit};
  };

  const houseDoors: HouseDoorPoint[] = housePlacements.map((hp, idx) => {
    const doorOffset = hp.d * 0.5 + 1.25;
    const sinY = Math.sin(hp.rotY);
    const cosY = Math.cos(hp.rotY);
    const doorX = hp.x + sinY * doorOffset;
    const doorZ = hp.z + cosY * doorOffset;
    return {
      id: `route-house-${idx}`,
      label: `${110 + (idx * 7) % 880} Route Side House`,
      doorX,
      doorY: groundHeightAt(doorX, doorZ),
      doorZ,
      facingHeadingRad: hp.rotY,
    };
  });

  const getNearestHouseDoor = (
    x: number,
    z: number,
    maxDist = 4.8
  ): (HouseDoorPoint & {dist: number}) | null => {
    let best: (HouseDoorPoint & {dist: number}) | null = null;
    for (const hd of houseDoors) {
      const dist = Math.hypot(hd.doorX - x, hd.doorZ - z);
      if (dist <= maxDist && (!best || dist < best.dist)) {
        best = {...hd, dist};
      }
    }
    return best;
  };

  return {
    root,
    landmarkGates,
    buildingMat,
    lampBulbMat,
    groundMat,
    groundHeightAt,
    getSurfaceAt,
    resolveCollision,
    getNearestHouseDoor,
    updateEffects: (_dt: number, elapsed: number) => {
      for (const m of svBuildingMats) {
        if (m !== buildingMat) {
          m.emissiveIntensity = buildingMat.emissiveIntensity * 0.65;
        }
      }
      for (const gate of landmarkGates) {
        gate.beacon.rotation.y = elapsed * 2.1;
        gate.beacon.position.y = 6.4 + Math.sin(elapsed * 2.8) * 0.25;
      }
    },
    setWetness: (wetness: number) => {
      roadMat.roughness = 0.82 - wetness * 0.54;
      roadMat.metalness = 0.08 + wetness * 0.22;
    },
    dispose: () => {
      isDisposed = true;
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      extraTextures.forEach((t) => t.dispose());
    },
  };
}
