import * as THREE from 'three';
import type {WeaponId} from '../types/driving';
import type {NpcSystem} from './npcSystem';

export interface WeaponSpec {
  id: Exclude<WeaponId, 'none'>;
  name: string;
  shortLabel: string;
  fireIntervalS: number;
  speedMps: number;
  spreadRad: number;
  splashRadiusM: number;
  boltColorHex: number;
  accentHex: string;
  boltScale: [number, number, number];
  recoilKick: number;
}

export const WEAPON_SPECS: Record<Exclude<WeaponId, 'none'>, WeaponSpec> = {
  blaster: {
    id: 'blaster',
    name: 'Pulse Pistol',
    shortLabel: 'PISTOL',
    fireIntervalS: 0.2,
    speedMps: 88,
    spreadRad: 0.008,
    splashRadiusM: 0,
    boltColorHex: 0x38bdf8,
    accentHex: '#38bdf8',
    boltScale: [0.14, 0.14, 1.35],
    recoilKick: 0.14,
  },
  smg: {
    id: 'smg',
    name: 'Vector SMG',
    shortLabel: 'SMG',
    fireIntervalS: 0.085,
    speedMps: 98,
    spreadRad: 0.035,
    splashRadiusM: 0,
    boltColorHex: 0xfbbf24,
    accentHex: '#fbbf24',
    boltScale: [0.1, 0.1, 1.1],
    recoilKick: 0.08,
  },
  launcher: {
    id: 'launcher',
    name: 'Plasma Cannon',
    shortLabel: 'PLASMA',
    fireIntervalS: 0.62,
    speedMps: 56,
    spreadRad: 0.004,
    splashRadiusM: 7.2,
    boltColorHex: 0xf43f5e,
    accentHex: '#f43f5e',
    boltScale: [0.42, 0.42, 0.72],
    recoilKick: 0.28,
  },
};

export const WEAPON_ORDER: WeaponId[] = ['blaster', 'smg', 'launcher', 'none'];

interface ProjectileSlot {
  active: boolean;
  weapon: Exclude<WeaponId, 'none'>;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  age: number;
  maxAge: number;
  splashRadius: number;
  color: THREE.Color;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
}

interface SparkSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  color: THREE.Color;
}

interface BlastRingSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  age: number;
  life: number;
  maxRadius: number;
  color: THREE.Color;
}

export interface WeaponStepParams {
  dt: number;
  firing: boolean;
  inVehicle: boolean;
  playerX: number;
  playerY: number;
  playerZ: number;
  playerHeadingRad: number;
  carX: number;
  carY: number;
  carZ: number;
  carHeadingRad: number;
  aimYawRad: number;
  aimPitchRad: number;
  groundHeightAt: (x: number, z: number) => number;
  resolveWorldCollision?: (
    x: number,
    z: number,
    radius: number
  ) => {x: number; z: number; hit: boolean};
  npcSystem?: NpcSystem | null;
}

export interface WeaponStepEvents {
  firedWeapon: Exclude<WeaponId, 'none'> | null;
  exploded: boolean;
  scoreGained: number;
}

export interface WeaponSystem {
  root: THREE.Group;
  handWeaponGroup: THREE.Group;
  carTurretGroup: THREE.Group;
  setWeapon: (id: WeaponId) => void;
  getWeapon: () => WeaponId;
  update: (params: WeaponStepParams) => WeaponStepEvents;
  dispose: () => void;
}

const _dummy = new THREE.Object3D();
const _muzzleWorld = new THREE.Vector3();

export function createWeaponSystem(): WeaponSystem {
  const root = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  let activeWeapon: WeaponId = 'blaster';
  let fireCooldownS = 0;
  let recoilOffset = 0;
  let muzzleFlashTimer = 0;

  const metalMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    metalness: 0.8,
    roughness: 0.25,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    metalness: 0.65,
    roughness: 0.35,
  });
  const coreMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x38bdf8,
    emissiveIntensity: 1.8,
    roughness: 0.2,
  });
  const flashMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.9,
  });
  materials.push(metalMat, trimMat, coreMat, flashMat);

  // 1. Hand-held weapon centered at grip (0, -0.1, 0.12) inside player's rightHandMount
  const handWeaponGroup = new THREE.Group();
  handWeaponGroup.position.set(0, 0.1, -0.12);

  const gripGeo = new THREE.BoxGeometry(0.11, 0.24, 0.14);
  const receiverGeo = new THREE.BoxGeometry(0.14, 0.16, 0.54);
  const barrelGeo = new THREE.CylinderGeometry(0.055, 0.065, 0.42, 10);
  barrelGeo.rotateX(Math.PI / 2);
  const coreGeo = new THREE.BoxGeometry(0.16, 0.06, 0.32);
  const flashGeo = new THREE.SphereGeometry(0.16, 8, 6);
  geometries.push(gripGeo, receiverGeo, barrelGeo, coreGeo, flashGeo);

  const gripMesh = new THREE.Mesh(gripGeo, trimMat);
  gripMesh.position.set(0, -0.1, 0.12);
  gripMesh.rotation.x = 0.22;
  const receiverMesh = new THREE.Mesh(receiverGeo, metalMat);
  receiverMesh.position.set(0, 0.02, -0.04);
  receiverMesh.castShadow = true;
  const barrelMesh = new THREE.Mesh(barrelGeo, trimMat);
  barrelMesh.position.set(0, 0.03, -0.44);
  barrelMesh.castShadow = true;
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  coreMesh.position.set(0, 0.05, -0.06);
  const handFlash = new THREE.Mesh(flashGeo, flashMat);
  handFlash.position.set(0, 0.03, -0.72);
  handFlash.visible = false;

  handWeaponGroup.add(gripMesh, receiverMesh, barrelMesh, coreMesh, handFlash);

  // 2. Car-mounted roof tactical turret attached to car chassisGroup
  const carTurretGroup = new THREE.Group();
  carTurretGroup.position.set(0, 1.38, 0.1);

  const turretBaseGeo = new THREE.CylinderGeometry(0.32, 0.38, 0.12, 12);
  const turretMountGeo = new THREE.BoxGeometry(0.36, 0.22, 0.48);
  const turretBarrelGeo = new THREE.CylinderGeometry(0.065, 0.075, 0.72, 10);
  turretBarrelGeo.rotateX(Math.PI / 2);
  const turretCoreGeo = new THREE.BoxGeometry(0.4, 0.08, 0.34);
  geometries.push(
    turretBaseGeo,
    turretMountGeo,
    turretBarrelGeo,
    turretCoreGeo
  );

  const turretBase = new THREE.Mesh(turretBaseGeo, trimMat);
  const turretPivot = new THREE.Group();
  turretPivot.position.y = 0.12;
  const turretBody = new THREE.Mesh(turretMountGeo, metalMat);
  turretBody.castShadow = true;
  const turretCore = new THREE.Mesh(turretCoreGeo, coreMat);
  turretCore.position.set(0, 0.04, 0);
  const barrelL = new THREE.Mesh(turretBarrelGeo, trimMat);
  barrelL.position.set(-0.11, 0.02, -0.48);
  barrelL.castShadow = true;
  const barrelR = new THREE.Mesh(turretBarrelGeo, trimMat);
  barrelR.position.set(0.11, 0.02, -0.48);
  barrelR.castShadow = true;
  const carFlash = new THREE.Mesh(flashGeo, flashMat);
  carFlash.position.set(0, 0.02, -0.9);
  carFlash.visible = false;

  turretPivot.add(turretBody, turretCore, barrelL, barrelR, carFlash);
  carTurretGroup.add(turretBase, turretPivot);

  // Pooled projectiles (60 InstancedMeshes)
  const MAX_BOLTS = 60;
  const boltGeo = new THREE.BoxGeometry(1, 1, 1);
  const boltMat = new THREE.MeshBasicMaterial({color: 0xffffff});
  geometries.push(boltGeo);
  materials.push(boltMat);

  const boltInst = new THREE.InstancedMesh(boltGeo, boltMat, MAX_BOLTS);
  boltInst.frustumCulled = false;
  boltInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const bolts: ProjectileSlot[] = Array.from({length: MAX_BOLTS}, () => ({
    active: false,
    weapon: 'blaster',
    x: 0,
    y: -999,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: 0,
    pitch: 0,
    age: 0,
    maxAge: 2.0,
    splashRadius: 0,
    color: new THREE.Color(0x38bdf8),
    scaleX: 0.14,
    scaleY: 0.14,
    scaleZ: 1.35,
  }));
  for (let i = 0; i < MAX_BOLTS; i++) {
    _dummy.position.set(0, -999, 0);
    _dummy.scale.setScalar(0.001);
    _dummy.updateMatrix();
    boltInst.setMatrixAt(i, _dummy.matrix);
    boltInst.setColorAt(i, bolts[i].color);
  }
  boltInst.instanceMatrix.needsUpdate = true;
  if (boltInst.instanceColor) boltInst.instanceColor.needsUpdate = true;
  root.add(boltInst);

  // Pooled impact sparks (64 InstancedMeshes)
  const MAX_SPARKS = 64;
  const sparkGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);
  const sparkMat = new THREE.MeshBasicMaterial({color: 0xffffff});
  geometries.push(sparkGeo);
  materials.push(sparkMat);

  const sparkInst = new THREE.InstancedMesh(sparkGeo, sparkMat, MAX_SPARKS);
  sparkInst.frustumCulled = false;
  sparkInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const sparks: SparkSlot[] = Array.from({length: MAX_SPARKS}, () => ({
    active: false,
    x: 0,
    y: -999,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    age: 0,
    life: 0.4,
    color: new THREE.Color(0xfbbf24),
  }));
  for (let i = 0; i < MAX_SPARKS; i++) {
    _dummy.position.set(0, -999, 0);
    _dummy.scale.setScalar(0.001);
    _dummy.updateMatrix();
    sparkInst.setMatrixAt(i, _dummy.matrix);
    sparkInst.setColorAt(i, sparks[i].color);
  }
  sparkInst.instanceMatrix.needsUpdate = true;
  if (sparkInst.instanceColor) sparkInst.instanceColor.needsUpdate = true;
  root.add(sparkInst);

  // Pooled shockwave rings (12 InstancedMeshes)
  const MAX_RINGS = 12;
  const ringGeo = new THREE.RingGeometry(0.65, 1.0, 24);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  geometries.push(ringGeo);
  materials.push(ringMat);

  const ringInst = new THREE.InstancedMesh(ringGeo, ringMat, MAX_RINGS);
  ringInst.frustumCulled = false;
  ringInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const rings: BlastRingSlot[] = Array.from({length: MAX_RINGS}, () => ({
    active: false,
    x: 0,
    y: -999,
    z: 0,
    age: 0,
    life: 0.35,
    maxRadius: 6,
    color: new THREE.Color(0xf43f5e),
  }));
  for (let i = 0; i < MAX_RINGS; i++) {
    _dummy.position.set(0, -999, 0);
    _dummy.scale.setScalar(0.001);
    _dummy.updateMatrix();
    ringInst.setMatrixAt(i, _dummy.matrix);
    ringInst.setColorAt(i, rings[i].color);
  }
  ringInst.instanceMatrix.needsUpdate = true;
  if (ringInst.instanceColor) ringInst.instanceColor.needsUpdate = true;
  root.add(ringInst);

  let boltCursor = 0;
  let sparkCursor = 0;
  let ringCursor = 0;

  const spawnSparks = (
    x: number,
    y: number,
    z: number,
    colorHex: number,
    count: number,
    speedScale: number
  ) => {
    for (let i = 0; i < count; i++) {
      const sp = sparks[sparkCursor];
      sparkCursor = (sparkCursor + 1) % MAX_SPARKS;
      const a = Math.random() * Math.PI * 2;
      const spd = (2.5 + Math.random() * 8.5) * speedScale;
      sp.active = true;
      sp.x = x;
      sp.y = y + 0.08;
      sp.z = z;
      sp.vx = Math.cos(a) * spd;
      sp.vy = (2.5 + Math.random() * 6.0) * speedScale;
      sp.vz = Math.sin(a) * spd;
      sp.age = 0;
      sp.life = 0.28 + Math.random() * 0.25;
      sp.color.setHex(colorHex);
    }
  };

  const spawnRing = (x: number, y: number, z: number, radius: number, colorHex: number) => {
    const r = rings[ringCursor];
    ringCursor = (ringCursor + 1) % MAX_RINGS;
    r.active = true;
    r.x = x;
    r.y = y + 0.12;
    r.z = z;
    r.age = 0;
    r.life = 0.36;
    r.maxRadius = radius;
    r.color.setHex(colorHex);
  };

  const setWeapon = (id: WeaponId) => {
    activeWeapon = id;
    const isEquipped = id !== 'none';
    handWeaponGroup.visible = isEquipped;
    carTurretGroup.visible = isEquipped;

    if (id !== 'none') {
      const spec = WEAPON_SPECS[id];
      coreMat.color.setHex(spec.boltColorHex);
      coreMat.emissive.setHex(spec.boltColorHex);
      flashMat.color.setHex(spec.boltColorHex);

      if (id === 'smg') {
        barrelMesh.scale.set(1.15, 1.15, 1.45);
        receiverMesh.scale.set(1.15, 1.15, 1.25);
      } else if (id === 'launcher') {
        barrelMesh.scale.set(2.2, 2.2, 1.4);
        receiverMesh.scale.set(1.45, 1.4, 1.35);
      } else {
        barrelMesh.scale.set(1, 1, 1);
        receiverMesh.scale.set(1, 1, 1);
      }
    }
  };

  setWeapon('blaster');

  const update = (params: WeaponStepParams): WeaponStepEvents => {
    const {
      dt,
      firing,
      inVehicle,
      playerX,
      playerY,
      playerZ,
      playerHeadingRad,
      carX,
      carY,
      carZ,
      carHeadingRad,
      aimYawRad,
      aimPitchRad,
      groundHeightAt,
      resolveWorldCollision,
      npcSystem,
    } = params;

    let firedWeapon: Exclude<WeaponId, 'none'> | null = null;
    let exploded = false;
    let scoreGained = 0;

    fireCooldownS = Math.max(0, fireCooldownS - dt);
    recoilOffset = Math.max(0, recoilOffset - dt * 1.4);
    muzzleFlashTimer = Math.max(0, muzzleFlashTimer - dt);

    handWeaponGroup.visible = !inVehicle && activeWeapon !== 'none';
    carTurretGroup.visible = inVehicle && activeWeapon !== 'none';
    handWeaponGroup.position.set(0, 0.1, -0.12 + recoilOffset);
    handFlash.visible = muzzleFlashTimer > 0 && !inVehicle && activeWeapon !== 'none';
    carFlash.visible = muzzleFlashTimer > 0 && inVehicle && activeWeapon !== 'none';

    if (inVehicle && activeWeapon !== 'none') {
      let relYaw = aimYawRad - carHeadingRad;
      while (relYaw > Math.PI) relYaw -= Math.PI * 2;
      while (relYaw < -Math.PI) relYaw += Math.PI * 2;
      turretPivot.rotation.y = -relYaw;
      turretPivot.position.z = recoilOffset * 0.85;
    }

    // Fire shot
    if (firing && activeWeapon !== 'none' && fireCooldownS <= 0) {
      const spec = WEAPON_SPECS[activeWeapon];
      fireCooldownS = spec.fireIntervalS;
      recoilOffset = spec.recoilKick;
      muzzleFlashTimer = 0.055;
      firedWeapon = spec.id;

      const spreadYaw = (Math.random() - 0.5) * spec.spreadRad;
      const spreadPitch = (Math.random() - 0.5) * spec.spreadRad * 0.6;
      const yaw = aimYawRad + spreadYaw;
      const pitch = Math.max(-0.45, Math.min(0.45, aimPitchRad + spreadPitch));

      const cosP = Math.cos(pitch);
      const dirX = Math.sin(yaw) * cosP;
      const dirY = Math.sin(pitch);
      const dirZ = -Math.cos(yaw) * cosP;

      let muzzleX: number;
      let muzzleY: number;
      let muzzleZ: number;
      if (inVehicle) {
        muzzleX = carX + Math.sin(yaw) * 1.05;
        muzzleY = carY + 1.56;
        muzzleZ = carZ - Math.cos(yaw) * 1.05;
      } else {
        handWeaponGroup.updateWorldMatrix(true, true);
        handFlash.getWorldPosition(_muzzleWorld);
        if (_muzzleWorld.lengthSq() > 0.0001) {
          muzzleX = _muzzleWorld.x;
          muzzleY = _muzzleWorld.y;
          muzzleZ = _muzzleWorld.z;
        } else {
          const rightX = Math.cos(playerHeadingRad);
          const rightZ = Math.sin(playerHeadingRad);
          muzzleX = playerX + rightX * 1.05 + dirX * 0.72;
          muzzleY = playerY + 0.9;
          muzzleZ = playerZ + rightZ * 1.05 + dirZ * 0.72;
        }
      }

      const b = bolts[boltCursor];
      boltCursor = (boltCursor + 1) % MAX_BOLTS;
      b.active = true;
      b.weapon = spec.id;
      b.x = muzzleX;
      b.y = muzzleY;
      b.z = muzzleZ;
      b.vx = dirX * spec.speedMps;
      b.vy = dirY * spec.speedMps;
      b.vz = dirZ * spec.speedMps;
      b.yaw = yaw;
      b.pitch = pitch;
      b.age = 0;
      b.maxAge = spec.id === 'launcher' ? 2.4 : 1.5;
      b.splashRadius = spec.splashRadiusM;
      b.color.setHex(spec.boltColorHex);
      b.scaleX = spec.boltScale[0];
      b.scaleY = spec.boltScale[1];
      b.scaleZ = spec.boltScale[2];
    }

    // Step projectiles & check world/NPC collisions
    let boltsDirty = false;
    for (let i = 0; i < MAX_BOLTS; i++) {
      const b = bolts[i];
      if (!b.active) continue;
      boltsDirty = true;

      b.age += dt;
      if (b.weapon === 'launcher') {
        b.vy -= 4.5 * dt; // Slight arcing weight for plasma shells
      }
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;

      let collided = b.age >= b.maxAge;
      const gY = groundHeightAt(b.x, b.z);
      if (!collided && b.y <= gY + 0.08) {
        b.y = gY + 0.08;
        collided = true;
      }

      if (!collided && resolveWorldCollision) {
        const wCol = resolveWorldCollision(b.x, b.z, 0.25);
        if (wCol.hit) {
          collided = true;
        }
      }

      const speed = Math.hypot(b.vx, b.vz) || 1;
      const dirX = b.vx / speed;
      const dirZ = b.vz / speed;

      if (!collided && npcSystem) {
        const npcHit = npcSystem.checkProjectileHit(
          b.x,
          b.y,
          b.z,
          b.weapon === 'launcher' ? 0.85 : 0.45,
          0,
          dirX,
          dirZ,
          b.weapon === 'launcher' ? 22 : 11
        );
        if (npcHit.hit) {
          collided = true;
          scoreGained += npcHit.points;
        }
      }

      if (collided) {
        b.active = false;
        if (b.splashRadius > 0) {
          exploded = true;
          spawnSparks(b.x, b.y, b.z, b.color.getHex(), 18, 1.45);
          spawnRing(b.x, gY, b.z, b.splashRadius, b.color.getHex());
          if (npcSystem) {
            const splashHit = npcSystem.checkProjectileHit(
              b.x,
              b.y,
              b.z,
              0.85,
              b.splashRadius,
              dirX,
              dirZ,
              24
            );
            if (splashHit.hit) {
              scoreGained += splashHit.points;
            }
          }
        } else {
          spawnSparks(b.x, b.y, b.z, b.color.getHex(), 6, 0.8);
        }
        _dummy.position.set(0, -999, 0);
        _dummy.scale.setScalar(0.001);
        _dummy.updateMatrix();
        boltInst.setMatrixAt(i, _dummy.matrix);
      } else {
        _dummy.position.set(b.x, b.y, b.z);
        _dummy.rotation.set(b.pitch, -b.yaw, 0);
        _dummy.scale.set(b.scaleX, b.scaleY, b.scaleZ);
        _dummy.updateMatrix();
        boltInst.setMatrixAt(i, _dummy.matrix);
        boltInst.setColorAt(i, b.color);
      }
    }
    if (boltsDirty) {
      boltInst.instanceMatrix.needsUpdate = true;
      if (boltInst.instanceColor) boltInst.instanceColor.needsUpdate = true;
    }

    // Step sparks
    let sparksDirty = false;
    for (let i = 0; i < MAX_SPARKS; i++) {
      const sp = sparks[i];
      if (!sp.active) continue;
      sparksDirty = true;
      sp.age += dt;
      if (sp.age >= sp.life) {
        sp.active = false;
        _dummy.position.set(0, -999, 0);
        _dummy.scale.setScalar(0.001);
      } else {
        sp.vy -= 18 * dt;
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.z += sp.vz * dt;
        const s = 1 - sp.age / sp.life;
        _dummy.position.set(sp.x, sp.y, sp.z);
        _dummy.rotation.set(sp.age * 8, sp.age * 11, 0);
        _dummy.scale.setScalar(Math.max(0.01, s));
        sparkInst.setColorAt(i, sp.color);
      }
      _dummy.updateMatrix();
      sparkInst.setMatrixAt(i, _dummy.matrix);
    }
    if (sparksDirty) {
      sparkInst.instanceMatrix.needsUpdate = true;
      if (sparkInst.instanceColor) sparkInst.instanceColor.needsUpdate = true;
    }

    // Step shockwave rings
    let ringsDirty = false;
    for (let i = 0; i < MAX_RINGS; i++) {
      const r = rings[i];
      if (!r.active) continue;
      ringsDirty = true;
      r.age += dt;
      if (r.age >= r.life) {
        r.active = false;
        _dummy.position.set(0, -999, 0);
        _dummy.scale.setScalar(0.001);
      } else {
        const prog = r.age / r.life;
        const radius = 0.6 + prog * r.maxRadius;
        _dummy.position.set(r.x, r.y, r.z);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.setScalar(radius);
        ringInst.setColorAt(i, r.color);
      }
      _dummy.updateMatrix();
      ringInst.setMatrixAt(i, _dummy.matrix);
    }
    if (ringsDirty) {
      ringInst.instanceMatrix.needsUpdate = true;
      if (ringInst.instanceColor) ringInst.instanceColor.needsUpdate = true;
    }

    return {firedWeapon, exploded, scoreGained};
  };

  return {
    root,
    handWeaponGroup,
    carTurretGroup,
    setWeapon,
    getWeapon: () => activeWeapon,
    update,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
