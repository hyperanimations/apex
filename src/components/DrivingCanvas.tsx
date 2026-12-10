import React, {useEffect, useRef, useState} from 'react';
import * as THREE from 'three';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {DrivingAudioEngine} from '../game/audio';
import {
  DEFAULT_MULTIPLAYER_ROOM,
  MultiplayerSync,
  type MultiplayerPeer,
  type MultiplayerSnapshotInfo,
} from '../services/multiplayerSync';
import {VEHICLE_PRESETS} from '../game/vehiclePresets';
import {
  createHeroCarRig,
  createPlayerCharacterRig,
  type HeroCarRig,
  type PlayerCharacterRig,
} from '../game/carModel';
import {
  createOpenWorldManager,
  type OpenWorldManager,
} from '../game/openWorldBuilder';
import {
  createNpcSystem,
  type NpcDialogueInfo,
  type NpcSystem,
} from '../game/npcSystem';
import {
  createWeaponSystem,
  type WeaponSystem,
} from '../game/weaponSystem';
import {
  createHouseInterior,
  type HouseInteriorWorld,
} from '../game/houseInteriorBuilder';
import {
  createInitialOpenWorldSim,
  createInitialRouteSim,
  stepInteriorPlayerSim,
  stepOpenWorldSim,
  stepRouteSim,
  summonVehicleNearby,
  type WorldSimulationState,
} from '../game/physics';
import {sampleRouteAtPosition} from '../game/geoMath';
import {createProceduralTextures, type ProceduralTexturePack} from '../game/textures';
import {
  createWeatherSystem,
  type WeatherSystem,
} from '../game/weatherSystem';
import {buildRouteWorld, type BuiltRouteWorld} from '../game/worldBuilder';
import type {
  CameraMode,
  ComputedDriveRoute,
  ControlInputs,
  DriveMode,
  GamePhase,
  HouseDoorPoint,
  HouseLayoutMode,
  OpenWorldSession,
  TimeOfDay,
  VehicleId,
  VehiclePreset,
  VehicleTelemetry,
  ViewMode,
  WeaponId,
  WeatherMode,
} from '../types/driving';

// Pre-allocated scratch math helpers (Zero GC in render loop)
const _camTargetPos = new THREE.Vector3();
const _camLookAt = new THREE.Vector3();
const _desiredCamPos = new THREE.Vector3();
const _dummyObj = new THREE.Object3D();
const _tmpSky = new THREE.Color();
const _tmpGround = new THREE.Color();
const _stormTint = new THREE.Color(0x1f2937);
const _flashTint = new THREE.Color(0xe2e8f0);

interface SmokeParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  scale: number;
}

interface SkidMark {
  x: number;
  y: number;
  z: number;
  headingRad: number;
  alpha: number;
}

interface CarjackAnimState {
  mode: 'steal' | 'enter' | 'exit';
  elapsed: number;
  duration: number;
  targetCarId: number | null;
  targetPaintHex: number | null;
  startX: number;
  startY: number;
  startZ: number;
  startHeading: number;
  doorX: number;
  doorY: number;
  doorZ: number;
  seatX: number;
  seatY: number;
  seatZ: number;
  targetHeading: number;
  doorOpened: boolean;
  driverEjected: boolean;
  doorSlammed: boolean;
}

interface DrivingCanvasProps {
  driveMode: DriveMode;
  route: ComputedDriveRoute | null;
  openWorldSession: OpenWorldSession | null;
  vehiclePreset: VehiclePreset;
  phase: GamePhase;
  viewMode: ViewMode;
  cameraMode: CameraMode;
  timeOfDay: TimeOfDay;
  weatherMode: WeatherMode;
  muted: boolean;
  resetCounter: number;
  toggleVehicleCounter: number;
  summonVehicleCounter: number;
  npcsEnabled: boolean;
  customMechaGlbBuffer: ArrayBuffer | null;
  customPalmyGlbBuffer: ArrayBuffer | null;
  interactNpcCounter: number;
  exitHouseCounter: number;
  houseLayoutMode: HouseLayoutMode;
  weaponId: WeaponId;
  touchInputsRef: React.MutableRefObject<ControlInputs>;
  onTelemetry: (t: VehicleTelemetry) => void;
  onFinish: (finalTelemetry: VehicleTelemetry) => void;
  onNpcDialogue: (info: NpcDialogueInfo) => void;
  multiplayerRoomId?: string;
  multiplayerDriverName?: string;
  onMultiplayerInfo?: (info: MultiplayerSnapshotInfo) => void;
}

function probeSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

const ATMOSPHERE_THEMES: Record<
  TimeOfDay,
  {
    skyHex: number;
    fogDensity: number;
    sunColor: number;
    sunIntensity: number;
    sunElev: number;
    hemiSky: number;
    hemiGround: number;
    hemiIntensity: number;
    buildingEmissive: number;
    lampEmissive: number;
    headlightIntensity: number;
    exposure: number;
  }
> = {
  golden: {
    skyHex: 0x1e2538,
    fogDensity: 0.0022,
    sunColor: 0xffb36b,
    sunIntensity: 2.3,
    sunElev: 22,
    hemiSky: 0x7dd3fc,
    hemiGround: 0x3b2a26,
    hemiIntensity: 0.85,
    buildingEmissive: 0.55,
    lampEmissive: 1.6,
    headlightIntensity: 18,
    exposure: 1.15,
  },
  daylight: {
    skyHex: 0x78a9d4,
    fogDensity: 0.0017,
    sunColor: 0xfff7e6,
    sunIntensity: 2.6,
    sunElev: 65,
    hemiSky: 0xbae6fd,
    hemiGround: 0x334155,
    hemiIntensity: 1.05,
    buildingEmissive: 0.08,
    lampEmissive: 0.2,
    headlightIntensity: 0,
    exposure: 1.05,
  },
  midnight: {
    skyHex: 0x070b14,
    fogDensity: 0.0029,
    sunColor: 0x60a5fa,
    sunIntensity: 0.9,
    sunElev: 35,
    hemiSky: 0x38bdf8,
    hemiGround: 0x0f172a,
    hemiIntensity: 0.55,
    buildingEmissive: 1.15,
    lampEmissive: 2.4,
    headlightIntensity: 48,
    exposure: 1.25,
  },
};

export const DrivingCanvas: React.FC<DrivingCanvasProps> = ({
  driveMode,
  route,
  openWorldSession,
  vehiclePreset,
  phase,
  viewMode,
  cameraMode,
  timeOfDay,
  weatherMode,
  muted,
  resetCounter,
  toggleVehicleCounter,
  summonVehicleCounter,
  npcsEnabled,
  customMechaGlbBuffer,
  customPalmyGlbBuffer,
  interactNpcCounter,
  exitHouseCounter,
  houseLayoutMode,
  weaponId,
  touchInputsRef,
  onTelemetry,
  onFinish,
  onNpcDialogue,
  multiplayerRoomId = DEFAULT_MULTIPLAYER_ROOM,
  multiplayerDriverName = '',
  onMultiplayerInfo,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);

  const driveModeRef = useRef(driveMode);
  const phaseRef = useRef(phase);
  const viewModeRef = useRef(viewMode);
  const cameraModeRef = useRef(cameraMode);
  const timeOfDayRef = useRef(timeOfDay);
  const weatherModeRef = useRef(weatherMode);
  const presetRef = useRef(vehiclePreset);
  const routeRef = useRef(route);
  const openWorldSessionRef = useRef(openWorldSession);
  const npcsEnabledRef = useRef(npcsEnabled);
  const customMechaRef = useRef(customMechaGlbBuffer);
  const customPalmyRef = useRef(customPalmyGlbBuffer);
  const houseLayoutModeRef = useRef(houseLayoutMode);
  const weaponIdRef = useRef(weaponId);
  const onTelemetryRef = useRef(onTelemetry);
  const onFinishRef = useRef(onFinish);
  const onNpcDialogueRef = useRef(onNpcDialogue);
  const onMultiplayerInfoRef = useRef(onMultiplayerInfo);
  const multiplayerSyncRef = useRef<MultiplayerSync | null>(null);

  driveModeRef.current = driveMode;
  phaseRef.current = phase;
  viewModeRef.current = viewMode;
  cameraModeRef.current = cameraMode;
  timeOfDayRef.current = timeOfDay;
  weatherModeRef.current = weatherMode;
  presetRef.current = vehiclePreset;
  routeRef.current = route;
  openWorldSessionRef.current = openWorldSession;
  npcsEnabledRef.current = npcsEnabled;
  customMechaRef.current = customMechaGlbBuffer;
  customPalmyRef.current = customPalmyGlbBuffer;
  houseLayoutModeRef.current = houseLayoutMode;
  weaponIdRef.current = weaponId;
  onTelemetryRef.current = onTelemetry;
  onFinishRef.current = onFinish;
  onNpcDialogueRef.current = onNpcDialogue;
  onMultiplayerInfoRef.current = onMultiplayerInfo;

  const audioRef = useRef<DrivingAudioEngine | null>(null);
  const simRef = useRef<WorldSimulationState | null>(null);
  const carRigRef = useRef<HeroCarRig | null>(null);
  const playerRigRef = useRef<PlayerCharacterRig | null>(null);
  const npcSystemRef = useRef<NpcSystem | null>(null);
  const weaponSystemRef = useRef<WeaponSystem | null>(null);
  const weatherSystemRef = useRef<WeatherSystem | null>(null);
  const tapFireFramesRef = useRef<number>(0);
  const worldRef = useRef<BuiltRouteWorld | null>(null);
  const openWorldRef = useRef<OpenWorldManager | null>(null);
  const interiorRef = useRef<HouseInteriorWorld | null>(null);
  const foodToastMsgRef = useRef<string | null>(null);
  const foodToastTimerRef = useRef<number>(0);
  const savedOutsideRef = useRef<{
    doorX: number;
    doorY: number;
    doorZ: number;
    facingHeadingRad: number;
    houseLabel: string;
  } | null>(null);
  const exteriorOverlayGroupsRef = useRef<THREE.Object3D[]>([]);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const texturesRef = useRef<ProceduralTexturePack | null>(null);
  const isSoftwareGlRef = useRef<boolean>(false);
  const carjackRef = useRef<CarjackAnimState | null>(null);

  const keyInputsRef = useRef<ControlInputs>({
    forward: false,
    backward: false,
    left: false,
    right: false,
    handbrake: false,
    boost: false,
    sprint: false,
    jump: false,
    fire: false,
  });

  const orbitStateRef = useRef({
    customActive: false,
    yaw: 0,
    pitch: 0.32,
    dist: 6.8,
    hoodYawOffset: 0,
    hoodPitchOffset: 0,
  });

  useEffect(() => {
    audioRef.current?.setMuted(muted);
  }, [muted]);

  // Reset manual drag override when cycling camera mode (C) or resetting position (R)
  useEffect(() => {
    orbitStateRef.current.customActive = false;
    orbitStateRef.current.hoodYawOffset = 0;
    orbitStateRef.current.hoodPitchOffset = 0;
  }, [cameraMode, resetCounter]);

  useEffect(() => {
    const rig = carRigRef.current;
    if (rig) {
      rig.bodyPaintMat.color.set(vehiclePreset.paintHex);
      rig.caliperMat.color.set(vehiclePreset.caliperHex);
    }
  }, [vehiclePreset]);

  useEffect(() => {
    npcSystemRef.current?.setEnabled(npcsEnabled);
  }, [npcsEnabled]);

  useEffect(() => {
    void npcSystemRef.current?.setCustomGlbBuffer(
      'mecha-pin',
      customMechaGlbBuffer
    );
  }, [customMechaGlbBuffer]);

  useEffect(() => {
    void npcSystemRef.current?.setCustomGlbBuffer('palmy', customPalmyGlbBuffer);
  }, [customPalmyGlbBuffer]);

  useEffect(() => {
    weaponSystemRef.current?.setWeapon(weaponId);
  }, [weaponId]);

  useEffect(() => {
    void multiplayerSyncRef.current?.setRoomId(multiplayerRoomId);
  }, [multiplayerRoomId]);

  useEffect(() => {
    if (multiplayerDriverName.trim()) {
      multiplayerSyncRef.current?.setDriverName(multiplayerDriverName);
    }
  }, [multiplayerDriverName]);

  const exitActiveHouse = () => {
    const scene = sceneRef.current;
    const sim = simRef.current;
    const interior = interiorRef.current;
    if (!interior) return;
    if (scene) scene.remove(interior.root);
    interior.dispose();
    interiorRef.current = null;

    if (openWorldRef.current) openWorldRef.current.root.visible = true;
    if (worldRef.current) worldRef.current.root.visible = true;
    if (carRigRef.current) carRigRef.current.root.visible = true;
    if (npcSystemRef.current) npcSystemRef.current.root.visible = npcsEnabledRef.current;
    for (const g of exteriorOverlayGroupsRef.current) g.visible = true;

    const saved = savedOutsideRef.current;
    savedOutsideRef.current = null;
    if (sim && saved) {
      sim.player.x = saved.doorX;
      sim.player.y = saved.doorY;
      sim.player.z = saved.doorZ;
      sim.player.vx = 0;
      sim.player.vy = 0;
      sim.player.vz = 0;
      sim.player.headingRad = saved.facingHeadingRad;
      sim.player.grounded = true;
    }
    orbitStateRef.current.customActive = false;
    audioRef.current?.playCarDoorSlam();
  };

  const enterHouseAtDoor = (door: HouseDoorPoint) => {
    const scene = sceneRef.current;
    const sim = simRef.current;
    if (!scene || !sim || sim.inVehicle) return;
    if (interiorRef.current) exitActiveHouse();

    savedOutsideRef.current = {
      doorX: door.doorX,
      doorY: door.doorY,
      doorZ: door.doorZ,
      facingHeadingRad: door.facingHeadingRad,
      houseLabel: door.label,
    };

    const targetLayout = door.id.startsWith('mcdonalds-')
      ? 'mcdonalds'
      : houseLayoutModeRef.current;
    const interior = createHouseInterior(targetLayout, door.label);
    interiorRef.current = interior;
    scene.add(interior.root);

    if (openWorldRef.current) openWorldRef.current.root.visible = false;
    if (worldRef.current) worldRef.current.root.visible = false;
    if (carRigRef.current) carRigRef.current.root.visible = false;
    if (npcSystemRef.current) npcSystemRef.current.root.visible = false;
    for (const g of exteriorOverlayGroupsRef.current) g.visible = false;

    sim.player.x = interior.spawnPos.x;
    sim.player.y = interior.spawnPos.y;
    sim.player.z = interior.spawnPos.z;
    sim.player.vx = 0;
    sim.player.vy = 0;
    sim.player.vz = 0;
    sim.player.headingRad = interior.spawnPos.headingRad;
    sim.player.grounded = true;
    orbitStateRef.current.customActive = false;
    audioRef.current?.playCarDoorOpen();
  };

  // Hot-swap interior layout mode live if inside a house (skip if inside McDonald's)
  useEffect(() => {
    const interior = interiorRef.current;
    const scene = sceneRef.current;
    const sim = simRef.current;
    if (
      !interior ||
      !scene ||
      !sim ||
      interior.layoutMode === 'mcdonalds' ||
      interior.layoutMode === houseLayoutMode
    ) {
      return;
    }
    const label = interior.houseLabel;
    scene.remove(interior.root);
    interior.dispose();
    const rebuilt = createHouseInterior(houseLayoutMode, label);
    interiorRef.current = rebuilt;
    scene.add(rebuilt.root);
    sim.player.x = rebuilt.spawnPos.x;
    sim.player.y = rebuilt.spawnPos.y;
    sim.player.z = rebuilt.spawnPos.z;
    sim.player.vx = 0;
    sim.player.vy = 0;
    sim.player.vz = 0;
    sim.player.headingRad = rebuilt.spawnPos.headingRad;
    sim.player.grounded = true;
  }, [houseLayoutMode]);

  const prevExitHouseRef = useRef(exitHouseCounter);
  useEffect(() => {
    if (exitHouseCounter === prevExitHouseRef.current) return;
    prevExitHouseRef.current = exitHouseCounter;
    if (interiorRef.current) {
      exitActiveHouse();
    }
  }, [exitHouseCounter]);

  const prevInteractNpcRef = useRef(interactNpcCounter);
  useEffect(() => {
    if (interactNpcCounter === prevInteractNpcRef.current) return;
    prevInteractNpcRef.current = interactNpcCounter;
    const sim = simRef.current;
    if (!sim) return;

    const MCD_MEALS = [
      'Big Mac Combo + Fries',
      '10pc Chicken McNuggets Meal',
      'Double Quarter Pounder w/ Cheese',
      'Oreo McFlurry + World Famous Fries',
      'McCrispy Deluxe Combo',
    ];
    const randomMeal = () => MCD_MEALS[Math.floor(Math.random() * MCD_MEALS.length)];

    // Inside a vehicle: allow McDonald's Drive-Thru ordering when at Drive-Thru zone
    if (sim.inVehicle) {
      if (!interiorRef.current && driveModeRef.current === 'openworld') {
        const dtPoint = openWorldRef.current?.getNearestDriveThru(sim.car.x, sim.car.z, 7.2);
        if (dtPoint) {
          const meal = randomMeal();
          sim.car.totalScore += 350;
          sim.car.boostTimer = Math.max(sim.car.boostTimer, 3.5);
          foodToastMsgRef.current = `Drive-Thru: ${meal} (+350 PTS · McNitro!)`;
          foodToastTimerRef.current = 3.6;
          audioRef.current?.playCashRegister();
          audioRef.current?.playEatBurger();
          onNpcDialogueRef.current({
            name: "McDonald's Drive-Thru",
            line: `Order up: ${meal}! +350 PTS & 3.5s McNitro Turbo Boost activated!`,
          });
        }
      }
      return;
    }

    // Inside a house or McDonald's: pressing E at front counter orders food, or at welcome mat exits
    if (interiorRef.current) {
      if (interiorRef.current.isAtFoodCounter?.(sim.player.x, sim.player.y, sim.player.z)) {
        const meal = randomMeal();
        sim.car.totalScore += 250;
        foodToastMsgRef.current = `Counter Order: ${meal} (+250 PTS)`;
        foodToastTimerRef.current = 3.5;
        audioRef.current?.playCashRegister();
        audioRef.current?.playEatBurger();
        onNpcDialogueRef.current({
          name: "McDonald's Front Counter",
          line: `Here's your fresh ${meal}! +250 PTS · I'm lovin' it!`,
        });
        return;
      }
      if (interiorRef.current.isAtExitDoor(sim.player.x, sim.player.y, sim.player.z)) {
        exitActiveHouse();
      } else {
        onNpcDialogueRef.current({
          name: interiorRef.current.layoutMode === 'mcdonalds' ? "McDonald's Interior" : 'House Interior',
          line:
            interiorRef.current.layoutMode === 'mcdonalds'
              ? 'Step up to the glowing Order Counter to order food, or walk to the red exit mat to leave.'
              : 'Walk to the front welcome mat to exit, or click Leave House.',
        });
      }
      return;
    }

    const npcSys = npcSystemRef.current;
    const landmarks =
      driveModeRef.current === 'openworld'
        ? (openWorldSessionRef.current?.landmarks ?? [])
        : (routeRef.current?.landmarks ?? []);
    const res = npcSys?.interactWithNearest(sim.player.x, sim.player.z, landmarks) ?? null;
    if (res) {
      audioRef.current?.playCheckpoint();
      onNpcDialogueRef.current(res);
      return;
    }

    const door =
      driveModeRef.current === 'openworld'
        ? openWorldRef.current?.getNearestHouseDoor(sim.player.x, sim.player.z, 4.8)
        : worldRef.current?.getNearestHouseDoor(sim.player.x, sim.player.z, 4.8);
    if (door) {
      enterHouseAtDoor(door);
    }
  }, [interactNpcCounter]);

  // Handle Enter / Steal / Exit Vehicle trigger (F key or HUD button) with GTA VI 3D animation
  const prevToggleRef = useRef(toggleVehicleCounter);
  const [carjackBanner, setCarjackBanner] = useState<string | null>(null);

  useEffect(() => {
    if (toggleVehicleCounter === prevToggleRef.current) return;
    prevToggleRef.current = toggleVehicleCounter;
    const sim = simRef.current;
    if (!sim || carjackRef.current || interiorRef.current) return;

    const groundAt = (x: number, z: number) => {
      if (driveModeRef.current === 'openworld' && openWorldRef.current) {
        return openWorldRef.current.groundHeightAt(x, z);
      }
      if (routeRef.current) {
        return sampleRouteAtPosition(
          x,
          z,
          routeRef.current.nodes,
          sim.car.nearestNodeIdx
        ).projY;
      }
      return 0;
    };

    if (sim.inVehicle) {
      const carSpeedMs = Math.hypot(sim.car.vx, sim.car.vz);
      const sinH = Math.sin(sim.car.headingRad);
      const cosH = Math.cos(sim.car.headingRad);

      if (carSpeedMs >= 5.0) {
        // High-speed bailout ragdoll tumble! Car keeps coasting forward while player tumbles onto pavement.
        const exitX = sim.car.x - cosH * 1.95;
        const exitZ = sim.car.z - sinH * 1.95;
        const exitY = Math.max(sim.car.y + 0.35, groundAt(exitX, exitZ) + 0.35);

        sim.inVehicle = false;
        sim.car.isDrifting = false;
        sim.player.x = exitX;
        sim.player.y = exitY;
        sim.player.z = exitZ;
        sim.player.vx = sim.car.vx * 0.92 - cosH * 3.1;
        sim.player.vz = sim.car.vz * 0.92 - sinH * 3.1;
        sim.player.vy = Math.min(6.4, 2.4 + carSpeedMs * 0.14);
        sim.player.headingRad = sim.car.headingRad;
        sim.player.grounded = false;

        const ragDur = Math.min(2.45, Math.max(1.25, 0.9 + carSpeedMs * 0.045));
        sim.player.ragdollDuration = ragDur;
        sim.player.ragdollTimer = ragDur;
        sim.player.ragdollPitch = 0.25;
        sim.player.ragdollRoll = -0.35;
        sim.player.ragdollYaw = 0;
        sim.player.ragdollAngPitch =
          (4.8 + carSpeedMs * 0.42) * (Math.random() > 0.5 ? 1 : -1);
        sim.player.ragdollAngRoll =
          (5.4 + carSpeedMs * 0.48) * (Math.random() > 0.5 ? 1 : -1);
        sim.player.ragdollAngYaw = (Math.random() - 0.5) * 6.5;

        audioRef.current?.playCarDoorOpen();
        audioRef.current?.playImpact(Math.min(0.8, carSpeedMs / 25));
        setCarjackBanner('BAILOUT!');
        window.setTimeout(() => {
          setCarjackBanner((cur) => (cur === 'BAILOUT!' ? null : cur));
        }, 950);
        return;
      }

      const seatX = sim.car.x - cosH * 0.72;
      const seatZ = sim.car.z - sinH * 0.72;
      const exitX = sim.car.x - cosH * 2.15;
      const exitZ = sim.car.z - sinH * 2.15;
      const exitY = groundAt(exitX, exitZ);

      sim.inVehicle = false;
      sim.car.isDrifting = false;
      sim.player.x = seatX;
      sim.player.y = sim.car.y;
      sim.player.z = seatZ;
      sim.player.vx = 0;
      sim.player.vy = 0;
      sim.player.vz = 0;
      sim.player.headingRad = sim.car.headingRad;
      sim.player.grounded = true;
      sim.player.ragdollTimer = 0;
      sim.player.ragdollPitch = 0;
      sim.player.ragdollRoll = 0;
      sim.player.ragdollYaw = 0;

      audioRef.current?.playCarDoorOpen();
      setCarjackBanner('STEPPING OUT...');
      carjackRef.current = {
        mode: 'exit',
        elapsed: 0,
        duration: 0.5,
        targetCarId: null,
        targetPaintHex: null,
        startX: seatX,
        startY: sim.car.y,
        startZ: seatZ,
        startHeading: sim.car.headingRad,
        doorX: exitX,
        doorY: exitY,
        doorZ: exitZ,
        seatX,
        seatY: sim.car.y,
        seatZ,
        targetHeading: sim.car.headingRad,
        doorOpened: true,
        driverEjected: true,
        doorSlammed: false,
      };
      return;
    }

    const stealTarget =
      npcSystemRef.current?.getNearestStealableCar(
        sim.player.x,
        sim.player.z,
        6.8
      ) ?? null;
    const distHero = Math.hypot(
      sim.player.x - sim.car.x,
      sim.player.z - sim.car.z
    );

    if (stealTarget && (distHero > 5.8 || stealTarget.dist <= distHero)) {
      const doorY = groundAt(stealTarget.doorX, stealTarget.doorZ);
      setCarjackBanner(`HIJACKING ${stealTarget.name.toUpperCase()}...`);
      carjackRef.current = {
        mode: 'steal',
        elapsed: 0,
        duration: 1.08,
        targetCarId: stealTarget.id,
        targetPaintHex: stealTarget.paintHex,
        startX: sim.player.x,
        startY: sim.player.y,
        startZ: sim.player.z,
        startHeading: sim.player.headingRad,
        doorX: stealTarget.doorX,
        doorY,
        doorZ: stealTarget.doorZ,
        seatX: stealTarget.x,
        seatY: stealTarget.y,
        seatZ: stealTarget.z,
        targetHeading: stealTarget.headingRad,
        doorOpened: false,
        driverEjected: false,
        doorSlammed: false,
      };
      return;
    }

    if (distHero <= 5.8) {
      const sinH = Math.sin(sim.car.headingRad);
      const cosH = Math.cos(sim.car.headingRad);
      const doorX = sim.car.x - cosH * 1.68;
      const doorZ = sim.car.z - sinH * 1.68;
      const doorY = groundAt(doorX, doorZ);
      setCarjackBanner('ENTERING VEHICLE...');
      carjackRef.current = {
        mode: 'enter',
        elapsed: 0,
        duration: 0.72,
        targetCarId: null,
        targetPaintHex: null,
        startX: sim.player.x,
        startY: sim.player.y,
        startZ: sim.player.z,
        startHeading: sim.player.headingRad,
        doorX,
        doorY,
        doorZ,
        seatX: sim.car.x,
        seatY: sim.car.y,
        seatZ: sim.car.z,
        targetHeading: sim.car.headingRad,
        doorOpened: false,
        driverEjected: true,
        doorSlammed: false,
      };
    }
  }, [toggleVehicleCounter]);

  // Handle Summon Car Nearby trigger (G key or HUD button)
  const prevSummonRef = useRef(summonVehicleCounter);
  useEffect(() => {
    if (summonVehicleCounter === prevSummonRef.current) return;
    prevSummonRef.current = summonVehicleCounter;
    const sim = simRef.current;
    if (!sim || sim.inVehicle || interiorRef.current) return;

    const groundAt = (x: number, z: number) => {
      if (driveModeRef.current === 'openworld' && openWorldRef.current) {
        return openWorldRef.current.groundHeightAt(x, z);
      }
      if (routeRef.current) {
        return sampleRouteAtPosition(
          x,
          z,
          routeRef.current.nodes,
          sim.car.nearestNodeIdx
        ).projY;
      }
      return 0;
    };

    summonVehicleNearby(
      sim,
      groundAt,
      driveModeRef.current === 'openworld'
        ? openWorldRef.current?.resolveCollision
        : undefined
    );
    audioRef.current?.playCheckpoint();
  }, [summonVehicleCounter]);

  // Rebuild active 3D environment on mode, route, hub, or manual reset change
  useEffect(() => {
    const scene = sceneRef.current;
    const textures = texturesRef.current;
    if (!scene || !textures) return;

    if (interiorRef.current) {
      scene.remove(interiorRef.current.root);
      interiorRef.current.dispose();
      interiorRef.current = null;
    }
    savedOutsideRef.current = null;
    if (carRigRef.current) carRigRef.current.root.visible = true;
    if (npcSystemRef.current) npcSystemRef.current.root.visible = npcsEnabledRef.current;
    for (const g of exteriorOverlayGroupsRef.current) g.visible = true;

    if (worldRef.current) {
      scene.remove(worldRef.current.root);
      worldRef.current.dispose();
      worldRef.current = null;
    }
    if (openWorldRef.current) {
      scene.remove(openWorldRef.current.root);
      openWorldRef.current.dispose();
      openWorldRef.current = null;
    }

    carjackRef.current = null;
    setCarjackBanner(null);

    if (driveMode === 'openworld') {
      if (!openWorldSession) return;
      const mgr = createOpenWorldManager(textures, openWorldSession.worldSeed);
      openWorldRef.current = mgr;
      scene.add(mgr.root);

      const freshSim = createInitialOpenWorldSim();
      simRef.current = freshSim;

      for (const lm of openWorldSession.landmarks) {
        lm.collected = false;
      }
      mgr.syncLandmarks(openWorldSession.landmarks);

      if (carRigRef.current) {
        carRigRef.current.root.position.set(
          freshSim.car.x,
          freshSim.car.y,
          freshSim.car.z
        );
        carRigRef.current.root.rotation.set(0, -freshSim.car.headingRad, 0);
      }
      if (playerRigRef.current) {
        playerRigRef.current.root.visible = !freshSim.inVehicle;
        playerRigRef.current.root.position.set(
          freshSim.player.x,
          freshSim.player.y,
          freshSim.player.z
        );
        playerRigRef.current.root.rotation.set(0, -freshSim.player.headingRad, 0);
      }
    } else if (route) {
      const built = buildRouteWorld(route, textures);
      worldRef.current = built;
      scene.add(built.root);

      const freshSim = createInitialRouteSim(route);
      simRef.current = freshSim;

      if (carRigRef.current) {
        carRigRef.current.root.position.set(
          freshSim.car.x,
          freshSim.car.y,
          freshSim.car.z
        );
        carRigRef.current.root.rotation.set(0, -freshSim.car.headingRad, 0);
      }
      if (playerRigRef.current) {
        playerRigRef.current.root.visible = !freshSim.inVehicle;
      }

      for (const lm of route.landmarks) {
        lm.collected = false;
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [driveMode, route?.id, openWorldSession?.id, resetCounter]);

  // Stream dynamically discovered Open World Google Places without resetting player position
  useEffect(() => {
    if (driveMode === 'openworld' && openWorldSession && openWorldRef.current) {
      openWorldRef.current.syncLandmarks(openWorldSession.landmarks);
    }
  }, [driveMode, openWorldSession, openWorldSession?.landmarks.length]);

  // Mount Three.js WebGL context once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const isSoftwareGl = probeSoftwareWebGL();
    isSoftwareGlRef.current = isSoftwareGl;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2)
    );
    renderer.setSize(
      container.clientWidth || window.innerWidth,
      container.clientHeight || window.innerHeight
    );
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    sceneRef.current = scene;

    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const initTheme = ATMOSPHERE_THEMES[timeOfDayRef.current];
    scene.background = new THREE.Color(initTheme.skyHex);
    scene.fog = new THREE.FogExp2(initTheme.skyHex, initTheme.fogDensity);

    const camera = new THREE.PerspectiveCamera(
      62,
      (container.clientWidth || window.innerWidth) /
        (container.clientHeight || window.innerHeight),
      0.3,
      900
    );

    const keyLight = new THREE.DirectionalLight(
      initTheme.sunColor,
      initTheme.sunIntensity
    );
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.width = 2048;
    keyLight.shadow.mapSize.height = 2048;
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 140;
    const d = 48;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight, keyLight.target);

    const hemiLight = new THREE.HemisphereLight(
      initTheme.hemiSky,
      initTheme.hemiGround,
      initTheme.hemiIntensity
    );
    scene.add(hemiLight);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const textures = createProceduralTextures(maxAniso);
    texturesRef.current = textures;

    // Dedicated Car Rig + Dedicated 2.05m 3D Player Character Rig
    const carRig = createHeroCarRig(
      presetRef.current,
      textures.contactShadowMap,
      isSoftwareGl
    );
    carRigRef.current = carRig;
    scene.add(carRig.root);

    const playerRig = createPlayerCharacterRig(textures.contactShadowMap);
    playerRigRef.current = playerRig;
    scene.add(playerRig.root);

    const npcSys = createNpcSystem(textures.contactShadowMap);
    npcSys.setEnabled(npcsEnabledRef.current);
    if (customMechaRef.current) {
      void npcSys.setCustomGlbBuffer('mecha-pin', customMechaRef.current);
    }
    if (customPalmyRef.current) {
      void npcSys.setCustomGlbBuffer('palmy', customPalmyRef.current);
    }
    npcSystemRef.current = npcSys;
    scene.add(npcSys.root);

    const weaponSys = createWeaponSystem();
    weaponSys.setWeapon(weaponIdRef.current);
    weaponSystemRef.current = weaponSys;
    playerRig.rightHandMount.add(weaponSys.handWeaponGroup);
    carRig.chassisGroup.add(weaponSys.carTurretGroup);
    scene.add(weaponSys.root);

    const weatherSys = createWeatherSystem();
    weatherSystemRef.current = weatherSys;
    scene.add(weatherSys.root);

    interface RemotePeerRigEntry {
      carRig: HeroCarRig;
      playerRig: PlayerCharacterRig;
      labelSprite: THREE.Sprite;
      labelName: string;
      carVariant: string;
      curX: number;
      curY: number;
      curZ: number;
      curHeading: number;
    }

    const createDriverBadgeSprite = (label: string): THREE.Sprite => {
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 64;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
        ctx.beginPath();
        ctx.roundRect(8, 12, 240, 40, 10);
        ctx.fill();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 22px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label.slice(0, 18), 128, 33);
      }
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        depthTest: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.scale.set(3.4, 0.85, 1);
      return sprite;
    };

    const disposeRemotePeerEntry = (entry: RemotePeerRigEntry) => {
      scene.remove(entry.carRig.root);
      scene.remove(entry.playerRig.root);
      scene.remove(entry.labelSprite);
      entry.carRig.dispose();
      entry.playerRig.dispose();
      const sMat = entry.labelSprite.material as THREE.SpriteMaterial;
      sMat.map?.dispose();
      sMat.dispose();
    };

    const remotePeerMeshesRef = new Map<string, RemotePeerRigEntry>();
    const remotePeersDataRef = { current: [] as MultiplayerPeer[] };
    const multiplayerSync = new MultiplayerSync(
      multiplayerRoomId,
      (info) => {
        remotePeersDataRef.current = info.peers;
        onMultiplayerInfoRef.current?.(info);
      }
    );
    if (multiplayerDriverName.trim()) {
      multiplayerSync.setDriverName(multiplayerDriverName);
    }
    multiplayerSyncRef.current = multiplayerSync;

    // Pooled Drift Smoke (80 particles)
    const SMOKE_COUNT = 80;
    const smokeGeo = new THREE.PlaneGeometry(1.4, 1.4);
    const smokeMat = new THREE.MeshBasicMaterial({
      map: textures.smokePuffMap,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const smokeInst = new THREE.InstancedMesh(smokeGeo, smokeMat, SMOKE_COUNT);
    smokeInst.frustumCulled = false;
    const smokePool: SmokeParticle[] = Array.from(
      {length: SMOKE_COUNT},
      () => ({
        active: false,
        x: 0,
        y: -999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 0.7,
        scale: 0,
      })
    );
    let smokeCursor = 0;
    for (let i = 0; i < SMOKE_COUNT; i++) {
      _dummyObj.position.set(0, -999, 0);
      _dummyObj.scale.setScalar(0.001);
      _dummyObj.updateMatrix();
      smokeInst.setMatrixAt(i, _dummyObj.matrix);
    }
    smokeInst.instanceMatrix.needsUpdate = true;
    scene.add(smokeInst);

    // Pooled Tire Skidmarks (160 quads)
    const SKID_COUNT = 160;
    const skidGeo = new THREE.PlaneGeometry(0.32, 1.15);
    skidGeo.rotateX(-Math.PI / 2);
    const skidMat = new THREE.MeshBasicMaterial({
      color: 0x090b0f,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const skidInst = new THREE.InstancedMesh(skidGeo, skidMat, SKID_COUNT);
    skidInst.frustumCulled = false;
    const skidPool: SkidMark[] = Array.from({length: SKID_COUNT}, () => ({
      x: 0,
      y: -999,
      z: 0,
      headingRad: 0,
      alpha: 0,
    }));
    let skidCursor = 0;
    for (let i = 0; i < SKID_COUNT; i++) {
      _dummyObj.position.set(0, -999, 0);
      _dummyObj.scale.setScalar(0.001);
      _dummyObj.updateMatrix();
      skidInst.setMatrixAt(i, _dummyObj.matrix);
    }
    skidInst.instanceMatrix.needsUpdate = true;
    scene.add(skidInst);
    exteriorOverlayGroupsRef.current = [smokeInst, skidInst];

    if (driveModeRef.current === 'openworld') {
      const mgr = createOpenWorldManager(
        textures,
        openWorldSessionRef.current?.worldSeed
      );
      openWorldRef.current = mgr;
      scene.add(mgr.root);
      const freshSim = createInitialOpenWorldSim();
      simRef.current = freshSim;
      if (openWorldSessionRef.current) {
        mgr.syncLandmarks(openWorldSessionRef.current.landmarks);
      }
      carRig.root.position.set(freshSim.car.x, freshSim.car.y, freshSim.car.z);
      carRig.root.rotation.set(0, -freshSim.car.headingRad, 0);
      playerRig.root.visible = !freshSim.inVehicle;
      playerRig.root.position.set(
        freshSim.player.x,
        freshSim.player.y,
        freshSim.player.z
      );
      playerRig.root.rotation.set(0, -freshSim.player.headingRad, 0);
    } else if (routeRef.current) {
      const built = buildRouteWorld(routeRef.current, textures);
      worldRef.current = built;
      scene.add(built.root);
      const freshSim = createInitialRouteSim(routeRef.current);
      simRef.current = freshSim;
      carRig.root.position.set(freshSim.car.x, freshSim.car.y, freshSim.car.z);
      carRig.root.rotation.set(0, -freshSim.car.headingRad, 0);
      playerRig.root.visible = !freshSim.inVehicle;
    }

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const audio = new DrivingAudioEngine();
    audioRef.current = audio;

    const isTypingTarget = (target: EventTarget | null) => {
      const tag = (target as HTMLElement | null)?.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    };

    const blurFocusedButton = () => {
      if (
        phaseRef.current === 'playing' &&
        document.activeElement instanceof HTMLElement &&
        document.activeElement.tagName === 'BUTTON'
      ) {
        document.activeElement.blur();
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;

      audio.unlock();
      const k = keyInputsRef.current;
      switch (e.code) {
        case 'KeyW':
        case 'ArrowUp':
          e.preventDefault();
          blurFocusedButton();
          k.forward = true;
          break;
        case 'KeyS':
        case 'ArrowDown':
          e.preventDefault();
          blurFocusedButton();
          k.backward = true;
          break;
        case 'KeyA':
        case 'ArrowLeft':
          e.preventDefault();
          blurFocusedButton();
          k.left = true;
          break;
        case 'KeyD':
        case 'ArrowRight':
          e.preventDefault();
          blurFocusedButton();
          k.right = true;
          break;
        case 'Space':
        case 'KeyB':
          e.preventDefault();
          blurFocusedButton();
          k.handbrake = true;
          if (e.code === 'Space') k.jump = true;
          break;
        case 'ShiftLeft':
        case 'ShiftRight':
          k.sprint = true;
          k.boost = true;
          break;
        case 'KeyJ':
        case 'KeyX':
          k.fire = true;
          break;
        default:
          if (e.key === ' ') {
            e.preventDefault();
            blurFocusedButton();
            k.handbrake = true;
            k.jump = true;
          }
          break;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      const k = keyInputsRef.current;
      switch (e.code) {
        case 'KeyW':
        case 'ArrowUp':
          e.preventDefault();
          k.forward = false;
          break;
        case 'KeyS':
        case 'ArrowDown':
          e.preventDefault();
          k.backward = false;
          break;
        case 'KeyA':
        case 'ArrowLeft':
          e.preventDefault();
          k.left = false;
          break;
        case 'KeyD':
        case 'ArrowRight':
          e.preventDefault();
          k.right = false;
          break;
        case 'Space':
        case 'KeyB':
          e.preventDefault();
          k.handbrake = false;
          if (e.code === 'Space') k.jump = false;
          break;
        case 'ShiftLeft':
        case 'ShiftRight':
          k.sprint = false;
          k.boost = false;
          break;
        case 'KeyJ':
        case 'KeyX':
          k.fire = false;
          break;
        default:
          if (e.key === ' ') {
            e.preventDefault();
            k.handbrake = false;
            k.jump = false;
          }
          break;
      }
    };

    const onBlur = () => {
      keyInputsRef.current = {
        forward: false,
        backward: false,
        left: false,
        right: false,
        handbrake: false,
        boost: false,
        sprint: false,
        jump: false,
        fire: false,
      };
    };

    const onPointerDown = () => {
      audio.unlock();
    };

    // Draggable Camera (mouse & touch pointer drag + scroll zoom + double-click recenter)
    const domEl = renderer.domElement;
    domEl.style.touchAction = 'none';
    let dragPointerId: number | null = null;
    let lastDragX = 0;
    let lastDragY = 0;
    let pointerDownX = 0;
    let pointerDownY = 0;
    let pointerMovedDist = 0;
    let pointerDownWasCustom = false;

    const initOrbitFromCurrentCamera = () => {
      const o = orbitStateRef.current;
      const sim = simRef.current;
      const focusX = sim ? (sim.inVehicle ? sim.car.x : sim.player.x) : 0;
      const focusY = sim ? (sim.inVehicle ? sim.car.y : sim.player.y) : 0;
      const focusZ = sim ? (sim.inVehicle ? sim.car.z : sim.player.z) : 0;
      const dx = camera.position.x - focusX;
      const dy = camera.position.y - (focusY + 1.15);
      const dz = camera.position.z - focusZ;
      const horiz = Math.hypot(dx, dz);
      const totalDist = Math.hypot(dx, dy, dz);
      o.yaw = Math.atan2(dx, dz);
      o.pitch = Math.max(0.06, Math.min(1.35, Math.atan2(dy, Math.max(0.1, horiz))));
      o.dist = Math.max(2.6, Math.min(28, totalDist || 6.8));
      o.customActive = true;
    };

    const onCanvasPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.button !== 2) return;
      audio.unlock();
      blurFocusedButton();
      dragPointerId = e.pointerId;
      lastDragX = e.clientX;
      lastDragY = e.clientY;
      pointerDownX = e.clientX;
      pointerDownY = e.clientY;
      pointerMovedDist = 0;
      pointerDownWasCustom = orbitStateRef.current.customActive;
      domEl.style.cursor = 'grabbing';
      try {
        domEl.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if capture unsupported
      }
    };

    const onCanvasPointerMove = (e: PointerEvent) => {
      if (dragPointerId !== e.pointerId) return;
      const dx = e.clientX - lastDragX;
      const dy = e.clientY - lastDragY;
      lastDragX = e.clientX;
      lastDragY = e.clientY;
      pointerMovedDist = Math.max(
        pointerMovedDist,
        Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY)
      );
      if (pointerMovedDist < 4) return;

      const o = orbitStateRef.current;
      if (cameraModeRef.current === 'hood') {
        o.customActive = true;
        o.hoodYawOffset = Math.max(
          -2.3,
          Math.min(2.3, o.hoodYawOffset - dx * 0.0055)
        );
        o.hoodPitchOffset = Math.max(
          -0.45,
          Math.min(0.6, o.hoodPitchOffset - dy * 0.0045)
        );
      } else {
        if (!o.customActive) initOrbitFromCurrentCamera();
        o.yaw -= dx * 0.0065;
        o.pitch = Math.max(0.06, Math.min(1.35, o.pitch + dy * 0.0055));
      }
    };

    const onCanvasPointerUp = (e: PointerEvent) => {
      if (dragPointerId !== e.pointerId) return;
      // Quick left-click tap without dragging fires active gun
      if (
        e.button === 0 &&
        pointerMovedDist < 6 &&
        phaseRef.current === 'playing' &&
        weaponIdRef.current !== 'none'
      ) {
        tapFireFramesRef.current = 3;
        if (!pointerDownWasCustom) {
          orbitStateRef.current.customActive = false;
        }
      }
      dragPointerId = null;
      domEl.style.cursor = 'grab';
      try {
        if (domEl.hasPointerCapture(e.pointerId)) {
          domEl.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }
    };

    const onCanvasWheel = (e: WheelEvent) => {
      if (viewModeRef.current !== '3d' || cameraModeRef.current === 'hood') return;
      e.preventDefault();
      const o = orbitStateRef.current;
      if (!o.customActive) initOrbitFromCurrentCamera();
      o.dist = Math.max(2.6, Math.min(28, o.dist + e.deltaY * 0.008));
    };

    const onCanvasDblClick = () => {
      orbitStateRef.current.customActive = false;
      orbitStateRef.current.hoodYawOffset = 0;
      orbitStateRef.current.hoodPitchOffset = 0;
    };

    const onCanvasContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    domEl.style.cursor = 'grab';
    domEl.addEventListener('pointerdown', onCanvasPointerDown);
    domEl.addEventListener('pointermove', onCanvasPointerMove);
    domEl.addEventListener('pointerup', onCanvasPointerUp);
    domEl.addEventListener('pointercancel', onCanvasPointerUp);
    domEl.addEventListener('wheel', onCanvasWheel, {passive: false});
    domEl.addEventListener('dblclick', onCanvasDblClick);
    domEl.addEventListener('contextmenu', onCanvasContextMenu);

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onBlur);
    window.addEventListener('pointerdown', onPointerDown);

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();
    let elapsed = 0;
    let hudEmitAcc = 0;
    let skidEmitAcc = 0;
    let orbitAngle = 0.65;
    let currentCamInitialized = false;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const tick = () => {
      if (disposed) return;

      const now = performance.now();
      const rawDt = Math.max(0.001, (now - lastTime) / 1000);
      lastTime = now;
      const dt = Math.min(rawDt, 0.05);
      elapsed += dt;

      const activeInterior = interiorRef.current;
      const sim = simRef.current;
      const activeRoute = routeRef.current;
      const activeSession = openWorldSessionRef.current;
      const isOpenWorld = driveModeRef.current === 'openworld';
      const activeWorld = worldRef.current;
      const activeOpenWorld = openWorldRef.current;

      const focusX = sim ? (sim.inVehicle ? sim.car.x : sim.player.x) : 0;
      const focusY = sim ? (sim.inVehicle ? sim.car.y : sim.player.y) : 0;
      const focusZ = sim ? (sim.inVehicle ? sim.car.z : sim.player.z) : 0;

      const weatherState = weatherSys.update(
        dt,
        elapsed,
        weatherModeRef.current,
        focusX,
        focusY,
        focusZ,
        Boolean(activeInterior)
      );
      if (weatherState.thunderTriggered) {
        audio.playThunder();
      }
      audio.updateWeather(
        weatherState.condition,
        weatherState.wetness,
        Boolean(activeInterior),
        phaseRef.current === 'playing' || phaseRef.current === 'title'
      );

      const theme = ATMOSPHERE_THEMES[timeOfDayRef.current];
      _tmpSky.setHex(activeInterior ? 0x0b101b : theme.skyHex);
      if (!activeInterior) {
        if (weatherState.skyDarken > 0.01) {
          _tmpSky.lerp(_stormTint, weatherState.skyDarken);
        }
        if (weatherState.lightningFlash > 0.01) {
          _tmpSky.lerp(_flashTint, Math.min(0.65, weatherState.lightningFlash * 0.55));
        }
      }
      if (scene.background instanceof THREE.Color) {
        scene.background.lerp(_tmpSky, 1 - Math.exp(-4 * dt));
      }
      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.color.copy(scene.background as THREE.Color);
        const targetFog = activeInterior
          ? 0.00025
          : theme.fogDensity + weatherState.fogDensityBoost;
        scene.fog.density +=
          (targetFog - scene.fog.density) * (1 - Math.exp(-4 * dt));
      }
      keyLight.color.lerp(
        _tmpGround.setHex(
          activeInterior
            ? 0xfff5e4
            : weatherState.lightningFlash > 0.2
              ? 0xe2e8f0
              : theme.sunColor
        ),
        1 - Math.exp(-3 * dt)
      );
      const targetSunInt = activeInterior
        ? 0.06
        : theme.sunIntensity * (1 - weatherState.sunDim) +
          weatherState.lightningFlash * 4.2;
      const targetHemiInt = activeInterior
        ? 0.1
        : theme.hemiIntensity * (1 - weatherState.sunDim * 0.45) +
          weatherState.lightningFlash * 1.4;
      keyLight.intensity +=
        (targetSunInt - keyLight.intensity) * (1 - Math.exp(-3 * dt));
      hemiLight.intensity +=
        (targetHemiInt - hemiLight.intensity) * (1 - Math.exp(-3 * dt));

      const targetEnvInt = activeInterior ? 0.16 : 1.0;
      scene.environmentIntensity +=
        (targetEnvInt - scene.environmentIntensity) * (1 - Math.exp(-4 * dt));

      renderer.toneMappingExposure +=
        ((activeInterior ? 0.88 : theme.exposure) - renderer.toneMappingExposure) *
        (1 - Math.exp(-3 * dt));

      if (activeWorld && !activeInterior) {
        activeWorld.buildingMat.emissiveIntensity = theme.buildingEmissive;
        activeWorld.lampBulbMat.emissiveIntensity =
          theme.lampEmissive + (weatherState.skyDarken > 0.2 ? 0.8 : 0);
        activeWorld.setWetness(weatherState.wetness);
        activeWorld.updateEffects(dt, elapsed);
      }

      if (activeOpenWorld && !activeInterior) {
        activeOpenWorld.buildingMat.emissiveIntensity = theme.buildingEmissive;
        activeOpenWorld.lampBulbMat.emissiveIntensity =
          theme.lampEmissive + (weatherState.skyDarken > 0.2 ? 0.8 : 0);
        activeOpenWorld.setWetness(weatherState.wetness);
        activeOpenWorld.updateEffects(dt, elapsed);
      }

      const hasActiveSim = isOpenWorld
        ? Boolean(sim && activeSession && activeOpenWorld)
        : Boolean(sim && activeRoute);

      if (sim && hasActiveSim) {
        const focusHeading = sim.inVehicle
          ? sim.car.headingRad
          : sim.player.headingRad;

        if (activeInterior) {
          activeInterior.updateEffects(
            dt,
            elapsed,
            sim.player.y,
            cameraModeRef.current === 'aerial'
          );
        } else if (isOpenWorld && activeOpenWorld) {
          activeOpenWorld.updateAround(focusX, focusZ);
        }

        // Dim parked car headlights when player is on foot
        const activeHeadlightIntensity =
          !activeInterior && sim.inVehicle
            ? theme.headlightIntensity
            : theme.headlightIntensity * 0.25;
        carRig.headlightLeft.intensity = activeHeadlightIntensity;
        carRig.headlightRight.intensity = activeHeadlightIntensity;

        if (phaseRef.current === 'playing') {
          const activeCarjack = carjackRef.current;
          const k = keyInputsRef.current;
          const t = touchInputsRef.current;
          const mergedInputs: ControlInputs = activeCarjack
            ? {
                forward: false,
                backward: false,
                left: false,
                right: false,
                handbrake: true,
                boost: false,
                sprint: false,
                jump: false,
              }
            : {
                forward: k.forward || t.forward,
                backward: k.backward || t.backward,
                left: k.left || t.left,
                right: k.right || t.right,
                handbrake: k.handbrake || t.handbrake,
                boost: k.boost || t.boost,
                sprint: k.sprint || t.sprint,
                jump: k.jump || t.jump,
              };

          const npcCtx = activeInterior ? null : npcSystemRef.current;
          if (npcCtx) {
            npcCtx.update(
              dt,
              elapsed,
              sim.player.x,
              sim.player.z,
              sim.car.x,
              sim.car.z,
              Math.hypot(sim.car.vx, sim.car.vz),
              sim.inVehicle,
              isOpenWorld,
              activeRoute?.nodes,
              isOpenWorld ? activeOpenWorld?.resolveCollision : undefined,
              isOpenWorld ? activeOpenWorld?.groundHeightAt : undefined
            );
          }

          // Advance GTA VI 3D carjacking / vehicle entry / exit state machine
          if (activeCarjack) {
            activeCarjack.elapsed += dt;
            if (
              activeCarjack.mode === 'steal' &&
              activeCarjack.elapsed >= 0.36 &&
              !activeCarjack.driverEjected
            ) {
              activeCarjack.driverEjected = true;
              const stolen =
                activeCarjack.targetCarId !== null && npcCtx
                  ? npcCtx.stealTrafficCar(activeCarjack.targetCarId)
                  : null;
              if (stolen) {
                sim.car.x = stolen.x;
                sim.car.y = stolen.y;
                sim.car.z = stolen.z;
                sim.car.vx = 0;
                sim.car.vz = 0;
                sim.car.headingRad = stolen.headingRad;
                sim.car.rollRad = 0.085;
                sim.car.shakeIntensity = Math.max(sim.car.shakeIntensity, 0.14);
                carRig.bodyPaintMat.color.setHex(stolen.paintHex);
                const cosS = Math.cos(stolen.headingRad);
                const sinS = Math.sin(stolen.headingRad);
                activeCarjack.seatX = stolen.x;
                activeCarjack.seatY = stolen.y;
                activeCarjack.seatZ = stolen.z;
                activeCarjack.targetHeading = stolen.headingRad;
                activeCarjack.doorX = stolen.x - cosS * 1.65;
                activeCarjack.doorZ = stolen.z - sinS * 1.65;
                activeCarjack.doorOpened = true;
                audio.playCarDoorOpen();
              } else {
                carjackRef.current = null;
                setCarjackBanner(null);
              }
            } else if (
              activeCarjack.mode === 'enter' &&
              activeCarjack.elapsed >= 0.24 &&
              !activeCarjack.doorOpened
            ) {
              activeCarjack.doorOpened = true;
              sim.car.rollRad = 0.065;
              audio.playCarDoorOpen();
            }

            if (carjackRef.current) {
              const cj = carjackRef.current;
              const pTotal = Math.min(1, cj.elapsed / cj.duration);
              if (cj.mode === 'steal') {
                if (cj.elapsed < 0.36) {
                  const p = Math.min(1, cj.elapsed / 0.36);
                  sim.player.x = cj.startX + (cj.doorX - cj.startX) * p;
                  sim.player.y = cj.startY + (cj.doorY - cj.startY) * p;
                  sim.player.z = cj.startZ + (cj.doorZ - cj.startZ) * p;
                  sim.player.headingRad = Math.atan2(
                    cj.doorX - cj.startX,
                    -(cj.doorZ - cj.startZ)
                  );
                  sim.player.walkCycleRad += dt * 16;
                } else if (cj.elapsed < 0.72) {
                  const p = (cj.elapsed - 0.36) / 0.36;
                  sim.player.x = cj.doorX;
                  sim.player.y = cj.doorY;
                  sim.player.z = cj.doorZ;
                  sim.player.headingRad = cj.targetHeading + Math.PI * 0.45;
                  playerRig.rightArmPivot.rotation.x = 1.45 * Math.sin(p * Math.PI);
                } else {
                  const p = Math.min(1, (cj.elapsed - 0.72) / 0.36);
                  const smooth = p * p * (3 - 2 * p);
                  sim.player.x = cj.doorX + (cj.seatX - cj.doorX) * smooth;
                  sim.player.y =
                    cj.doorY +
                    (cj.seatY - cj.doorY) * smooth +
                    Math.sin(p * Math.PI) * 0.48;
                  sim.player.z = cj.doorZ + (cj.seatZ - cj.doorZ) * smooth;
                  sim.player.headingRad = cj.targetHeading;
                  if (p >= 0.85 && !cj.doorSlammed) {
                    cj.doorSlammed = true;
                    sim.car.rollRad = -0.075;
                    audio.playCarDoorSlam();
                    audio.playEngineStart();
                  }
                }
              } else if (cj.mode === 'enter') {
                if (cj.elapsed < 0.28) {
                  const p = cj.elapsed / 0.28;
                  sim.player.x = cj.startX + (cj.doorX - cj.startX) * p;
                  sim.player.y = cj.startY + (cj.doorY - cj.startY) * p;
                  sim.player.z = cj.startZ + (cj.doorZ - cj.startZ) * p;
                  sim.player.headingRad = Math.atan2(
                    cj.doorX - cj.startX,
                    -(cj.doorZ - cj.startZ)
                  );
                  sim.player.walkCycleRad += dt * 14;
                } else {
                  const p = Math.min(1, (cj.elapsed - 0.28) / 0.44);
                  const smooth = p * p * (3 - 2 * p);
                  sim.player.x = cj.doorX + (cj.seatX - cj.doorX) * smooth;
                  sim.player.y =
                    cj.doorY +
                    (cj.seatY - cj.doorY) * smooth +
                    Math.sin(p * Math.PI) * 0.38;
                  sim.player.z = cj.doorZ + (cj.seatZ - cj.doorZ) * smooth;
                  sim.player.headingRad = cj.targetHeading;
                  if (p >= 0.82 && !cj.doorSlammed) {
                    cj.doorSlammed = true;
                    sim.car.rollRad = -0.06;
                    audio.playCarDoorSlam();
                    audio.playEngineStart();
                  }
                }
              } else {
                const smooth = pTotal * pTotal * (3 - 2 * pTotal);
                sim.player.x = cj.startX + (cj.doorX - cj.startX) * smooth;
                sim.player.y =
                  cj.startY +
                  (cj.doorY - cj.startY) * smooth +
                  Math.sin(pTotal * Math.PI) * 0.22;
                sim.player.z = cj.startZ + (cj.doorZ - cj.startZ) * smooth;
                sim.player.headingRad = cj.targetHeading;
                sim.player.walkCycleRad += dt * 10;
                if (pTotal >= 0.82 && !cj.doorSlammed) {
                  cj.doorSlammed = true;
                  audio.playCarDoorSlam();
                }
              }

              if (cj.elapsed >= cj.duration) {
                if (cj.mode === 'steal' || cj.mode === 'enter') {
                  sim.inVehicle = true;
                  sim.player.x = sim.car.x;
                  sim.player.y = sim.car.y;
                  sim.player.z = sim.car.z;
                  sim.player.headingRad = sim.car.headingRad;
                } else {
                  sim.player.x = cj.doorX;
                  sim.player.y = cj.doorY;
                  sim.player.z = cj.doorZ;
                  sim.player.grounded = true;
                }
                carjackRef.current = null;
                setCarjackBanner(null);
              }
            }
          }

          const originLatLng = isOpenWorld && activeSession
            ? activeSession.originLatLng
            : activeRoute!.originLatLng;
          const baseAltitudeM = isOpenWorld && activeSession
            ? activeSession.baseAltitudeM
            : activeRoute!.nodes[0]?.altitudeM ?? 0;

          const stepOut = activeInterior
            ? stepInteriorPlayerSim(
                sim,
                mergedInputs,
                activeInterior,
                dt,
                originLatLng,
                baseAltitudeM,
                savedOutsideRef.current
                  ? {
                      x: savedOutsideRef.current.doorX,
                      z: savedOutsideRef.current.doorZ,
                    }
                  : undefined
              )
            : isOpenWorld && activeSession && activeOpenWorld
              ? stepOpenWorldSim(
                  sim,
                  mergedInputs,
                  activeSession,
                  activeOpenWorld,
                  presetRef.current,
                  dt,
                  npcCtx ?? undefined,
                  weatherState.tireGripMult
                )
              : stepRouteSim(
                  sim,
                  mergedInputs,
                  activeRoute!,
                  presetRef.current,
                  dt,
                  npcCtx ?? undefined,
                  activeWorld ?? undefined,
                  weatherState.tireGripMult
                );

          const isRagdolling = sim.player.ragdollTimer > 0;
          const isFiring =
            !activeInterior &&
            !carjackRef.current &&
            !isRagdolling &&
            (Boolean(k.fire || t.fire) || tapFireFramesRef.current > 0);
          if (tapFireFramesRef.current > 0) {
            tapFireFramesRef.current -= 1;
          }

          let aimYawRad = focusHeading;
          let aimPitchRad = 0;
          if (cameraModeRef.current !== 'aerial') {
            const camDx = _camTargetPos.x - camera.position.x;
            const camDy = _camTargetPos.y - camera.position.y;
            const camDz = _camTargetPos.z - camera.position.z;
            const horizCam = Math.hypot(camDx, camDz);
            if (horizCam > 0.25) {
              aimYawRad = Math.atan2(camDx, -camDz);
              aimPitchRad = Math.max(
                -0.38,
                Math.min(0.42, Math.atan2(camDy, horizCam) + 0.04)
              );
            }
          }

          if (
            isFiring &&
            !sim.inVehicle &&
            weaponIdRef.current !== 'none'
          ) {
            sim.player.headingRad = aimYawRad;
          }

          // Update 3D Player Character transform + ragdoll tumble OR right-arm aim pose BEFORE weaponSys.update
          // so handFlash.getWorldPosition() reads the exact barrel world position.
          const isVaultingInside = Boolean(
            carjackRef.current &&
              carjackRef.current.mode !== 'exit' &&
              carjackRef.current.elapsed / carjackRef.current.duration > 0.92
          );
          playerRig.root.visible =
            Boolean(activeInterior) || (!sim.inVehicle && !isVaultingInside);
          if (playerRig.root.visible) {
            playerRig.root.position.set(sim.player.x, sim.player.y, sim.player.z);
            playerRig.root.rotation.set(0, -sim.player.headingRad, 0);
            playerRig.root.scale.setScalar(activeInterior ? 0.76 : 1.0);

            if (isRagdolling) {
              playerRig.ragdollPivot.rotation.set(
                sim.player.ragdollPitch,
                sim.player.ragdollYaw,
                sim.player.ragdollRoll
              );
              const lieFlatSink = sim.player.grounded
                ? -0.52 *
                  Math.max(
                    Math.abs(Math.sin(sim.player.ragdollPitch)),
                    Math.abs(Math.sin(sim.player.ragdollRoll))
                  )
                : 0;
              playerRig.bodyGroup.position.set(0, lieFlatSink, 0);
              playerRig.bodyGroup.rotation.set(0, 0, 0);
              // Articulated ragdoll arm, elbow & leg physics driven by damped spring-pendulums
              playerRig.leftArmPivot.rotation.set(
                sim.player.leftShoulderPitch,
                0,
                sim.player.leftShoulderRoll
              );
              playerRig.leftElbowPivot.rotation.set(sim.player.leftElbowFlex, 0, 0);
              playerRig.rightArmPivot.rotation.set(
                sim.player.rightShoulderPitch,
                0,
                sim.player.rightShoulderRoll
              );
              playerRig.rightElbowPivot.rotation.set(sim.player.rightElbowFlex, 0, 0);
              playerRig.leftLegPivot.rotation.set(sim.player.leftHipPitch, 0, 0);
              playerRig.rightLegPivot.rotation.set(sim.player.rightHipPitch, 0, 0);
              playerRig.rightHandMount.rotation.set(0, 0, 0);
            } else {
              playerRig.ragdollPivot.rotation.set(0, 0, 0);
              const footSpeed = Math.hypot(sim.player.vx, sim.player.vz);
              const isAnimWalking = Boolean(carjackRef.current);
              const strideBob =
                sim.player.grounded || isAnimWalking
                  ? footSpeed > 0.3 || isAnimWalking
                    ? Math.abs(Math.sin(sim.player.walkCycleRad)) * 0.09
                    : Math.sin(elapsed * 2.5) * 0.02
                  : 0;
              const forwardLean = sim.player.grounded
                ? -Math.min(0.2, footSpeed * 0.016)
                : -0.09;
              playerRig.bodyGroup.position.set(0, strideBob, 0);
              playerRig.bodyGroup.rotation.set(forwardLean, 0, 0);

              const swingAmp =
                footSpeed > 0.3 || isAnimWalking
                  ? Math.min(0.68, 0.28 + footSpeed * 0.04)
                  : 0;
              const swing = Math.sin(sim.player.walkCycleRad) * swingAmp;
              const elbowBend =
                footSpeed > 0.3 || isAnimWalking
                  ? -Math.max(0.14, Math.abs(swing) * 0.55)
                  : -0.08;

              playerRig.leftArmPivot.rotation.set(-swing, 0, 0.04);
              playerRig.leftElbowPivot.rotation.set(elbowBend, 0, 0);
              playerRig.leftLegPivot.rotation.set(swing * 0.88, 0, 0);
              playerRig.rightLegPivot.rotation.set(-swing * 0.88, 0, 0);

              if (!carjackRef.current) {
                const armTargetRotX =
                  weaponIdRef.current !== 'none'
                    ? 0.98 + aimPitchRad * 0.55
                    : swing;
                playerRig.rightArmPivot.rotation.x +=
                  (armTargetRotX - playerRig.rightArmPivot.rotation.x) *
                  (1 - Math.exp(-16 * dt));
                playerRig.rightArmPivot.rotation.z = -0.04;
                playerRig.rightElbowPivot.rotation.set(
                  weaponIdRef.current !== 'none' ? -0.35 : elbowBend,
                  0,
                  0
                );
              }
              playerRig.rightHandMount.rotation.x =
                weaponIdRef.current !== 'none' && !carjackRef.current
                  ? -playerRig.rightArmPivot.rotation.x -
                    playerRig.rightElbowPivot.rotation.x -
                    forwardLean +
                    aimPitchRad
                  : 0;
            }
          }

          const weaponEvents = weaponSys.update({
            dt,
            firing: isFiring,
            inVehicle: sim.inVehicle,
            playerX: sim.player.x,
            playerY: sim.player.y,
            playerZ: sim.player.z,
            playerHeadingRad: sim.player.headingRad,
            carX: sim.car.x,
            carY: sim.car.y,
            carZ: sim.car.z,
            carHeadingRad: sim.car.headingRad,
            aimYawRad,
            aimPitchRad,
            groundHeightAt: (gx, gz) => {
              if (activeInterior) {
                return activeInterior.groundHeightAt(gx, gz, sim.player.y);
              }
              if (isOpenWorld && activeOpenWorld) {
                return activeOpenWorld.groundHeightAt(gx, gz);
              }
              if (activeWorld) {
                return activeWorld.groundHeightAt(gx, gz);
              }
              if (activeRoute) {
                return sampleRouteAtPosition(
                  gx,
                  gz,
                  activeRoute.nodes,
                  sim.car.nearestNodeIdx
                ).projY;
              }
              return 0;
            },
            resolveWorldCollision: activeInterior
              ? undefined
              : isOpenWorld
                ? activeOpenWorld?.resolveCollision
                : activeWorld?.resolveCollision,
            npcSystem: npcCtx,
          });

          if (weaponEvents.firedWeapon) {
            audio.playGunshot(weaponEvents.firedWeapon);
          }
          if (weaponEvents.exploded) {
            audio.playExplosion();
            sim.car.shakeIntensity = Math.max(sim.car.shakeIntensity, 0.36);
          }
          if (weaponEvents.scoreGained > 0) {
            sim.car.totalScore += weaponEvents.scoreGained;
          }

          if (stepOut.impactStrength > 0.12) {
            audio.playImpact(stepOut.impactStrength);
          }
          if (stepOut.collectedLandmark) {
            audio.playCheckpoint();
            if (isOpenWorld && activeOpenWorld && activeSession) {
              activeOpenWorld.syncLandmarks(activeSession.landmarks);
            } else if (activeWorld && activeRoute) {
              for (const gate of activeWorld.landmarkGates) {
                if (
                  activeRoute.landmarks.find((l) => l.id === gate.landmarkId)
                    ?.collected
                ) {
                  gate.ringMat.color.setHex(0x10b981);
                  gate.ringMat.emissive.setHex(0x34d399);
                  gate.ringMat.emissiveIntensity = 0.6;
                }
              }
            }
          }
          if (stepOut.justFinished) {
            audio.playFinishFanfare();
            onFinishRef.current(stepOut.telemetry);
          }

          if (sim.inVehicle) {
            audio.updateTelemetry(
              stepOut.telemetry.rpm,
              stepOut.telemetry.throttle,
              stepOut.telemetry.isDrifting,
              stepOut.telemetry.driftAngleDeg,
              stepOut.telemetry.speedKmh,
              true
            );
          } else {
            audio.updateTelemetry(950, 0, false, 0, 0, false);
          }

          carRig.tailLightMat.emissiveIntensity =
            sim.inVehicle &&
            (stepOut.telemetry.brake > 0 || mergedInputs.handbrake)
              ? 4.2
              : sim.inVehicle
                ? 1.2
                : 0.35;

          if (foodToastTimerRef.current > 0) {
            foodToastTimerRef.current = Math.max(0, foodToastTimerRef.current - dt);
          }
          stepOut.telemetry.weaponId = weaponIdRef.current;
          stepOut.telemetry.activeWeather = weatherState.condition;
          stepOut.telemetry.nearDriveThru = Boolean(
            !activeInterior &&
              sim.inVehicle &&
              isOpenWorld &&
              activeOpenWorld?.getNearestDriveThru(sim.car.x, sim.car.z, 7.2)
          );
          stepOut.telemetry.nearFoodCounter = Boolean(
            activeInterior?.isAtFoodCounter?.(sim.player.x, sim.player.y, sim.player.z)
          );
          stepOut.telemetry.foodToast =
            foodToastTimerRef.current > 0 ? foodToastMsgRef.current : null;

          hudEmitAcc += dt;
          if (hudEmitAcc >= 0.05) {
            hudEmitAcc = 0;
            onTelemetryRef.current(stepOut.telemetry);
          }

          if (
            sim.inVehicle &&
            sim.car.isDrifting &&
            stepOut.telemetry.speedKmh > 25
          ) {
            skidEmitAcc += dt;
            if (skidEmitAcc >= 0.032) {
              skidEmitAcc = 0;
              const sinH = Math.sin(sim.car.headingRad);
              const cosH = Math.cos(sim.car.headingRad);
              const rearCx = sim.car.x - sinH * 1.34;
              const rearCz = sim.car.z + cosH * 1.34;
              for (const side of [-0.94, 0.94]) {
                const wx = rearCx + cosH * side;
                const wz = rearCz + sinH * side;

                const sp = smokePool[smokeCursor];
                smokeCursor = (smokeCursor + 1) % SMOKE_COUNT;
                sp.active = true;
                sp.x = wx;
                sp.y = sim.car.y + 0.25;
                sp.z = wz;
                sp.vx = (Math.random() - 0.5) * 1.4;
                sp.vy = 1.1 + Math.random() * 0.9;
                sp.vz = (Math.random() - 0.5) * 1.4;
                sp.age = 0;
                sp.life = 0.55 + Math.random() * 0.25;
                sp.scale = 0.55;

                const sk = skidPool[skidCursor];
                skidCursor = (skidCursor + 1) % SKID_COUNT;
                sk.x = wx;
                sk.y = sim.car.y + 0.03;
                sk.z = wz;
                sk.headingRad = sim.car.headingRad;
                sk.alpha = 1;
              }
            }
          }
        } else {
          audio.updateTelemetry(950, 0, false, 0, 0, false);
        }

        // Update 3D Hero Car transform (always present in the world)
        carRig.root.position.set(sim.car.x, sim.car.y, sim.car.z);
        carRig.root.rotation.set(0, -sim.car.headingRad, 0);
        carRig.chassisGroup.rotation.set(sim.car.pitchRad, 0, sim.car.rollRad);
        carRig.frontLeftSteer.rotation.y = sim.car.steerAngle;
        carRig.frontRightSteer.rotation.y = sim.car.steerAngle;
        for (const ws of carRig.wheelSpins) {
          ws.rotation.x = -sim.car.wheelSpinRad;
        }

        const isNitroActive = sim.inVehicle && sim.car.boostTimer > 0;
        if (carRig.nitroJetsGroup) {
          carRig.nitroJetsGroup.visible = isNitroActive;
          if (isNitroActive) {
            const flickerX = 0.85 + Math.random() * 0.35;
            const flickerZ = 0.9 + Math.random() * 0.55;
            carRig.nitroJetsGroup.scale.set(flickerX, flickerX, flickerZ);
          }
        }

        const distToCar = Math.hypot(
          sim.player.x - sim.car.x,
          sim.player.z - sim.car.z
        );
        carRig.interactRing.visible =
          !activeInterior && !sim.inVehicle && distToCar <= 5.8;
        if (carRig.interactRing.visible) {
          carRig.interactRing.scale.setScalar(1 + Math.sin(elapsed * 4.5) * 0.06);
        }

        // Update 3D Player Character transform (visible whenever on foot)
        if (phaseRef.current !== 'playing') {
          playerRig.root.visible = Boolean(activeInterior) || !sim.inVehicle;
        }
        if (!sim.inVehicle && phaseRef.current !== 'playing') {
          playerRig.root.position.set(sim.player.x, sim.player.y, sim.player.z);
          playerRig.root.rotation.set(0, -sim.player.headingRad, 0);
          playerRig.root.scale.setScalar(activeInterior ? 0.76 : 1.0);
          playerRig.ragdollPivot.rotation.set(0, 0, 0);
          const idleBob = Math.sin(elapsed * 2.5) * 0.02;
          playerRig.bodyGroup.position.set(0, idleBob, 0);
          playerRig.bodyGroup.rotation.set(0, 0, 0);
          playerRig.leftArmPivot.rotation.set(0, 0, 0.04);
          playerRig.leftElbowPivot.rotation.set(-0.08, 0, 0);
          playerRig.leftLegPivot.rotation.set(0, 0, 0);
          playerRig.rightLegPivot.rotation.set(0, 0, 0);
          const titleArmRot = weaponIdRef.current !== 'none' ? 0.92 : 0;
          playerRig.rightArmPivot.rotation.x +=
            (titleArmRot - playerRig.rightArmPivot.rotation.x) *
            (1 - Math.exp(-12 * dt));
          playerRig.rightArmPivot.rotation.z = -0.04;
          playerRig.rightElbowPivot.rotation.set(
            weaponIdRef.current !== 'none' ? -0.32 : -0.08,
            0,
            0
          );
          playerRig.rightHandMount.rotation.x =
            weaponIdRef.current !== 'none'
              ? -playerRig.rightArmPivot.rotation.x -
                playerRig.rightElbowPivot.rotation.x
              : 0;
        }

        // Update pooled smoke particles
        let smokeDirty = false;
        for (let i = 0; i < SMOKE_COUNT; i++) {
          const sp = smokePool[i];
          if (!sp.active) continue;
          smokeDirty = true;
          sp.age += dt;
          if (sp.age >= sp.life) {
            sp.active = false;
            _dummyObj.position.set(0, -999, 0);
            _dummyObj.scale.setScalar(0.001);
          } else {
            sp.x += sp.vx * dt;
            sp.y += sp.vy * dt;
            sp.z += sp.vz * dt;
            const prog = sp.age / sp.life;
            const s = (0.6 + prog * 2.2) * (1 - prog * 0.45);
            _dummyObj.position.set(sp.x, sp.y, sp.z);
            _dummyObj.quaternion.copy(camera.quaternion);
            _dummyObj.scale.setScalar(Math.max(0.01, s));
          }
          _dummyObj.updateMatrix();
          smokeInst.setMatrixAt(i, _dummyObj.matrix);
        }
        if (smokeDirty) smokeInst.instanceMatrix.needsUpdate = true;

        // Update skidmarks
        let skidDirty = false;
        for (let i = 0; i < SKID_COUNT; i++) {
          const sk = skidPool[i];
          if (sk.alpha <= 0) continue;
          skidDirty = true;
          _dummyObj.position.set(sk.x, sk.y, sk.z);
          _dummyObj.rotation.set(0, -sk.headingRad, 0);
          _dummyObj.scale.setScalar(1);
          _dummyObj.updateMatrix();
          skidInst.setMatrixAt(i, _dummyObj.matrix);
          sk.alpha = 0;
        }
        if (skidDirty) skidInst.instanceMatrix.needsUpdate = true;

        // Move directional shadow frustum with active subject
        const sunElevRad = (theme.sunElev * Math.PI) / 180;
        keyLight.position.set(
          focusX + 34,
          focusY + Math.sin(sunElevRad) * 62,
          focusZ + 24
        );
        keyLight.target.position.set(focusX, focusY, focusZ);
        keyLight.target.updateMatrixWorld();

        // Camera kinematics: follows either on-foot player or driven sports car
        const sinH = Math.sin(focusHeading);
        const cosH = Math.cos(focusHeading);
        const activeSpeedKmh = sim.inVehicle
          ? Math.hypot(sim.car.vx, sim.car.vz) * 3.6
          : Math.hypot(sim.player.vx, sim.player.vz) * 3.6;
        const speedZoom = sim.inVehicle
          ? Math.min(2.6, activeSpeedKmh * 0.012)
          : Math.min(0.9, activeSpeedKmh * 0.015);

        const orb = orbitStateRef.current;
        if (activeInterior) {
          if (cameraModeRef.current === 'aerial') {
            _desiredCamPos.set(
              sim.player.x * 0.45,
              24.0,
              sim.player.z * 0.45 + 16.5
            );
            _camLookAt.set(
              sim.player.x * 0.45,
              sim.player.y * 0.5,
              sim.player.z * 0.45
            );
          } else if (cameraModeRef.current === 'hood') {
            const eyeHeading = focusHeading + orb.hoodYawOffset;
            const eyeSin = Math.sin(eyeHeading);
            const eyeCos = Math.cos(eyeHeading);
            const eyeY = focusY + 1.32;
            _desiredCamPos.set(
              focusX + sinH * 0.24,
              eyeY,
              focusZ - cosH * 0.24
            );
            _camLookAt.set(
              focusX + eyeSin * 18,
              eyeY - 0.08 + Math.sin(orb.hoodPitchOffset) * 18,
              focusZ - eyeCos * 18
            );
          } else if (orb.customActive) {
            if (cameraModeRef.current === 'orbit' && dragPointerId === null) {
              orb.yaw += dt * 0.25;
            }
            const clampedDist = Math.min(11.5, Math.max(2.4, orb.dist));
            const cosP = Math.cos(orb.pitch);
            const sinP = Math.sin(orb.pitch);
            const lookY = focusY + 1.0;
            _desiredCamPos.set(
              focusX + Math.sin(orb.yaw) * cosP * clampedDist,
              lookY + sinP * clampedDist,
              focusZ + Math.cos(orb.yaw) * cosP * clampedDist
            );
            _camLookAt.set(focusX, lookY, focusZ);
          } else if (cameraModeRef.current === 'orbit') {
            orbitAngle += dt * 0.45;
            const dist = 4.8;
            _desiredCamPos.set(
              focusX + Math.sin(orbitAngle) * dist,
              focusY + 2.25,
              focusZ + Math.cos(orbitAngle) * dist
            );
            _camLookAt.set(focusX, focusY + 0.95, focusZ);
          } else {
            const chaseDist = 3.3;
            _desiredCamPos.set(
              focusX - sinH * chaseDist,
              focusY + 1.95,
              focusZ + cosH * chaseDist
            );
            _camLookAt.set(
              focusX + sinH * 4.2,
              focusY + 0.98,
              focusZ - cosH * 4.2
            );
          }
          activeInterior.clampCameraPos(
            _desiredCamPos,
            _camLookAt,
            sim.player.y,
            cameraModeRef.current === 'aerial'
          );
        } else if (carjackRef.current && cameraModeRef.current !== 'aerial') {
          const cj = carjackRef.current;
          const sideAngle = cj.targetHeading - 0.68;
          const dist = 4.6;
          _desiredCamPos.set(
            cj.doorX - Math.sin(sideAngle) * dist,
            Math.max(sim.car.y, cj.doorY) + 1.95,
            cj.doorZ + Math.cos(sideAngle) * dist
          );
          _camLookAt.set(
            (cj.doorX + cj.seatX) * 0.5,
            Math.max(sim.car.y, cj.doorY) + 1.15,
            (cj.doorZ + cj.seatZ) * 0.5
          );
        } else if (orb.customActive && cameraModeRef.current !== 'hood') {
          if (cameraModeRef.current === 'orbit' && dragPointerId === null) {
            orb.yaw += dt * 0.25;
          }
          const cosP = Math.cos(orb.pitch);
          const sinP = Math.sin(orb.pitch);
          const lookY = focusY + (sim.inVehicle ? 1.05 : 1.2);
          _desiredCamPos.set(
            focusX + Math.sin(orb.yaw) * cosP * orb.dist,
            lookY + sinP * orb.dist,
            focusZ + Math.cos(orb.yaw) * cosP * orb.dist
          );
          _camLookAt.set(focusX, lookY, focusZ);
        } else if (phaseRef.current === 'title') {
          orbitAngle += dt * 0.24;
          const midX = (sim.player.x + sim.car.x) * 0.5;
          const midZ = (sim.player.z + sim.car.z) * 0.5;
          _desiredCamPos.set(
            midX + Math.sin(orbitAngle) * 7.6,
            focusY + 2.65,
            midZ + Math.cos(orbitAngle) * 7.6
          );
          _camLookAt.set(midX, focusY + 1.0, midZ);
        } else if (cameraModeRef.current === 'hood') {
          const eyeHeading = focusHeading + orb.hoodYawOffset;
          const eyeSin = Math.sin(eyeHeading);
          const eyeCos = Math.cos(eyeHeading);
          const eyeY = focusY + (sim.inVehicle ? 1.32 : 1.75);
          _desiredCamPos.set(
            focusX + sinH * (sim.inVehicle ? 0.45 : 0.32),
            eyeY,
            focusZ - cosH * (sim.inVehicle ? 0.45 : 0.32)
          );
          _camLookAt.set(
            focusX + eyeSin * 28,
            eyeY - 0.15 + Math.sin(orb.hoodPitchOffset) * 28,
            focusZ - eyeCos * 28
          );
        } else if (cameraModeRef.current === 'orbit') {
          orbitAngle += dt * 0.45;
          const dist = sim.inVehicle ? 10.5 : 7.2;
          _desiredCamPos.set(
            focusX + Math.sin(orbitAngle) * dist,
            focusY + (sim.inVehicle ? 4.2 : 3.2),
            focusZ + Math.cos(orbitAngle) * dist
          );
          _camLookAt.set(focusX, focusY + 1.0, focusZ);
        } else if (cameraModeRef.current === 'aerial') {
          _desiredCamPos.set(
            focusX - sinH * 16,
            focusY + 26,
            focusZ + cosH * 16
          );
          _camLookAt.set(
            focusX + sinH * 12,
            focusY + 0.5,
            focusZ - cosH * 12
          );
        } else {
          const chaseDist = (sim.inVehicle ? 7.4 : 4.8) + speedZoom;
          _desiredCamPos.set(
            focusX - sinH * chaseDist,
            focusY + (sim.inVehicle ? 2.85 : 2.35) + speedZoom * 0.15,
            focusZ + cosH * chaseDist
          );
          _camLookAt.set(
            focusX + sinH * (sim.inVehicle ? 8.5 : 5.5),
            focusY + (sim.inVehicle ? 1.05 : 1.25),
            focusZ - cosH * (sim.inVehicle ? 8.5 : 5.5)
          );
        }

        const targetFov =
          cameraModeRef.current === 'hood'
            ? 70 + (isNitroActive ? 8 : 0)
            : activeInterior
              ? 70
              : 60 + Math.min(14, activeSpeedKmh * 0.065) + (isNitroActive ? 7.5 : 0);
        if (Math.abs(camera.fov - targetFov) > 0.05) {
          camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-6 * dt));
          camera.updateProjectionMatrix();
        }

        if (!currentCamInitialized) {
          camera.position.copy(_desiredCamPos);
          _camTargetPos.copy(_camLookAt);
          currentCamInitialized = true;
        } else {
          const camDamp =
            dragPointerId !== null
              ? 1 - Math.exp(-26 * dt)
              : cameraModeRef.current === 'hood'
                ? 1 - Math.exp(-32 * dt)
                : 1 - Math.exp(-9.5 * dt);
          camera.position.lerp(_desiredCamPos, camDamp);
          _camTargetPos.lerp(_camLookAt, 1 - Math.exp(-(dragPointerId !== null ? 26 : 14) * dt));
        }

        if (sim.car.shakeIntensity > 0.005) {
          camera.position.x +=
            (Math.random() - 0.5) * sim.car.shakeIntensity * 0.45;
          camera.position.y +=
            (Math.random() - 0.5) * sim.car.shakeIntensity * 0.35;
        }

        camera.lookAt(_camTargetPos);
      }

      if (multiplayerSync && simRef.current) {
        const sim = simRef.current;
        const speedKmh = sim.inVehicle
          ? Math.hypot(sim.car.vx, sim.car.vz) * 3.6
          : Math.hypot(sim.player.vx, sim.player.vz) * 3.6;
        const paintHexNum = parseInt(presetRef.current.paintHex.replace('#', ''), 16) || 0x3b82f6;
        const activeX = sim.inVehicle ? sim.car.x : sim.player.x;
        const activeY = sim.inVehicle ? sim.car.y : sim.player.y;
        const activeZ = sim.inVehicle ? sim.car.z : sim.player.z;
        const activeHeading = sim.inVehicle ? sim.car.headingRad : sim.player.headingRad;

        multiplayerSync.updateMyState({
          carVariant: presetRef.current.id,
          paintHex: paintHexNum,
          x: activeX,
          y: activeY,
          z: activeZ,
          headingRad: activeHeading,
          speedKmh,
          steerAngle: sim.car.steerAngle,
          wheelSpinRad: sim.car.wheelSpinRad,
          inVehicle: sim.inVehicle,
          isBoosting: Boolean(sim.inVehicle && sim.car.boostTimer > 0),
          score: sim.car.totalScore,
        });

        const insideBuilding = Boolean(interiorRef.current);
        const activePeers = insideBuilding ? [] : remotePeersDataRef.current;
        const activePeerIds = new Set(activePeers.map((p) => p.id));
        remotePeerMeshesRef.forEach((entry, id) => {
          if (!activePeerIds.has(id)) {
            disposeRemotePeerEntry(entry);
            remotePeerMeshesRef.delete(id);
          }
        });

        const lerpAlpha = 1 - Math.exp(-12 * dt);
        activePeers.forEach((peer) => {
          let entry = remotePeerMeshesRef.get(peer.id);
          if (!entry || entry.carVariant !== peer.carVariant) {
            if (entry) {
              disposeRemotePeerEntry(entry);
              remotePeerMeshesRef.delete(peer.id);
            }
            const peerPreset =
              VEHICLE_PRESETS[peer.carVariant as VehicleId] ?? presetRef.current;
            const remoteCar = createHeroCarRig(
              peerPreset,
              textures.contactShadowMap,
              isSoftwareGl
            );
            const remotePlayer = createPlayerCharacterRig(textures.contactShadowMap);
            const labelSprite = createDriverBadgeSprite(peer.name || 'Driver');
            scene.add(remoteCar.root);
            scene.add(remotePlayer.root);
            scene.add(labelSprite);
            entry = {
              carRig: remoteCar,
              playerRig: remotePlayer,
              labelSprite,
              labelName: peer.name || 'Driver',
              carVariant: peer.carVariant,
              curX: peer.x,
              curY: peer.y,
              curZ: peer.z,
              curHeading: peer.headingRad,
            };
            remotePeerMeshesRef.set(peer.id, entry);
          }

          if (peer.name && peer.name !== entry.labelName) {
            scene.remove(entry.labelSprite);
            const oldMat = entry.labelSprite.material as THREE.SpriteMaterial;
            oldMat.map?.dispose();
            oldMat.dispose();
            entry.labelSprite = createDriverBadgeSprite(peer.name);
            entry.labelName = peer.name;
            scene.add(entry.labelSprite);
          }

          entry.curX += (peer.x - entry.curX) * lerpAlpha;
          entry.curY += (peer.y - entry.curY) * lerpAlpha;
          entry.curZ += (peer.z - entry.curZ) * lerpAlpha;
          let headingDiff = peer.headingRad - entry.curHeading;
          while (headingDiff > Math.PI) headingDiff -= Math.PI * 2;
          while (headingDiff < -Math.PI) headingDiff += Math.PI * 2;
          entry.curHeading += headingDiff * lerpAlpha;

          entry.carRig.bodyPaintMat.color.setHex(peer.paintHex || 0x3b82f6);
          entry.carRig.root.position.set(entry.curX, entry.curY, entry.curZ);
          entry.carRig.root.rotation.set(0, -entry.curHeading, 0);
          entry.carRig.frontLeftSteer.rotation.y = peer.steerAngle || 0;
          entry.carRig.frontRightSteer.rotation.y = peer.steerAngle || 0;
          for (const ws of entry.carRig.wheelSpins) {
            ws.rotation.x = -(peer.wheelSpinRad || 0);
          }
          entry.carRig.nitroJetsGroup.visible = Boolean(peer.inVehicle && peer.isBoosting);
          entry.carRig.interactRing.visible = false;
          entry.carRig.root.visible = peer.inVehicle;

          entry.playerRig.root.position.set(entry.curX, entry.curY, entry.curZ);
          entry.playerRig.root.rotation.set(0, -entry.curHeading, 0);
          entry.playerRig.root.visible = !peer.inVehicle;

          entry.labelSprite.position.set(
            entry.curX,
            entry.curY + (peer.inVehicle ? 2.55 : 2.85),
            entry.curZ
          );
          entry.labelSprite.visible = true;
        });
      }

      if (viewModeRef.current === '3d') {
        renderer.render(scene, camera);

        if (isSoftwareGl) {
          afterDraw(tick);
        } else {
          frameId = requestAnimationFrame(tick);
        }
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    if (isSoftwareGl) {
      frameId = window.setTimeout(tick, 16);
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      multiplayerSync.disconnect();
      multiplayerSyncRef.current = null;
      remotePeerMeshesRef.forEach((entry) => {
        disposeRemotePeerEntry(entry);
      });
      remotePeerMeshesRef.clear();
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('resize', onResize);

      domEl.removeEventListener('pointerdown', onCanvasPointerDown);
      domEl.removeEventListener('pointermove', onCanvasPointerMove);
      domEl.removeEventListener('pointerup', onCanvasPointerUp);
      domEl.removeEventListener('pointercancel', onCanvasPointerUp);
      domEl.removeEventListener('wheel', onCanvasWheel);
      domEl.removeEventListener('dblclick', onCanvasDblClick);
      domEl.removeEventListener('contextmenu', onCanvasContextMenu);

      audio.dispose();
      carRig.dispose();
      playerRig.dispose();
      npcSys.dispose();
      npcSystemRef.current = null;
      weaponSys.dispose();
      weaponSystemRef.current = null;
      weatherSys.dispose();
      weatherSystemRef.current = null;
      worldRef.current?.dispose();
      openWorldRef.current?.dispose();
      interiorRef.current?.dispose();
      interiorRef.current = null;
      textures.dispose();
      smokeGeo.dispose();
      smokeMat.dispose();
      skidGeo.dispose();
      skidMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className={`fixed inset-0 w-screen h-screen overflow-hidden bg-slate-950 ${
        viewMode === 'streetview' ? 'opacity-0 pointer-events-none' : ''
      }`}
    >
      {/* Subtle 3D widescreen letterbox bars during live carjacking animation */}
      <div
        className={`pointer-events-none fixed top-0 left-0 right-0 bg-black transition-all duration-200 z-40 ${
          carjackBanner ? 'h-9' : 'h-0'
        }`}
      />
      <div
        className={`pointer-events-none fixed bottom-0 left-0 right-0 bg-black transition-all duration-200 z-40 flex items-center justify-center ${
          carjackBanner ? 'h-9' : 'h-0'
        }`}
      >
        {carjackBanner && (
          <span className="text-[11px] font-black tracking-widest text-amber-400 font-mono-num uppercase">
            {carjackBanner}
          </span>
        )}
      </div>
    </div>
  );
};
