import {localXZToLatLng, sampleRouteAtPosition} from './geoMath';
import type {HouseInteriorWorld} from './houseInteriorBuilder';
import type {
  ComputedDriveRoute,
  ControlInputs,
  HouseDoorPoint,
  LatLngPoint,
  OpenWorldSession,
  VehiclePreset,
  VehicleTelemetry,
} from '../types/driving';

export interface VehiclePhysicsState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  headingRad: number;
  yawRate: number;
  steerAngle: number;
  wheelSpinRad: number;
  rpm: number;
  gear: number;
  shiftTimer: number;
  pitchRad: number;
  rollRad: number;
  suspCompression: [number, number, number, number];
  nearestNodeIdx: number;
  distanceAlongRoute: number;
  totalDistanceExploredM: number;
  maxRouteProgressM: number;
  topSpeedKmh: number;
  driftScore: number;
  totalScore: number;
  elapsedTimeS: number;
  boostTimer: number;
  hitstopTimer: number;
  shakeIntensity: number;
  lastLandmarkToast: string | null;
  toastTimer: number;
  finished: boolean;
  isDrifting: boolean;
  driftAngleDeg: number;
  offRoadPenalty: boolean;
  collectedLandmarkIds: Record<string, boolean>;
}

export interface OnFootPlayerState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  headingRad: number;
  grounded: boolean;
  isSprinting: boolean;
  walkCycleRad: number;
  ragdollTimer: number;
  ragdollDuration: number;
  ragdollPitch: number;
  ragdollRoll: number;
  ragdollYaw: number;
  ragdollAngPitch: number;
  ragdollAngRoll: number;
  ragdollAngYaw: number;
  leftShoulderPitch: number;
  leftShoulderRoll: number;
  leftShoulderVelPitch: number;
  leftShoulderVelRoll: number;
  leftElbowFlex: number;
  leftElbowVelFlex: number;
  rightShoulderPitch: number;
  rightShoulderRoll: number;
  rightShoulderVelPitch: number;
  rightShoulderVelRoll: number;
  rightElbowFlex: number;
  rightElbowVelFlex: number;
  leftHipPitch: number;
  rightHipPitch: number;
  leftHipVelPitch: number;
  rightHipVelPitch: number;
}

export interface WorldSimulationState {
  inVehicle: boolean;
  player: OnFootPlayerState;
  car: VehiclePhysicsState;
}

const GRAVITY = 9.81;
const FOOT_GRAVITY = 19.5;
const FOOT_WALK_SPEED = 5.8; // ~21 km/h crisp game jog
const FOOT_SPRINT_SPEED = 12.2; // ~44 km/h energetic sprint
const FOOT_JUMP_VEL = 7.2;
const PLAYER_HITBOX_RADIUS = 0.62; // Regular 3D player hitbox (~1.24m diameter, 2.05m height)
const AIR_DENSITY = 1.225;
const ROAD_PLAYABLE_HALF_WIDTH = 10.5;
const GEAR_RATIOS = [0, 3.45, 2.15, 1.52, 1.15, 0.92, 0.76];

function createEmptyCarState(
  x: number,
  y: number,
  z: number,
  headingRad: number
): VehiclePhysicsState {
  return {
    x,
    y,
    z,
    vx: 0,
    vz: 0,
    headingRad,
    yawRate: 0,
    steerAngle: 0,
    wheelSpinRad: 0,
    rpm: 950,
    gear: 1,
    shiftTimer: 0,
    pitchRad: 0,
    rollRad: 0,
    suspCompression: [0, 0, 0, 0],
    nearestNodeIdx: 0,
    distanceAlongRoute: 0,
    totalDistanceExploredM: 0,
    maxRouteProgressM: 0,
    topSpeedKmh: 0,
    driftScore: 0,
    totalScore: 0,
    elapsedTimeS: 0,
    boostTimer: 0,
    hitstopTimer: 0,
    shakeIntensity: 0,
    lastLandmarkToast: null,
    toastTimer: 0,
    finished: false,
    isDrifting: false,
    driftAngleDeg: 0,
    offRoadPenalty: false,
    collectedLandmarkIds: {},
  };
}

function createEmptyPlayerState(
  x: number,
  y: number,
  z: number,
  headingRad: number
): OnFootPlayerState {
  return {
    x,
    y,
    z,
    vx: 0,
    vy: 0,
    vz: 0,
    headingRad,
    grounded: true,
    isSprinting: false,
    walkCycleRad: 0,
    ragdollTimer: 0,
    ragdollDuration: 0,
    ragdollPitch: 0,
    ragdollRoll: 0,
    ragdollYaw: 0,
    ragdollAngPitch: 0,
    ragdollAngRoll: 0,
    ragdollAngYaw: 0,
    leftShoulderPitch: 0,
    leftShoulderRoll: 0,
    leftShoulderVelPitch: 0,
    leftShoulderVelRoll: 0,
    leftElbowFlex: 0,
    leftElbowVelFlex: 0,
    rightShoulderPitch: 0,
    rightShoulderRoll: 0,
    rightShoulderVelPitch: 0,
    rightShoulderVelRoll: 0,
    rightElbowFlex: 0,
    rightElbowVelFlex: 0,
    leftHipPitch: 0,
    rightHipPitch: 0,
    leftHipVelPitch: 0,
    rightHipVelPitch: 0,
  };
}

export function createInitialRouteSim(
  route: ComputedDriveRoute
): WorldSimulationState {
  const start = route.nodes[0] ?? {
    x: 0,
    y: 0,
    z: 0,
    headingRad: 0,
  };
  return {
    inVehicle: true,
    player: createEmptyPlayerState(start.x, start.y, start.z, start.headingRad),
    car: createEmptyCarState(start.x, start.y, start.z, start.headingRad),
  };
}

export function createInitialOpenWorldSim(): WorldSimulationState {
  // Spawn player.glb on foot facing North (-Z) with Hero Car parked right beside them!
  return {
    inVehicle: false,
    player: createEmptyPlayerState(-1.4, 0, 0, 0),
    car: createEmptyCarState(2.2, 0, -1.0, 0),
  };
}

export interface PhysicsStepOutput {
  telemetry: VehicleTelemetry;
  impactStrength: number;
  collectedLandmark: string | null;
  justFinished: boolean;
}

export interface OpenWorldPhysicsContext {
  resolveCollision: (
    x: number,
    z: number,
    radius: number
  ) => {x: number; z: number; nx: number; nz: number; hit: boolean};
  groundHeightAt: (x: number, z: number) => number;
  getSurfaceAt?: (x: number, z: number) => 'road' | 'sidewalk' | 'grass';
  getNearestHouseDoor?: (
    x: number,
    z: number,
    maxDist?: number
  ) => (HouseDoorPoint & {dist: number}) | null;
}

export interface NpcPhysicsContext {
  resolveCollision: (
    x: number,
    z: number,
    radius: number,
    vx?: number,
    vz?: number
  ) => {
    x: number;
    z: number;
    nx: number;
    nz: number;
    hit: boolean;
    hitVehicle?: boolean;
    hitSpeed?: number;
    hitScore?: number;
  };
  getNearestInteractable: (
    x: number,
    z: number
  ) => {name: string; dist: number} | null;
  getNearestStealableCar?: (
    playerX: number,
    playerZ: number,
    maxDist?: number
  ) => {id: number; name: string; variant: string; dist: number} | null;
}

function compassCardinal(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round(((deg % 360) + 360) % 360 / 45) % 8;
  return dirs[idx];
}

export function tryToggleEnterExitVehicle(
  sim: WorldSimulationState,
  groundHeightAt: (x: number, z: number) => number
): 'entered' | 'exited' | 'too_far' {
  if (sim.inVehicle) {
    // Exit next to driver's left door
    const sinH = Math.sin(sim.car.headingRad);
    const cosH = Math.cos(sim.car.headingRad);
    const exitX = sim.car.x - cosH * 2.15;
    const exitZ = sim.car.z - sinH * 2.15;
    const gy = groundHeightAt(exitX, exitZ);
    sim.player.x = exitX;
    sim.player.y = gy;
    sim.player.z = exitZ;
    sim.player.vx = 0;
    sim.player.vy = 0;
    sim.player.vz = 0;
    sim.player.headingRad = sim.car.headingRad;
    sim.player.grounded = true;
    sim.inVehicle = false;
    sim.car.isDrifting = false;
    return 'exited';
  }

  const dist = Math.hypot(sim.player.x - sim.car.x, sim.player.z - sim.car.z);
  if (dist <= 5.8) {
    sim.inVehicle = true;
    sim.player.x = sim.car.x;
    sim.player.y = sim.car.y;
    sim.player.z = sim.car.z;
    sim.player.vx = 0;
    sim.player.vy = 0;
    sim.player.vz = 0;
    sim.player.headingRad = sim.car.headingRad;
    sim.player.grounded = true;
    sim.player.ragdollTimer = 0;
    sim.player.ragdollPitch = 0;
    sim.player.ragdollRoll = 0;
    sim.player.ragdollYaw = 0;
    sim.player.leftShoulderPitch = 0;
    sim.player.leftShoulderRoll = 0;
    sim.player.leftElbowFlex = 0;
    sim.player.rightShoulderPitch = 0;
    sim.player.rightShoulderRoll = 0;
    sim.player.rightElbowFlex = 0;
    sim.player.leftHipPitch = 0;
    sim.player.rightHipPitch = 0;
    return 'entered';
  }
  return 'too_far';
}

export function summonVehicleNearby(
  sim: WorldSimulationState,
  groundHeightAt: (x: number, z: number) => number,
  resolveCollision?: OpenWorldPhysicsContext['resolveCollision']
): void {
  if (sim.inVehicle) return;
  const sinH = Math.sin(sim.player.headingRad);
  const cosH = Math.cos(sim.player.headingRad);
  // Spawn car 3.6m ahead-right of player
  let tx = sim.player.x + sinH * 2.5 + cosH * 2.8;
  let tz = sim.player.z - cosH * 2.5 + sinH * 2.8;
  if (resolveCollision) {
    const clear = resolveCollision(tx, tz, 2.5);
    tx = clear.x;
    tz = clear.z;
  }
  sim.car.x = tx;
  sim.car.z = tz;
  sim.car.y = groundHeightAt(tx, tz);
  sim.car.vx = 0;
  sim.car.vz = 0;
  sim.car.yawRate = 0;
  sim.car.headingRad = sim.player.headingRad;
  sim.car.isDrifting = false;
}

function stepMotionCore(
  state: VehiclePhysicsState,
  inputs: ControlInputs,
  preset: VehiclePreset,
  simDt: number,
  slopeGradeAlongHeading: number,
  weatherGripMult = 1.0
): {
  speedKmh: number;
  throttle: number;
  brake: number;
  accelLong: number;
  vLong: number;
  vLat: number;
  nFwdX: number;
  nFwdZ: number;
} {
  const sinH = Math.sin(state.headingRad);
  const cosH = Math.cos(state.headingRad);
  const fwdX = sinH;
  const fwdZ = -cosH;
  const rightX = cosH;
  const rightZ = sinH;

  let vLong = state.vx * fwdX + state.vz * fwdZ;
  let vLat = state.vx * rightX + state.vz * rightZ;
  const speed = Math.hypot(vLong, vLat);
  const speedKmh = speed * 3.6;

  // Steering: Left turns counter-clockwise (-headingRad? no, screen left = -angle in compass? Left = +1 -> neg yawRate decreases headingRad)
  const steerDir = (inputs.left ? 1 : 0) - (inputs.right ? 1 : 0);
  const speedSteerFactor = 1 / (1 + Math.pow(speed / 28, 1.45));
  const targetSteer = steerDir * preset.maxSteerAngle * speedSteerFactor;
  const steerLerp = 1 - Math.exp(-preset.steerSpeed * 3.2 * simDt);
  state.steerAngle += (targetSteer - state.steerAngle) * steerLerp;

  const throttle = inputs.forward ? 1 : 0;
  let brake = 0;
  let reverseThrottle = 0;

  if (inputs.backward) {
    if (vLong > 1.5) {
      brake = 1;
    } else {
      reverseThrottle = 1;
    }
  }

  const isNitro = Boolean(inputs.boost || inputs.sprint);
  if (isNitro) {
    state.boostTimer = Math.max(state.boostTimer, 0.45);
  } else if (state.boostTimer > 0) {
    state.boostTimer = Math.max(0, state.boostTimer - simDt);
  }
  if (state.shiftTimer > 0) {
    state.shiftTimer = Math.max(0, state.shiftTimer - simDt);
  }

  if (vLong < -0.5 && reverseThrottle > 0) {
    state.gear = -1;
  } else if (state.gear === -1 && vLong >= -0.3) {
    state.gear = 1;
  }

  const maxSpeedMs = preset.maxSpeedKmh / 3.6;
  const normalizedSpeed = Math.min(1.15, Math.abs(vLong) / maxSpeedMs);

  if (state.gear > 0) {
    const targetGear = Math.min(
      6,
      Math.max(1, Math.floor(normalizedSpeed * 5.6) + 1)
    );
    if (targetGear !== state.gear && state.shiftTimer === 0 && vLong > 4) {
      state.gear = targetGear;
      state.shiftTimer = 0.14;
    }
  }

  const gearRatio = state.gear === -1 ? 3.2 : GEAR_RATIOS[state.gear] ?? 1;
  const wheelRpm = (Math.abs(vLong) / (2 * Math.PI * 0.34)) * 60;
  const targetRpm = Math.max(
    950,
    Math.min(8200, 950 + wheelRpm * gearRatio * 1.45 + throttle * 650)
  );
  state.rpm += (targetRpm - state.rpm) * (1 - Math.exp(-12 * simDt));

  const torqueCurve =
    preset.id === 'hyper-ev'
      ? 1.05 - 0.28 * normalizedSpeed
      : 0.82 + 0.32 * Math.sin(Math.min(1, state.rpm / 7500) * Math.PI);
  const boostMultiplier = state.boostTimer > 0 ? 1.85 : 1.0;
  const shiftDip = state.shiftTimer > 0 ? 0.35 : 1.0;

  const isSteering = inputs.left || inputs.right;
  const handbrakeDrift = inputs.handbrake && throttle > 0 && isSteering;
  const handbrakeStop = inputs.handbrake && !handbrakeDrift;

  let driveForce =
    throttle * preset.peakForceN * torqueCurve * boostMultiplier * shiftDip;
  if (state.boostTimer > 0 && !handbrakeStop) {
    // Free Nitro rocket thrust boost
    driveForce += preset.peakForceN * 0.95;
  }
  if (handbrakeDrift) {
    driveForce *= 0.42;
  } else if (handbrakeStop) {
    driveForce = 0;
  }
  if (reverseThrottle > 0) {
    driveForce = handbrakeStop ? 0 : -preset.peakForceN * 0.55;
  }
  const maxAllowedSpeed = preset.maxSpeedKmh * (state.boostTimer > 0 ? 1.4 : 1.0);
  if (speedKmh > maxAllowedSpeed && throttle > 0) {
    driveForce *= 0.12;
  }

  const slopeGravityForce =
    -preset.massKg * GRAVITY * Math.sin(Math.atan(slopeGradeAlongHeading));

  const aeroDrag =
    0.5 * AIR_DENSITY * preset.dragCoeff * 2.25 * vLong * Math.abs(vLong);
  const rollingRes =
    Math.sign(vLong) *
    (Math.abs(vLong) > 0.1 ? preset.massKg * GRAVITY * 0.014 : 0);

  const vSign = Math.abs(vLong) > 0.05 ? Math.sign(vLong) : 0;
  const handbrakeDecel = handbrakeDrift
    ? preset.massKg * 6.8 * vSign
    : handbrakeStop
      ? preset.massKg * 16.5 * vSign
      : 0;
  const brakeDecelForce =
    brake * preset.massKg * 13.5 * Math.sign(vLong || 1) + handbrakeDecel;

  const netLongForce =
    driveForce + slopeGravityForce - aeroDrag - rollingRes - brakeDecelForce;
  const accelLong = netLongForce / preset.massKg;

  const prevVLong = vLong;
  vLong += accelLong * simDt;
  if (
    (brake > 0 || handbrakeStop) &&
    Math.sign(prevVLong) !== Math.sign(vLong) &&
    Math.abs(prevVLong) < 4
  ) {
    vLong = 0;
  }
  if (handbrakeStop && Math.abs(vLong) < 0.35) {
    vLong = 0;
  }
  if (!throttle && !reverseThrottle && !brake && Math.abs(vLong) < 0.15) {
    vLong = 0;
  }

  const wheelbase = 2.68;
  const activeGrip =
    (inputs.handbrake ? preset.driftGrip : preset.tireGrip) * weatherGripMult;
  const maxLatAccel = activeGrip * GRAVITY;

  let targetYawRate = 0;
  if (Math.abs(vLong) > 0.4) {
    const dirSign = vLong >= 0 ? 1 : -1;
    targetYawRate =
      -(vLong / wheelbase) *
      Math.tan(state.steerAngle) *
      (inputs.handbrake ? 1.62 : 1.08);
    targetYawRate *= dirSign === -1 ? 0.85 : 1;
  }

  const yawResponse = (inputs.handbrake ? 8.5 : 11.5) * Math.max(0.7, weatherGripMult);
  state.yawRate +=
    (targetYawRate - state.yawRate) * (1 - Math.exp(-yawResponse * simDt));
  state.headingRad += state.yawRate * simDt;

  const centripetalPush = vLong * state.yawRate;
  const lateralRecovery =
    -vLat * (inputs.handbrake ? 1.45 : 7.8 * preset.tireGrip * weatherGripMult);
  let accelLat =
    lateralRecovery - centripetalPush * (inputs.handbrake ? 0.55 : 0.18);
  accelLat = Math.max(-maxLatAccel * 1.4, Math.min(maxLatAccel * 1.4, accelLat));
  vLat += accelLat * simDt;

  const newSinH = Math.sin(state.headingRad);
  const newCosH = Math.cos(state.headingRad);
  const nFwdX = newSinH;
  const nFwdZ = -newCosH;
  const nRightX = newCosH;
  const nRightZ = newSinH;

  state.vx = nFwdX * vLong + nRightX * vLat;
  state.vz = nFwdZ * vLong + nRightZ * vLat;

  state.x += state.vx * simDt;
  state.z += state.vz * simDt;
  state.totalDistanceExploredM += Math.hypot(state.vx, state.vz) * simDt;

  return {
    speedKmh: Math.hypot(vLong, vLat) * 3.6,
    throttle,
    brake,
    accelLong,
    vLong,
    vLat,
    nFwdX,
    nFwdZ,
  };
}

function stepOnFootMotion(
  player: OnFootPlayerState,
  car: VehiclePhysicsState,
  inputs: ControlInputs,
  simDt: number,
  groundHeightAt: (x: number, z: number) => number,
  resolveWorldCollision?: OpenWorldPhysicsContext['resolveCollision'],
  getSurfaceAt?: (x: number, z: number) => 'road' | 'sidewalk' | 'grass'
): number {
  let ragdollImpact = 0;
  const surface = getSurfaceAt ? getSurfaceAt(player.x, player.z) : 'road';

  if (player.ragdollTimer > 0) {
    player.ragdollTimer = Math.max(0, player.ragdollTimer - simDt);
    player.isSprinting = false;

    const groundFriction = surface === 'grass' ? 4.3 : surface === 'sidewalk' ? 3.5 : 3.0;
    const linDamp = player.grounded
      ? Math.exp(-groundFriction * simDt)
      : Math.exp(-0.38 * simDt);
    player.vx *= linDamp;
    player.vz *= linDamp;

    const angDamp = player.grounded
      ? Math.exp(-(surface === 'grass' ? 4.5 : 3.8) * simDt)
      : Math.exp(-0.65 * simDt);
    player.ragdollAngPitch *= angDamp;
    player.ragdollAngRoll *= angDamp;
    player.ragdollAngYaw *= angDamp;

    player.vy -= FOOT_GRAVITY * simDt;
    player.x += player.vx * simDt;
    player.y += player.vy * simDt;
    player.z += player.vz * simDt;

    player.ragdollPitch += player.ragdollAngPitch * simDt;
    player.ragdollRoll += player.ragdollAngRoll * simDt;
    player.ragdollYaw += player.ragdollAngYaw * simDt;

    const groundY = groundHeightAt(player.x, player.z);
    let bouncedNow = false;
    if (player.y <= groundY) {
      const downSpd = -player.vy;
      player.y = groundY;
      const bounceRestitution = surface === 'grass' ? 0.3 : 0.44;
      if (downSpd > 2.4 && player.ragdollTimer > 0.42) {
        player.vy = Math.min(4.8, downSpd * bounceRestitution);
        player.grounded = false;
        player.ragdollAngPitch *= 0.85;
        player.ragdollAngRoll *= -0.82;
        bouncedNow = true;
        ragdollImpact = Math.max(ragdollImpact, Math.min(0.85, downSpd / 12));
      } else {
        if (downSpd > 2.0) {
          ragdollImpact = Math.max(ragdollImpact, Math.min(0.55, downSpd / 14));
          bouncedNow = true;
        }
        player.vy = 0;
        player.grounded = true;
      }
    } else {
      player.grounded = false;
    }

    // Realistic articulated arm, elbow & hip spring-pendulum ragdoll physics
    const limbDamp = Math.exp(-(player.grounded ? 5.2 : 1.65) * simDt);
    const gravAnglePitch = Math.sin(player.ragdollPitch) * 18.0;
    const gravAngleRoll = Math.sin(player.ragdollRoll) * 15.0;
    const bodyCentrifugal =
      (Math.abs(player.ragdollAngPitch) + Math.abs(player.ragdollAngRoll)) * 2.1;

    const stepJoint = (
      val: number,
      vel: number,
      accel: number,
      minLim: number,
      maxLim: number,
      restBias: number,
      stiffness: number
    ): [number, number] => {
      const spring = (restBias - val) * stiffness;
      let nextVel = (vel + (accel + spring) * simDt) * limbDamp;
      let nextVal = val + nextVel * simDt;
      if (nextVal < minLim) {
        nextVal = minLim;
        if (nextVel < 0) nextVel = -nextVel * 0.32;
      } else if (nextVal > maxLim) {
        nextVal = maxLim;
        if (nextVel > 0) nextVel = -nextVel * 0.32;
      }
      return [nextVal, nextVel];
    };

    if (bouncedNow) {
      player.leftShoulderVelPitch += (Math.random() - 0.5) * 9.5;
      player.leftShoulderVelRoll -= 4.2 + Math.random() * 4.0;
      player.leftElbowVelFlex += 6.5 + Math.random() * 4.5;
      player.rightShoulderVelPitch += (Math.random() - 0.5) * 9.5;
      player.rightShoulderVelRoll += 4.2 + Math.random() * 4.0;
      player.rightElbowVelFlex += 6.5 + Math.random() * 4.5;
      player.leftHipVelPitch += (Math.random() - 0.5) * 7.5;
      player.rightHipVelPitch += (Math.random() - 0.5) * 7.5;
    }

    [player.leftShoulderPitch, player.leftShoulderVelPitch] = stepJoint(
      player.leftShoulderPitch,
      player.leftShoulderVelPitch,
      -gravAnglePitch - player.ragdollAngPitch * 3.8,
      -2.35,
      2.35,
      0.35,
      9.0
    );
    [player.leftShoulderRoll, player.leftShoulderVelRoll] = stepJoint(
      player.leftShoulderRoll,
      player.leftShoulderVelRoll,
      -gravAngleRoll - bodyCentrifugal - player.ragdollAngRoll * 2.8,
      -2.25,
      0.12,
      -0.65,
      10.5
    );
    [player.leftElbowFlex, player.leftElbowVelFlex] = stepJoint(
      player.leftElbowFlex,
      player.leftElbowVelFlex,
      Math.abs(player.leftShoulderVelPitch) * 2.6 + 5.5,
      0.08,
      2.1,
      0.85,
      14.0
    );

    [player.rightShoulderPitch, player.rightShoulderVelPitch] = stepJoint(
      player.rightShoulderPitch,
      player.rightShoulderVelPitch,
      -gravAnglePitch + player.ragdollAngPitch * 3.4,
      -2.35,
      2.35,
      0.28,
      9.0
    );
    [player.rightShoulderRoll, player.rightShoulderVelRoll] = stepJoint(
      player.rightShoulderRoll,
      player.rightShoulderVelRoll,
      -gravAngleRoll + bodyCentrifugal - player.ragdollAngRoll * 2.8,
      -0.12,
      2.25,
      0.65,
      10.5
    );
    [player.rightElbowFlex, player.rightElbowVelFlex] = stepJoint(
      player.rightElbowFlex,
      player.rightElbowVelFlex,
      Math.abs(player.rightShoulderVelPitch) * 2.6 + 5.5,
      0.08,
      2.1,
      0.82,
      14.0
    );

    [player.leftHipPitch, player.leftHipVelPitch] = stepJoint(
      player.leftHipPitch,
      player.leftHipVelPitch,
      gravAnglePitch * 0.8 + player.ragdollAngPitch * 2.4,
      -1.25,
      1.35,
      0.15,
      11.0
    );
    [player.rightHipPitch, player.rightHipVelPitch] = stepJoint(
      player.rightHipPitch,
      player.rightHipVelPitch,
      gravAnglePitch * 0.8 - player.ragdollAngPitch * 2.4,
      -1.25,
      1.35,
      -0.15,
      11.0
    );

    // Smoothly stand back up near the end of the ragdoll recovery window
    if (player.ragdollTimer < 0.38) {
      const standBlend = 1 - Math.exp(-12 * simDt);
      const wrapPi = (a: number) => {
        let v = a % (Math.PI * 2);
        if (v > Math.PI) v -= Math.PI * 2;
        if (v < -Math.PI) v += Math.PI * 2;
        return v;
      };
      player.ragdollPitch = wrapPi(player.ragdollPitch) * (1 - standBlend);
      player.ragdollRoll = wrapPi(player.ragdollRoll) * (1 - standBlend);
      player.ragdollYaw = wrapPi(player.ragdollYaw) * (1 - standBlend);
      player.leftShoulderPitch *= 1 - standBlend;
      player.leftShoulderRoll *= 1 - standBlend;
      player.leftElbowFlex *= 1 - standBlend;
      player.rightShoulderPitch *= 1 - standBlend;
      player.rightShoulderRoll *= 1 - standBlend;
      player.rightElbowFlex *= 1 - standBlend;
      player.leftHipPitch *= 1 - standBlend;
      player.rightHipPitch *= 1 - standBlend;
    }

    if (player.ragdollTimer === 0) {
      player.ragdollPitch = 0;
      player.ragdollRoll = 0;
      player.ragdollYaw = 0;
      player.ragdollAngPitch = 0;
      player.ragdollAngRoll = 0;
      player.ragdollAngYaw = 0;
      player.leftShoulderPitch = 0;
      player.leftShoulderRoll = 0;
      player.leftShoulderVelPitch = 0;
      player.leftShoulderVelRoll = 0;
      player.leftElbowFlex = 0;
      player.leftElbowVelFlex = 0;
      player.rightShoulderPitch = 0;
      player.rightShoulderRoll = 0;
      player.rightShoulderVelPitch = 0;
      player.rightShoulderVelRoll = 0;
      player.rightElbowFlex = 0;
      player.rightElbowVelFlex = 0;
      player.leftHipPitch = 0;
      player.rightHipPitch = 0;
      player.leftHipVelPitch = 0;
      player.rightHipVelPitch = 0;
    }

    if (resolveWorldCollision) {
      const col = resolveWorldCollision(player.x, player.z, PLAYER_HITBOX_RADIUS);
      if (col.hit) {
        player.x = col.x;
        player.z = col.z;
        const vn = player.vx * col.nx + player.vz * col.nz;
        if (vn < 0) {
          player.vx -= col.nx * vn * 1.42;
          player.vz -= col.nz * vn * 1.42;
          player.vx *= 0.72;
          player.vz *= 0.72;
          ragdollImpact = Math.max(ragdollImpact, Math.min(0.95, -vn / 14));
        }
      }
    }

    const cSin = Math.sin(car.headingRad);
    const cCos = Math.cos(car.headingRad);
    for (const axleZ of [-1.05, 1.05]) {
      const cx = car.x + cSin * axleZ;
      const cz = car.z - cCos * axleZ;
      const dx = player.x - cx;
      const dz = player.z - cz;
      const d = Math.hypot(dx, dz);
      const minSep = PLAYER_HITBOX_RADIUS + 0.95;
      if (d < minSep && d > 0.0001) {
        const push = minSep - d;
        player.x += (dx / d) * push;
        player.z += (dz / d) * push;
      }
    }

    car.totalDistanceExploredM += Math.hypot(player.vx, player.vz) * simDt;
    return ragdollImpact;
  }

  // Smooth turn with Left/Right (matches car steering direction: Left = decrease headingRad)
  const turnDir = (inputs.right ? 1 : 0) - (inputs.left ? 1 : 0);
  player.headingRad += turnDir * 2.9 * simDt;

  const moveInput = (inputs.forward ? 1 : 0) - (inputs.backward ? 1 : 0);
  const isSprinting = inputs.sprint && moveInput !== 0;
  player.isSprinting = isSprinting;

  const boostMult = car.boostTimer > 0 ? 1.35 : 1.0;
  const surfaceSpeedMult = surface === 'grass' ? 0.9 : 1.0;
  const maxWalkSpeed =
    (isSprinting ? FOOT_SPRINT_SPEED : FOOT_WALK_SPEED) * boostMult * surfaceSpeedMult;

  const sinH = Math.sin(player.headingRad);
  const cosH = Math.cos(player.headingRad);
  const desiredVx = sinH * moveInput * maxWalkSpeed;
  const desiredVz = -cosH * moveInput * maxWalkSpeed;

  const accelRate = surface === 'grass' ? (moveInput !== 0 ? 11 : 15) : (moveInput !== 0 ? 15 : 19);
  const accelBlend = 1 - Math.exp(-accelRate * simDt);
  player.vx += (desiredVx - player.vx) * accelBlend;
  player.vz += (desiredVz - player.vz) * accelBlend;

  if (Math.hypot(player.vx, player.vz) < 0.08 && moveInput === 0) {
    player.vx = 0;
    player.vz = 0;
  }

  // Jump
  const wasGrounded = player.grounded;
  if (inputs.jump && player.grounded) {
    player.vy = FOOT_JUMP_VEL;
    player.grounded = false;
  }

  player.vy -= FOOT_GRAVITY * simDt;
  player.x += player.vx * simDt;
  player.y += player.vy * simDt;
  player.z += player.vz * simDt;

  // Collide player circle against world buildings, trees, hydrants & poles BEFORE final ground sample
  if (resolveWorldCollision) {
    const col = resolveWorldCollision(player.x, player.z, PLAYER_HITBOX_RADIUS);
    if (col.hit) {
      player.x = col.x;
      player.z = col.z;
    }
  }

  // Smooth sidewalk curb & hillside grass contact (no sinking or AIR flicker on 14cm curbs)
  const groundY = groundHeightAt(player.x, player.z);
  const heightAboveGround = player.y - groundY;
  if (player.y <= groundY) {
    player.y = groundY;
    player.vy = 0;
    player.grounded = true;
  } else if (wasGrounded && player.vy <= 0.1 && heightAboveGround <= 0.24) {
    // Stepping smoothly down off a sidewalk curb or slope onto grass/asphalt
    player.y = Math.max(groundY, player.y - Math.max(2.6, heightAboveGround * 18) * simDt);
    player.vy = 0;
    player.grounded = true;
  } else {
    player.grounded = false;
  }

  // Keep car collision check synced right after surface contact

  // Collide player against the parked car using 2-sphere body capsule in car's local space
  const cSin = Math.sin(car.headingRad);
  const cCos = Math.cos(car.headingRad);
  for (const axleZ of [-1.05, 1.05]) {
    const cx = car.x + cSin * axleZ;
    const cz = car.z - cCos * axleZ;
    const dx = player.x - cx;
    const dz = player.z - cz;
    const d = Math.hypot(dx, dz);
    const minSep = PLAYER_HITBOX_RADIUS + 0.95;
    if (d < minSep && d > 0.0001) {
      const push = minSep - d;
      player.x += (dx / d) * push;
      player.z += (dz / d) * push;
    }
  }

  const horizSpeed = Math.hypot(player.vx, player.vz);
  car.totalDistanceExploredM += horizSpeed * simDt;
  if (horizSpeed > 0.25 && player.grounded) {
    player.walkCycleRad += horizSpeed * 1.45 * simDt;
  }
  return 0;
}

export function stepInteriorPlayerSim(
  sim: WorldSimulationState,
  inputs: ControlInputs,
  interior: HouseInteriorWorld,
  rawDt: number,
  originLatLng: LatLngPoint,
  baseAltitudeM: number,
  savedOutsidePos?: {x: number; z: number}
): PhysicsStepOutput {
  const simDt = Math.min(rawDt, 0.05);
  const player = sim.player;
  const INTERIOR_RADIUS = 0.34;

  const turnDir = (inputs.right ? 1 : 0) - (inputs.left ? 1 : 0);
  player.headingRad += turnDir * 3.1 * simDt;

  const moveInput = (inputs.forward ? 1 : 0) - (inputs.backward ? 1 : 0);
  const isSprinting = inputs.sprint && moveInput !== 0;
  player.isSprinting = isSprinting;

  const maxWalkSpeed = isSprinting ? FOOT_SPRINT_SPEED * 0.68 : FOOT_WALK_SPEED * 0.78;
  const sinH = Math.sin(player.headingRad);
  const cosH = Math.cos(player.headingRad);
  const desiredVx = sinH * moveInput * maxWalkSpeed;
  const desiredVz = -cosH * moveInput * maxWalkSpeed;

  const accelBlend = 1 - Math.exp(-(moveInput !== 0 ? 16 : 20) * simDt);
  player.vx += (desiredVx - player.vx) * accelBlend;
  player.vz += (desiredVz - player.vz) * accelBlend;

  if (Math.hypot(player.vx, player.vz) < 0.08 && moveInput === 0) {
    player.vx = 0;
    player.vz = 0;
  }

  if (inputs.jump && player.grounded) {
    player.vy = FOOT_JUMP_VEL * 0.85;
    player.grounded = false;
  }

  player.vy -= FOOT_GRAVITY * simDt;
  player.x += player.vx * simDt;
  player.y += player.vy * simDt;
  player.z += player.vz * simDt;

  const col = interior.resolveCollision(player.x, player.z, player.y, INTERIOR_RADIUS);
  if (col.hit) {
    player.x = col.x;
    player.z = col.z;
  }

  const floorY = interior.groundHeightAt(player.x, player.z, player.y);
  if (player.y <= floorY) {
    player.y = floorY;
    player.vy = 0;
    player.grounded = true;
  } else {
    player.grounded = false;
  }

  const horizSpeed = Math.hypot(player.vx, player.vz);
  if (horizSpeed > 0.25 && player.grounded) {
    player.walkCycleRad += horizSpeed * 1.85 * simDt;
  }

  const roomInfo = interior.getRoomInfo(player.x, player.y, player.z);
  const nearExit = interior.isAtExitDoor(player.x, player.y, player.z);
  const refX = savedOutsidePos?.x ?? sim.car.x;
  const refZ = savedOutsidePos?.z ?? sim.car.z;
  const curLatLng = localXZToLatLng(originLatLng, refX, refZ);
  const carLatLng = localXZToLatLng(originLatLng, sim.car.x, sim.car.z);

  return {
    impactStrength: 0,
    collectedLandmark: null,
    justFinished: false,
    telemetry: {
      inVehicle: false,
      nearVehicle: false,
      distanceToVehicleM: Math.round(Math.hypot(refX - sim.car.x, refZ - sim.car.z)),
      stealableCarName: null,
      stealableCarVariant: null,
      nearNpcName: null,
      nearNpcDistM: 0,
      inHouse: true,
      nearHouseDoorLabel: null,
      nearHouseExit: nearExit,
      activeHouseRoom: roomInfo.room,
      activeHouseFloor: roomInfo.floor,
      weaponId: 'blaster',
      isSprinting,
      isBoosting: false,
      isJumping: !player.grounded,
      carLat: carLatLng.lat,
      carLng: carLatLng.lng,
      speedKmh: Math.round(horizSpeed * 3.6),
      topSpeedKmh: Math.round(sim.car.topSpeedKmh),
      rpm: 0,
      gear: 1,
      throttle: 0,
      brake: 0,
      handbrake: false,
      steerAngle: 0,
      driftAngleDeg: 0,
      isDrifting: false,
      driftScore: Math.round(sim.car.driftScore),
      totalScore: Math.round(sim.car.totalScore),
      distanceDrivenM: Math.round(sim.car.distanceAlongRoute),
      totalDistanceExploredM: Math.round(sim.car.totalDistanceExploredM),
      routeProgressPct: 0,
      lat: curLatLng.lat,
      lng: curLatLng.lng,
      headingDeg: ((player.headingRad * 180) / Math.PI + 360) % 360,
      altitudeM: Math.round(baseAltitudeM + player.y),
      gradePct: 0,
      lateralOffsetM: 0,
      currentInstruction: `Inside ${interior.houseLabel} · ${roomInfo.floor}F ${roomInfo.room}`,
      nextManeuver: 'STRAIGHT',
      nextStepDistM: 0,
      nearestPlaceName: `${roomInfo.floor}F ${roomInfo.room}`,
      nearestPlaceDistM: 0,
      landmarksCollected: Object.keys(sim.car.collectedLandmarkIds).length,
      totalLandmarks: 0,
      lastLandmarkToast: sim.car.lastLandmarkToast,
      elapsedTimeS: sim.car.elapsedTimeS,
      offRoadPenalty: false,
    },
  };
}

export function stepRouteSim(
  sim: WorldSimulationState,
  inputs: ControlInputs,
  route: ComputedDriveRoute,
  preset: VehiclePreset,
  rawDt: number,
  npcCtx?: NpcPhysicsContext,
  routeWorldCtx?: OpenWorldPhysicsContext,
  weatherGripMult = 1.0
): PhysicsStepOutput {
  const dt = Math.min(rawDt, 0.05);
  const state = sim.car;
  let impactStrength = 0;
  let collectedLandmark: string | null = null;
  let justFinished = false;

  if (state.toastTimer > 0) {
    state.toastTimer = Math.max(0, state.toastTimer - dt);
    if (state.toastTimer === 0) state.lastLandmarkToast = null;
  }

  state.shakeIntensity = Math.max(0, state.shakeIntensity - dt * 2.8);
  if (state.hitstopTimer > 0) {
    state.hitstopTimer = Math.max(0, state.hitstopTimer - dt);
  }

  const simDt = state.hitstopTimer > 0 ? dt * 0.15 : dt;
  if (!state.finished) {
    state.elapsedTimeS += dt;
  }

  if (sim.inVehicle) {
    const preSample = sampleRouteAtPosition(
      state.x,
      state.z,
      route.nodes,
      state.nearestNodeIdx
    );
    state.nearestNodeIdx = preSample.nearestIndex;

    const sinH = Math.sin(state.headingRad);
    const cosH = Math.cos(state.headingRad);
    const carHeadingAlign =
      sinH * preSample.tangentX + -cosH * preSample.tangentZ;
    const effectiveGrade = preSample.grade * carHeadingAlign;

    const motion = stepMotionCore(
      state,
      inputs,
      preset,
      simDt,
      effectiveGrade,
      weatherGripMult
    );

    const postSample = sampleRouteAtPosition(
      state.x,
      state.z,
      route.nodes,
      state.nearestNodeIdx
    );
    state.nearestNodeIdx = postSample.nearestIndex;
    state.distanceAlongRoute = postSample.distanceAlongRoute;
    if (postSample.distanceAlongRoute > state.maxRouteProgressM) {
      state.maxRouteProgressM = postSample.distanceAlongRoute;
    }

    const absLat = Math.abs(postSample.lateralOffset);
    state.offRoadPenalty = absLat > 7.8;

    if (absLat > ROAD_PLAYABLE_HALF_WIDTH) {
      const sign = Math.sign(postSample.lateralOffset);
      const roadRightX = -postSample.tangentZ;
      const roadRightZ = postSample.tangentX;
      const excess = absLat - ROAD_PLAYABLE_HALF_WIDTH;

      state.x -= roadRightX * sign * excess;
      state.z -= roadRightZ * sign * excess;

      const vOut =
        state.vx * (roadRightX * sign) + state.vz * (roadRightZ * sign);
      if (vOut > 0) {
        impactStrength = Math.min(1, vOut / 18);
        if (vOut > 6.5) {
          state.hitstopTimer = 0.038;
          state.shakeIntensity = Math.min(0.85, vOut / 24);
        }
        state.vx -= roadRightX * sign * vOut * 1.35;
        state.vz -= roadRightZ * sign * vOut * 1.35;
        state.vx *= 0.88;
        state.vz *= 0.88;
        const tangentDot =
          motion.nFwdX * postSample.tangentX +
          motion.nFwdZ * postSample.tangentZ;
        if (tangentDot > 0) {
          let diff = postSample.headingRad - state.headingRad;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          state.headingRad += diff * 0.22;
        }
      }
    }

    if (npcCtx) {
      const npcCol = npcCtx.resolveCollision(
        state.x,
        state.z,
        1.35,
        state.vx,
        state.vz
      );
      if (npcCol.hit) {
        state.x = npcCol.x;
        state.z = npcCol.z;
        if (npcCol.hitScore) {
          state.totalScore += npcCol.hitScore;
        }
        const hitSpd = npcCol.hitSpeed ?? Math.hypot(state.vx, state.vz);
        if (npcCol.hitVehicle) {
          const vn = state.vx * npcCol.nx + state.vz * npcCol.nz;
          if (vn < 0) {
            const impactSpd = Math.max(hitSpd, -vn);
            impactStrength = Math.max(impactStrength, Math.min(1, impactSpd / 16));
            if (impactSpd > 6) {
              state.hitstopTimer = 0.028;
              state.shakeIntensity = Math.max(
                state.shakeIntensity,
                Math.min(0.65, impactSpd / 24)
              );
            }
            state.vx -= npcCol.nx * vn * 0.85;
            state.vz -= npcCol.nz * vn * 0.85;
            state.vx *= 0.82;
            state.vz *= 0.82;
          }
        } else if (hitSpd > 2.2) {
          impactStrength = Math.max(impactStrength, Math.min(0.85, hitSpd / 20));
          state.shakeIntensity = Math.max(
            state.shakeIntensity,
            Math.min(0.32, hitSpd / 45)
          );
          state.vx *= 0.94;
          state.vz *= 0.94;
        } else {
          const vn = state.vx * npcCol.nx + state.vz * npcCol.nz;
          if (vn < 0) {
            impactStrength = Math.max(impactStrength, Math.min(1, -vn / 18));
            state.vx -= npcCol.nx * vn * 1.15;
            state.vz -= npcCol.nz * vn * 1.15;
            state.vx *= 0.85;
            state.vz *= 0.85;
          }
        }
      }
    }

    state.y += (postSample.projY - state.y) * (1 - Math.exp(-20 * simDt));
    state.wheelSpinRad += (motion.vLong / 0.34) * simDt;

    const targetPitch = Math.max(
      -0.055,
      Math.min(0.055, -motion.accelLong * 0.0038)
    );
    const latG = motion.vLong * state.yawRate;
    const targetRoll = Math.max(-0.075, Math.min(0.075, latG * 0.0055));
    state.pitchRad += (targetPitch - state.pitchRad) * (1 - Math.exp(-10 * simDt));
    state.rollRad += (targetRoll - state.rollRad) * (1 - Math.exp(-10 * simDt));

    const speed = Math.hypot(motion.vLong, motion.vLat);
    const driftAngleRad =
      speed > 4
        ? Math.atan2(Math.abs(motion.vLat), Math.abs(motion.vLong) + 0.1)
        : 0;
    const driftAngleDeg = (driftAngleRad * 180) / Math.PI;
    const isDrifting =
      (motion.speedKmh > 32 && driftAngleDeg > 11) ||
      (inputs.handbrake && motion.speedKmh > 18 && Math.abs(state.steerAngle) > 0.08);
    state.isDrifting = isDrifting;
    state.driftAngleDeg = driftAngleDeg;
    if (isDrifting && !state.finished) {
      const pts = driftAngleDeg * motion.speedKmh * 0.015 * simDt;
      state.driftScore += pts;
      state.totalScore += pts;
    }
    if (motion.speedKmh > state.topSpeedKmh) {
      state.topSpeedKmh = motion.speedKmh;
    }

    sim.player.x = state.x;
    sim.player.y = state.y;
    sim.player.z = state.z;
    sim.player.headingRad = state.headingRad;
  } else {
    // Parked or bailed-out car coasts cleanly before rolling to a stop
    const ghostSpd = Math.hypot(state.vx, state.vz);
    const parkDamp = Math.exp(-(ghostSpd > 3.5 ? 1.55 : 6.5) * simDt);
    state.vx *= parkDamp;
    state.vz *= parkDamp;
    state.x += state.vx * simDt;
    state.z += state.vz * simDt;
    state.wheelSpinRad += (ghostSpd / 0.34) * simDt;
    state.rpm += (950 - state.rpm) * (1 - Math.exp(-8 * simDt));
    state.isDrifting = false;
    state.driftAngleDeg = 0;

    const routeGroundAt =
      routeWorldCtx?.groundHeightAt ??
      ((x: number, z: number) =>
        sampleRouteAtPosition(x, z, route.nodes, state.nearestNodeIdx).projY);

    const footImpact = stepOnFootMotion(
      sim.player,
      state,
      inputs,
      simDt,
      routeGroundAt,
      routeWorldCtx?.resolveCollision,
      routeWorldCtx?.getSurfaceAt
    );
    if (footImpact > 0.05) {
      impactStrength = Math.max(impactStrength, footImpact);
      state.shakeIntensity = Math.max(state.shakeIntensity, footImpact * 0.42);
    }
    if (npcCtx) {
      const npcCol = npcCtx.resolveCollision(
        sim.player.x,
        sim.player.z,
        PLAYER_HITBOX_RADIUS
      );
      if (npcCol.hit) {
        sim.player.x = npcCol.x;
        sim.player.z = npcCol.z;
      }
    }

    // Allow on-foot exploration out to roadside houses along the corridor
    const footSample = sampleRouteAtPosition(
      sim.player.x,
      sim.player.z,
      route.nodes,
      state.nearestNodeIdx
    );
    state.nearestNodeIdx = footSample.nearestIndex;
    state.distanceAlongRoute = footSample.distanceAlongRoute;
    const absLat = Math.abs(footSample.lateralOffset);
    const FOOT_ROUTE_HALF_WIDTH = 92;
    if (absLat > FOOT_ROUTE_HALF_WIDTH) {
      const sign = Math.sign(footSample.lateralOffset);
      const roadRightX = -footSample.tangentZ;
      const roadRightZ = footSample.tangentX;
      const excess = absLat - FOOT_ROUTE_HALF_WIDTH;
      sim.player.x -= roadRightX * sign * excess;
      sim.player.z -= roadRightZ * sign * excess;
    }
    state.y += (routeGroundAt(state.x, state.z) - state.y) * (1 - Math.exp(-15 * simDt));
  }

  const activeX = sim.inVehicle ? state.x : sim.player.x;
  const activeZ = sim.inVehicle ? state.z : sim.player.z;
  const activeY = sim.inVehicle ? state.y : sim.player.y;
  const activeHeading = sim.inVehicle ? state.headingRad : sim.player.headingRad;
  const activeSpeedKmh = sim.inVehicle
    ? Math.hypot(state.vx, state.vz) * 3.6
    : Math.hypot(sim.player.vx, sim.player.vz) * 3.6;

  const postSample = sampleRouteAtPosition(
    activeX,
    activeZ,
    route.nodes,
    state.nearestNodeIdx
  );

  let nearestName: string | null = null;
  let nearestDist = Number.POSITIVE_INFINITY;
  for (const lm of route.landmarks) {
    const d = Math.hypot(activeX - lm.x, activeZ - lm.z);
    if (!state.collectedLandmarkIds[lm.id] && d < nearestDist) {
      nearestDist = d;
      nearestName = lm.name;
    }
    if (state.collectedLandmarkIds[lm.id]) continue;
    if (d < 16) {
      state.collectedLandmarkIds[lm.id] = true;
      lm.collected = true;
      state.totalScore += 500;
      state.boostTimer = 2.2;
      state.lastLandmarkToast = lm.name;
      state.toastTimer = 3.2;
      collectedLandmark = lm.name;
    }
  }

  const totalRouteLen =
    route.nodes[route.nodes.length - 1]?.distanceFromStart || 1;
  const progressPct = Math.min(
    100,
    Math.max(0, (state.distanceAlongRoute / totalRouteLen) * 100)
  );
  if (!state.finished && state.distanceAlongRoute >= totalRouteLen - 22) {
    state.finished = true;
    justFinished = true;
    state.totalScore += 1500;
  }

  const curLatLng = localXZToLatLng(route.originLatLng, activeX, activeZ);
  const carLatLng = localXZToLatLng(route.originLatLng, state.x, state.z);
  const curAltitudeM =
    (route.nodes[postSample.nearestIndex]?.altitudeM ?? 0) +
    (activeY - postSample.projY);

  let currentInstruction = `Drive toward ${route.destinationLabel}`;
  let nextManeuver = 'STRAIGHT';
  let nextStepDistM = Math.max(0, totalRouteLen - state.distanceAlongRoute);

  for (let i = 0; i < route.steps.length; i++) {
    const st = route.steps[i];
    if (state.distanceAlongRoute <= st.endDistanceM + 15) {
      const nextStep = route.steps[i + 1];
      currentInstruction = nextStep ? nextStep.instruction : st.instruction;
      nextManeuver = nextStep ? nextStep.maneuver : st.maneuver;
      nextStepDistM = Math.max(0, st.endDistanceM - state.distanceAlongRoute);
      break;
    }
  }

  const distToCar = Math.hypot(sim.player.x - state.x, sim.player.z - state.z);
  const nearNpc =
    !sim.inVehicle && npcCtx
      ? npcCtx.getNearestInteractable(activeX, activeZ)
      : null;
  const nearStealable =
    !sim.inVehicle && npcCtx?.getNearestStealableCar
      ? npcCtx.getNearestStealableCar(activeX, activeZ, 6.8)
      : null;
  const nearHouseDoor =
    !sim.inVehicle && routeWorldCtx?.getNearestHouseDoor
      ? routeWorldCtx.getNearestHouseDoor(activeX, activeZ, 4.8)
      : null;

  return {
    impactStrength,
    collectedLandmark,
    justFinished,
    telemetry: {
      inVehicle: sim.inVehicle,
      nearVehicle: !sim.inVehicle && distToCar <= 5.8,
      distanceToVehicleM: Math.round(distToCar),
      stealableCarName: nearStealable?.name ?? null,
      stealableCarVariant: nearStealable?.variant ?? null,
      nearNpcName: nearNpc?.name ?? null,
      nearNpcDistM: nearNpc ? Math.round(nearNpc.dist) : 0,
      inHouse: false,
      nearHouseDoorLabel: nearHouseDoor?.label ?? null,
      nearHouseExit: false,
      activeHouseRoom: null,
      activeHouseFloor: 1,
      weaponId: 'blaster',
      isSprinting: !sim.inVehicle && sim.player.isSprinting,
      isBoosting: sim.inVehicle && state.boostTimer > 0,
      isJumping: !sim.inVehicle && !sim.player.grounded,
      isRagdolling: !sim.inVehicle && sim.player.ragdollTimer > 0,
      carLat: carLatLng.lat,
      carLng: carLatLng.lng,
      speedKmh: Math.round(activeSpeedKmh),
      topSpeedKmh: Math.round(state.topSpeedKmh),
      rpm: sim.inVehicle ? Math.round(state.rpm) : 0,
      gear: sim.inVehicle ? state.gear : 1,
      throttle: sim.inVehicle && inputs.forward ? 1 : 0,
      brake: sim.inVehicle && inputs.backward ? 1 : 0,
      handbrake: sim.inVehicle && inputs.handbrake,
      steerAngle: sim.inVehicle ? state.steerAngle : 0,
      driftAngleDeg: Math.round(state.driftAngleDeg),
      isDrifting: state.isDrifting,
      driftScore: Math.round(state.driftScore),
      totalScore: Math.round(state.totalScore),
      distanceDrivenM: Math.round(state.distanceAlongRoute),
      totalDistanceExploredM: Math.round(state.totalDistanceExploredM),
      routeProgressPct: Math.min(100, Math.round(progressPct * 10) / 10),
      lat: curLatLng.lat,
      lng: curLatLng.lng,
      headingDeg: ((activeHeading * 180) / Math.PI + 360) % 360,
      altitudeM: Math.round(curAltitudeM),
      gradePct: Math.round(postSample.grade * 1000) / 10,
      lateralOffsetM: Math.round(postSample.lateralOffset * 10) / 10,
      currentInstruction,
      nextManeuver,
      nextStepDistM: Math.round(nextStepDistM),
      nearestPlaceName: nearestName,
      nearestPlaceDistM: Number.isFinite(nearestDist)
        ? Math.round(nearestDist)
        : 0,
      landmarksCollected: Object.keys(state.collectedLandmarkIds).length,
      totalLandmarks: route.landmarks.length,
      lastLandmarkToast: state.lastLandmarkToast,
      elapsedTimeS: state.elapsedTimeS,
      offRoadPenalty: state.offRoadPenalty,
    },
  };
}

export function stepOpenWorldSim(
  sim: WorldSimulationState,
  inputs: ControlInputs,
  session: OpenWorldSession,
  worldCtx: OpenWorldPhysicsContext,
  preset: VehiclePreset,
  rawDt: number,
  npcCtx?: NpcPhysicsContext,
  weatherGripMult = 1.0
): PhysicsStepOutput {
  const dt = Math.min(rawDt, 0.05);
  const state = sim.car;
  let impactStrength = 0;
  let collectedLandmark: string | null = null;

  if (state.toastTimer > 0) {
    state.toastTimer = Math.max(0, state.toastTimer - dt);
    if (state.toastTimer === 0) state.lastLandmarkToast = null;
  }

  state.shakeIntensity = Math.max(0, state.shakeIntensity - dt * 2.8);
  if (state.hitstopTimer > 0) {
    state.hitstopTimer = Math.max(0, state.hitstopTimer - dt);
  }

  const simDt = state.hitstopTimer > 0 ? dt * 0.15 : dt;
  state.elapsedTimeS += dt;

  if (sim.inVehicle) {
    const motion = stepMotionCore(state, inputs, preset, simDt, 0, weatherGripMult);

    // Sports car chassis collision radius ~1.28m against city buildings, trees & NPCs
    const col = worldCtx.resolveCollision(state.x, state.z, 1.28);
    if (col.hit) {
      state.x = col.x;
      state.z = col.z;
      const vn = state.vx * col.nx + state.vz * col.nz;
      if (vn < 0) {
        const impactSpeed = -vn;
        impactStrength = Math.min(1, impactSpeed / 18);
        if (impactSpeed > 6.5) {
          state.hitstopTimer = 0.036;
          state.shakeIntensity = Math.min(0.85, impactSpeed / 24);
        }
        state.vx -= col.nx * vn * 1.28;
        state.vz -= col.nz * vn * 1.28;
        state.vx *= 0.86;
        state.vz *= 0.86;
      }
    }

    if (npcCtx) {
      const npcCol = npcCtx.resolveCollision(
        state.x,
        state.z,
        1.35,
        state.vx,
        state.vz
      );
      if (npcCol.hit) {
        state.x = npcCol.x;
        state.z = npcCol.z;
        if (npcCol.hitScore) {
          state.totalScore += npcCol.hitScore;
        }
        const hitSpd = npcCol.hitSpeed ?? Math.hypot(state.vx, state.vz);
        if (npcCol.hitVehicle) {
          const vn = state.vx * npcCol.nx + state.vz * npcCol.nz;
          if (vn < 0) {
            const impactSpd = Math.max(hitSpd, -vn);
            impactStrength = Math.max(impactStrength, Math.min(1, impactSpd / 16));
            if (impactSpd > 6) {
              state.hitstopTimer = 0.028;
              state.shakeIntensity = Math.max(
                state.shakeIntensity,
                Math.min(0.65, impactSpd / 24)
              );
            }
            state.vx -= npcCol.nx * vn * 0.85;
            state.vz -= npcCol.nz * vn * 0.85;
            state.vx *= 0.82;
            state.vz *= 0.82;
          }
        } else if (hitSpd > 2.2) {
          impactStrength = Math.max(impactStrength, Math.min(0.85, hitSpd / 20));
          state.shakeIntensity = Math.max(
            state.shakeIntensity,
            Math.min(0.32, hitSpd / 45)
          );
          state.vx *= 0.94;
          state.vz *= 0.94;
        } else {
          const vn = state.vx * npcCol.nx + state.vz * npcCol.nz;
          if (vn < 0) {
            impactStrength = Math.max(impactStrength, Math.min(1, -vn / 18));
            state.vx -= npcCol.nx * vn * 1.15;
            state.vz -= npcCol.nz * vn * 1.15;
            state.vx *= 0.85;
            state.vz *= 0.85;
          }
        }
      }
    }

    const groundY = worldCtx.groundHeightAt(state.x, state.z);
    state.y += (groundY - state.y) * (1 - Math.exp(-20 * simDt));
    state.offRoadPenalty =
      worldCtx.getSurfaceAt?.(state.x, state.z) === 'grass';

    state.wheelSpinRad += (motion.vLong / 0.34) * simDt;
    const targetPitch = Math.max(
      -0.06,
      Math.min(0.06, -motion.accelLong * 0.0038)
    );
    const latG = motion.vLong * state.yawRate;
    const targetRoll = Math.max(-0.08, Math.min(0.08, latG * 0.0055));
    state.pitchRad += (targetPitch - state.pitchRad) * (1 - Math.exp(-10 * simDt));
    state.rollRad += (targetRoll - state.rollRad) * (1 - Math.exp(-10 * simDt));

    const speed = Math.hypot(motion.vLong, motion.vLat);
    const driftAngleRad =
      speed > 4
        ? Math.atan2(Math.abs(motion.vLat), Math.abs(motion.vLong) + 0.1)
        : 0;
    const driftAngleDeg = (driftAngleRad * 180) / Math.PI;
    const isDrifting =
      (motion.speedKmh > 32 && driftAngleDeg > 11) ||
      (inputs.handbrake && motion.speedKmh > 18 && Math.abs(state.steerAngle) > 0.08);
    state.isDrifting = isDrifting;
    state.driftAngleDeg = driftAngleDeg;

    if (isDrifting) {
      const pts = driftAngleDeg * motion.speedKmh * 0.015 * simDt;
      state.driftScore += pts;
      state.totalScore += pts;
    }
    if (motion.speedKmh > state.topSpeedKmh) {
      state.topSpeedKmh = motion.speedKmh;
    }

    sim.player.x = state.x;
    sim.player.y = state.y;
    sim.player.z = state.z;
    sim.player.headingRad = state.headingRad;
  } else {
    // Parked or bailed-out car coasts realistically down the street and resolves wall hits
    const ghostSpd = Math.hypot(state.vx, state.vz);
    const parkDamp = Math.exp(-(ghostSpd > 3.5 ? 1.55 : 6.5) * simDt);
    state.vx *= parkDamp;
    state.vz *= parkDamp;
    state.x += state.vx * simDt;
    state.z += state.vz * simDt;
    if (ghostSpd > 0.6) {
      const col = worldCtx.resolveCollision(state.x, state.z, 1.28);
      if (col.hit) {
        state.x = col.x;
        state.z = col.z;
        const vn = state.vx * col.nx + state.vz * col.nz;
        if (vn < 0) {
          impactStrength = Math.max(impactStrength, Math.min(1, -vn / 18));
          state.vx -= col.nx * vn * 0.75;
          state.vz -= col.nz * vn * 0.75;
          state.vx *= 0.65;
          state.vz *= 0.65;
        }
      }
      state.wheelSpinRad += (ghostSpd / 0.34) * simDt;
    }
    state.y +=
      (worldCtx.groundHeightAt(state.x, state.z) - state.y) *
      (1 - Math.exp(-15 * simDt));
    state.rpm += (950 - state.rpm) * (1 - Math.exp(-8 * simDt));
    state.isDrifting = false;
    state.driftAngleDeg = 0;

    const footImpact = stepOnFootMotion(
      sim.player,
      state,
      inputs,
      simDt,
      worldCtx.groundHeightAt,
      worldCtx.resolveCollision,
      worldCtx.getSurfaceAt
    );
    if (footImpact > 0.05) {
      impactStrength = Math.max(impactStrength, footImpact);
      state.shakeIntensity = Math.max(state.shakeIntensity, footImpact * 0.42);
    }
    if (npcCtx) {
      const npcCol = npcCtx.resolveCollision(
        sim.player.x,
        sim.player.z,
        PLAYER_HITBOX_RADIUS
      );
      if (npcCol.hit) {
        sim.player.x = npcCol.x;
        sim.player.z = npcCol.z;
      }
    }
  }

  const activeX = sim.inVehicle ? state.x : sim.player.x;
  const activeZ = sim.inVehicle ? state.z : sim.player.z;
  const activeY = sim.inVehicle ? state.y : sim.player.y;
  const activeHeading = sim.inVehicle ? state.headingRad : sim.player.headingRad;
  const activeSpeedKmh = sim.inVehicle
    ? Math.hypot(state.vx, state.vz) * 3.6
    : Math.hypot(sim.player.vx, sim.player.vz) * 3.6;

  // Real-time Open World Google Places discovery & compass pointer
  let nearestName: string | null = null;
  let nearestDist = Number.POSITIVE_INFINITY;
  let nearestDx = 0;
  let nearestDz = -1;

  for (const lm of session.landmarks) {
    const d = Math.hypot(activeX - lm.x, activeZ - lm.z);
    if (!state.collectedLandmarkIds[lm.id] && d < 15.5) {
      state.collectedLandmarkIds[lm.id] = true;
      lm.collected = true;
      state.totalScore += 500;
      state.boostTimer = 2.2;
      state.lastLandmarkToast = lm.name;
      state.toastTimer = 3.2;
      collectedLandmark = lm.name;
    }
    if (!state.collectedLandmarkIds[lm.id] && d < nearestDist) {
      nearestDist = d;
      nearestName = lm.name;
      nearestDx = lm.x - activeX;
      nearestDz = lm.z - activeZ;
    }
  }

  const curLatLng = localXZToLatLng(session.originLatLng, activeX, activeZ);
  const carLatLng = localXZToLatLng(session.originLatLng, state.x, state.z);
  const headingDeg = ((activeHeading * 180) / Math.PI + 360) % 360;

  let currentInstruction = `Open World · ${session.originLabel}`;
  let nextManeuver = 'STRAIGHT';
  let nextStepDistM = 0;

  if (nearestName && Number.isFinite(nearestDist)) {
    const targetHeadingRad = Math.atan2(nearestDx, -nearestDz);
    const targetHeadingDeg = ((targetHeadingRad * 180) / Math.PI + 360) % 360;
    const cardinal = compassCardinal(targetHeadingDeg);
    currentInstruction = `${nearestName} (${cardinal})`;
    nextStepDistM = nearestDist;

    let rel = targetHeadingRad - activeHeading;
    while (rel > Math.PI) rel -= Math.PI * 2;
    while (rel < -Math.PI) rel += Math.PI * 2;
    if (rel > 0.45) nextManeuver = 'TURN_RIGHT';
    else if (rel < -0.45) nextManeuver = 'TURN_LEFT';
    else nextManeuver = 'STRAIGHT';
  }

  const modRoadX = Math.abs(activeX - Math.round(activeX / 160) * 160);
  const modRoadZ = Math.abs(activeZ - Math.round(activeZ / 160) * 160);
  const lateralNearest = Math.min(modRoadX, modRoadZ, 10.5);
  const distToCar = Math.hypot(sim.player.x - state.x, sim.player.z - state.z);
  const nearNpc =
    !sim.inVehicle && npcCtx
      ? npcCtx.getNearestInteractable(activeX, activeZ)
      : null;
  const nearStealable =
    !sim.inVehicle && npcCtx?.getNearestStealableCar
      ? npcCtx.getNearestStealableCar(activeX, activeZ, 6.8)
      : null;
  const nearHouseDoor =
    !sim.inVehicle && worldCtx.getNearestHouseDoor
      ? worldCtx.getNearestHouseDoor(activeX, activeZ, 4.8)
      : null;

  return {
    impactStrength,
    collectedLandmark,
    justFinished: false,
    telemetry: {
      inVehicle: sim.inVehicle,
      nearVehicle: !sim.inVehicle && distToCar <= 5.8,
      distanceToVehicleM: Math.round(distToCar),
      stealableCarName: nearStealable?.name ?? null,
      stealableCarVariant: nearStealable?.variant ?? null,
      nearNpcName: nearNpc?.name ?? null,
      nearNpcDistM: nearNpc ? Math.round(nearNpc.dist) : 0,
      inHouse: false,
      nearHouseDoorLabel: nearHouseDoor?.label ?? null,
      nearHouseExit: false,
      activeHouseRoom: null,
      activeHouseFloor: 1,
      weaponId: 'blaster',
      isSprinting: !sim.inVehicle && sim.player.isSprinting,
      isBoosting: sim.inVehicle && state.boostTimer > 0,
      isJumping: !sim.inVehicle && !sim.player.grounded,
      isRagdolling: !sim.inVehicle && sim.player.ragdollTimer > 0,
      carLat: carLatLng.lat,
      carLng: carLatLng.lng,
      speedKmh: Math.round(activeSpeedKmh),
      topSpeedKmh: Math.round(state.topSpeedKmh),
      rpm: sim.inVehicle ? Math.round(state.rpm) : 0,
      gear: sim.inVehicle ? state.gear : 1,
      throttle: sim.inVehicle && inputs.forward ? 1 : 0,
      brake: sim.inVehicle && inputs.backward ? 1 : 0,
      handbrake: sim.inVehicle && inputs.handbrake,
      steerAngle: sim.inVehicle ? state.steerAngle : 0,
      driftAngleDeg: Math.round(state.driftAngleDeg),
      isDrifting: state.isDrifting,
      driftScore: Math.round(state.driftScore),
      totalScore: Math.round(state.totalScore),
      distanceDrivenM: Math.round(state.totalDistanceExploredM),
      totalDistanceExploredM: Math.round(state.totalDistanceExploredM),
      routeProgressPct: 0,
      lat: curLatLng.lat,
      lng: curLatLng.lng,
      headingDeg,
      altitudeM: Math.round(session.baseAltitudeM + activeY),
      gradePct: 0,
      lateralOffsetM: Math.round(lateralNearest * 10) / 10,
      currentInstruction,
      nextManeuver,
      nextStepDistM: Math.round(nextStepDistM),
      nearestPlaceName: nearestName,
      nearestPlaceDistM: Number.isFinite(nearestDist)
        ? Math.round(nearestDist)
        : 0,
      landmarksCollected: Object.keys(state.collectedLandmarkIds).length,
      totalLandmarks: session.landmarks.length,
      lastLandmarkToast: state.lastLandmarkToast,
      elapsedTimeS: state.elapsedTimeS,
      offRoadPenalty: false,
    },
  };
}
