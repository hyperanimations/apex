export interface LatLngPoint {
  lat: number;
  lng: number;
}

export interface StreetViewFacadeSample {
  id: string;
  kind: 'building' | 'house';
  imageUrl: string;
  panoId: string;
  lat: number;
  lng: number;
  heading: number;
  description: string;
}

export interface WorldSeedBoundingBox {
  north: number;
  south: number;
  east: number;
  west: number;
  centerLat: number;
  centerLng: number;
  widthMeters: number;
  depthMeters: number;
}

export interface WorldSeedData {
  seedString: string;
  locationName: string;
  center: LatLngPoint;
  bounds: WorldSeedBoundingBox;
  satelliteImageUrl: string;
  gridResolution: number;
  heightGrid: Float32Array; // Relative elevations in meters centered near 0 at spawn
  minElevationM: number;
  maxElevationM: number;
  baseAltitudeM: number;
  hasRealElevation: boolean;
  streetViewVerifiedCount: number;
  streetViewFacades: StreetViewFacadeSample[];
}

export interface RouteNode {
  lat: number;
  lng: number;
  x: number; // East (meters) relative to route origin
  y: number; // Elevation (meters) relative to route start elevation
  z: number; // South (meters) in Three.js world space (-North)
  altitudeM: number; // Absolute elevation above sea level (meters)
  distanceFromStart: number; // Cumulative arc-length along route (meters)
  grade: number; // Longitudinal slope dy / ds
  tangentX: number; // Unit forward X
  tangentZ: number; // Unit forward Z
  headingRad: number; // Angle from +Z or compass heading (0 = North, PI/2 = East)
}

export interface NavigationStep {
  instruction: string;
  maneuver: string;
  distanceMeters: number;
  startDistanceM: number;
  endDistanceM: number;
}

export interface RoutePlaceLandmark {
  id: string;
  name: string;
  category: string;
  address: string;
  lat: number;
  lng: number;
  x: number;
  y: number;
  z: number;
  distanceAlongRoute: number;
  lateralOffset: number;
  collected: boolean;
}

export interface ComputedDriveRoute {
  id: string;
  title: string;
  subtitle: string;
  originLabel: string;
  destinationLabel: string;
  originLatLng: LatLngPoint;
  destinationLatLng: LatLngPoint;
  distanceMeters: number;
  durationMillis: number;
  minElevM: number;
  maxElevM: number;
  elevationGainM: number;
  nodes: RouteNode[];
  steps: NavigationStep[];
  landmarks: RoutePlaceLandmark[];
  rawPath: LatLngPoint[];
  worldSeed?: WorldSeedData;
}

export interface OpenWorldSession {
  id: string;
  title: string;
  subtitle: string;
  originLabel: string;
  originLatLng: LatLngPoint;
  baseAltitudeM: number;
  landmarks: RoutePlaceLandmark[];
  worldSeed?: WorldSeedData;
}

export type VehicleId = 'apex-gt' | 'rally-rs' | 'hyper-ev' | 'mcdelivery';
export type PlayerAvatarMode = 'glb' | 'car';
export type DriveMode = 'openworld' | 'route';

export interface VehiclePreset {
  id: VehicleId;
  name: string;
  tagline: string;
  paintHex: string;
  accentHex: string;
  caliperHex: string;
  massKg: number;
  peakForceN: number;
  maxSpeedKmh: number;
  dragCoeff: number;
  tireGrip: number; // Peak lateral friction coefficient
  driftGrip: number; // Rear grip under handbrake / slip
  steerSpeed: number; // Steering lock rate (rad/s)
  maxSteerAngle: number; // Max front wheel steer (radians)
  suspensionFreq: number;
}

export type GamePhase = 'title' | 'playing' | 'paused' | 'finished';
export type ViewMode = '3d' | 'streetview';
export type CameraMode = 'chase' | 'hood' | 'orbit' | 'aerial';
export type TimeOfDay = 'golden' | 'daylight' | 'midnight';
export type WeatherMode = 'auto' | 'clear' | 'rain' | 'storm' | 'fog' | 'snow';
export type WeatherCondition = 'clear' | 'rain' | 'storm' | 'fog' | 'snow';
export type WeaponId = 'none' | 'blaster' | 'smg' | 'launcher';
export type HouseLayoutMode = 'classic' | 'placeholder' | 'mcdonalds';

export interface HouseDoorPoint {
  id: string;
  label: string;
  doorX: number;
  doorY: number;
  doorZ: number;
  facingHeadingRad: number;
}

export interface VehicleTelemetry {
  inVehicle: boolean;
  nearVehicle: boolean;
  distanceToVehicleM: number;
  stealableCarName?: string | null;
  stealableCarVariant?: string | null;
  nearNpcName: string | null;
  nearNpcDistM: number;
  inHouse?: boolean;
  nearHouseDoorLabel?: string | null;
  nearHouseExit?: boolean;
  nearDriveThru?: boolean;
  nearFoodCounter?: boolean;
  foodToast?: string | null;
  activeHouseRoom?: string | null;
  activeHouseFloor?: number;
  activeWeather?: WeatherCondition;
  weaponId: WeaponId;
  isSprinting: boolean;
  isBoosting?: boolean;
  isJumping: boolean;
  isRagdolling?: boolean;
  carLat: number;
  carLng: number;
  speedKmh: number;
  topSpeedKmh: number;
  rpm: number;
  gear: number; // -1 = R, 1..6
  throttle: number;
  brake: number;
  handbrake: boolean;
  steerAngle: number;
  driftAngleDeg: number;
  isDrifting: boolean;
  driftScore: number;
  totalScore: number;
  distanceDrivenM: number;
  totalDistanceExploredM: number;
  routeProgressPct: number;
  lat: number;
  lng: number;
  headingDeg: number;
  altitudeM: number;
  gradePct: number;
  lateralOffsetM: number;
  currentInstruction: string;
  nextManeuver: string;
  nextStepDistM: number;
  nearestPlaceName: string | null;
  nearestPlaceDistM: number;
  landmarksCollected: number;
  totalLandmarks: number;
  lastLandmarkToast: string | null;
  elapsedTimeS: number;
  offRoadPenalty: boolean;
}

export interface ControlInputs {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  handbrake: boolean;
  boost: boolean;
  sprint: boolean;
  jump: boolean;
  fire?: boolean;
}

export interface CuratedPresetQuery {
  id: string;
  title: string;
  subtitle: string;
  regionTag: string;
  originQuery: string;
  destinationQuery: string;
}

export interface OpenWorldHubQuery {
  id: string;
  title: string;
  subtitle: string;
  regionTag: string;
  locationQuery: string;
}
