import React, {useState} from 'react';
import {
  Award,
  Camera,
  ChevronDown,
  ChevronUp,
  Compass,
  Flag,
  MapPin,
  Mountain,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Sun,
  Moon,
  Sunset,
  Volume2,
  VolumeX,
  ArrowUp,
  CornerUpLeft,
  CornerUpRight,
  Box,
  Eye,
  Globe,
  Route,
  Car,
  Crosshair,
  Footprints,
  Home,
  DoorOpen,
  KeyRound,
  MessageSquare,
  CloudRain,
  CloudLightning,
  CloudFog,
  Snowflake,
  CloudSun,
  Zap,
  Utensils,
  Users,
  LogIn,
  LogOut,
} from 'lucide-react';
import type {NpcDialogueInfo} from '../game/npcSystem';
import type {MultiplayerSnapshotInfo} from '../services/multiplayerSync';
import {WEAPON_SPECS} from '../game/weaponSystem';
import type {
  CameraMode,
  ComputedDriveRoute,
  ControlInputs,
  DriveMode,
  GamePhase,
  OpenWorldSession,
  TimeOfDay,
  VehiclePreset,
  VehicleTelemetry,
  ViewMode,
  WeaponId,
  WeatherMode,
} from '../types/driving';

interface GameHudProps {
  phase: GamePhase;
  driveMode: DriveMode;
  viewMode: ViewMode;
  route: ComputedDriveRoute | null;
  openWorldSession: OpenWorldSession | null;
  isLoadingRoute: boolean;
  vehiclePreset: VehiclePreset;
  telemetry: VehicleTelemetry;
  cameraMode: CameraMode;
  timeOfDay: TimeOfDay;
  weatherMode: WeatherMode;
  muted: boolean;
  touchInputsRef: React.MutableRefObject<ControlInputs>;
  onStartDrive: () => void;
  onResumeDrive: () => void;
  onPauseDrive: () => void;
  onRestartDrive: () => void;
  onReturnTitle: () => void;
  onOpenPlanner: () => void;
  onSelectDriveMode: (mode: DriveMode) => void;
  onToggleVehicle: () => void;
  onSummonVehicle: () => void;
  onSelectViewMode: (mode: ViewMode) => void;
  onCycleCamera: () => void;
  onCycleTime: () => void;
  onCycleWeather: () => void;
  onToggleMute: () => void;
  npcDialogue: NpcDialogueInfo | null;
  onInteractNpc: () => void;
  onEnterHouse: () => void;
  onExitHouse: () => void;
  weaponId: WeaponId;
  onSelectWeapon: (id: WeaponId) => void;
  onOpenTerrainGenerator: () => void;
  multiplayerInfo: MultiplayerSnapshotInfo | null;
  multiplayerRoomId: string;
  onChangeMultiplayerRoom: (roomId: string) => void;
  onChangeDriverName: (name: string) => void;
  onMultiplayerSignIn: () => void;
  onMultiplayerSignOut: () => void;
}

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const ds = Math.floor((sec * 10) % 10);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${ds}`;
}

function formatMeters(m: number): string {
  if (m >= 1000) return `${(m / 1000).toFixed(2)} km`;
  return `${Math.round(m)} m`;
}

function ManeuverGlyph({maneuver}: {maneuver: string}) {
  const upper = maneuver.toUpperCase();
  if (upper.includes('LEFT')) {
    return <CornerUpLeft className="w-5 h-5 text-sky-400 shrink-0" />;
  }
  if (upper.includes('RIGHT')) {
    return <CornerUpRight className="w-5 h-5 text-sky-400 shrink-0" />;
  }
  return <ArrowUp className="w-5 h-5 text-sky-400 shrink-0" />;
}

export const GameHud: React.FC<GameHudProps> = ({
  phase,
  driveMode,
  viewMode,
  route,
  openWorldSession,
  isLoadingRoute,
  vehiclePreset,
  telemetry,
  cameraMode,
  timeOfDay,
  weatherMode,
  muted,
  touchInputsRef,
  onStartDrive,
  onResumeDrive,
  onPauseDrive,
  onRestartDrive,
  onReturnTitle,
  onOpenPlanner,
  onSelectDriveMode,
  onToggleVehicle,
  onSummonVehicle,
  onSelectViewMode,
  onCycleCamera,
  onCycleTime,
  onCycleWeather,
  onToggleMute,
  npcDialogue,
  onInteractNpc,
  onEnterHouse,
  onExitHouse,
  weaponId,
  onSelectWeapon,
  onOpenTerrainGenerator,
  multiplayerInfo,
  multiplayerRoomId,
  onChangeMultiplayerRoom,
  onChangeDriverName,
  onMultiplayerSignIn,
  onMultiplayerSignOut,
}) => {
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [multiplayerOpen, setMultiplayerOpen] = useState(false);
  const [roomInput, setRoomInput] = useState(multiplayerRoomId);
  const [nameInput, setNameInput] = useState(multiplayerInfo?.driverName ?? '');

  const setTouchKey = (key: keyof ControlInputs, val: boolean) => {
    touchInputsRef.current[key] = val;
  };

  const hasReadySession =
    driveMode === 'openworld' ? Boolean(openWorldSession) : Boolean(route);

  // TITLE SCREEN SHELL
  if (phase === 'title') {
    return (
      <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-6 md:p-10">
        {/* Top-Left Lockup over calm negative space */}
        <div className="max-w-lg space-y-4">
          <div className="pointer-events-auto inline-flex flex-col">
            <svg
              viewBox="0 0 380 68"
              className="w-72 md:w-96 h-auto drop-shadow-[0_4px_14px_rgba(0,0,0,0.85)]"
              aria-label="Apex Atlas"
            >
              <defs>
                <linearGradient id="atlasGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#38bdf8" />
                  <stop offset="55%" stopColor="#f8fafc" />
                  <stop offset="100%" stopColor="#fbbf24" />
                </linearGradient>
              </defs>
              <polygon
                points="6,52 24,14 42,14 24,52"
                fill="#38bdf8"
              />
              <polygon
                points="28,52 46,14 56,14 38,52"
                fill="#f59e0b"
              />
              <text
                x="68"
                y="45"
                fill="url(#atlasGrad)"
                fontFamily="Outfit, sans-serif"
                fontWeight="800"
                fontSize="40"
                letterSpacing="3"
              >
                APEX ATLAS
              </text>
              <text
                x="70"
                y="63"
                fill="#94a3b8"
                fontFamily="JetBrains Mono, monospace"
                fontWeight="600"
                fontSize="11"
                letterSpacing="2.4"
              >
                OPEN WORLD &amp; REAL-ROUTE SIMULATOR
              </text>
            </svg>
          </div>

          {/* Active Session Card */}
          <div className="pointer-events-auto rounded-xl border border-slate-700/90 bg-slate-950/90 p-4 shadow-2xl space-y-3">
            {/* Open World vs Route Sprint Mode Switcher */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onSelectDriveMode('openworld')}
                className={`flex items-center justify-center gap-2 px-3 py-2 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
                  driveMode === 'openworld'
                    ? 'border-emerald-400 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                }`}
              >
                <Globe className="w-3.5 h-3.5" />
                Open World
              </button>
              <button
                type="button"
                onClick={() => onSelectDriveMode('route')}
                className={`flex items-center justify-center gap-2 px-3 py-2 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
                  driveMode === 'route'
                    ? 'border-sky-400 bg-sky-500/15 text-sky-300'
                    : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                }`}
              >
                <Route className="w-3.5 h-3.5" />
                Route Sprint
              </button>
            </div>

            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-sky-400">
                  {driveMode === 'openworld'
                    ? 'Active Open World City'
                    : 'Active Google Maps Route'}
                </div>
                <div className="text-base font-bold text-slate-100 mt-0.5">
                  {isLoadingRoute
                    ? driveMode === 'openworld'
                      ? 'Spawning Open World & nearby places...'
                      : 'Fetching real route & elevation...'
                    : driveMode === 'openworld'
                      ? openWorldSession?.title ?? 'Ready to explore'
                      : route?.title ?? 'Ready to load route'}
                </div>
                {!isLoadingRoute && driveMode === 'openworld' && openWorldSession && (
                  <div className="text-xs text-slate-400 mt-0.5">
                    Spawn: {openWorldSession.originLabel}
                    {openWorldSession.worldSeed?.streetViewVerifiedCount
                      ? ' · Street View Grounded'
                      : ' · Walk, drive, or press F to steal traffic'}
                  </div>
                )}
                {!isLoadingRoute && driveMode === 'route' && route && (
                  <div className="text-xs text-slate-400 mt-0.5">
                    {route.originLabel} → {route.destinationLabel}
                  </div>
                )}
              </div>
              <span className="px-2.5 py-1 rounded-md text-[11px] font-bold uppercase tracking-wider border border-slate-700 bg-slate-900 text-slate-200 shrink-0 flex items-center gap-1.5">
                <Car className="w-3 h-3 text-amber-400" />
                {vehiclePreset.name.split(' ')[0]}
              </span>
            </div>

            {driveMode === 'openworld' && openWorldSession && !isLoadingRoute && (
              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-800/90 text-xs font-mono-num">
                <div>
                  <span className="text-[10px] text-slate-500 block">WORLD SEED</span>
                  <span className="text-emerald-300 font-bold">
                    {openWorldSession.worldSeed?.hasRealElevation
                      ? 'Satellite + Elev'
                      : '360° Procedural'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 block">ELEVATION</span>
                  <span className="text-amber-300 font-bold">
                    {Math.round(openWorldSession.baseAltitudeM)} m
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 block">NEARBY PLACES</span>
                  <span className="text-sky-300 font-bold">
                    {openWorldSession.landmarks.length} Live
                  </span>
                </div>
              </div>
            )}

            {driveMode === 'route' && route && !isLoadingRoute && (
              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-800/90 text-xs font-mono-num">
                <div>
                  <span className="text-[10px] text-slate-500 block">DISTANCE</span>
                  <span className="text-slate-100 font-bold">
                    {formatMeters(route.distanceMeters)}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 block">ELEV GAIN</span>
                  <span className="text-amber-300 font-bold">
                    +{Math.round(route.elevationGainM)} m
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 block">LANDMARKS</span>
                  <span className="text-emerald-300 font-bold">
                    {route.landmarks.length} Places
                  </span>
                </div>
              </div>
            )}

            {/* Visual Mode Switcher: 3D World vs Google Street View */}
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => onSelectViewMode('3d')}
                className={`flex items-center justify-center gap-2 px-3 py-2 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
                  viewMode === '3d'
                    ? 'border-sky-400 bg-sky-500/15 text-sky-300'
                    : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                }`}
              >
                <Box className="w-3.5 h-3.5" />
                3D World
              </button>
              <button
                type="button"
                onClick={() => onSelectViewMode('streetview')}
                className={`flex items-center justify-center gap-2 px-3 py-2 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
                  viewMode === 'streetview'
                    ? 'border-emerald-400 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                Google Street View
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                disabled={isLoadingRoute || !hasReadySession}
                onClick={onStartDrive}
                className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:bg-slate-700 disabled:text-slate-400 text-slate-950 font-extrabold text-sm tracking-wide transition-colors cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                {isLoadingRoute
                  ? 'Loading...'
                  : driveMode === 'openworld'
                    ? 'Enter Open World'
                    : 'Start Drive'}
              </button>
              <button
                type="button"
                onClick={onOpenPlanner}
                className="flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-100 font-semibold text-sm transition-colors cursor-pointer"
              >
                <Compass className="w-4 h-4 text-sky-400" />
                Cities &amp; Routes
              </button>
              <button
                type="button"
                onClick={onOpenTerrainGenerator}
                className="flex items-center gap-2 px-4 py-2.5 rounded-lg border border-teal-500/60 bg-teal-950/40 hover:bg-teal-900/50 text-teal-300 font-bold text-sm transition-colors cursor-pointer shadow-lg shadow-teal-950/40"
              >
                <Mountain className="w-4 h-4 text-teal-400" />
                Satellite Terrain
              </button>
              <button
                type="button"
                onClick={onToggleMute}
                aria-label="Toggle audio"
                className="p-2.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-300 transition-colors cursor-pointer"
              >
                {muted ? (
                  <VolumeX className="w-4 h-4" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </button>
            </div>

            {/* Multiplayer Title Card Row */}
            <div className="pt-2 border-t border-slate-800/90 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-slate-300">
                <Users className="w-3.5 h-3.5 text-sky-400" />
                {multiplayerInfo?.status === 'connected' ? (
                  <span>
                    Multiplayer Live ·{' '}
                    <strong className="text-emerald-300">
                      {multiplayerInfo.peers.length + 1} driver
                      {multiplayerInfo.peers.length === 0 ? '' : 's'}
                    </strong>{' '}
                    in <span className="font-mono-num text-sky-300">{multiplayerInfo.roomId}</span>
                  </span>
                ) : (
                  <span>Multiplayer Ready · Sign in with Google to sync live drivers</span>
                )}
              </div>
              {multiplayerInfo?.status === 'connected' || multiplayerInfo?.status === 'connecting' ? (
                <button
                  type="button"
                  onClick={onMultiplayerSignOut}
                  className="px-2.5 py-1 rounded-md border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-300 font-semibold cursor-pointer flex items-center gap-1"
                >
                  <LogOut className="w-3 h-3" />
                  Sign Out
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onMultiplayerSignIn}
                  className="px-3 py-1 rounded-md border border-sky-400/70 bg-sky-500/15 hover:bg-sky-500/25 text-sky-200 font-bold cursor-pointer flex items-center gap-1.5"
                >
                  <LogIn className="w-3 h-3" />
                  Join Multiplayer
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Bottom Single Control-Hint Line */}
        <div className="flex justify-center">
          <div className="pointer-events-auto px-4 py-2 rounded-lg border border-slate-800 bg-slate-950/90 text-xs font-mono-num text-slate-300 tracking-wide">
            WASD Move · Shift Free Nitro / Sprint · Space Handbrake/Jump · Drag Orbit · Click/J Fire · F Enter/Exit · E Talk · V Street View
          </div>
        </div>
      </div>
    );
  }

  // ACTIVE HUD + MODALS
  const rpmPct = Math.min(100, Math.max(8, (telemetry.rpm / 8200) * 100));
  const TimeIcon =
    timeOfDay === 'golden' ? Sunset : timeOfDay === 'daylight' ? Sun : Moon;
  const activeWeather = telemetry.activeWeather ?? 'clear';
  const WeatherIcon =
    activeWeather === 'storm'
      ? CloudLightning
      : activeWeather === 'rain'
        ? CloudRain
        : activeWeather === 'fog'
          ? CloudFog
          : activeWeather === 'snow'
            ? Snowflake
            : weatherMode === 'auto'
              ? CloudSun
              : Sun;
  const weatherLabel =
    weatherMode === 'auto' ? `Auto · ${activeWeather}` : weatherMode;
  const activeWeaponSpec = weaponId === 'none' ? null : WEAPON_SPECS[weaponId];

  return (
    <div className="pointer-events-none fixed inset-0 z-20">
      {/* Center Aiming Reticle when weapon equipped */}
      {phase === 'playing' && viewMode === '3d' && activeWeaponSpec && (
        <div className="pointer-events-none fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 opacity-75">
          <Crosshair
            className="w-6 h-6 drop-shadow-[0_0_6px_rgba(0,0,0,0.85)]"
            style={{color: activeWeaponSpec.accentHex}}
          />
        </div>
      )}
      {/* Top-Left: Real Navigation or Open World Nearest Place Compass */}
      <div className="fixed top-4 left-4 flex flex-col gap-2 max-w-sm">
        <div className="pointer-events-auto rounded-xl border border-slate-700/90 bg-slate-950/90 px-3.5 py-2.5 shadow-xl flex items-center gap-3">
          <ManeuverGlyph maneuver={telemetry.nextManeuver} />
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-mono-num font-bold text-sky-400">
              {telemetry.inHouse
                ? `${telemetry.activeHouseFloor ?? 1}F · ${telemetry.activeHouseRoom ?? 'Foyer'}`
                : driveMode === 'openworld'
                  ? telemetry.nearestPlaceName
                    ? `NEAREST PLACE · ${formatMeters(telemetry.nearestPlaceDistM)}`
                    : 'OPEN WORLD FREE ROAM'
                  : formatMeters(telemetry.nextStepDistM)}
            </div>
            <div className="text-xs font-semibold text-slate-100 truncate">
              {telemetry.currentInstruction}
            </div>
          </div>
        </div>

        {driveMode === 'route' ? (
          <div className="pointer-events-auto rounded-lg border border-slate-800 bg-slate-950/90 px-3 py-2 flex items-center gap-3">
            <Flag className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <div className="flex-1 h-1.5 rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-sky-400 transition-all duration-150"
                style={{width: `${telemetry.routeProgressPct}%`}}
              />
            </div>
            <span className="text-[11px] font-mono-num font-bold text-slate-200">
              {telemetry.routeProgressPct.toFixed(0)}%
            </span>
          </div>
        ) : (
          <div className="pointer-events-auto rounded-lg border border-slate-800 bg-slate-950/90 px-3 py-1.5 flex items-center justify-between gap-3 text-[11px] font-mono-num">
            <span className="text-emerald-400 font-bold flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5" />
              EXPLORED
            </span>
            <span className="text-slate-100 font-bold">
              {formatMeters(telemetry.totalDistanceExploredM)}
            </span>
          </div>
        )}
      </div>

      {/* Top-Right: Multiplayer, Terrain Generator & Telemetry Stats */}
      <div className="fixed top-4 right-4 flex items-center gap-2">
        <div className="relative pointer-events-auto">
          <button
            type="button"
            onClick={() => {
              if (!multiplayerOpen && multiplayerInfo?.driverName) {
                setNameInput(multiplayerInfo.driverName);
              }
              setRoomInput(multiplayerRoomId);
              setMultiplayerOpen((o) => !o);
            }}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold shadow-xl transition-colors cursor-pointer ${
              multiplayerInfo?.status === 'connected'
                ? 'border-emerald-500/70 bg-slate-950/92 hover:bg-emerald-950/80 text-emerald-300'
                : 'border-sky-500/70 bg-slate-950/92 hover:bg-sky-950/80 text-sky-300'
            }`}
            title="Multiplayer Lobby & Room Settings"
          >
            <Users className="w-3.5 h-3.5" />
            <span>
              {multiplayerInfo?.status === 'connected'
                ? `${multiplayerInfo.peers.length + 1} Live`
                : multiplayerInfo?.status === 'connecting'
                  ? 'Syncing...'
                  : 'Multiplayer'}
            </span>
          </button>

          {multiplayerOpen && (
            <div className="absolute right-0 top-full mt-2 w-80 rounded-xl border border-slate-700 bg-slate-950/95 p-3.5 shadow-2xl space-y-3 z-30">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-100">
                  <Users className="w-4 h-4 text-sky-400" />
                  <span>Live Multiplayer</span>
                </div>
                <span className="text-[11px] font-mono-num text-slate-400">
                  {multiplayerInfo?.status === 'connected'
                    ? `${multiplayerInfo.peers.length + 1} in room`
                    : 'Not signed in'}
                </span>
              </div>

              {multiplayerInfo?.errorMessage && (
                <div className="rounded-lg border border-rose-500/50 bg-rose-950/40 px-2.5 py-1.5 text-[11px] text-rose-200">
                  {multiplayerInfo.errorMessage}
                </div>
              )}

              {multiplayerInfo?.status === 'offline-auth' || !multiplayerInfo ? (
                <div className="space-y-2">
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    Sign in with Google to drive in real time alongside other players, show your custom paint/McDelivery car, and share rooms.
                  </p>
                  <button
                    type="button"
                    onClick={onMultiplayerSignIn}
                    className="w-full flex items-center justify-center gap-2 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-extrabold cursor-pointer transition-colors"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    Sign in with Google
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-[11px] bg-slate-900/90 border border-slate-800 rounded-lg px-2.5 py-1.5">
                    <span className="text-emerald-300 font-semibold truncate">
                      Signed in as {multiplayerInfo.driverName}
                    </span>
                    <button
                      type="button"
                      onClick={onMultiplayerSignOut}
                      className="text-slate-400 hover:text-rose-300 font-semibold flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <LogOut className="w-3 h-3" />
                      Out
                    </button>
                  </div>

                  {/* Driver Display Name */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (nameInput.trim()) onChangeDriverName(nameInput);
                    }}
                    className="flex gap-1.5"
                  >
                    <input
                      type="text"
                      maxLength={32}
                      value={nameInput}
                      onChange={(e) => setNameInput(e.target.value)}
                      placeholder="Driver name"
                      className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-900 text-xs text-slate-100 focus:outline-none focus:border-sky-400"
                    />
                    <button
                      type="submit"
                      className="px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 cursor-pointer"
                    >
                      Set
                    </button>
                  </form>

                  {/* Room Switcher */}
                  <div className="space-y-1.5">
                    <div className="flex gap-1 flex-wrap">
                      {['apex-global-room', 'mcdonalds-meet', 'drift-arena'].map(
                        (presetRoom) => (
                          <button
                            key={presetRoom}
                            type="button"
                            onClick={() => {
                              setRoomInput(presetRoom);
                              onChangeMultiplayerRoom(presetRoom);
                            }}
                            className={`px-2 py-1 rounded-md border text-[10px] font-mono-num font-bold cursor-pointer transition-colors ${
                              multiplayerRoomId === presetRoom
                                ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                                : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {presetRoom}
                          </button>
                        )
                      )}
                    </div>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (roomInput.trim()) onChangeMultiplayerRoom(roomInput);
                      }}
                      className="flex gap-1.5"
                    >
                      <input
                        type="text"
                        maxLength={48}
                        value={roomInput}
                        onChange={(e) => setRoomInput(e.target.value)}
                        placeholder="Custom room code"
                        className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-900 text-xs font-mono-num text-slate-100 focus:outline-none focus:border-sky-400"
                      />
                      <button
                        type="submit"
                        className="px-2.5 py-1.5 rounded-lg border border-sky-500/60 bg-sky-500/20 hover:bg-sky-500/30 text-xs font-bold text-sky-200 cursor-pointer"
                      >
                        Join
                      </button>
                    </form>
                  </div>

                  {/* Active Drivers List */}
                  <div className="border-t border-slate-800 pt-2 space-y-1 max-h-36 overflow-y-auto">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Drivers in {multiplayerInfo.roomId}
                    </div>
                    <div className="flex items-center justify-between text-[11px] bg-sky-500/10 border border-sky-500/30 rounded-md px-2 py-1">
                      <span className="font-bold text-sky-200 truncate">
                        {multiplayerInfo.driverName} (You)
                      </span>
                      <span className="font-mono-num text-slate-300">
                        {telemetry.speedKmh} km/h · {telemetry.totalScore} pts
                      </span>
                    </div>
                    {multiplayerInfo.peers.length === 0 ? (
                      <div className="text-[11px] text-slate-500 py-1">
                        No other drivers in this room yet. Open another tab or share the room code!
                      </div>
                    ) : (
                      multiplayerInfo.peers.map((peer) => (
                        <div
                          key={peer.id}
                          className="flex items-center justify-between text-[11px] bg-slate-900/70 border border-slate-800 rounded-md px-2 py-1"
                        >
                          <span className="font-semibold text-slate-200 truncate">
                            {peer.name}
                          </span>
                          <span className="font-mono-num text-slate-400">
                            {Math.round(peer.speedKmh)} km/h · {peer.score} pts
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onOpenTerrainGenerator}
          className="pointer-events-auto flex items-center gap-1.5 px-3 py-2 rounded-xl border border-teal-500/70 bg-slate-950/90 hover:bg-teal-950/80 text-teal-300 text-xs font-bold shadow-xl transition-colors cursor-pointer"
          title="Open Google Maps 3D Satellite Terrain Generator"
        >
          <Mountain className="w-3.5 h-3.5 text-teal-400" />
          <span className="hidden sm:inline">Terrain Generator</span>
        </button>
        <div className="pointer-events-auto rounded-xl border border-slate-700/90 bg-slate-950/90 px-3.5 py-2 shadow-xl flex items-center gap-4 text-xs font-mono-num">
          <div>
            <span className="text-[10px] text-slate-500 block">TIME</span>
            <span className="font-bold text-slate-100">
              {formatTime(telemetry.elapsedTimeS)}
            </span>
          </div>
          <div>
            <span className="text-[10px] text-slate-500 block">PLACES</span>
            <span className="font-bold text-emerald-400">
              {telemetry.landmarksCollected}/{telemetry.totalLandmarks}
            </span>
          </div>
          <div>
            <span className="text-[10px] text-slate-500 block">SCORE</span>
            <span className="font-bold text-amber-300">
              {telemetry.totalScore.toLocaleString()}
            </span>
          </div>
        </div>
      </div>

      {/* Vehicle Steal / Enter / Summon, McDonald's Order, House Entry/Exit & NPC Talk Action Prompt Bar */}
      {phase === 'playing' &&
        ((telemetry.inVehicle && telemetry.nearDriveThru) ||
          (!telemetry.inVehicle &&
            (telemetry.inHouse ||
              telemetry.nearHouseDoorLabel ||
              telemetry.nearNpcName ||
              telemetry.nearVehicle ||
              telemetry.stealableCarName ||
              telemetry.distanceToVehicleM > 8))) && (
          <div className="pointer-events-auto fixed bottom-24 left-1/2 -translate-x-1/2 z-20 flex flex-wrap items-center justify-center gap-2">
            {telemetry.inVehicle ? (
              telemetry.nearDriveThru && (
                <button
                  type="button"
                  onClick={onInteractNpc}
                  className="flex items-center gap-2 px-4 py-2 rounded-lg border-2 border-amber-400 bg-red-950/95 hover:bg-red-900 text-amber-300 text-xs font-extrabold shadow-2xl cursor-pointer transition-colors"
                >
                  <Utensils className="w-4 h-4 text-amber-400" />
                  <span>
                    Press E · Order McDonald&apos;s Drive-Thru (+350 + McNitro)
                  </span>
                </button>
              )
            ) : telemetry.inHouse ? (
              <>
                {telemetry.nearFoodCounter && (
                  <button
                    type="button"
                    onClick={onInteractNpc}
                    className="flex items-center gap-2 px-4 py-2 rounded-lg border-2 border-amber-400 bg-red-950/95 hover:bg-red-900 text-amber-300 text-xs font-extrabold shadow-2xl cursor-pointer transition-colors"
                  >
                    <Utensils className="w-4 h-4 text-amber-400" />
                    <span>
                      Press E · Order at McDonald&apos;s Counter (+250 PTS)
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onExitHouse}
                  className="flex items-center gap-2 px-4 py-2 rounded-lg border border-amber-400 bg-slate-950/95 hover:bg-amber-500/20 text-amber-300 text-xs font-bold shadow-2xl cursor-pointer transition-colors"
                >
                  <DoorOpen className="w-4 h-4 text-amber-400" />
                  <span>
                    {telemetry.nearHouseExit
                      ? 'Press E · Exit Building'
                      : 'Leave Building (or walk to welcome mat)'}
                  </span>
                </button>
              </>
            ) : (
              <>
                {telemetry.nearHouseDoorLabel && (
                  <button
                    type="button"
                    onClick={onEnterHouse}
                    className="flex items-center gap-2 px-4 py-2 rounded-lg border border-amber-400 bg-slate-950/95 hover:bg-amber-500/20 text-amber-300 text-xs font-bold shadow-2xl cursor-pointer transition-colors"
                  >
                    <Home className="w-4 h-4 text-amber-400" />
                    <span>Press E · Enter {telemetry.nearHouseDoorLabel}</span>
                  </button>
                )}

                {telemetry.nearNpcName && (
                  <button
                    type="button"
                    onClick={onInteractNpc}
                    className="flex items-center gap-2 px-4 py-2 rounded-lg border border-emerald-400 bg-slate-950/95 hover:bg-emerald-500/20 text-emerald-300 text-xs font-bold shadow-2xl cursor-pointer transition-colors"
                  >
                    <MessageSquare className="w-4 h-4 text-emerald-400" />
                    <span>Press E · Talk to {telemetry.nearNpcName}</span>
                  </button>
                )}

                {telemetry.stealableCarName && (
                  <button
                    type="button"
                    onClick={onToggleVehicle}
                    className="flex items-center gap-2 px-4 py-2 rounded-lg border border-rose-400 bg-slate-950/95 hover:bg-rose-500/20 text-rose-300 text-xs font-bold shadow-2xl cursor-pointer transition-colors"
                  >
                    <Car className="w-4 h-4 text-amber-400" />
                    <span>Press F · Steal {telemetry.stealableCarName}</span>
                  </button>
                )}

                {telemetry.nearVehicle && !telemetry.stealableCarName && (
                  <button
                    type="button"
                    onClick={onToggleVehicle}
                    className="flex items-center gap-2 px-4 py-2 rounded-lg border border-sky-400 bg-slate-950/95 hover:bg-sky-500/20 text-sky-300 text-xs font-bold shadow-2xl cursor-pointer transition-colors"
                  >
                    <KeyRound className="w-4 h-4 text-amber-400" />
                    <span>Press F · Enter {vehiclePreset.name}</span>
                  </button>
                )}

                {!telemetry.nearVehicle &&
                  !telemetry.stealableCarName &&
                  telemetry.distanceToVehicleM > 8 && (
                    <button
                      type="button"
                      onClick={onSummonVehicle}
                      className="flex items-center gap-2 px-3.5 py-1.5 rounded-lg border border-amber-500/60 bg-slate-950/90 hover:bg-amber-500/20 text-amber-300 text-xs font-semibold shadow-xl cursor-pointer transition-colors"
                    >
                      <Car className="w-3.5 h-3.5" />
                      <span>
                        Press G · Summon Car (
                        {formatMeters(telemetry.distanceToVehicleM)} away)
                      </span>
                    </button>
                  )}
              </>
            )}
          </div>
        )}

      {/* Landmark Discovery Notification Banner */}
      {telemetry.lastLandmarkToast && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 rounded-lg border border-emerald-500/60 bg-slate-950/95 px-4 py-2 shadow-2xl flex items-center gap-2.5">
          <MapPin className="w-4 h-4 text-emerald-400" />
          <span className="text-xs font-bold text-slate-100">
            Discovered {telemetry.lastLandmarkToast}
          </span>
          <span className="text-xs font-mono-num font-bold text-emerald-400">
            +500 NITRO
          </span>
        </div>
      )}

      {/* McDonald's Order Toast Banner */}
      {telemetry.foodToast && (
        <div
          className={`fixed left-1/2 -translate-x-1/2 rounded-lg border-2 border-amber-400 bg-red-950/95 px-4 py-2 shadow-2xl flex items-center gap-2.5 ${
            telemetry.lastLandmarkToast ? 'top-32' : 'top-20'
          }`}
        >
          <Utensils className="w-4 h-4 text-amber-400" />
          <span className="text-xs font-extrabold text-amber-200">
            {telemetry.foodToast}
          </span>
        </div>
      )}

      {/* NPC Dialogue Toast */}
      {npcDialogue && (
        <div
          className={`fixed left-1/2 -translate-x-1/2 max-w-md rounded-xl border border-sky-400/70 bg-slate-950/95 px-4 py-2.5 shadow-2xl flex items-start gap-2.5 ${
            telemetry.lastLandmarkToast && telemetry.foodToast
              ? 'top-44'
              : telemetry.lastLandmarkToast || telemetry.foodToast
                ? 'top-32'
                : 'top-20'
          }`}
        >
          <MessageSquare className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
          <div className="text-xs leading-relaxed">
            <span className="font-bold text-sky-300">{npcDialogue.name}: </span>
            <span className="text-slate-100">{npcDialogue.line}</span>
          </div>
        </div>
      )}

      {/* Bottom-Right: Speedometer / On-Foot Telemetry Cluster */}
      <div className="fixed bottom-4 right-4 pointer-events-auto rounded-xl border border-slate-700/90 bg-slate-950/92 px-4 py-3 shadow-2xl w-56">
        {telemetry.inVehicle ? (
          <>
            <div className="flex items-baseline justify-between">
              <div>
                <span className="text-4xl font-extrabold font-mono-num tracking-tight text-slate-50">
                  {telemetry.speedKmh}
                </span>
                <span className="text-[11px] font-bold text-slate-400 ml-1.5">
                  KM/H
                </span>
              </div>
              <div className="text-right">
                <span className="text-[10px] text-slate-500 block">GEAR</span>
                <span className="text-xl font-extrabold font-mono-num text-amber-400">
                  {telemetry.gear === -1 ? 'R' : telemetry.gear}
                </span>
              </div>
            </div>

            <div className="mt-2 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
              <div
                className={`h-full transition-all duration-75 ${
                  rpmPct > 84 ? 'bg-rose-500' : 'bg-sky-400'
                }`}
                style={{width: `${rpmPct}%`}}
              />
            </div>

            {/* Free Nitro Gauge & Indicator */}
            <div className="mt-2 flex items-center justify-between text-[10px] font-mono-num font-bold">
              <span className="flex items-center gap-1 text-cyan-400">
                <Zap className="w-3 h-3 text-cyan-400" />
                <span>NITRO</span>
              </span>
              <span
                className={`px-1.5 py-0.5 rounded text-[9px] uppercase tracking-wider font-extrabold transition-colors ${
                  telemetry.isBoosting
                    ? 'bg-cyan-400/25 text-cyan-200 border border-cyan-400/50 shadow-[0_0_8px_rgba(6,182,212,0.6)] animate-pulse'
                    : 'bg-slate-800 text-slate-400 border border-transparent'
                }`}
              >
                {telemetry.isBoosting ? '⚡ BOOSTING' : 'HOLD SHIFT'}
              </span>
            </div>
            <div className="mt-1 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
              <div
                className={`h-full transition-all duration-75 ${
                  telemetry.isBoosting
                    ? 'bg-gradient-to-r from-cyan-400 via-sky-300 to-white shadow-[0_0_8px_rgba(6,182,212,0.8)]'
                    : 'bg-cyan-600/40'
                }`}
                style={{width: '100%'}}
              />
            </div>

            <div className="mt-2 flex items-center justify-between text-[11px] font-mono-num text-slate-300">
              <div className="flex items-center gap-1">
                <Mountain className="w-3.5 h-3.5 text-slate-400" />
                <span>{telemetry.altitudeM}m</span>
                {driveMode === 'route' && (
                  <span
                    className={
                      telemetry.gradePct > 1.5
                        ? 'text-amber-400'
                        : telemetry.gradePct < -1.5
                          ? 'text-emerald-400'
                          : 'text-slate-400'
                    }
                  >
                    ({telemetry.gradePct > 0 ? '+' : ''}
                    {telemetry.gradePct.toFixed(1)}%)
                  </span>
                )}
              </div>
              {telemetry.handbrake ? (
                <span className="text-rose-400 font-bold">
                  {telemetry.isDrifting ? `HB DRIFT ${telemetry.driftAngleDeg}°` : 'HANDBRAKE'}
                </span>
              ) : telemetry.isDrifting ? (
                <span className="text-amber-400 font-bold">
                  DRIFT {telemetry.driftAngleDeg}°
                </span>
              ) : (
                <span className="text-amber-400 uppercase font-bold">
                  DRIVING
                </span>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="flex items-baseline justify-between">
              <div>
                <span className="text-3xl font-extrabold font-mono-num tracking-tight text-slate-50">
                  {telemetry.speedKmh}
                </span>
                <span className="text-[11px] font-bold text-slate-400 ml-1.5">
                  KM/H
                </span>
              </div>
              <div className="text-right">
                <span className="text-[10px] text-slate-500 block">STATE</span>
                <span
                  className={`text-xs font-extrabold font-mono-num uppercase ${
                    telemetry.isRagdolling ? 'text-rose-400' : 'text-sky-400'
                  }`}
                >
                  {telemetry.isRagdolling
                    ? 'RAGDOLL'
                    : telemetry.isJumping
                      ? 'AIR'
                      : telemetry.isSprinting
                        ? 'SPRINT'
                        : telemetry.speedKmh > 1
                          ? 'WALK'
                          : 'IDLE'}
                </span>
              </div>
            </div>

            <div className="mt-2.5 flex items-center justify-between text-[11px] font-mono-num text-slate-300 border-t border-slate-800 pt-2">
              <div className="flex items-center gap-1">
                <Mountain className="w-3.5 h-3.5 text-slate-400" />
                <span>{telemetry.altitudeM}m</span>
              </div>
              <span className="text-slate-400 flex items-center gap-1">
                <Footprints className="w-3.5 h-3.5 text-sky-400" />
                Car {formatMeters(telemetry.distanceToVehicleM)}
              </span>
            </div>
          </>
        )}

        {/* Weapon Loadout Strip + Fire Trigger */}
        <div className="mt-2.5 pt-2 border-t border-slate-800 space-y-1.5">
          <div className="grid grid-cols-4 gap-1 text-[10px] font-mono-num font-bold">
            {(
              [
                ['blaster', '1 PSTL'],
                ['smg', '2 SMG'],
                ['launcher', '3 PLSM'],
                ['none', '0 OFF'],
              ] as Array<[WeaponId, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => onSelectWeapon(id)}
                className={`py-1 rounded border text-center cursor-pointer transition-colors ${
                  weaponId === id
                    ? id === 'launcher'
                      ? 'border-rose-400 bg-rose-500/20 text-rose-200'
                      : id === 'smg'
                        ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                        : id === 'blaster'
                          ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                          : 'border-slate-500 bg-slate-800 text-slate-200'
                    : 'border-slate-800 bg-slate-900/70 text-slate-500 hover:text-slate-300'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {weaponId !== 'none' && (
            <button
              type="button"
              onPointerDown={() => setTouchKey('fire', true)}
              onPointerUp={() => setTouchKey('fire', false)}
              onPointerLeave={() => setTouchKey('fire', false)}
              onPointerCancel={() => setTouchKey('fire', false)}
              className="w-full py-1.5 rounded-lg border border-rose-500/60 bg-rose-500/15 hover:bg-rose-500/25 active:bg-rose-500 active:text-slate-950 text-rose-200 text-[11px] font-extrabold tracking-wider uppercase cursor-pointer select-none transition-colors"
            >
              Hold to Fire · {WEAPON_SPECS[weaponId].name} (J / Click)
            </button>
          )}
        </div>
      </div>

      {/* Bottom-Center Collapsible Control Dock */}
      <div className="fixed bottom-4 left-1/2 -translate-x-1/2 flex flex-col items-center">
        <button
          type="button"
          onClick={() => setDockCollapsed((c) => !c)}
          className="pointer-events-auto mb-1 px-3 py-1 rounded-t-lg border border-b-0 border-slate-700 bg-slate-950/90 text-[11px] font-semibold text-slate-300 hover:text-white flex items-center gap-1 cursor-pointer"
        >
          {dockCollapsed ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" /> Controls
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" /> Hide
            </>
          )}
        </button>

        {!dockCollapsed && (
          <div className="pointer-events-auto flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-700/90 bg-slate-950/92 shadow-2xl">
            {telemetry.inHouse ? (
              <button
                type="button"
                onClick={onExitHouse}
                title="Leave House"
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors bg-amber-500/20 text-amber-300 border border-amber-500/40"
              >
                <DoorOpen className="w-3.5 h-3.5" />
                <span>Leave House</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={
                  telemetry.inVehicle ||
                  telemetry.nearVehicle ||
                  Boolean(telemetry.stealableCarName)
                    ? onToggleVehicle
                    : onSummonVehicle
                }
                title={
                  telemetry.inVehicle
                    ? 'Exit Car (F)'
                    : telemetry.stealableCarName
                      ? `Steal ${telemetry.stealableCarName} (F)`
                      : telemetry.nearVehicle
                        ? 'Enter Car (F)'
                        : 'Summon Car (G)'
                }
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                  telemetry.inVehicle
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                    : telemetry.stealableCarName
                      ? 'bg-rose-500/20 text-rose-300 border border-rose-400/50'
                      : telemetry.nearVehicle
                        ? 'bg-sky-500/20 text-sky-300 border border-sky-400/50'
                        : 'hover:bg-slate-800 text-slate-200'
                }`}
              >
                <Car className="w-3.5 h-3.5" />
                <span>
                  {telemetry.inVehicle
                    ? 'Exit Car'
                    : telemetry.stealableCarName
                      ? 'Steal Car'
                      : telemetry.nearVehicle
                        ? 'Enter Car'
                        : 'Summon Car'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                onSelectViewMode(viewMode === '3d' ? 'streetview' : '3d')
              }
              title="Toggle Street View / 3D World (V)"
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                viewMode === 'streetview'
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : 'hover:bg-slate-800 text-slate-200'
              }`}
            >
              {viewMode === 'streetview' ? (
                <>
                  <Box className="w-3.5 h-3.5 text-sky-400" />
                  <span>3D View</span>
                </>
              ) : (
                <>
                  <Eye className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Street View</span>
                </>
              )}
            </button>
            {viewMode === '3d' && (
              <>
                <button
                  type="button"
                  onClick={onCycleCamera}
                  title="Cycle Camera (C) · Drag scene to orbit · Scroll to zoom · Double-click to reset"
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-xs font-semibold text-slate-200 cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5 text-sky-400" />
                  <span className="capitalize">{cameraMode}</span>
                </button>
                <button
                  type="button"
                  onClick={onCycleTime}
                  title="Cycle Atmosphere"
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-xs font-semibold text-slate-200 cursor-pointer"
                >
                  <TimeIcon className="w-3.5 h-3.5 text-amber-400" />
                  <span className="capitalize">{timeOfDay}</span>
                </button>
                <button
                  type="button"
                  onClick={onCycleWeather}
                  title="Cycle Dynamic Weather"
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-xs font-semibold text-slate-200 cursor-pointer"
                >
                  <WeatherIcon className="w-3.5 h-3.5 text-sky-300" />
                  <span className="capitalize">{weatherLabel}</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onOpenPlanner}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-xs font-semibold text-slate-200 cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-400" />
              <span>{driveMode === 'openworld' ? 'World' : 'Route'}</span>
            </button>
            <button
              type="button"
              onClick={onRestartDrive}
              title="Reset Position"
              className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-300 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onToggleMute}
              title="Toggle Sound"
              className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-300 cursor-pointer"
            >
              {muted ? (
                <VolumeX className="w-4 h-4" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              onClick={onPauseDrive}
              title="Pause (Esc)"
              className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-300 cursor-pointer"
            >
              <Pause className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* Touch Controls for Touch Devices */}
      <div className="md:hidden fixed bottom-44 left-4 right-4 flex justify-between pointer-events-none">
        <div className="pointer-events-auto flex gap-2">
          <button
            type="button"
            onPointerDown={() => setTouchKey('left', true)}
            onPointerUp={() => setTouchKey('left', false)}
            onPointerLeave={() => setTouchKey('left', false)}
            className="w-14 h-14 rounded-xl border border-slate-700 bg-slate-950/85 text-slate-100 font-bold text-lg active:bg-sky-500 active:text-slate-950"
          >
            ◀
          </button>
          <button
            type="button"
            onPointerDown={() => setTouchKey('right', true)}
            onPointerUp={() => setTouchKey('right', false)}
            onPointerLeave={() => setTouchKey('right', false)}
            className="w-14 h-14 rounded-xl border border-slate-700 bg-slate-950/85 text-slate-100 font-bold text-lg active:bg-sky-500 active:text-slate-950"
          >
            ▶
          </button>
        </div>
        <div className="pointer-events-auto flex gap-2">
          {telemetry.inVehicle ? (
            <>
              <button
                type="button"
                onPointerDown={() => setTouchKey('handbrake', true)}
                onPointerUp={() => setTouchKey('handbrake', false)}
                onPointerLeave={() => setTouchKey('handbrake', false)}
                className="px-3 h-14 rounded-xl border border-amber-500/60 bg-slate-950/85 text-amber-300 font-bold text-xs uppercase"
              >
                Drift
              </button>
              <button
                type="button"
                onPointerDown={() => setTouchKey('backward', true)}
                onPointerUp={() => setTouchKey('backward', false)}
                onPointerLeave={() => setTouchKey('backward', false)}
                className="px-3 h-14 rounded-xl border border-rose-500/60 bg-slate-950/85 text-rose-300 font-bold text-xs uppercase"
              >
                Brk
              </button>
              <button
                type="button"
                onPointerDown={() => {
                  setTouchKey('forward', true);
                  setTouchKey('boost', true);
                  setTouchKey('sprint', true);
                }}
                onPointerUp={() => {
                  setTouchKey('boost', false);
                  setTouchKey('sprint', false);
                }}
                onPointerLeave={() => {
                  setTouchKey('boost', false);
                  setTouchKey('sprint', false);
                }}
                className={`px-3 h-14 rounded-xl border font-bold text-xs uppercase cursor-pointer select-none transition-colors ${
                  telemetry.isBoosting
                    ? 'border-cyan-400 bg-cyan-500/40 text-cyan-200 shadow-[0_0_12px_rgba(6,182,212,0.6)]'
                    : 'border-cyan-500/60 bg-cyan-950/70 text-cyan-300'
                }`}
              >
                ⚡ Nitro
              </button>
              <button
                type="button"
                onPointerDown={() => setTouchKey('forward', true)}
                onPointerUp={() => setTouchKey('forward', false)}
                onPointerLeave={() => setTouchKey('forward', false)}
                className="px-4 h-14 rounded-xl border border-sky-400/70 bg-sky-500/20 text-sky-300 font-bold text-xs uppercase"
              >
                Gas
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onPointerDown={() => setTouchKey('jump', true)}
                onPointerUp={() => setTouchKey('jump', false)}
                onPointerLeave={() => setTouchKey('jump', false)}
                className="px-3 h-14 rounded-xl border border-emerald-500/60 bg-slate-950/85 text-emerald-300 font-bold text-xs uppercase"
              >
                Jump
              </button>
              <button
                type="button"
                onPointerDown={() => {
                  setTouchKey('forward', true);
                  setTouchKey('sprint', true);
                }}
                onPointerUp={() => {
                  setTouchKey('forward', false);
                  setTouchKey('sprint', false);
                }}
                onPointerLeave={() => {
                  setTouchKey('forward', false);
                  setTouchKey('sprint', false);
                }}
                className="px-4 h-14 rounded-xl border border-sky-400/70 bg-sky-500/20 text-sky-300 font-bold text-xs uppercase"
              >
                Run
              </button>
            </>
          )}
        </div>
      </div>

      {/* PAUSE OR ROUTE COMPLETE MODAL */}
      {(phase === 'paused' || phase === 'finished') && (
        <div className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-slate-950/80 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl space-y-5">
            <div className="flex items-center gap-3">
              <div
                className={`w-11 h-11 rounded-xl flex items-center justify-center border ${
                  phase === 'finished'
                    ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-400'
                    : 'bg-sky-500/15 border-sky-400/40 text-sky-400'
                }`}
              >
                {phase === 'finished' ? (
                  <Award className="w-6 h-6" />
                ) : (
                  <Pause className="w-6 h-6" />
                )}
              </div>
              <div>
                <h2 className="text-xl font-extrabold text-slate-100">
                  {phase === 'finished'
                    ? 'Destination Reached!'
                    : driveMode === 'openworld'
                      ? 'Open World Paused'
                      : 'Paused'}
                </h2>
                <p className="text-xs text-slate-400">
                  {driveMode === 'openworld'
                    ? `${openWorldSession?.title ?? 'Open World'} · ${openWorldSession?.originLabel ?? ''}`
                    : `${route?.originLabel ?? ''} → ${route?.destinationLabel ?? ''}`}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-800 bg-slate-950 p-4 font-mono-num">
              <div>
                <span className="text-[10px] text-slate-500 block">TIME</span>
                <span className="text-base font-bold text-slate-100">
                  {formatTime(telemetry.elapsedTimeS)}
                </span>
              </div>
              <div>
                <span className="text-[10px] text-slate-500 block">
                  TOP SPEED
                </span>
                <span className="text-base font-bold text-sky-400">
                  {telemetry.topSpeedKmh} km/h
                </span>
              </div>
              <div>
                <span className="text-[10px] text-slate-500 block">
                  DRIFT SCORE
                </span>
                <span className="text-base font-bold text-amber-300">
                  {telemetry.driftScore.toLocaleString()}
                </span>
              </div>
              <div>
                <span className="text-[10px] text-slate-500 block">
                  PLACES DISCOVERED
                </span>
                <span className="text-base font-bold text-emerald-400">
                  {telemetry.landmarksCollected} / {telemetry.totalLandmarks}
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-2.5">
              {phase === 'paused' ? (
                <button
                  type="button"
                  onClick={onResumeDrive}
                  className="w-full py-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-extrabold text-sm cursor-pointer"
                >
                  Resume
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onRestartDrive}
                  className="w-full py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-sm cursor-pointer"
                >
                  Drive Route Again
                </button>
              )}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={onOpenPlanner}
                  className="py-2 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-100 font-semibold text-xs cursor-pointer"
                >
                  Change City / Route
                </button>
                <button
                  type="button"
                  onClick={onReturnTitle}
                  className="py-2 rounded-lg border border-slate-700 bg-slate-950 hover:bg-slate-800 text-slate-300 font-semibold text-xs cursor-pointer"
                >
                  Title Screen
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
