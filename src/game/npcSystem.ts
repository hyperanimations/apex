import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import type {RoutePlaceLandmark} from '../types/driving';
import {
  getIntersectionSignalState,
  OPEN_WORLD_CHUNK_SIZE,
} from './trafficSignals';

export type FeaturedNpcRole = 'mecha-pin' | 'palmy';
export type WalkerRole = FeaturedNpcRole | 'pedestrian';

export interface NpcDialogueInfo {
  name: string;
  line: string;
}

export interface NpcCollisionResult {
  x: number;
  z: number;
  nx: number;
  nz: number;
  hit: boolean;
  hitVehicle?: boolean;
  hitSpeed?: number;
  hitScore?: number;
}

export type WorldCollisionFn = (
  x: number,
  z: number,
  radius: number
) => {x: number; z: number; nx: number; nz: number; hit: boolean};

export type TrafficVariant = 'sedan' | 'suv' | 'coupe' | 'taxi';

export interface StealableCarInfo {
  id: number;
  variant: TrafficVariant;
  name: string;
  x: number;
  y: number;
  z: number;
  headingRad: number;
  speed: number;
  paintHex: number;
  doorX: number;
  doorZ: number;
  dist: number;
}

export interface StolenCarResult {
  variant: TrafficVariant;
  name: string;
  paintHex: number;
  x: number;
  y: number;
  z: number;
  headingRad: number;
  speed: number;
}

export interface NpcSystem {
  root: THREE.Group;
  setEnabled: (enabled: boolean) => void;
  setCustomGlbBuffer: (
    role: FeaturedNpcRole,
    buffer: ArrayBuffer | null
  ) => Promise<void>;
  update: (
    dt: number,
    elapsed: number,
    playerX: number,
    playerZ: number,
    carX: number,
    carZ: number,
    carSpeedMs: number,
    playerInVehicle: boolean,
    isOpenWorld: boolean,
    routeNodes?: Array<{x: number; z: number; y: number; tangentX: number; tangentZ: number}>,
    resolveWorldCollision?: WorldCollisionFn,
    groundHeightAt?: (x: number, z: number) => number
  ) => void;
  resolveCollision: (
    x: number,
    z: number,
    radius: number,
    vx?: number,
    vz?: number
  ) => NpcCollisionResult;
  getNearestInteractable: (
    x: number,
    z: number
  ) => {name: string; dist: number; role: WalkerRole} | null;
  getNearestStealableCar: (
    playerX: number,
    playerZ: number,
    maxDist?: number
  ) => StealableCarInfo | null;
  stealTrafficCar: (id: number) => StolenCarResult | null;
  interactWithNearest: (
    x: number,
    z: number,
    landmarks: RoutePlaceLandmark[]
  ) => NpcDialogueInfo | null;
  checkProjectileHit: (
    x: number,
    y: number,
    z: number,
    hitRadius: number,
    splashRadius: number,
    dirX: number,
    dirZ: number,
    impulse: number
  ) => {hit: boolean; points: number};
  dispose: () => void;
}

const CHUNK_SIZE = OPEN_WORLD_CHUNK_SIZE;
const FEATURED_TARGET_HEIGHT_M = 2.15;

const LIMB_NAME = {
  torso: 'ragdoll_torso',
  head: 'ragdoll_head',
  leftArm: 'ragdoll_left_arm',
  rightArm: 'ragdoll_right_arm',
  leftLeg: 'ragdoll_left_leg',
  rightLeg: 'ragdoll_right_leg',
} as const;

interface ArticulatedLimbRefs {
  torsoGroup?: THREE.Object3D;
  headPivot?: THREE.Object3D;
  leftArmPivot?: THREE.Object3D;
  rightArmPivot?: THREE.Object3D;
  leftLegPivot?: THREE.Object3D;
  rightLegPivot?: THREE.Object3D;
}

interface WalkerNpc {
  id: number;
  name: string;
  role: WalkerRole;
  group: THREE.Group;
  modelHolder: THREE.Group;
  limbs: ArticulatedLimbRefs;
  x: number;
  y: number;
  z: number;
  headingRad: number;
  speed: number;
  walkPhase: number;
  turnTimer: number;
  dodgeTimer: number;
  knockVx: number;
  knockVy: number;
  knockVz: number;
  offsetY: number;
  stunTimer: number;
  ragdollActive: boolean;
  ragdollTimer: number;
  recoverTimer: number;
  hitCooldown: number;
  ragdollPhase: number;
  limbFlailAmp: number;
  angVelX: number;
  angVelY: number;
  angVelZ: number;
  ragRotX: number;
  ragRotY: number;
  ragRotZ: number;
  groundSprawlSign: 1 | -1;
  radius: number;
}

interface TrafficCarNpc {
  id: number;
  variant: TrafficVariant;
  paintHex: number;
  group: THREE.Group;
  bodyHolder: THREE.Group;
  wheels: THREE.Mesh[];
  tailLights: THREE.Mesh[];
  x: number;
  y: number;
  z: number;
  axis: 'ns' | 'ew';
  dir: 1 | -1;
  laneCoord: number; // Fixed X (for ns) or fixed Z (for ew)
  headingRad: number;
  pitchRad: number;
  yawOffset: number;
  spinVel: number;
  knockVx: number;
  knockVz: number;
  bounceVy: number;
  offsetY: number;
  stunTimer: number;
  hitCooldown: number;
  turnCooldown: number;
  speed: number;
  maxSpeed: number;
  radius: number;
  wheelRadius: number;
  routeProgressDist: number;
  routeNodeIdx: number;
  routeLaneSide: number;
  routeInitialized: boolean;
  laneRecoverTimer?: number;
}

function buildMechaPinTemplate(
  geometries: THREE.BufferGeometry[],
  materials: THREE.Material[]
): THREE.Group {
  const g = new THREE.Group();

  const armorRed = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    metalness: 0.52,
    roughness: 0.34,
  });
  const darkMetal = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    metalness: 0.78,
    roughness: 0.28,
  });
  const chromeNeedle = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.92,
    roughness: 0.14,
  });
  const visorCyan = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 1.5,
    roughness: 0.15,
  });
  materials.push(armorRed, darkMetal, chromeNeedle, visorCyan);

  const torsoGroup = new THREE.Group();
  torsoGroup.name = LIMB_NAME.torso;
  g.add(torsoGroup);

  // Articulated legs pivoted at hips (y = 0.58)
  const legGeo = new THREE.BoxGeometry(0.26, 0.58, 0.3);
  legGeo.translate(0, -0.29, 0);
  geometries.push(legGeo);

  const leftLegPivot = new THREE.Group();
  leftLegPivot.name = LIMB_NAME.leftLeg;
  leftLegPivot.position.set(-0.26, 0.58, 0);
  const legL = new THREE.Mesh(legGeo, darkMetal);
  legL.castShadow = true;
  leftLegPivot.add(legL);

  const rightLegPivot = new THREE.Group();
  rightLegPivot.name = LIMB_NAME.rightLeg;
  rightLegPivot.position.set(0.26, 0.58, 0);
  const legR = new THREE.Mesh(legGeo, darkMetal);
  legR.castShadow = true;
  rightLegPivot.add(legR);
  g.add(leftLegPivot, rightLegPivot);

  // Armored pushpin torso & upper head/spire pivot
  const bodyGeo = new THREE.CylinderGeometry(0.46, 0.54, 0.88, 12);
  const flangeGeo = new THREE.CylinderGeometry(0.62, 0.62, 0.16, 14);
  const spireGeo = new THREE.ConeGeometry(0.16, 0.78, 10);
  geometries.push(bodyGeo, flangeGeo, spireGeo);

  const body = new THREE.Mesh(bodyGeo, armorRed);
  body.position.y = 0.96;
  body.castShadow = true;
  torsoGroup.add(body);

  const headPivot = new THREE.Group();
  headPivot.name = LIMB_NAME.head;
  headPivot.position.set(0, 1.4, 0);
  const flange = new THREE.Mesh(flangeGeo, darkMetal);
  flange.position.y = 0.04;
  flange.castShadow = true;
  const spire = new THREE.Mesh(spireGeo, chromeNeedle);
  spire.position.y = 0.5;
  spire.castShadow = true;
  headPivot.add(flange, spire);
  g.add(headPivot);

  // Cyan mech visor & eyes (-Z facing forward)
  const visorGeo = new THREE.BoxGeometry(0.68, 0.22, 0.14);
  geometries.push(visorGeo);
  const visor = new THREE.Mesh(visorGeo, visorCyan);
  visor.position.set(0, 1.12, -0.44);
  torsoGroup.add(visor);

  // Articulated shoulder thruster pods / mechanical arms
  const podGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.22, 12);
  podGeo.rotateZ(Math.PI / 2);
  const armGeo = new THREE.BoxGeometry(0.18, 0.56, 0.2);
  armGeo.translate(0, -0.32, 0);
  geometries.push(podGeo, armGeo);

  const leftArmPivot = new THREE.Group();
  leftArmPivot.name = LIMB_NAME.leftArm;
  leftArmPivot.position.set(-0.64, 1.12, 0);
  const podL = new THREE.Mesh(podGeo, darkMetal);
  podL.castShadow = true;
  const armL = new THREE.Mesh(armGeo, chromeNeedle);
  armL.position.set(-0.04, 0, -0.06);
  armL.castShadow = true;
  leftArmPivot.add(podL, armL);

  const rightArmPivot = new THREE.Group();
  rightArmPivot.name = LIMB_NAME.rightArm;
  rightArmPivot.position.set(0.64, 1.12, 0);
  const podR = new THREE.Mesh(podGeo, darkMetal);
  podR.castShadow = true;
  const armR = new THREE.Mesh(armGeo, chromeNeedle);
  armR.position.set(0.04, 0, -0.06);
  armR.castShadow = true;
  rightArmPivot.add(podR, armR);
  g.add(leftArmPivot, rightArmPivot);

  return g;
}

function buildPalmyTemplate(
  geometries: THREE.BufferGeometry[],
  materials: THREE.Material[]
): THREE.Group {
  const g = new THREE.Group();

  const trunkMat = new THREE.MeshStandardMaterial({
    color: 0xa16207,
    roughness: 0.78,
  });
  const trunkRingMat = new THREE.MeshStandardMaterial({
    color: 0x854d0e,
    roughness: 0.82,
  });
  const frondMat = new THREE.MeshStandardMaterial({
    color: 0x22c55e,
    roughness: 0.55,
  });
  const coconutMat = new THREE.MeshStandardMaterial({
    color: 0x5c3a21,
    roughness: 0.7,
  });
  const stickMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.6,
  });
  const mouthWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.4,
  });
  materials.push(
    trunkMat,
    trunkRingMat,
    frondMat,
    coconutMat,
    stickMat,
    mouthWhiteMat
  );

  const torsoGroup = new THREE.Group();
  torsoGroup.name = LIMB_NAME.torso;
  g.add(torsoGroup);

  // Cute articulated BFDI stick legs pivoted at hips (y = 0.58)
  const legGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.56, 8);
  const footGeo = new THREE.BoxGeometry(0.16, 0.08, 0.26);
  geometries.push(legGeo, footGeo);

  const legPivots: Array<{sx: number; name: string}> = [
    {sx: -0.18, name: LIMB_NAME.leftLeg},
    {sx: 0.18, name: LIMB_NAME.rightLeg},
  ];
  for (const {sx, name} of legPivots) {
    const legPivot = new THREE.Group();
    legPivot.name = name;
    legPivot.position.set(sx, 0.58, 0);

    const leg = new THREE.Mesh(legGeo, stickMat);
    leg.position.set(0, -0.28, 0);
    leg.castShadow = true;
    legPivot.add(leg);

    const foot = new THREE.Mesh(footGeo, stickMat);
    foot.position.set(0, -0.54, -0.06);
    foot.castShadow = true;
    legPivot.add(foot);

    g.add(legPivot);
  }

  // Segmented sandy-brown palm trunk
  const segGeo1 = new THREE.CylinderGeometry(0.3, 0.36, 0.34, 12);
  const segGeo2 = new THREE.CylinderGeometry(0.26, 0.31, 0.34, 12);
  const segGeo3 = new THREE.CylinderGeometry(0.22, 0.27, 0.34, 12);
  const segGeo4 = new THREE.CylinderGeometry(0.18, 0.23, 0.3, 12);
  geometries.push(segGeo1, segGeo2, segGeo3, segGeo4);

  const s1 = new THREE.Mesh(segGeo1, trunkMat);
  s1.position.set(0, 0.68, 0);
  s1.castShadow = true;
  const s2 = new THREE.Mesh(segGeo2, trunkRingMat);
  s2.position.set(0, 0.96, 0.02);
  s2.castShadow = true;
  const s3 = new THREE.Mesh(segGeo3, trunkMat);
  s3.position.set(0, 1.24, 0.04);
  s3.castShadow = true;
  const s4 = new THREE.Mesh(segGeo4, trunkRingMat);
  s4.position.set(0, 1.5, 0.02);
  s4.castShadow = true;
  torsoGroup.add(s1, s2, s3, s4);

  // Classic BFDI face on front (-Z)
  const eyeGeo = new THREE.SphereGeometry(0.055, 8, 8);
  const mouthGeo = new THREE.BoxGeometry(0.18, 0.07, 0.05);
  geometries.push(eyeGeo, mouthGeo);
  for (const sx of [-0.11, 0.11]) {
    const eye = new THREE.Mesh(eyeGeo, stickMat);
    eye.scale.set(0.85, 1.35, 0.6);
    eye.position.set(sx, 1.06, -0.28);
    torsoGroup.add(eye);
  }
  const smile = new THREE.Mesh(mouthGeo, stickMat);
  smile.position.set(0, 0.91, -0.29);
  const teeth = new THREE.Mesh(mouthGeo, mouthWhiteMat);
  teeth.scale.set(0.72, 0.42, 1.15);
  teeth.position.set(0, 0.92, -0.3);
  torsoGroup.add(smile, teeth);

  // Articulated stick arms pivoted at shoulders
  const armGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.44, 8);
  armGeo.translate(0, -0.22, 0);
  geometries.push(armGeo);

  const leftArmPivot = new THREE.Group();
  leftArmPivot.name = LIMB_NAME.leftArm;
  leftArmPivot.position.set(-0.28, 1.04, -0.04);
  const armL = new THREE.Mesh(armGeo, stickMat);
  armL.rotation.z = 0.58;
  armL.castShadow = true;
  leftArmPivot.add(armL);

  const rightArmPivot = new THREE.Group();
  rightArmPivot.name = LIMB_NAME.rightArm;
  rightArmPivot.position.set(0.28, 1.04, -0.04);
  const armR = new THREE.Mesh(armGeo, stickMat);
  armR.rotation.z = -0.58;
  armR.castShadow = true;
  rightArmPivot.add(armR);
  g.add(leftArmPivot, rightArmPivot);

  // Articulated crown / coconut + palm frond canopy
  const headPivot = new THREE.Group();
  headPivot.name = LIMB_NAME.head;
  headPivot.position.set(0, 1.56, 0.02);

  const cocoGeo = new THREE.SphereGeometry(0.13, 10, 8);
  geometries.push(cocoGeo);
  for (let c = 0; c < 3; c++) {
    const a = (c / 3) * Math.PI * 2 + 0.4;
    const coco = new THREE.Mesh(cocoGeo, coconutMat);
    coco.position.set(Math.cos(a) * 0.16, 0.02, Math.sin(a) * 0.16);
    coco.castShadow = true;
    headPivot.add(coco);
  }

  const frondInnerGeo = new THREE.BoxGeometry(0.28, 0.05, 0.58);
  frondInnerGeo.translate(0, 0, -0.26);
  const frondTipGeo = new THREE.ConeGeometry(0.16, 0.46, 4);
  frondTipGeo.rotateX(-Math.PI / 2);
  frondTipGeo.scale(1, 0.25, 1);
  frondTipGeo.translate(0, 0, -0.22);
  geometries.push(frondInnerGeo, frondTipGeo);

  const FROND_COUNT = 6;
  for (let i = 0; i < FROND_COUNT; i++) {
    const angle = (i / FROND_COUNT) * Math.PI * 2;
    const frondPivot = new THREE.Group();
    frondPivot.position.set(0, 0.1, 0);
    frondPivot.rotation.y = angle;

    const inner = new THREE.Mesh(frondInnerGeo, frondMat);
    inner.rotation.x = 0.25;
    inner.castShadow = true;
    frondPivot.add(inner);

    const tip = new THREE.Mesh(frondTipGeo, frondMat);
    tip.position.set(0, 0.11, -0.5);
    tip.rotation.x = -0.48;
    tip.castShadow = true;
    frondPivot.add(tip);

    headPivot.add(frondPivot);
  }
  g.add(headPivot);

  return g;
}

export function createNpcSystem(contactShadowMap: THREE.Texture): NpcSystem {
  const root = new THREE.Group();
  const walkersGroup = new THREE.Group();
  const trafficGroup = new THREE.Group();
  root.add(walkersGroup, trafficGroup);

  const sharedGeos: THREE.BufferGeometry[] = [];
  const sharedMats: THREE.Material[] = [];
  const defaultTemplates: Record<FeaturedNpcRole, THREE.Group | null> = {
    'mecha-pin': null,
    palmy: null,
  };
  const defaultGeos: Record<FeaturedNpcRole, THREE.BufferGeometry[]> = {
    'mecha-pin': [],
    palmy: [],
  };
  const defaultMats: Record<FeaturedNpcRole, THREE.Material[]> = {
    'mecha-pin': [],
    palmy: [],
  };
  const customTemplates: Record<FeaturedNpcRole, THREE.Group | null> = {
    'mecha-pin': null,
    palmy: null,
  };
  const customGeos: Record<FeaturedNpcRole, THREE.BufferGeometry[]> = {
    'mecha-pin': [],
    palmy: [],
  };
  const customMats: Record<FeaturedNpcRole, THREE.Material[]> = {
    'mecha-pin': [],
    palmy: [],
  };
  let isDisposed = false;

  // Shared pedestrian parts
  const pedHeadGeo = new THREE.SphereGeometry(0.22, 10, 8);
  const pedTorsoGeo = new THREE.BoxGeometry(0.48, 0.64, 0.28);
  const pedLimbGeo = new THREE.BoxGeometry(0.16, 0.56, 0.16);
  pedLimbGeo.translate(0, -0.28, 0);
  const shadowGeo = new THREE.PlaneGeometry(1.4, 1.4);
  shadowGeo.rotateX(-Math.PI / 2);

  const skinMat = new THREE.MeshStandardMaterial({
    color: 0xf1c27d,
    roughness: 0.7,
  });
  const pantsMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.85,
  });
  const shadowMat = new THREE.MeshBasicMaterial({
    map: contactShadowMap,
    transparent: true,
    opacity: 0.4,
    depthWrite: false,
  });
  const jacketHexes = [0x0ea5e9, 0x10b981, 0xf59e0b, 0xec4899, 0x8b5cf6, 0xe2e8f0];
  const jacketMats = jacketHexes.map(
    (hex) =>
      new THREE.MeshStandardMaterial({
        color: hex,
        roughness: 0.72,
      })
  );

  sharedGeos.push(pedHeadGeo, pedTorsoGeo, pedLimbGeo, shadowGeo);
  sharedMats.push(skinMat, pantsMat, shadowMat, ...jacketMats);

  // Shared traffic car parts across Sedan, SUV, Coupe & Taxi variants
  const carBodyGeo = new THREE.BoxGeometry(1.88, 0.56, 4.15);
  const carCabinGeo = new THREE.BoxGeometry(1.52, 0.48, 2.05);
  const suvBodyGeo = new THREE.BoxGeometry(1.98, 0.68, 4.42);
  const suvCabinGeo = new THREE.BoxGeometry(1.68, 0.56, 2.85);
  const coupeBodyGeo = new THREE.BoxGeometry(1.92, 0.48, 4.08);
  const coupeCabinGeo = new THREE.BoxGeometry(1.48, 0.42, 1.82);
  const spoilerWingGeo = new THREE.BoxGeometry(1.66, 0.08, 0.34);
  const taxiSignGeo = new THREE.BoxGeometry(0.56, 0.22, 0.28);

  const carWheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 14);
  carWheelGeo.rotateZ(Math.PI / 2);
  const suvWheelGeo = new THREE.CylinderGeometry(0.39, 0.39, 0.28, 14);
  suvWheelGeo.rotateZ(Math.PI / 2);
  const carLampGeo = new THREE.BoxGeometry(0.38, 0.12, 0.08);
  const carShadowGeo = new THREE.PlaneGeometry(2.8, 4.8);
  carShadowGeo.rotateX(-Math.PI / 2);

  const carGlassMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.15,
    metalness: 0.5,
  });
  const carTireMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.88,
  });
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xfef9c3,
    emissive: 0xfef08a,
    emissiveIntensity: 1.5,
  });
  const tailCruiseMat = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    emissive: 0xdc2626,
    emissiveIntensity: 1.1,
  });
  const tailBrakeMat = new THREE.MeshStandardMaterial({
    color: 0xff4444,
    emissive: 0xef4444,
    emissiveIntensity: 3.4,
  });
  const taxiSignMat = new THREE.MeshStandardMaterial({
    color: 0xfef08a,
    emissive: 0xfacc15,
    emissiveIntensity: 1.8,
    roughness: 0.2,
  });
  const taxiYellowMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    metalness: 0.42,
    roughness: 0.32,
  });
  const trafficPaintHexes = [
    0x94a3b8,
    0x2563eb,
    0xf8fafc,
    0x059669,
    0x334155,
    0xd97706,
    0xdc2626,
    0x0284c7,
  ];
  const trafficPaints = trafficPaintHexes.map(
    (hex) =>
      new THREE.MeshStandardMaterial({
        color: hex,
        metalness: 0.55,
        roughness: 0.3,
      })
  );

  sharedGeos.push(
    carBodyGeo,
    carCabinGeo,
    suvBodyGeo,
    suvCabinGeo,
    coupeBodyGeo,
    coupeCabinGeo,
    spoilerWingGeo,
    taxiSignGeo,
    carWheelGeo,
    suvWheelGeo,
    carLampGeo,
    carShadowGeo
  );
  sharedMats.push(
    carGlassMat,
    carTireMat,
    headMat,
    tailCruiseMat,
    tailBrakeMat,
    taxiSignMat,
    taxiYellowMat,
    ...trafficPaints
  );

  const walkers: WalkerNpc[] = [];
  const trafficCars: TrafficCarNpc[] = [];
  let lastPlayerX = 0;
  let lastPlayerZ = 0;
  let lastCarX = 0;
  let lastCarZ = 0;
  let lastFocusX = 0;
  let lastFocusZ = 0;

  const getVariantName = (variant: TrafficVariant): string => {
    switch (variant) {
      case 'taxi':
        return 'TAXI CAB';
      case 'suv':
        return 'CITY SUV';
      case 'coupe':
        return 'SPORT COUPE';
      case 'sedan':
      default:
        return 'SEDAN';
    }
  };

  const respawnOpenWorldTraffic = (tc: TrafficCarNpc, preferNear = false) => {
    const baseCx = Math.round(lastFocusX / CHUNK_SIZE) * CHUNK_SIZE;
    const baseCz = Math.round(lastFocusZ / CHUNK_SIZE) * CHUNK_SIZE;
    for (let attempt = 0; attempt < 8; attempt++) {
      const useNs = Math.random() > 0.5;
      const axis: 'ns' | 'ew' = useNs ? 'ns' : 'ew';
      const dir: 1 | -1 = Math.random() > 0.5 ? 1 : -1;
      const gridShift = (Math.floor(Math.random() * 3) - 1) * CHUNK_SIZE;
      const alongSign = Math.random() > 0.5 ? 1 : -1;
      const alongDist = preferNear
        ? 42 + Math.random() * 78
        : 65 + Math.random() * 75;
      let candX = 0;
      let candZ = 0;
      let candLane = 0;
      if (axis === 'ns') {
        const laneOff = dir === -1 ? 4.8 : -4.8;
        candLane = baseCx + gridShift + laneOff;
        candX = candLane;
        candZ = lastFocusZ + alongSign * alongDist;
      } else {
        const laneOff = dir === 1 ? 4.8 : -4.8;
        candLane = baseCz + gridShift + laneOff;
        candZ = candLane;
        candX = lastFocusX + alongSign * alongDist;
      }
      if (Math.hypot(candX - lastCarX, candZ - lastCarZ) < 22) continue;
      if (Math.hypot(candX - lastPlayerX, candZ - lastPlayerZ) < 16) continue;
      let clearOfOthers = true;
      for (const other of trafficCars) {
        if (other.id === tc.id) continue;
        if (Math.hypot(candX - other.x, candZ - other.z) < 14) {
          clearOfOthers = false;
          break;
        }
      }
      if (clearOfOthers || attempt === 7) {
        tc.axis = axis;
        tc.dir = dir;
        tc.laneCoord = candLane;
        tc.x = candX;
        tc.y = 0;
        tc.z = candZ;
        tc.headingRad =
          axis === 'ns'
            ? dir === -1
              ? 0
              : Math.PI
            : dir === 1
              ? Math.PI * 0.5
              : -Math.PI * 0.5;
        tc.pitchRad = 0;
        tc.yawOffset = 0;
        tc.spinVel = 0;
        tc.knockVx = 0;
        tc.knockVz = 0;
        tc.bounceVy = 0;
        tc.offsetY = 0;
        tc.stunTimer = 0;
        tc.speed = tc.maxSpeed * 0.78;
        tc.turnCooldown = 1.5;
        tc.group.position.set(tc.x, 0, tc.z);
        tc.group.rotation.set(0, -tc.headingRad, 0);
        return;
      }
    }
  };

  // Spawn 3 Mecha Pin + 3 BFDI Mini Palmy + 10 Pedestrians
  const MECHA_COUNT = 3;
  const PALMY_COUNT = 3;
  const FEATURED_COUNT = MECHA_COUNT + PALMY_COUNT;
  const PED_COUNT = 10;

  const extractLimbRefs = (container: THREE.Object3D): ArticulatedLimbRefs => ({
    torsoGroup: container.getObjectByName(LIMB_NAME.torso) ?? undefined,
    headPivot: container.getObjectByName(LIMB_NAME.head) ?? undefined,
    leftArmPivot: container.getObjectByName(LIMB_NAME.leftArm) ?? undefined,
    rightArmPivot: container.getObjectByName(LIMB_NAME.rightArm) ?? undefined,
    leftLegPivot: container.getObjectByName(LIMB_NAME.leftLeg) ?? undefined,
    rightLegPivot: container.getObjectByName(LIMB_NAME.rightLeg) ?? undefined,
  });

  const rebuildFeaturedModels = (targetRole?: FeaturedNpcRole) => {
    for (const w of walkers) {
      if (w.role === 'pedestrian') continue;
      if (targetRole && w.role !== targetRole) continue;
      while (w.modelHolder.children.length > 0) {
        w.modelHolder.remove(w.modelHolder.children[0]);
      }
      const customTmpl = customTemplates[w.role];
      const defaultTmpl = defaultTemplates[w.role];
      if (customTmpl) {
        w.modelHolder.add(customTmpl.clone(true));
        w.name = w.role === 'palmy' ? 'Palmy (Custom)' : 'Mecha Pin (Custom)';
      } else if (defaultTmpl) {
        w.modelHolder.add(defaultTmpl.clone(true));
        w.name = w.role === 'palmy' ? 'Palmy' : 'Mecha Pin';
      } else if (w.role === 'palmy') {
        w.modelHolder.add(buildPalmyTemplate(sharedGeos, sharedMats));
        w.name = 'Palmy';
      } else {
        w.modelHolder.add(buildMechaPinTemplate(sharedGeos, sharedMats));
        w.name = 'Mecha Pin';
      }
      w.limbs = extractLimbRefs(w.modelHolder);
    }
  };

  for (let i = 0; i < FEATURED_COUNT + PED_COUNT; i++) {
    const role: WalkerRole =
      i < FEATURED_COUNT
        ? i % 2 === 0
          ? 'mecha-pin'
          : 'palmy'
        : 'pedestrian';
    const isFeatured = role !== 'pedestrian';
    const group = new THREE.Group();
    const modelHolder = new THREE.Group();
    group.add(modelHolder);

    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.position.y = 0.02;
    group.add(shadow);

    if (!isFeatured) {
      const jacket = jacketMats[i % jacketMats.length];
      const torso = new THREE.Mesh(pedTorsoGeo, jacket);
      torso.name = LIMB_NAME.torso;
      torso.position.y = 1.04;
      torso.castShadow = true;

      const headPivot = new THREE.Group();
      headPivot.name = LIMB_NAME.head;
      headPivot.position.set(0, 1.38, 0);
      const head = new THREE.Mesh(pedHeadGeo, skinMat);
      head.position.y = 0.18;
      head.castShadow = true;
      headPivot.add(head);

      const leftLeg = new THREE.Mesh(pedLimbGeo, pantsMat);
      leftLeg.name = LIMB_NAME.leftLeg;
      leftLeg.position.set(-0.13, 0.72, 0);
      leftLeg.castShadow = true;
      const rightLeg = new THREE.Mesh(pedLimbGeo, pantsMat);
      rightLeg.name = LIMB_NAME.rightLeg;
      rightLeg.position.set(0.13, 0.72, 0);
      rightLeg.castShadow = true;

      const leftArm = new THREE.Mesh(pedLimbGeo, jacket);
      leftArm.name = LIMB_NAME.leftArm;
      leftArm.position.set(-0.34, 1.32, 0);
      leftArm.castShadow = true;
      const rightArm = new THREE.Mesh(pedLimbGeo, jacket);
      rightArm.name = LIMB_NAME.rightArm;
      rightArm.position.set(0.34, 1.32, 0);
      rightArm.castShadow = true;

      modelHolder.add(torso, headPivot, leftLeg, rightLeg, leftArm, rightArm);
    }

    // Place featured NPCs & pedestrians near initial streets/sidewalks (with Mecha Pin #0 & Palmy #1 right near spawn!)
    const angle = (i / (FEATURED_COUNT + PED_COUNT)) * Math.PI * 2;
    const dist = isFeatured ? 12 + i * 12 : 20 + (i - FEATURED_COUNT) * 11;
    const x = Math.cos(angle) * dist;
    const z = Math.sin(angle) * dist;

    group.position.set(x, 0, z);
    walkersGroup.add(group);

    walkers.push({
      id: i,
      name:
        role === 'palmy'
          ? 'Palmy'
          : role === 'mecha-pin'
            ? 'Mecha Pin'
            : `Citizen #${i - FEATURED_COUNT + 1}`,
      role,
      group,
      modelHolder,
      limbs: extractLimbRefs(modelHolder),
      x,
      y: 0,
      z,
      headingRad: angle + Math.PI * 0.5,
      speed:
        role === 'mecha-pin'
          ? 2.6
          : role === 'palmy'
            ? 2.2
            : 1.7 + (i % 3) * 0.45,
      walkPhase: i * 0.9,
      turnTimer: 2 + (i % 4),
      dodgeTimer: 0,
      knockVx: 0,
      knockVy: 0,
      knockVz: 0,
      offsetY: 0,
      stunTimer: 0,
      ragdollActive: false,
      ragdollTimer: 0,
      recoverTimer: 0,
      hitCooldown: 0,
      ragdollPhase: i * 1.3,
      limbFlailAmp: 0,
      angVelX: 0,
      angVelY: 0,
      angVelZ: 0,
      ragRotX: 0,
      ragRotY: 0,
      ragRotZ: 0,
      groundSprawlSign: 1,
      radius: isFeatured ? 0.75 : 0.52,
    });
  }

  rebuildFeaturedModels();

  // Spawn 18 Traffic Vehicles across nearby avenues & Route Sprint highways
  const TRAFFIC_COUNT = 18;
  const variants: TrafficVariant[] = ['sedan', 'taxi', 'suv', 'coupe', 'sedan', 'suv'];
  // Pre-seed visible initial slots near spawn avenues so traffic is immediately visible
  const initialSlots: Array<{
    axis: 'ns' | 'ew';
    dir: 1 | -1;
    grid: number;
    along: number;
  }> = [
    {axis: 'ns', dir: -1, grid: 0, along: -34},
    {axis: 'ns', dir: 1, grid: 0, along: 42},
    {axis: 'ew', dir: 1, grid: 0, along: -46},
    {axis: 'ew', dir: -1, grid: 0, along: 52},
    {axis: 'ns', dir: -1, grid: 0, along: 88},
    {axis: 'ns', dir: 1, grid: 0, along: -92},
    {axis: 'ew', dir: 1, grid: 0, along: 96},
    {axis: 'ew', dir: -1, grid: 0, along: -84},
    {axis: 'ns', dir: -1, grid: CHUNK_SIZE, along: -24},
    {axis: 'ns', dir: 1, grid: CHUNK_SIZE, along: 58},
    {axis: 'ns', dir: -1, grid: -CHUNK_SIZE, along: 36},
    {axis: 'ns', dir: 1, grid: -CHUNK_SIZE, along: -68},
    {axis: 'ew', dir: 1, grid: CHUNK_SIZE, along: -38},
    {axis: 'ew', dir: -1, grid: CHUNK_SIZE, along: 64},
    {axis: 'ew', dir: 1, grid: -CHUNK_SIZE, along: 44},
    {axis: 'ew', dir: -1, grid: -CHUNK_SIZE, along: -56},
    {axis: 'ns', dir: -1, grid: 0, along: -126},
    {axis: 'ew', dir: 1, grid: 0, along: -122},
  ];

  for (let i = 0; i < TRAFFIC_COUNT; i++) {
    const group = new THREE.Group();
    const bodyHolder = new THREE.Group();
    group.add(bodyHolder);

    const variant = variants[i % variants.length];
    const paintHex =
      variant === 'taxi'
        ? 0xfacc15
        : trafficPaintHexes[i % trafficPaintHexes.length];
    const paint =
      variant === 'taxi'
        ? taxiYellowMat
        : trafficPaints[i % trafficPaints.length];

    const isSuv = variant === 'suv';
    const isCoupe = variant === 'coupe';
    const body = new THREE.Mesh(
      isSuv ? suvBodyGeo : isCoupe ? coupeBodyGeo : carBodyGeo,
      paint
    );
    body.position.y = isSuv ? 0.68 : isCoupe ? 0.52 : 0.56;
    body.castShadow = true;
    body.receiveShadow = true;
    bodyHolder.add(body);

    const cabin = new THREE.Mesh(
      isSuv ? suvCabinGeo : isCoupe ? coupeCabinGeo : carCabinGeo,
      carGlassMat
    );
    cabin.position.set(
      0,
      isSuv ? 1.24 : isCoupe ? 0.94 : 1.04,
      isSuv ? 0.12 : isCoupe ? 0.25 : 0.15
    );
    cabin.castShadow = true;
    bodyHolder.add(cabin);

    if (isCoupe) {
      const wing = new THREE.Mesh(spoilerWingGeo, paint);
      wing.position.set(0, 0.9, 1.84);
      wing.castShadow = true;
      bodyHolder.add(wing);
    } else if (variant === 'taxi') {
      const sign = new THREE.Mesh(taxiSignGeo, taxiSignMat);
      sign.position.set(0, 1.38, 0.05);
      bodyHolder.add(sign);
    }

    const tailLights: THREE.Mesh[] = [];
    const lampY = isSuv ? 0.72 : isCoupe ? 0.58 : 0.62;
    const lampZ = isSuv ? 2.22 : isCoupe ? 2.04 : 2.08;
    for (const lx of [-0.64, 0.64]) {
      const hl = new THREE.Mesh(carLampGeo, headMat);
      hl.position.set(lx, lampY, -lampZ);
      const tl = new THREE.Mesh(carLampGeo, tailCruiseMat);
      tl.position.set(lx, lampY, lampZ);
      bodyHolder.add(hl, tl);
      tailLights.push(tl);
    }

    const wheels: THREE.Mesh[] = [];
    const wheelRadius = isSuv ? 0.39 : 0.34;
    const wheelZ = isSuv ? 1.38 : 1.28;
    const wheelX = isSuv ? 0.95 : 0.9;
    const wheelOffsets: Array<[number, number]> = [
      [-wheelX, -wheelZ],
      [wheelX, -wheelZ],
      [-wheelX, wheelZ],
      [wheelX, wheelZ],
    ];
    for (const [wx, wz] of wheelOffsets) {
      const w = new THREE.Mesh(isSuv ? suvWheelGeo : carWheelGeo, carTireMat);
      w.position.set(wx, wheelRadius, wz);
      w.castShadow = true;
      bodyHolder.add(w);
      wheels.push(w);
    }

    const cShadow = new THREE.Mesh(carShadowGeo, shadowMat);
    cShadow.position.y = 0.025;
    group.add(cShadow);

    const slot = initialSlots[i % initialSlots.length];
    const axis = slot.axis;
    const dir = slot.dir;
    const laneOffset =
      axis === 'ns' ? (dir === -1 ? 4.8 : -4.8) : dir === 1 ? 4.8 : -4.8;
    const laneCoord = slot.grid + laneOffset;
    const x = axis === 'ns' ? laneCoord : slot.along;
    const z = axis === 'ns' ? slot.along : laneCoord;

    const headingRad =
      axis === 'ns'
        ? dir === -1
          ? 0
          : Math.PI
        : dir === 1
          ? Math.PI * 0.5
          : -Math.PI * 0.5;
    group.position.set(x, 0, z);
    group.rotation.y = -headingRad;

    trafficGroup.add(group);

    const baseMaxSpeed =
      variant === 'coupe'
        ? 15.5
        : variant === 'taxi'
          ? 14.0
          : variant === 'suv'
            ? 12.2
            : 13.2;

    trafficCars.push({
      id: i,
      variant,
      paintHex,
      group,
      bodyHolder,
      wheels,
      tailLights,
      x,
      y: 0,
      z,
      axis,
      dir,
      laneCoord,
      headingRad,
      pitchRad: 0,
      yawOffset: 0,
      spinVel: 0,
      knockVx: 0,
      knockVz: 0,
      bounceVy: 0,
      offsetY: 0,
      stunTimer: 0,
      hitCooldown: 0,
      turnCooldown: 1.5 + (i % 3) * 0.6,
      speed: baseMaxSpeed * 0.85,
      maxSpeed: baseMaxSpeed + (i % 3) * 1.1,
      radius: isSuv ? 1.68 : 1.55,
      wheelRadius,
      routeProgressDist: 35 + i * 28,
      routeNodeIdx: 0,
      routeLaneSide: i % 2 === 0 ? 4.2 : -4.2,
      routeInitialized: false,
    });
  }

  /**
   * Splits static GLB meshes into articulated ragdoll limb pivots:
   * - For Palmy (2 merged meshes containing 34 connected triangle islands):
   *   extracts every triangle island via quantized-vertex union-find and assigns
   *   Crown (`headPivot`), Back/Side Limb (`leftArmPivot`), Left Wheel-Leg
   *   (`leftLegPivot`), Right Wheel-Leg (`rightLegPivot`), and Trunk+Face (`torsoGroup`).
   * - For Mecha Pin (29 separate named meshes) & custom GLBs:
   *   assigns meshes into matching anatomical limb pivots (`attach` / local joint).
   */
  const buildArticulatedGlbRig = (
    role: FeaturedNpcRole,
    normalizedHolder: THREE.Group,
    newGeos: THREE.BufferGeometry[]
  ): THREE.Group => {
    normalizedHolder.updateMatrixWorld(true);
    const meshes: THREE.Mesh[] = [];
    normalizedHolder.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.geometry) {
        meshes.push(obj);
      }
    });

    const rig = new THREE.Group();
    const torsoGroup = new THREE.Group();
    torsoGroup.name = LIMB_NAME.torso;
    const headPivot = new THREE.Group();
    headPivot.name = LIMB_NAME.head;
    const leftArmPivot = new THREE.Group();
    leftArmPivot.name = LIMB_NAME.leftArm;
    const rightArmPivot = new THREE.Group();
    rightArmPivot.name = LIMB_NAME.rightArm;
    const leftLegPivot = new THREE.Group();
    leftLegPivot.name = LIMB_NAME.leftLeg;
    const rightLegPivot = new THREE.Group();
    rightLegPivot.name = LIMB_NAME.rightLeg;

    if (role === 'palmy' || meshes.length <= 4) {
      // Exact Palmy anatomical joint positions in normalized 2.15m space
      headPivot.position.set(0.02, 1.38, -0.1);
      leftArmPivot.position.set(-0.14, 0.9, -0.32);
      rightArmPivot.position.set(0.32, 0.9, 0.05);
      leftLegPivot.position.set(-0.26, 0.68, 0.24);
      rightLegPivot.position.set(0.42, 0.48, -0.1);
      rig.add(
        torsoGroup,
        headPivot,
        leftArmPivot,
        rightArmPivot,
        leftLegPivot,
        rightLegPivot
      );

      const vPos = new THREE.Vector3();
      const vNorm = new THREE.Vector3();
      const normMatrix = new THREE.Matrix3();

      for (const mesh of meshes) {
        const srcGeo = mesh.geometry;
        const posAttr = srcGeo.getAttribute('position');
        if (!posAttr) continue;
        const normAttr = srcGeo.getAttribute('normal');
        const uvAttr = srcGeo.getAttribute('uv');
        const indexAttr = srcGeo.getIndex();
        const vertCount = posAttr.count;
        const triCount = indexAttr
          ? Math.floor(indexAttr.count / 3)
          : Math.floor(vertCount / 3);
        if (triCount === 0) continue;

        normMatrix.getNormalMatrix(mesh.matrixWorld);
        const worldPositions = new Float32Array(vertCount * 3);
        const worldNormals = normAttr ? new Float32Array(vertCount * 3) : null;
        for (let vi = 0; vi < vertCount; vi++) {
          vPos.fromBufferAttribute(posAttr, vi).applyMatrix4(mesh.matrixWorld);
          worldPositions[vi * 3] = vPos.x;
          worldPositions[vi * 3 + 1] = vPos.y;
          worldPositions[vi * 3 + 2] = vPos.z;
          if (normAttr && worldNormals) {
            vNorm
              .fromBufferAttribute(normAttr, vi)
              .applyMatrix3(normMatrix)
              .normalize();
            worldNormals[vi * 3] = vNorm.x;
            worldNormals[vi * 3 + 1] = vNorm.y;
            worldNormals[vi * 3 + 2] = vNorm.z;
          }
        }

        // Union-Find connected triangle islands by coincident quantized vertex position
        const parent = new Int32Array(triCount);
        for (let t = 0; t < triCount; t++) parent[t] = t;
        const findRoot = (x: number): number => {
          let r = x;
          while (parent[r] !== r) r = parent[r];
          let c = x;
          while (parent[c] !== r) {
            const nxt = parent[c];
            parent[c] = r;
            c = nxt;
          }
          return r;
        };
        const unite = (a: number, b: number) => {
          const ra = findRoot(a);
          const rb = findRoot(b);
          if (ra !== rb) parent[ra] = rb;
        };

        const vertOwner = new Map<string, number>();
        for (let t = 0; t < triCount; t++) {
          for (let k = 0; k < 3; k++) {
            const vi = indexAttr ? indexAttr.getX(t * 3 + k) : t * 3 + k;
            const px = worldPositions[vi * 3];
            const py = worldPositions[vi * 3 + 1];
            const pz = worldPositions[vi * 3 + 2];
            const key = `${Math.round(px * 1000)},${Math.round(py * 1000)},${Math.round(pz * 1000)}`;
            const prev = vertOwner.get(key);
            if (prev !== undefined) unite(t, prev);
            else vertOwner.set(key, t);
          }
        }

        const islands = new Map<number, number[]>();
        for (let t = 0; t < triCount; t++) {
          const r = findRoot(t);
          let list = islands.get(r);
          if (!list) {
            list = [];
            islands.set(r, list);
          }
          list.push(t);
        }

        // Bucket islands by anatomical limb pivot
        const bucketMap = new Map<THREE.Group, number[]>();
        const islBox = new THREE.Box3();
        const islCenter = new THREE.Vector3();

        for (const tris of islands.values()) {
          islBox.makeEmpty();
          for (const t of tris) {
            for (let k = 0; k < 3; k++) {
              const vi = indexAttr ? indexAttr.getX(t * 3 + k) : t * 3 + k;
              vPos.set(
                worldPositions[vi * 3],
                worldPositions[vi * 3 + 1],
                worldPositions[vi * 3 + 2]
              );
              islBox.expandByPoint(vPos);
            }
          }
          islBox.getCenter(islCenter);

          let targetPivot: THREE.Group = torsoGroup;
          if (role === 'palmy') {
            if (islBox.min.y >= 1.28) {
              targetPivot = headPivot;
            } else if (
              islCenter.x < -0.14 &&
              islCenter.z > 0.0 &&
              islCenter.y < 0.95
            ) {
              targetPivot = leftLegPivot;
            } else if (islCenter.x > 0.34 && islCenter.y < 0.7) {
              targetPivot = rightLegPivot;
            } else if (
              islCenter.z < -0.22 &&
              islCenter.y < 1.25 &&
              islCenter.x < 0.12
            ) {
              targetPivot = leftArmPivot;
            }
          } else {
            if (islBox.min.y >= 1.35 && islCenter.y >= 1.48) {
              targetPivot = headPivot;
            } else if (islCenter.y < 0.65 && islCenter.x < 0) {
              targetPivot = leftLegPivot;
            } else if (islCenter.y < 0.65 && islCenter.x >= 0) {
              targetPivot = rightLegPivot;
            } else if (islCenter.x < -0.22) {
              targetPivot = leftArmPivot;
            } else if (islCenter.x > 0.22) {
              targetPivot = rightArmPivot;
            }
          }

          let bucketTris = bucketMap.get(targetPivot);
          if (!bucketTris) {
            bucketTris = [];
            bucketMap.set(targetPivot, bucketTris);
          }
          for (const t of tris) bucketTris.push(t);
        }

        // Build one merged non-indexed BufferGeometry per limb bucket (fast clone + clean pivot origin)
        for (const [pivot, tris] of bucketMap.entries()) {
          const outVerts = tris.length * 3;
          const outPos = new Float32Array(outVerts * 3);
          const outNorm = worldNormals ? new Float32Array(outVerts * 3) : null;
          const outUv = uvAttr ? new Float32Array(outVerts * 2) : null;
          const ox = pivot.position.x;
          const oy = pivot.position.y;
          const oz = pivot.position.z;

          let ptr = 0;
          for (const t of tris) {
            for (let k = 0; k < 3; k++) {
              const vi = indexAttr ? indexAttr.getX(t * 3 + k) : t * 3 + k;
              outPos[ptr * 3] = worldPositions[vi * 3] - ox;
              outPos[ptr * 3 + 1] = worldPositions[vi * 3 + 1] - oy;
              outPos[ptr * 3 + 2] = worldPositions[vi * 3 + 2] - oz;
              if (outNorm && worldNormals) {
                outNorm[ptr * 3] = worldNormals[vi * 3];
                outNorm[ptr * 3 + 1] = worldNormals[vi * 3 + 1];
                outNorm[ptr * 3 + 2] = worldNormals[vi * 3 + 2];
              }
              if (outUv && uvAttr) {
                outUv[ptr * 2] = uvAttr.getX(vi);
                outUv[ptr * 2 + 1] = uvAttr.getY(vi);
              }
              ptr++;
            }
          }

          const limbGeo = new THREE.BufferGeometry();
          limbGeo.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
          if (outNorm) {
            limbGeo.setAttribute('normal', new THREE.BufferAttribute(outNorm, 3));
          } else {
            limbGeo.computeVertexNormals();
          }
          if (outUv) {
            limbGeo.setAttribute('uv', new THREE.BufferAttribute(outUv, 2));
          }
          newGeos.push(limbGeo);

          const limbMesh = new THREE.Mesh(limbGeo, mesh.material);
          limbMesh.castShadow = true;
          limbMesh.receiveShadow = true;
          pivot.add(limbMesh);
        }

        // Original merged geometry is no longer referenced
        srcGeo.dispose();
      }
      return rig;
    }

    // Multi-mesh GLB (e.g. Mecha Pin's 29 separate child meshes)
    headPivot.position.set(0, 1.48, 0);
    leftArmPivot.position.set(0.1, 0.84, 0.19);
    rightArmPivot.position.set(0.15, 0.85, 0.1);
    leftLegPivot.position.set(0.04, 0.34, 0.17);
    rightLegPivot.position.set(0.04, 0.34, 0.06);
    rig.add(
      torsoGroup,
      headPivot,
      leftArmPivot,
      rightArmPivot,
      leftLegPivot,
      rightLegPivot
    );
    rig.updateMatrixWorld(true);

    const meshBox = new THREE.Box3();
    const meshCenter = new THREE.Vector3();
    for (const mesh of meshes) {
      newGeos.push(mesh.geometry);
      meshBox.setFromObject(mesh);
      meshBox.getCenter(meshCenter);
      const name = `${mesh.name} ${mesh.parent?.name ?? ''}`;

      let targetPivot: THREE.Group = torsoGroup;
      if (role === 'mecha-pin') {
        if (/Plane\.004|Cube\.016/.test(name)) {
          targetPivot = leftLegPivot;
        } else if (/Plane\.005|Cube\.017/.test(name)) {
          targetPivot = rightLegPivot;
        } else if (/Plane\.003/.test(name)) {
          targetPivot = leftArmPivot;
        } else if (/Plane\.002|Cube\.014|Cube\.015/.test(name)) {
          targetPivot = rightArmPivot;
        } else if (
          /Cube_Material|Cube\.001|Cube\.005|Cube\.006|Cube\.010/.test(name) ||
          (meshBox.min.y >= 1.35 && meshCenter.y >= 1.48 && !/Cube\.018/.test(name))
        ) {
          targetPivot = headPivot;
        }
      } else {
        if (meshBox.min.y >= 1.35 && meshCenter.y >= 1.48) {
          targetPivot = headPivot;
        } else if (meshCenter.y < 0.65 && meshCenter.x < 0) {
          targetPivot = leftLegPivot;
        } else if (meshCenter.y < 0.65 && meshCenter.x >= 0) {
          targetPivot = rightLegPivot;
        } else if (meshCenter.x < -0.22) {
          targetPivot = leftArmPivot;
        } else if (meshCenter.x > 0.22) {
          targetPivot = rightArmPivot;
        }
      }
      targetPivot.attach(mesh);
    }

    return rig;
  };

  const normalizeGlbScene = (role: FeaturedNpcRole, model: THREE.Object3D) => {
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const scale =
      size.y > 0.001 ? FEATURED_TARGET_HEIGHT_M / size.y : 1.0;

    const holder = new THREE.Group();
    model.position.x -= center.x;
    model.position.y -= box.min.y;
    model.position.z -= center.z;
    holder.add(model);
    holder.scale.setScalar(scale);

    const newGeos: THREE.BufferGeometry[] = [];
    const newMats: THREE.Material[] = [];
    model.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        const mats = Array.isArray(obj.material)
          ? obj.material
          : [obj.material];
        for (const m of mats) {
          if (!m) continue;
          newMats.push(m);
          if (m instanceof THREE.MeshStandardMaterial) {
            m.side = THREE.DoubleSide;
            m.roughness = Math.min(0.85, m.roughness ?? 0.65);
          }
        }
      }
    });

    const articulatedHolder = buildArticulatedGlbRig(role, holder, newGeos);
    return {holder: articulatedHolder, newGeos, newMats};
  };

  const disposeDefaultTemplate = (role: FeaturedNpcRole) => {
    defaultGeos[role].forEach((g) => g.dispose());
    defaultMats[role].forEach((m) => {
      if ('map' in m && m.map instanceof THREE.Texture) m.map.dispose();
      m.dispose();
    });
    defaultGeos[role] = [];
    defaultMats[role] = [];
    defaultTemplates[role] = null;
  };

  const disposeCustomTemplate = (role: FeaturedNpcRole) => {
    customGeos[role].forEach((g) => g.dispose());
    customMats[role].forEach((m) => {
      if ('map' in m && m.map instanceof THREE.Texture) m.map.dispose();
      m.dispose();
    });
    customGeos[role] = [];
    customMats[role] = [];
    customTemplates[role] = null;
  };

  // Load local downloaded GLB assets for Mecha Pin & BFDI Mini Palmy
  const defaultGlbLoader = new GLTFLoader();
  const loadDefaultNpcModel = (role: FeaturedNpcRole, url: string) => {
    defaultGlbLoader.load(
      url,
      (gltf) => {
        if (isDisposed) {
          gltf.scene.traverse((obj) => {
            if (obj instanceof THREE.Mesh) {
              obj.geometry?.dispose();
              const mats = Array.isArray(obj.material)
                ? obj.material
                : [obj.material];
              mats.forEach((m) => m?.dispose());
            }
          });
          return;
        }
        const {holder, newGeos, newMats} = normalizeGlbScene(role, gltf.scene);
        disposeDefaultTemplate(role);
        defaultGeos[role] = newGeos;
        defaultMats[role] = newMats;
        defaultTemplates[role] = holder;
        rebuildFeaturedModels(role);
      },
      undefined,
      (err) => {
        console.warn(`Could not load default NPC model ${url}:`, err);
      }
    );
  };
  loadDefaultNpcModel('mecha-pin', '/models/mecha_pin.glb');
  loadDefaultNpcModel('palmy', '/models/palmy.glb');

  const setCustomGlbBuffer = async (
    role: FeaturedNpcRole,
    buffer: ArrayBuffer | null
  ) => {
    if (!buffer) {
      disposeCustomTemplate(role);
      rebuildFeaturedModels(role);
      return;
    }

    const loader = new GLTFLoader();
    await new Promise<void>((resolve, reject) => {
      loader.parse(
        buffer,
        '',
        (gltf) => {
          if (isDisposed) {
            resolve();
            return;
          }
          const {holder, newGeos, newMats} = normalizeGlbScene(role, gltf.scene);
          disposeCustomTemplate(role);
          customGeos[role] = newGeos;
          customMats[role] = newMats;
          customTemplates[role] = holder;
          rebuildFeaturedModels(role);
          resolve();
        },
        (err) => reject(err)
      );
    });
  };

  const triggerRagdoll = (
    w: WalkerNpc,
    launchVx: number,
    launchVy: number,
    launchVz: number,
    impactPower: number
  ) => {
    w.ragdollActive = true;
    w.ragdollTimer = 2.6 + Math.min(1.4, impactPower * 0.08);
    w.recoverTimer = 0;
    w.stunTimer = w.ragdollTimer;
    w.dodgeTimer = 0;
    w.hitCooldown = 0.35;

    w.knockVx = launchVx;
    w.knockVz = launchVz;
    w.knockVy = Math.max(w.knockVy, launchVy);
    w.offsetY = Math.max(w.offsetY, 0.09);

    w.groundSprawlSign = Math.random() > 0.5 ? 1 : -1;
    w.ragdollPhase = Math.random() * Math.PI * 2;
    w.limbFlailAmp = Math.min(1.45, 0.72 + impactPower * 0.04);

    const spin = Math.min(19, 5.5 + impactPower * 0.45);
    w.angVelX = w.groundSprawlSign * spin * (0.75 + Math.random() * 0.5);
    w.angVelY = (Math.random() > 0.5 ? 1 : -1) * spin * (0.55 + Math.random() * 0.65);
    w.angVelZ = (Math.random() - 0.5) * spin * 0.9;
  };

  const resetWalkerPose = (w: WalkerNpc) => {
    w.ragdollActive = false;
    w.ragdollTimer = 0;
    w.recoverTimer = 0;
    w.stunTimer = 0;
    w.knockVx = 0;
    w.knockVy = 0;
    w.knockVz = 0;
    w.offsetY = 0;
    w.ragRotX = 0;
    w.ragRotY = 0;
    w.ragRotZ = 0;
    w.modelHolder.rotation.set(0, 0, 0);
    w.modelHolder.position.y = 0;
    const {headPivot, leftArmPivot, rightArmPivot, leftLegPivot, rightLegPivot} =
      w.limbs;
    if (headPivot) headPivot.rotation.set(0, 0, 0);
    if (leftArmPivot) leftArmPivot.rotation.set(0, 0, 0);
    if (rightArmPivot) rightArmPivot.rotation.set(0, 0, 0);
    if (leftLegPivot) leftLegPivot.rotation.set(0, 0, 0);
    if (rightLegPivot) rightLegPivot.rotation.set(0, 0, 0);
  };

  const update = (
    dt: number,
    elapsed: number,
    playerX: number,
    playerZ: number,
    carX: number,
    carZ: number,
    carSpeedMs: number,
    playerInVehicle: boolean,
    isOpenWorld: boolean,
    routeNodes?: Array<{
      x: number;
      z: number;
      y: number;
      tangentX: number;
      tangentZ: number;
    }>,
    resolveWorldCollision?: WorldCollisionFn,
    groundHeightAt?: (x: number, z: number) => number
  ) => {
    if (!root.visible) return;

    const focusX = playerInVehicle ? carX : playerX;
    const focusZ = playerInVehicle ? carZ : playerZ;
    lastPlayerX = playerX;
    lastPlayerZ = playerZ;
    lastCarX = carX;
    lastCarZ = carZ;
    lastFocusX = focusX;
    lastFocusZ = focusZ;

    // Update Walkers (Mecha Pin, Palmy & Pedestrians)
    for (const w of walkers) {
      if (w.hitCooldown > 0) {
        w.hitCooldown = Math.max(0, w.hitCooldown - dt);
      }

      const dxFocus = w.x - focusX;
      const dzFocus = w.z - focusZ;
      const distFocus = Math.hypot(dxFocus, dzFocus);

      // Recycle distant NPCs back into active area around player
      if (distFocus > 185) {
        const respawnAngle = Math.random() * Math.PI * 2;
        const respawnDist = 65 + Math.random() * 55;
        if (!isOpenWorld && routeNodes && routeNodes.length > 4) {
          const rn = routeNodes[Math.floor(Math.random() * routeNodes.length)];
          const side = Math.random() > 0.5 ? 11.2 : -11.2;
          w.x = rn.x - rn.tangentZ * side;
          w.z = rn.z + rn.tangentX * side;
          w.y = rn.y;
        } else {
          w.x = focusX + Math.cos(respawnAngle) * respawnDist;
          w.z = focusZ + Math.sin(respawnAngle) * respawnDist;
          w.y = groundHeightAt ? groundHeightAt(w.x, w.z) : 0;
        }
        resetWalkerPose(w);
      }

      if (w.ragdollActive) {
        w.ragdollTimer -= dt;

        // Horizontal flight & ground slide drag
        const airborne = w.offsetY > 0.04 || w.knockVy > 0.35;
        const drag = Math.exp(-(airborne ? 0.52 : 5.6) * dt);
        w.knockVx *= drag;
        w.knockVz *= drag;
        w.x += w.knockVx * dt;
        w.z += w.knockVz * dt;

        // Secondary building / world wall bounce during ragdoll flight
        if (resolveWorldCollision && isOpenWorld) {
          const wCol = resolveWorldCollision(w.x, w.z, w.radius);
          if (wCol.hit) {
            w.x = wCol.x;
            w.z = wCol.z;
            const vn = w.knockVx * wCol.nx + w.knockVz * wCol.nz;
            if (vn < 0) {
              w.knockVx -= wCol.nx * vn * 1.55;
              w.knockVz -= wCol.nz * vn * 1.55;
              w.angVelY += (Math.random() - 0.5) * 10;
              w.limbFlailAmp = Math.min(1.45, w.limbFlailAmp + 0.4);
            }
          }
        }

        // Vertical gravity & street bounce
        w.knockVy -= 24 * dt;
        w.offsetY += w.knockVy * dt;
        if (w.offsetY <= 0) {
          if (w.knockVy < -3.2) {
            w.offsetY = 0.03;
            w.knockVy = -w.knockVy * 0.38;
            w.angVelX *= 0.72;
            w.angVelY *= 0.72;
            w.angVelZ *= 0.72;
            w.limbFlailAmp = Math.min(1.35, w.limbFlailAmp + 0.35);
          } else {
            w.offsetY = 0;
            w.knockVy = 0;
          }
        }

        // Body tumble while flying vs sprawling flat on pavement
        const horizSpd = Math.hypot(w.knockVx, w.knockVz);
        if (w.offsetY > 0.04 || Math.abs(w.knockVy) > 0.6) {
          w.ragRotX += w.angVelX * dt;
          w.ragRotY += w.angVelY * dt;
          w.ragRotZ += w.angVelZ * dt;
          w.modelHolder.position.y +=
            (0.75 - w.modelHolder.position.y) * (1 - Math.exp(-16 * dt));
        } else {
          const twoPi = Math.PI * 2;
          const nearestTurns = Math.round(w.ragRotX / twoPi) * twoPi;
          const targetFlatX = nearestTurns + w.groundSprawlSign * (Math.PI * 0.48);
          const settleBlend = 1 - Math.exp(-12 * dt);
          w.ragRotX += (targetFlatX - w.ragRotX) * settleBlend;
          w.ragRotZ += (w.groundSprawlSign * 0.28 - w.ragRotZ) * settleBlend;
          w.angVelX *= 0.85;
          w.angVelY *= 0.85;
          w.angVelZ *= 0.85;
          w.ragRotY += w.angVelY * dt * Math.min(1, horizSpd * 0.15);
          w.modelHolder.position.y +=
            (0.32 - w.modelHolder.position.y) * (1 - Math.exp(-14 * dt));
        }

        if (isOpenWorld && groundHeightAt) {
          w.y = groundHeightAt(w.x, w.z);
        }
        w.group.position.set(w.x, w.y + w.offsetY, w.z);
        w.group.rotation.y = -w.headingRad;
        w.modelHolder.rotation.set(w.ragRotX, w.ragRotY, w.ragRotZ);

        // Articulated limb ragdoll flailing (shared across Citizens, Palmy & Mecha Pin)
        w.ragdollPhase += (8.5 + horizSpd * 0.75) * dt;
        w.limbFlailAmp *= Math.exp(-1.15 * dt);
        const f = w.limbFlailAmp;
        const p = w.ragdollPhase;
        const {
          headPivot,
          leftArmPivot,
          rightArmPivot,
          leftLegPivot,
          rightLegPivot,
        } = w.limbs;
        if (leftArmPivot) {
          leftArmPivot.rotation.set(
            -0.95 + Math.sin(p) * f * 1.1,
            0,
            -0.45 - Math.abs(Math.cos(p * 0.8)) * f * 0.75
          );
        }
        if (rightArmPivot) {
          rightArmPivot.rotation.set(
            -0.85 + Math.cos(p * 1.1) * f * 1.1,
            0,
            0.45 + Math.abs(Math.sin(p * 0.9)) * f * 0.75
          );
        }
        if (leftLegPivot) {
          leftLegPivot.rotation.set(
            0.35 + Math.sin(p * 1.25) * f * 0.95,
            0,
            -0.2 - f * 0.25
          );
        }
        if (rightLegPivot) {
          rightLegPivot.rotation.set(
            -0.35 - Math.sin(p * 1.15 + 0.9) * f * 0.95,
            0,
            0.2 + f * 0.25
          );
        }
        if (headPivot) {
          headPivot.rotation.set(
            Math.sin(p * 1.4) * f * 0.55,
            0,
            Math.cos(p * 1.1) * f * 0.45
          );
        }

        if (w.ragdollTimer <= 0 && w.offsetY <= 0.05 && horizSpd < 0.8) {
          w.ragdollActive = false;
          w.stunTimer = 0;
          w.recoverTimer = 0.55;
        }
        continue;
      }

      // Smooth recovery blend upright after ragdoll ends
      if (w.recoverTimer > 0) {
        w.recoverTimer = Math.max(0, w.recoverTimer - dt);
        const standBlend = 1 - Math.exp(-12 * dt);
        w.ragRotX *= 1 - standBlend;
        w.ragRotY *= 1 - standBlend;
        w.ragRotZ *= 1 - standBlend;
        w.modelHolder.rotation.set(w.ragRotX, w.ragRotY, w.ragRotZ);
        w.modelHolder.position.y *= 1 - standBlend;
        const {
          headPivot,
          leftArmPivot,
          rightArmPivot,
          leftLegPivot,
          rightLegPivot,
        } = w.limbs;
        for (const pv of [
          headPivot,
          leftArmPivot,
          rightArmPivot,
          leftLegPivot,
          rightLegPivot,
        ]) {
          if (!pv) continue;
          pv.rotation.x *= 1 - standBlend;
          pv.rotation.y *= 1 - standBlend;
          pv.rotation.z *= 1 - standBlend;
        }
      }

      // React to fast approaching player vehicle OR speeding traffic vehicle
      const dxCar = w.x - carX;
      const dzCar = w.z - carZ;
      const distCar = Math.hypot(dxCar, dzCar);
      if (distCar < 8.5 && carSpeedMs > 5.0) {
        w.dodgeTimer = 1.1;
        w.headingRad = Math.atan2(dxCar, -dzCar);
      } else if (trafficGroup.visible) {
        for (const tc of trafficCars) {
          if (tc.speed < 4.5 && tc.stunTimer <= 0) continue;
          const dtx = w.x - tc.x;
          const dtz = w.z - tc.z;
          const dTraffic = Math.hypot(dtx, dtz);
          if (dTraffic < 7.2) {
            w.dodgeTimer = 0.85;
            w.headingRad = Math.atan2(dtx, -dtz);
            break;
          }
        }
      }

      // Face player gently if standing close on foot
      const distPlayer = Math.hypot(playerX - w.x, playerZ - w.z);
      let activeSpeed = w.recoverTimer > 0 ? 0 : w.speed;
      if (w.recoverTimer <= 0) {
        if (!playerInVehicle && distPlayer < 5.5) {
          w.headingRad = Math.atan2(playerX - w.x, -(playerZ - w.z));
          activeSpeed = 0;
        } else {
          w.turnTimer -= dt;
          if (w.turnTimer <= 0) {
            w.turnTimer = 2.5 + Math.random() * 4;
            w.headingRad += (Math.random() - 0.5) * 1.4;
          }
        }

        if (w.dodgeTimer > 0) {
          w.dodgeTimer = Math.max(0, w.dodgeTimer - dt);
          activeSpeed = w.speed * 2.2;
        }

        w.x += Math.sin(w.headingRad) * activeSpeed * dt;
        w.z += -Math.cos(w.headingRad) * activeSpeed * dt;

        // Crosswalk & sidewalk etiquette in Open World: wait at curb on WAIT, cross on WALK
        if (isOpenWorld && w.dodgeTimer <= 0) {
          const cx = Math.round(w.x / CHUNK_SIZE);
          const cz = Math.round(w.z / CHUNK_SIZE);
          const nearestRoadX = cx * CHUNK_SIZE;
          const nearestRoadZ = cz * CHUNK_SIZE;
          const offX = w.x - nearestRoadX;
          const offZ = w.z - nearestRoadZ;
          const absX = Math.abs(offX);
          const absZ = Math.abs(offZ);

          // Near intersection crosswalk aprons (z ≈ ±11.6 or x ≈ ±11.6)
          const onEwCrosswalkBand = absZ >= 9.6 && absZ <= 13.8 && absX < 13.8;
          const onNsCrosswalkBand = absX >= 9.6 && absX <= 13.8 && absZ < 13.8;

          if (onEwCrosswalkBand || onNsCrosswalkBand) {
            const sig = getIntersectionSignalState(cx, cz, elapsed);
            if (onEwCrosswalkBand && absX >= 9.4 && absX <= 13.2 && !sig.ewPedWalk) {
              // Wait patiently on curb facing across N-S crosswalk until WALK lights up
              w.headingRad = Math.atan2(offX > 0 ? -1 : 1, 0);
              activeSpeed = 0;
              w.x = nearestRoadX + Math.sign(offX || 1) * Math.max(10.8, absX);
            } else if (
              onNsCrosswalkBand &&
              absZ >= 9.4 &&
              absZ <= 13.2 &&
              !sig.nsPedWalk
            ) {
              // Wait patiently on curb facing across E-W crosswalk until WALK lights up
              w.headingRad = Math.atan2(0, -(offZ > 0 ? -1 : 1));
              activeSpeed = 0;
              w.z = nearestRoadZ + Math.sign(offZ || 1) * Math.max(10.8, absZ);
            }
          } else if (activeSpeed > 0 && absX < 9.5 && absZ < 9.5) {
            w.x += (offX >= 0 ? 1 : -1) * 1.4 * dt;
          }
        }
      }

      if (isOpenWorld && groundHeightAt) {
        w.y = groundHeightAt(w.x, w.z);
      }
      w.group.position.set(w.x, w.y + w.offsetY, w.z);
      w.group.rotation.y = -w.headingRad;

      if (w.recoverTimer <= 0) {
        const {leftLegPivot, rightLegPivot, leftArmPivot, rightArmPivot, headPivot} =
          w.limbs;
        if (activeSpeed > 0.2) {
          w.walkPhase += activeSpeed * 2.6 * dt;
          const swing = Math.sin(w.walkPhase) * 0.5;
          if (leftLegPivot && rightLegPivot) {
            leftLegPivot.rotation.set(swing, 0, 0);
            rightLegPivot.rotation.set(-swing, 0, 0);
          }
          if (leftArmPivot) leftArmPivot.rotation.set(-swing * 0.65, 0, 0);
          if (rightArmPivot) rightArmPivot.rotation.set(swing * 0.65, 0, 0);
          if (headPivot) headPivot.rotation.set(Math.sin(w.walkPhase * 2) * 0.04, 0, 0);
          if (w.role !== 'pedestrian') {
            w.modelHolder.position.y = Math.abs(Math.sin(w.walkPhase)) * 0.06;
          }
        } else {
          if (leftLegPivot) leftLegPivot.rotation.x *= 0.85;
          if (rightLegPivot) rightLegPivot.rotation.x *= 0.85;
          if (leftArmPivot) leftArmPivot.rotation.x *= 0.85;
          if (rightArmPivot) rightArmPivot.rotation.x *= 0.85;
          if (headPivot) headPivot.rotation.x *= 0.85;
          if (w.role !== 'pedestrian') {
            w.modelHolder.position.y = Math.sin(elapsed * 2.4 + w.id) * 0.025;
          }
        }
      }
    }

    // Helper: wrap angle delta cleanly to [-PI, PI]
    const wrapAngle = (a: number) => {
      let res = a;
      while (res > Math.PI) res -= Math.PI * 2;
      while (res < -Math.PI) res += Math.PI * 2;
      return res;
    };

    const hasRouteTraffic = Boolean(!isOpenWorld && routeNodes && routeNodes.length >= 6);
    trafficGroup.visible = isOpenWorld || hasRouteTraffic;

    if (trafficGroup.visible) {
      // Find player's nearest route index once per frame when in Route Sprint mode
      let playerRouteIdx = 0;
      if (hasRouteTraffic && routeNodes) {
        let bestD2 = Infinity;
        const step = Math.max(1, Math.floor(routeNodes.length / 180));
        for (let idx = 0; idx < routeNodes.length; idx += step) {
          const rn = routeNodes[idx];
          const dx = rn.x - focusX;
          const dz = rn.z - focusZ;
          const d2 = dx * dx + dz * dz;
          if (d2 < bestD2) {
            bestD2 = d2;
            playerRouteIdx = idx;
          }
        }
        const refineStart = Math.max(0, playerRouteIdx - step);
        const refineEnd = Math.min(routeNodes.length - 1, playerRouteIdx + step);
        for (let idx = refineStart; idx <= refineEnd; idx++) {
          const rn = routeNodes[idx];
          const dx = rn.x - focusX;
          const dz = rn.z - focusZ;
          const d2 = dx * dx + dz * dz;
          if (d2 < bestD2) {
            bestD2 = d2;
            playerRouteIdx = idx;
          }
        }
      }

      for (const tc of trafficCars) {
        if (tc.hitCooldown > 0) tc.hitCooldown = Math.max(0, tc.hitCooldown - dt);
        if (tc.turnCooldown > 0) tc.turnCooldown = Math.max(0, tc.turnCooldown - dt);

        // Stunned / knocked traffic car crash physics (works in both modes)
        if (tc.stunTimer > 0) {
          tc.stunTimer = Math.max(0, tc.stunTimer - dt);
          const airborne = tc.offsetY > 0.04 || tc.bounceVy > 0.4;
          const drag = Math.exp(-(airborne ? 0.8 : 4.2) * dt);
          tc.knockVx *= drag;
          tc.knockVz *= drag;
          tc.x += tc.knockVx * dt;
          tc.z += tc.knockVz * dt;

          if (resolveWorldCollision && isOpenWorld) {
            const bCol = resolveWorldCollision(tc.x, tc.z, tc.radius);
            if (bCol.hit) {
              tc.x = bCol.x;
              tc.z = bCol.z;
              const vn = tc.knockVx * bCol.nx + tc.knockVz * bCol.nz;
              if (vn < 0) {
                tc.knockVx -= bCol.nx * vn * 1.35;
                tc.knockVz -= bCol.nz * vn * 1.35;
                tc.spinVel *= -0.6;
              }
            }
          }

          tc.bounceVy -= 22 * dt;
          tc.offsetY += tc.bounceVy * dt;
          if (tc.offsetY <= 0) {
            if (tc.bounceVy < -3.0) {
              tc.offsetY = 0.02;
              tc.bounceVy = -tc.bounceVy * 0.32;
            } else {
              tc.offsetY = 0;
              tc.bounceVy = 0;
            }
          }

          tc.spinVel *= Math.exp(-3.4 * dt);
          tc.yawOffset += tc.spinVel * dt;

          // Skidding traffic car can knock nearby pedestrians into ragdoll
          const skidSpeed = Math.hypot(tc.knockVx, tc.knockVz);
          if (skidSpeed > 3.5) {
            for (const w of walkers) {
              if (w.hitCooldown > 0 || w.offsetY > 1.2) continue;
              const dx = w.x - tc.x;
              const dz = w.z - tc.z;
              const d = Math.hypot(dx, dz);
              if (d < tc.radius + w.radius && d > 0.001) {
                const nx = dx / d;
                const nz = dz / d;
                triggerRagdoll(
                  w,
                  tc.knockVx * 0.9 + nx * 5.5,
                  4.8 + skidSpeed * 0.32,
                  tc.knockVz * 0.9 + nz * 5.5,
                  skidSpeed
                );
              }
            }
          }

          for (const tl of tc.tailLights) tl.material = tailBrakeMat;
          tc.group.position.set(tc.x, tc.y + tc.offsetY, tc.z);
          tc.group.rotation.set(0, -(tc.headingRad + tc.yawOffset), 0);

          if (tc.stunTimer <= 0) {
            tc.headingRad = wrapAngle(tc.headingRad + tc.yawOffset);
            tc.yawOffset = 0;
            tc.spinVel = 0;
            tc.knockVx = 0;
            tc.knockVz = 0;
            tc.offsetY = 0;
            tc.bounceVy = 0;
            tc.speed = 0;
            tc.laneRecoverTimer = 2.6;
            if (isOpenWorld) {
              // Snap logical lane assignment to nearest avenue while keeping current car position intact
              const nearCx = Math.round(tc.x / CHUNK_SIZE) * CHUNK_SIZE;
              const nearCz = Math.round(tc.z / CHUNK_SIZE) * CHUNK_SIZE;
              if (Math.abs(tc.x - nearCx) <= Math.abs(tc.z - nearCz)) {
                tc.axis = 'ns';
                const fwdZGuess = -Math.cos(tc.headingRad);
                tc.dir = fwdZGuess >= 0 ? 1 : -1;
                tc.laneCoord = nearCx + (tc.dir === -1 ? 4.8 : -4.8);
              } else {
                tc.axis = 'ew';
                const fwdXGuess = Math.sin(tc.headingRad);
                tc.dir = fwdXGuess >= 0 ? 1 : -1;
                tc.laneCoord = nearCz + (tc.dir === 1 ? 4.8 : -4.8);
              }
            } else if (hasRouteTraffic && routeNodes) {
              // Keep crashed Route Sprint traffic at its crash node instead of teleporting away
              let bestIdx = 0;
              let bestD2 = Infinity;
              for (let ri = 0; ri < routeNodes.length; ri++) {
                const rn = routeNodes[ri];
                const d2 = (rn.x - tc.x) * (rn.x - tc.x) + (rn.z - tc.z) * (rn.z - tc.z);
                if (d2 < bestD2) {
                  bestD2 = d2;
                  bestIdx = ri;
                }
              }
              tc.routeNodeIdx = Math.max(2, Math.min(routeNodes.length - 3, bestIdx));
              tc.routeInitialized = true;
            }
          }
          continue;
        }

        if (isOpenWorld) {
          if (tc.routeInitialized) {
            tc.routeInitialized = false;
            respawnOpenWorldTraffic(tc, true);
          }
          const distFocus = Math.hypot(tc.x - focusX, tc.z - focusZ);
          if (distFocus > 260) {
            respawnOpenWorldTraffic(tc, false);
          }

          // Smooth intersection 90-degree turns along CHUNK_SIZE cross-streets
          const fwdX = tc.axis === 'ew' ? tc.dir : 0;
          const fwdZ = tc.axis === 'ns' ? tc.dir : 0;

          if (tc.turnCooldown <= 0 && tc.speed > 3.5) {
            const alongPos = tc.axis === 'ns' ? tc.z : tc.x;
            const nearestCross = Math.round(alongPos / CHUNK_SIZE) * CHUNK_SIZE;
            const stepDist = tc.speed * dt + 0.85;
            // Check right-turn or left-turn target lane line (~4.8m offset inside intersection)
            const distToRightTurn = Math.abs(alongPos - (nearestCross - 4.8 * tc.dir));
            const distToLeftTurn = Math.abs(alongPos - (nearestCross + 4.8 * tc.dir));
            if (distToRightTurn < stepDist && Math.random() < 0.24) {
              // Turn 90 degrees right cleanly onto perpendicular lane
              if (tc.axis === 'ns') {
                const newDir: 1 | -1 = tc.dir === -1 ? 1 : -1;
                tc.axis = 'ew';
                tc.dir = newDir;
                tc.laneCoord = nearestCross + (newDir === 1 ? 4.8 : -4.8);
                tc.z = tc.laneCoord;
              } else {
                const newDir: 1 | -1 = tc.dir === 1 ? 1 : -1;
                tc.axis = 'ns';
                tc.dir = newDir;
                tc.laneCoord = nearestCross + (newDir === -1 ? 4.8 : -4.8);
                tc.x = tc.laneCoord;
              }
              tc.turnCooldown = 2.8;
            } else if (distToLeftTurn < stepDist && Math.random() < 0.18) {
              // Turn 90 degrees left cleanly onto perpendicular lane
              if (tc.axis === 'ns') {
                const newDir: 1 | -1 = tc.dir === -1 ? -1 : 1;
                tc.axis = 'ew';
                tc.dir = newDir;
                tc.laneCoord = nearestCross + (newDir === 1 ? 4.8 : -4.8);
                tc.z = tc.laneCoord;
              } else {
                const newDir: 1 | -1 = tc.dir === 1 ? -1 : 1;
                tc.axis = 'ns';
                tc.dir = newDir;
                tc.laneCoord = nearestCross + (newDir === -1 ? 4.8 : -4.8);
                tc.x = tc.laneCoord;
              }
              tc.turnCooldown = 2.8;
            }
          }

          const activeFwdX = tc.axis === 'ew' ? tc.dir : 0;
          const activeFwdZ = tc.axis === 'ns' ? tc.dir : 0;

          // Check upcoming intersection traffic signal (Red / Yellow / Green)
          const alongPosNow = tc.axis === 'ns' ? tc.z : tc.x;
          const signedPos = alongPosNow * tc.dir;
          const crossSigned = Math.ceil((signedPos + 16.3) / CHUNK_SIZE) * CHUNK_SIZE;
          const stopSigned = crossSigned - 16.5;
          const distToStop = stopSigned - signedPos;
          const crossCoord = crossSigned * tc.dir;
          const sigCx =
            tc.axis === 'ns'
              ? Math.round(tc.laneCoord / CHUNK_SIZE)
              : Math.round(crossCoord / CHUNK_SIZE);
          const sigCz =
            tc.axis === 'ns'
              ? Math.round(crossCoord / CHUNK_SIZE)
              : Math.round(tc.laneCoord / CHUNK_SIZE);
          const interSig = getIntersectionSignalState(sigCx, sigCz, elapsed);
          const activeSignal = tc.axis === 'ns' ? interSig.ns : interSig.ew;

          let signalMaxSpd = tc.maxSpeed;
          let stoppingForLight = false;
          if (
            (activeSignal === 'red' || activeSignal === 'yellow') &&
            distToStop >= -0.35 &&
            distToStop < 25
          ) {
            stoppingForLight = true;
            signalMaxSpd =
              distToStop <= 0.65 ? 0 : Math.min(tc.maxSpeed, distToStop * 0.92);
          }

          // Check ahead for player, player's car, other traffic cars, crosswalk pedestrians, or crossing intersection traffic
          let minGap = Infinity;

          for (const [ox, oz] of [
            [carX, carZ],
            [playerX, playerZ],
          ]) {
            const dx = ox - tc.x;
            const dz = oz - tc.z;
            const along = dx * activeFwdX + dz * activeFwdZ;
            const perp = Math.abs(dx * -activeFwdZ + dz * activeFwdX);
            if (along > 0 && along < 17 && perp < 3.2) {
              minGap = Math.min(minGap, along);
            }
          }

          for (const other of trafficCars) {
            if (other.id === tc.id) continue;
            const dx = other.x - tc.x;
            const dz = other.z - tc.z;
            const along = dx * activeFwdX + dz * activeFwdZ;
            const perp = Math.abs(dx * -activeFwdZ + dz * activeFwdX);
            // Same-lane car ahead OR cross-traffic occupying upcoming intersection box
            if (along > 0 && along < 16 && perp < 2.6) {
              minGap = Math.min(minGap, along);
            } else if (
              along > 2 &&
              along < 15 &&
              perp < 8.5 &&
              other.axis !== tc.axis &&
              other.id < tc.id
            ) {
              minGap = Math.min(minGap, along);
            }
          }

          // Yield softly for pedestrians crossing in front at low/medium speed
          if (tc.speed < 10.5) {
            for (const w of walkers) {
              if (w.ragdollActive) continue;
              const dx = w.x - tc.x;
              const dz = w.z - tc.z;
              const along = dx * activeFwdX + dz * activeFwdZ;
              const perp = Math.abs(dx * -activeFwdZ + dz * activeFwdX);
              if (along > 1.5 && along < 10.5 && perp < 2.6) {
                minGap = Math.min(minGap, along + 3.0);
              }
            }
          }

          const gapTargetSpd =
            minGap < 7.2
              ? 0
              : minGap < 15.5
                ? tc.maxSpeed * ((minGap - 7.2) / 8.3)
                : tc.maxSpeed;
          const targetSpd = Math.min(signalMaxSpd, gapTargetSpd);
          const braking = stoppingForLight || minGap < 15.5;

          tc.speed +=
            (targetSpd - tc.speed) * (1 - Math.exp(-(braking ? 9.0 : 2.8) * dt));

          tc.x += activeFwdX * tc.speed * dt;
          tc.z += activeFwdZ * tc.speed * dt;
          if (tc.laneRecoverTimer && tc.laneRecoverTimer > 0) {
            tc.laneRecoverTimer = Math.max(0, tc.laneRecoverTimer - dt);
            const mergeBlend = 1 - Math.exp(-2.2 * dt);
            if (tc.axis === 'ns') {
              tc.x += (tc.laneCoord - tc.x) * mergeBlend;
            } else {
              tc.z += (tc.laneCoord - tc.z) * mergeBlend;
            }
          }
          tc.y = groundHeightAt ? groundHeightAt(tc.x, tc.z) : 0;

          // Moving traffic cars can bump/ragdoll pedestrians that walk straight into their lane
          if (tc.speed > 5.5) {
            for (const w of walkers) {
              if (w.hitCooldown > 0 || w.offsetY > 1.0) continue;
              const dx = w.x - tc.x;
              const dz = w.z - tc.z;
              const d = Math.hypot(dx, dz);
              if (d < tc.radius + w.radius - 0.15 && d > 0.001) {
                triggerRagdoll(
                  w,
                  activeFwdX * tc.speed * 0.95 + (dx / d) * 4.5,
                  4.4 + tc.speed * 0.34,
                  activeFwdZ * tc.speed * 0.95 + (dz / d) * 4.5,
                  tc.speed
                );
                tc.speed *= 0.65;
              }
            }
          }

          const targetHeading =
            tc.axis === 'ns'
              ? tc.dir === -1
                ? 0
                : Math.PI
              : tc.dir === 1
                ? Math.PI * 0.5
                : -Math.PI * 0.5;
          tc.headingRad += wrapAngle(targetHeading - tc.headingRad) * (1 - Math.exp(-10 * dt));
          tc.pitchRad *= Math.exp(-10 * dt);

          for (const tl of tc.tailLights) {
            tl.material = braking && tc.speed < tc.maxSpeed * 0.85 ? tailBrakeMat : tailCruiseMat;
          }
          tc.group.position.set(tc.x, tc.y, tc.z);
          tc.group.rotation.set(0, -tc.headingRad, 0);
          tc.bodyHolder.rotation.set(tc.pitchRad, 0, 0);

          for (const wh of tc.wheels) {
            wh.rotation.x -= (tc.speed / tc.wheelRadius) * dt;
          }

          // Highway traffic pedestrians collision check
          if (tc.speed > 5.5) {
            for (const w of walkers) {
              if (w.hitCooldown > 0 || w.offsetY > 1.0) continue;
              const dx = w.x - tc.x;
              const dz = w.z - tc.z;
              const d = Math.hypot(dx, dz);
              if (d < tc.radius + w.radius - 0.15 && d > 0.001) {
                triggerRagdoll(
                  w,
                  fwdX * tc.speed * 0.95 + (dx / d) * 4.5,
                  4.4 + tc.speed * 0.34,
                  fwdZ * tc.speed * 0.95 + (dz / d) * 4.5,
                  tc.speed
                );
                tc.speed *= 0.65;
              }
            }
          }
        } else if (hasRouteTraffic && routeNodes) {
          // Route Sprint Highway Traffic (2 lanes: +4.2m same direction, -4.2m oncoming)
          const totalNodes = routeNodes.length;
          if (!tc.routeInitialized || Math.abs(tc.routeNodeIdx - playerRouteIdx) > 130) {
            const isForwardLane = tc.id % 2 === 0;
            tc.routeLaneSide = isForwardLane ? 4.2 : -4.2;
            const offsetNodes = isForwardLane
              ? 14 + ((tc.id * 9) % 72)
              : 24 + ((tc.id * 11) % 85);
            tc.routeNodeIdx = Math.max(
              2,
              Math.min(totalNodes - 3, playerRouteIdx + offsetNodes)
            );
            tc.routeInitialized = true;
            tc.speed = tc.maxSpeed * 0.85;
            tc.yawOffset = 0;
          }

          const laneDir = tc.routeLaneSide > 0 ? 1 : -1;
          const curIdx = Math.max(
            0,
            Math.min(totalNodes - 2, Math.floor(tc.routeNodeIdx))
          );
          const rnA = routeNodes[curIdx];
          const rnB = routeNodes[curIdx + 1];
          const segLen = Math.max(1.5, Math.hypot(rnB.x - rnA.x, rnB.z - rnA.z));

          const fwdX = rnA.tangentX * laneDir;
          const fwdZ = rnA.tangentZ * laneDir;

          // Check player car & same-lane traffic ahead along highway
          let minGap = Infinity;
          for (const [ox, oz] of [
            [carX, carZ],
            [playerX, playerZ],
          ]) {
            const dx = ox - tc.x;
            const dz = oz - tc.z;
            const along = dx * fwdX + dz * fwdZ;
            const perp = Math.abs(dx * -fwdZ + dz * fwdX);
            if (along > 0 && along < 18 && perp < 3.0) {
              minGap = Math.min(minGap, along);
            }
          }
          for (const other of trafficCars) {
            if (other.id === tc.id || other.routeLaneSide * tc.routeLaneSide < 0) continue;
            const dx = other.x - tc.x;
            const dz = other.z - tc.z;
            const along = dx * fwdX + dz * fwdZ;
            const perp = Math.abs(dx * -fwdZ + dz * fwdX);
            if (along > 0 && along < 17 && perp < 2.8) {
              minGap = Math.min(minGap, along);
            }
          }

          const braking = minGap < 16;
          const targetSpd =
            minGap < 7.5
              ? 0
              : minGap < 16
                ? tc.maxSpeed * ((minGap - 7.5) / 8.5)
                : tc.maxSpeed;
          tc.speed +=
            (targetSpd - tc.speed) * (1 - Math.exp(-(braking ? 8 : 2.6) * dt));

          tc.routeNodeIdx += (laneDir * tc.speed * dt) / segLen;

          // Recycle if car passes beyond start/end of route
          if (tc.routeNodeIdx <= 1 || tc.routeNodeIdx >= totalNodes - 2) {
            const spawnAhead = tc.routeLaneSide < 0 ? 75 + Math.random() * 45 : -(18 + Math.random() * 35);
            const targetIdx = Math.round(playerRouteIdx + spawnAhead);
            if (targetIdx >= 2 && targetIdx <= totalNodes - 3) {
              tc.routeNodeIdx = targetIdx;
            } else {
              tc.routeNodeIdx = Math.max(
                2,
                Math.min(totalNodes - 3, playerRouteIdx + (playerRouteIdx < totalNodes - 40 ? 35 : -35))
              );
            }
          }

          const sIdx = Math.max(0, Math.min(totalNodes - 2, Math.floor(tc.routeNodeIdx)));
          const frac = Math.max(0, Math.min(1, tc.routeNodeIdx - sIdx));
          const n0 = routeNodes[sIdx];
          const n1 = routeNodes[sIdx + 1];
          const baseX = n0.x + (n1.x - n0.x) * frac;
          const baseY = n0.y + (n1.y - n0.y) * frac;
          const baseZ = n0.z + (n1.z - n0.z) * frac;
          const tx = n0.tangentX + (n1.tangentX - n0.tangentX) * frac;
          const tz = n0.tangentZ + (n1.tangentZ - n0.tangentZ) * frac;
          const tLen = Math.hypot(tx, tz) || 1;
          const ux = tx / tLen;
          const uz = tz / tLen;
          const rx = -uz;
          const rz = ux;

          const targetX = baseX + rx * tc.routeLaneSide;
          const targetZ = baseZ + rz * tc.routeLaneSide;
          if (tc.laneRecoverTimer && tc.laneRecoverTimer > 0) {
            tc.laneRecoverTimer = Math.max(0, tc.laneRecoverTimer - dt);
            const blend = 1 - Math.exp(-2.8 * dt);
            tc.x += (targetX - tc.x) * blend;
            tc.z += (targetZ - tc.z) * blend;
          } else {
            tc.x = targetX;
            tc.z = targetZ;
          }
          tc.y = baseY;

          const laneDirX = ux * laneDir;
          const laneDirZ = uz * laneDir;
          tc.headingRad = wrapAngle(
            tc.headingRad + wrapAngle(Math.atan2(laneDirX, -laneDirZ) - tc.headingRad) * (1 - Math.exp(-6 * dt))
          );
          const grade = (n1.y - n0.y) / Math.max(0.5, Math.hypot(n1.x - n0.x, n1.z - n0.z));
          tc.pitchRad = Math.atan(grade * laneDir);

          for (const tl of tc.tailLights) {
            tl.material = braking && tc.speed < tc.maxSpeed * 0.85 ? tailBrakeMat : tailCruiseMat;
          }
          tc.group.position.set(tc.x, tc.y, tc.z);
          tc.group.rotation.set(0, -tc.headingRad, 0);
          tc.bodyHolder.rotation.set(tc.pitchRad, 0, 0);

          for (const wh of tc.wheels) {
            wh.rotation.x -= (tc.speed / tc.wheelRadius) * dt;
          }
        }
      }

      // Pairwise physical collisions between traffic cars (real chain-reaction crashes & bumper stops)
      for (let i = 0; i < trafficCars.length; i++) {
        const a = trafficCars[i];
        for (let j = i + 1; j < trafficCars.length; j++) {
          const b = trafficCars[j];
          if (Math.abs(a.y + a.offsetY - (b.y + b.offsetY)) > 1.8) continue;

          const dx = a.x - b.x;
          const dz = a.z - b.z;
          const dist = Math.hypot(dx, dz);
          const minSep = (a.radius + b.radius) * 0.92;
          if (dist < minSep && dist > 0.0001) {
            const nx = dx / dist;
            const nz = dz / dist;
            const pen = minSep - dist;

            // Separate both cars cleanly so they never ghost through each other
            a.x += nx * pen * 0.5;
            a.z += nz * pen * 0.5;
            b.x -= nx * pen * 0.5;
            b.z -= nz * pen * 0.5;

            const vaX =
              a.stunTimer > 0 ? a.knockVx : Math.sin(a.headingRad) * a.speed;
            const vaZ =
              a.stunTimer > 0 ? a.knockVz : -Math.cos(a.headingRad) * a.speed;
            const vbX =
              b.stunTimer > 0 ? b.knockVx : Math.sin(b.headingRad) * b.speed;
            const vbZ =
              b.stunTimer > 0 ? b.knockVz : -Math.cos(b.headingRad) * b.speed;

            const relVx = vaX - vbX;
            const relVz = vaZ - vbZ;
            const relApproach = -(relVx * nx + relVz * nz);

            if (relApproach > 0.4) {
              const midVx = (vaX + vbX) * 0.5;
              const midVz = (vaZ + vbZ) * 0.5;
              const impulse = Math.min(18, relApproach * 0.68);

              if (relApproach > 3.2 && (a.hitCooldown <= 0 || b.hitCooldown <= 0)) {
                a.knockVx = midVx + nx * impulse;
                a.knockVz = midVz + nz * impulse;
                b.knockVx = midVx - nx * impulse;
                b.knockVz = midVz - nz * impulse;

                const spinMag = Math.min(7.5, 1.4 + relApproach * 0.22);
                const torqueSign = nx * relVz - nz * relVx >= 0 ? 1 : -1;
                a.spinVel = torqueSign * spinMag;
                b.spinVel = -torqueSign * spinMag;

                if (relApproach > 10.5) {
                  a.bounceVy = Math.max(a.bounceVy, Math.min(6.0, (relApproach - 9) * 0.35));
                  b.bounceVy = Math.max(b.bounceVy, Math.min(6.0, (relApproach - 9) * 0.35));
                  a.offsetY = Math.max(a.offsetY, 0.05);
                  b.offsetY = Math.max(b.offsetY, 0.05);
                }

                a.stunTimer = Math.max(a.stunTimer, 1.5);
                b.stunTimer = Math.max(b.stunTimer, 1.5);
                a.speed = 0;
                b.speed = 0;
                a.hitCooldown = 0.28;
                b.hitCooldown = 0.28;
              } else {
                // Soft bumper bump
                if (a.stunTimer > 0) {
                  a.knockVx = midVx + nx * impulse * 0.6;
                  a.knockVz = midVz + nz * impulse * 0.6;
                } else {
                  a.speed = Math.min(a.speed, Math.max(0, a.speed * 0.35));
                }
                if (b.stunTimer > 0) {
                  b.knockVx = midVx - nx * impulse * 0.6;
                  b.knockVz = midVz - nz * impulse * 0.6;
                } else {
                  b.speed = Math.min(b.speed, Math.max(0, b.speed * 0.35));
                }
              }
            }

            a.group.position.set(a.x, a.y + a.offsetY, a.z);
            a.group.rotation.set(0, -(a.headingRad + a.yawOffset), 0);
            b.group.position.set(b.x, b.y + b.offsetY, b.z);
            b.group.rotation.set(0, -(b.headingRad + b.yawOffset), 0);
          }
        }
      }
    }
  };

  const resolveCollision = (
    x: number,
    z: number,
    radius: number,
    vx = 0,
    vz = 0
  ): NpcCollisionResult => {
    if (!root.visible) return {x, z, nx: 0, nz: 0, hit: false};

    let rx = x;
    let rz = z;
    let outNx = 0;
    let outNz = 0;
    let hit = false;
    let hitVehicle = false;
    let hitSpeed = 0;
    let hitScore = 0;
    const impactSpeed = Math.hypot(vx, vz);

    for (const w of walkers) {
      // Skip already-airborne ragdolls briefly so fast cars pass cleanly under launched NPCs
      if (w.offsetY > 1.35) continue;

      const dx = rx - w.x;
      const dz = rz - w.z;
      const dist = Math.hypot(dx, dz);
      const minSep = radius + w.radius;
      if (dist < minSep && dist > 0.0001) {
        const nx = dx / dist;
        const nz = dz / dist;
        const pen = minSep - dist;
        outNx = nx;
        outNz = nz;
        hit = true;

        if (impactSpeed > 2.2) {
          hitSpeed = Math.max(hitSpeed, impactSpeed);
          if (w.hitCooldown <= 0) {
            const awayX = -nx;
            const awayZ = -nz;
            const scatter = (Math.random() - 0.5) * 0.55;
            const perpX = -awayZ * scatter;
            const perpZ = awayX * scatter;
            const launchVx = vx * 1.15 + (awayX + perpX) * (4.5 + impactSpeed * 0.42);
            const launchVz = vz * 1.15 + (awayZ + perpZ) * (4.5 + impactSpeed * 0.42);
            const launchVy = Math.min(16.5, 4.4 + impactSpeed * 0.48);
            triggerRagdoll(w, launchVx, launchVy, launchVz, impactSpeed);
            hitScore += w.role === 'pedestrian' ? 35 : 90;
          }
          // Push struck NPC out of bumper path without dead-stopping the car
          w.x -= nx * (pen + 0.15);
          w.z -= nz * (pen + 0.15);
        } else {
          rx += nx * pen * 0.65;
          rz += nz * pen * 0.65;
          w.x -= nx * pen * 0.35;
          w.z -= nz * pen * 0.35;
        }
      }
    }

    if (trafficGroup.visible) {
      for (const tc of trafficCars) {
        if (tc.offsetY > 1.4) continue;
        const dx = rx - tc.x;
        const dz = rz - tc.z;
        const dist = Math.hypot(dx, dz);
        const minSep = radius + tc.radius;
        if (dist < minSep && dist > 0.0001) {
          const nx = dx / dist;
          const nz = dz / dist;
          const pen = minSep - dist;
          outNx = nx;
          outNz = nz;
          hit = true;
          hitVehicle = true;

          const tcVx =
            tc.stunTimer > 0
              ? tc.knockVx
              : Math.sin(tc.headingRad) * tc.speed;
          const tcVz =
            tc.stunTimer > 0
              ? tc.knockVz
              : -Math.cos(tc.headingRad) * tc.speed;
          const relVx = vx - tcVx;
          const relVz = vz - tcVz;
          const relApproach = -(relVx * nx + relVz * nz);
          const crashPower = Math.max(impactSpeed, relApproach, tc.speed);

          rx += nx * pen * 0.65;
          rz += nz * pen * 0.65;
          tc.x -= nx * pen * 0.35;
          tc.z -= nz * pen * 0.35;

          if (crashPower > 2.2) {
            hitSpeed = Math.max(hitSpeed, crashPower);
            if (tc.hitCooldown <= 0) {
              tc.knockVx = vx * 0.82 - nx * (3.5 + crashPower * 0.35);
              tc.knockVz = vz * 0.82 - nz * (3.5 + crashPower * 0.35);
              tc.spinVel = (Math.random() > 0.5 ? 1 : -1) * Math.min(9.5, 2.5 + crashPower * 0.25);
              if (crashPower > 11) {
                tc.bounceVy = Math.min(8.5, (crashPower - 8) * 0.38);
                tc.offsetY = Math.max(tc.offsetY, 0.06);
              }
              tc.stunTimer = 1.65;
              tc.speed = 0;
              tc.hitCooldown = 0.28;
              if (crashPower > 7) {
                hitScore += 60;
              }
            }
          } else {
            tc.speed = 0;
          }
        }
      }
    }

    return {
      x: rx,
      z: rz,
      nx: outNx,
      nz: outNz,
      hit,
      hitVehicle: hitVehicle || undefined,
      hitSpeed: hitSpeed > 0 ? hitSpeed : undefined,
      hitScore: hitScore > 0 ? hitScore : undefined,
    };
  };

  const getNearestInteractable = (x: number, z: number) => {
    if (!root.visible) return null;
    let best: {name: string; dist: number; role: WalkerRole} | null = null;
    for (const w of walkers) {
      const d = Math.hypot(w.x - x, w.z - z);
      if (d <= 5.0 && (!best || d < best.dist)) {
        best = {name: w.name, dist: d, role: w.role};
      }
    }
    return best;
  };

  const getNearestStealableCar = (
    playerX: number,
    playerZ: number,
    maxDist = 6.8
  ): StealableCarInfo | null => {
    if (!root.visible || !trafficGroup.visible) return null;
    let best: StealableCarInfo | null = null;
    for (const tc of trafficCars) {
      if (tc.offsetY > 1.2) continue;
      const cosH = Math.cos(tc.headingRad);
      const sinH = Math.sin(tc.headingRad);
      const doorX = tc.x - cosH * 1.65;
      const doorZ = tc.z - sinH * 1.65;
      const dist = Math.min(
        Math.hypot(playerX - doorX, playerZ - doorZ),
        Math.max(0, Math.hypot(playerX - tc.x, playerZ - tc.z) - 1.1)
      );
      if (dist <= maxDist && (!best || dist < best.dist)) {
        best = {
          id: tc.id,
          variant: tc.variant,
          name: getVariantName(tc.variant),
          x: tc.x,
          y: tc.y,
          z: tc.z,
          headingRad: tc.headingRad,
          speed: tc.speed,
          paintHex: tc.paintHex,
          doorX,
          doorZ,
          dist,
        };
      }
    }
    return best;
  };

  const stealTrafficCar = (id: number): StolenCarResult | null => {
    const tc = trafficCars.find((c) => c.id === id);
    if (!tc) return null;

    const result: StolenCarResult = {
      variant: tc.variant,
      name: getVariantName(tc.variant),
      paintHex: tc.paintHex,
      x: tc.x,
      y: tc.y,
      z: tc.z,
      headingRad: tc.headingRad,
      speed: tc.speed,
    };

    // Eject an NPC driver from the driver's side door onto the street
    const cosH = Math.cos(tc.headingRad);
    const sinH = Math.sin(tc.headingRad);
    let driver: WalkerNpc | null = null;
    let bestD = -1;
    for (const w of walkers) {
      if (w.role !== 'pedestrian') continue;
      const d = Math.hypot(w.x - lastFocusX, w.z - lastFocusZ);
      if (!w.ragdollActive && d > bestD) {
        bestD = d;
        driver = w;
      }
    }
    if (!driver) {
      driver = walkers.find((w) => w.role === 'pedestrian') ?? null;
    }
    if (driver) {
      resetWalkerPose(driver);
      driver.x = tc.x - cosH * 1.55;
      driver.y = tc.y;
      driver.z = tc.z - sinH * 1.55;
      driver.headingRad = tc.headingRad;
      triggerRagdoll(
        driver,
        -cosH * 7.8 + (Math.random() - 0.5) * 1.6,
        4.6,
        -sinH * 7.8 + (Math.random() - 0.5) * 1.6,
        14
      );
    }

    // Recycle traffic slot elsewhere so world traffic stays populated
    if (!tc.routeInitialized) {
      respawnOpenWorldTraffic(tc, false);
    } else {
      tc.routeInitialized = false;
      tc.stunTimer = 0;
    }

    return result;
  };

  const interactWithNearest = (
    x: number,
    z: number,
    landmarks: RoutePlaceLandmark[]
  ): NpcDialogueInfo | null => {
    const nearest = getNearestInteractable(x, z);
    if (!nearest) return null;

    const nextPlace = landmarks.find((l) => !l.collected);
    if (nearest.role === 'mecha-pin') {
      if (nextPlace) {
        const dist = Math.round(Math.hypot(nextPlace.x - x, nextPlace.z - z));
        return {
          name: nearest.name,
          line: `Scanning area: "${nextPlace.name}" is ${dist}m away!`,
        };
      }
      return {
        name: nearest.name,
        line: 'All nearby landmarks scanned! Keep exploring the city.',
      };
    }

    if (nearest.role === 'palmy') {
      if (nextPlace) {
        const dist = Math.round(Math.hypot(nextPlace.x - x, nextPlace.z - z));
        const palmyLines = [
          `Hey! Just soaking up the sun! "${nextPlace.name}" looks super chill ${dist}m away!`,
          `Breeze feels awesome today! Want to race over to "${nextPlace.name}" (${dist}m)?`,
        ];
        return {
          name: nearest.name,
          line: palmyLines[Math.floor(Math.random() * palmyLines.length)],
        };
      }
      return {
        name: nearest.name,
        line: 'Pure tropical vibes out here — every place nearby is discovered!',
      };
    }

    const lines = nextPlace
      ? [
          `Have you visited ${nextPlace.name} nearby yet?`,
          `Great day to cruise around here — watch out for avenues!`,
          `Nice ride parked nearby! ${nextPlace.name} isn't far.`,
        ]
      : [
          'Loving the view out here today!',
          'Watch the traffic at the four-way intersections!',
        ];
    return {
      name: nearest.name,
      line: lines[Math.floor(Math.random() * lines.length)],
    };
  };

  const checkProjectileHit = (
    x: number,
    y: number,
    z: number,
    hitRadius: number,
    splashRadius: number,
    dirX: number,
    dirZ: number,
    impulse: number
  ): {hit: boolean; points: number} => {
    if (!root.visible) return {hit: false, points: 0};

    let hit = false;
    let points = 0;
    const isSplash = splashRadius > 0;
    const reachOffset = isSplash ? splashRadius : hitRadius;

    for (const w of walkers) {
      const dx = w.x - x;
      const dz = w.z - z;
      const distXZ = Math.hypot(dx, dz);
      const maxR = reachOffset + w.radius;
      const heightOk = isSplash || (y >= w.y - 0.3 && y <= w.y + 2.45);
      if (distXZ <= maxR && heightOk) {
        hit = true;
        points += w.role === 'pedestrian' ? 25 : 75;
        const awayLen = distXZ > 0.05 ? distXZ : 1;
        const kx = isSplash && distXZ > 0.05 ? dx / awayLen : dirX;
        const kz = isSplash && distXZ > 0.05 ? dz / awayLen : dirZ;
        const falloff = isSplash ? Math.max(0.35, 1 - distXZ / maxR) : 1;
        triggerRagdoll(
          w,
          kx * impulse * falloff,
          Math.max(isSplash ? 10.5 * falloff : 6.2 * falloff, 4.5),
          kz * impulse * falloff,
          impulse * falloff
        );
      }
    }

    if (trafficGroup.visible) {
      for (const tc of trafficCars) {
        const dx = tc.x - x;
        const dz = tc.z - z;
        const distXZ = Math.hypot(dx, dz);
        const maxR = reachOffset + tc.radius;
        const heightOk = isSplash || (y >= tc.y - 0.2 && y <= tc.y + 2.1);
        if (distXZ <= maxR && heightOk) {
          hit = true;
          points += 50;
          const awayLen = distXZ > 0.05 ? distXZ : 1;
          const kx = isSplash && distXZ > 0.05 ? dx / awayLen : dirX;
          const kz = isSplash && distXZ > 0.05 ? dz / awayLen : dirZ;
          const falloff = isSplash ? Math.max(0.35, 1 - distXZ / maxR) : 1;
          const pwr = impulse * falloff;
          tc.knockVx = kx * Math.min(18, pwr * 0.72);
          tc.knockVz = kz * Math.min(18, pwr * 0.72);
          tc.spinVel = (Math.random() > 0.5 ? 1 : -1) * Math.min(10, 2.5 + pwr * 0.28);
          if (isSplash) {
            tc.bounceVy = Math.max(tc.bounceVy, 7.5 * falloff);
            tc.offsetY = Math.max(tc.offsetY, 0.08);
          }
          tc.stunTimer = isSplash ? 1.85 : 1.15;
          tc.speed = 0;
        }
      }
    }

    return {hit, points};
  };

  return {
    root,
    setEnabled: (enabled: boolean) => {
      root.visible = enabled;
    },
    setCustomGlbBuffer,
    update,
    resolveCollision,
    getNearestInteractable,
    getNearestStealableCar,
    stealTrafficCar,
    interactWithNearest,
    checkProjectileHit,
    dispose: () => {
      isDisposed = true;
      disposeDefaultTemplate('mecha-pin');
      disposeDefaultTemplate('palmy');
      disposeCustomTemplate('mecha-pin');
      disposeCustomTemplate('palmy');
      sharedGeos.forEach((g) => g.dispose());
      sharedMats.forEach((m) => m.dispose());
    },
  };
}
