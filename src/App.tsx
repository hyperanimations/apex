import React, {useCallback, useEffect, useRef, useState} from 'react';
import {APIProvider, useMapsLibrary} from '@vis.gl/react-google-maps';
import {DrivingCanvas} from './components/DrivingCanvas';
import {GameHud} from './components/GameHud';
import {LiveGoogleMapHud} from './components/LiveGoogleMapHud';
import {RoutePlannerModal} from './components/RoutePlannerModal';
import {StreetViewDriveLayer} from './components/StreetViewDriveLayer';
import {TerrainGeneratorView} from './components/TerrainGeneratorView';
import {RadioWidget} from './components/RadioWidget';
import {GameRadioEngine} from './game/radioSystem';
import {haversineMeters} from './game/geoMath';
import type {FeaturedNpcRole, NpcDialogueInfo} from './game/npcSystem';
import {WEAPON_ORDER} from './game/weaponSystem';
import {VEHICLE_PRESETS} from './game/vehiclePresets';
import {
  CURATED_DRIVE_PRESETS,
  OPEN_WORLD_HUBS,
  fetchOpenWorldHub,
  fetchOpenWorldNearbyPlaces,
  fetchRealDriveRoute,
} from './services/googleMapsRoute';
import {
  signInWithGoogleForMultiplayer,
  signOutMultiplayer,
} from './services/firebase';
import {
  DEFAULT_MULTIPLAYER_ROOM,
  sanitizeRoomId,
  type MultiplayerSnapshotInfo,
} from './services/multiplayerSync';
import type {
  CameraMode,
  ComputedDriveRoute,
  ControlInputs,
  CuratedPresetQuery,
  DriveMode,
  GamePhase,
  HouseLayoutMode,
  LatLngPoint,
  OpenWorldHubQuery,
  OpenWorldSession,
  TimeOfDay,
  VehicleId,
  VehicleTelemetry,
  ViewMode,
  WeaponId,
  WeatherMode,
} from './types/driving';

const MAPS_API_KEY =
  import.meta.env.VITE_GOOGLE_MAPS_API_KEY ||
  (globalThis as {GOOGLE_MAPS_API_KEY?: string}).GOOGLE_MAPS_API_KEY ||
  (typeof __RUNTIME_MAPS_API_KEY__ !== 'undefined'
    ? __RUNTIME_MAPS_API_KEY__
    : '') ||
  '';

const CAMERA_MODES: CameraMode[] = ['chase', 'hood', 'orbit', 'aerial'];
const TIME_OF_DAYS: TimeOfDay[] = ['golden', 'daylight', 'midnight'];
const WEATHER_MODES: WeatherMode[] = [
  'auto',
  'clear',
  'rain',
  'storm',
  'fog',
  'snow',
];

function createTelemetryForRoute(
  route: ComputedDriveRoute | null
): VehicleTelemetry {
  const firstNode = route?.nodes[0];
  const firstStep = route?.steps[0];
  return {
    inVehicle: true,
    nearVehicle: false,
    distanceToVehicleM: 0,
    nearNpcName: null,
    nearNpcDistM: 0,
    stealableCarName: null,
    stealableCarVariant: null,
    weaponId: 'blaster',
    isSprinting: false,
    isBoosting: false,
    isJumping: false,
    isRagdolling: false,
    inHouse: false,
    nearHouseDoorLabel: null,
    nearHouseExit: false,
    activeHouseRoom: null,
    activeHouseFloor: 1,
    nearDriveThru: false,
    nearFoodCounter: false,
    foodToast: null,
    activeWeather: 'clear',
    carLat: firstNode?.lat ?? 37.7955,
    carLng: firstNode?.lng ?? -122.3937,
    speedKmh: 0,
    topSpeedKmh: 0,
    rpm: 950,
    gear: 1,
    throttle: 0,
    brake: 0,
    handbrake: false,
    steerAngle: 0,
    driftAngleDeg: 0,
    isDrifting: false,
    driftScore: 0,
    totalScore: 0,
    distanceDrivenM: 0,
    totalDistanceExploredM: 0,
    routeProgressPct: 0,
    lat: firstNode?.lat ?? 37.7955,
    lng: firstNode?.lng ?? -122.3937,
    headingDeg: firstNode ? (firstNode.headingRad * 180) / Math.PI : 0,
    altitudeM: firstNode ? Math.round(firstNode.altitudeM) : 0,
    gradePct: firstNode ? Number((firstNode.grade * 100).toFixed(1)) : 0,
    lateralOffsetM: 0,
    currentInstruction: firstStep?.instruction ?? 'Follow active route',
    nextManeuver: firstStep?.maneuver ?? 'STRAIGHT',
    nextStepDistM: firstStep?.distanceMeters ?? 0,
    nearestPlaceName: route?.landmarks[0]?.name ?? null,
    nearestPlaceDistM: 0,
    landmarksCollected: 0,
    totalLandmarks: route?.landmarks.length ?? 0,
    lastLandmarkToast: null,
    elapsedTimeS: 0,
    offRoadPenalty: false,
  };
}

function createTelemetryForOpenWorld(
  session: OpenWorldSession | null
): VehicleTelemetry {
  const firstPlace = session?.landmarks[0] ?? null;
  return {
    inVehicle: false,
    nearVehicle: true,
    distanceToVehicleM: 4,
    nearNpcName: null,
    nearNpcDistM: 0,
    stealableCarName: null,
    stealableCarVariant: null,
    weaponId: 'blaster',
    isSprinting: false,
    isBoosting: false,
    isJumping: false,
    isRagdolling: false,
    inHouse: false,
    nearHouseDoorLabel: null,
    nearHouseExit: false,
    activeHouseRoom: null,
    activeHouseFloor: 1,
    nearDriveThru: false,
    nearFoodCounter: false,
    foodToast: null,
    activeWeather: 'clear',
    carLat: session?.originLatLng.lat ?? 37.7955,
    carLng: session?.originLatLng.lng ?? -122.3937,
    speedKmh: 0,
    topSpeedKmh: 0,
    rpm: 0,
    gear: 1,
    throttle: 0,
    brake: 0,
    handbrake: false,
    steerAngle: 0,
    driftAngleDeg: 0,
    isDrifting: false,
    driftScore: 0,
    totalScore: 0,
    distanceDrivenM: 0,
    totalDistanceExploredM: 0,
    routeProgressPct: 0,
    lat: session?.originLatLng.lat ?? 37.7955,
    lng: session?.originLatLng.lng ?? -122.3937,
    headingDeg: 0,
    altitudeM: session ? Math.round(session.baseAltitudeM) : 0,
    gradePct: 0,
    lateralOffsetM: 0,
    currentInstruction: session
      ? `Open World · ${session.originLabel}`
      : 'Spawning Open World...',
    nextManeuver: 'STRAIGHT',
    nextStepDistM: firstPlace ? Math.round(firstPlace.distanceAlongRoute) : 0,
    nearestPlaceName: firstPlace?.name ?? null,
    nearestPlaceDistM: firstPlace
      ? Math.round(firstPlace.distanceAlongRoute)
      : 0,
    landmarksCollected: 0,
    totalLandmarks: session?.landmarks.length ?? 0,
    lastLandmarkToast: null,
    elapsedTimeS: 0,
    offRoadPenalty: false,
  };
}

const DrivingExperience: React.FC = () => {
  const routesLib = useMapsLibrary('routes');
  const elevationLib = useMapsLibrary('elevation');
  const placesLib = useMapsLibrary('places');
  const streetViewLib = useMapsLibrary('streetView');

  const [driveMode, setDriveMode] = useState<DriveMode>('openworld');
  const [phase, setPhase] = useState<GamePhase>('title');
  const [viewMode, setViewMode] = useState<ViewMode>('3d');
  const [activePresetId, setActivePresetId] = useState<string>(
    CURATED_DRIVE_PRESETS[0].id
  );
  const [activeHubId, setActiveHubId] = useState<string>(OPEN_WORLD_HUBS[0].id);
  const [selectedVehicleId, setSelectedVehicleId] =
    useState<VehicleId>('apex-gt');
  const [route, setRoute] = useState<ComputedDriveRoute | null>(null);
  const [openWorldSession, setOpenWorldSession] =
    useState<OpenWorldSession | null>(null);
  const [isLoadingRoute, setIsLoadingRoute] = useState<boolean>(true);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<VehicleTelemetry>(() =>
    createTelemetryForOpenWorld(null)
  );
  const [cameraMode, setCameraMode] = useState<CameraMode>('chase');
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>('golden');
  const [weatherMode, setWeatherMode] = useState<WeatherMode>('auto');
  const [muted, setMuted] = useState<boolean>(false);
  const [plannerOpen, setPlannerOpen] = useState<boolean>(false);
  const [terrainGeneratorOpen, setTerrainGeneratorOpen] =
    useState<boolean>(false);
  const [mapExpanded, setMapExpanded] = useState<boolean>(false);
  const [hudHidden, setHudHidden] = useState<boolean>(false);
  const [resetCounter, setResetCounter] = useState<number>(0);
  const [toggleVehicleCounter, setToggleVehicleCounter] = useState<number>(0);
  const [summonVehicleCounter, setSummonVehicleCounter] = useState<number>(0);
  const [npcsEnabled, setNpcsEnabled] = useState<boolean>(true);
  const [customMechaGlb, setCustomMechaGlb] = useState<{
    name: string;
    buffer: ArrayBuffer;
  } | null>(null);
  const [customPalmyGlb, setCustomPalmyGlb] = useState<{
    name: string;
    buffer: ArrayBuffer;
  } | null>(null);
  const [interactNpcCounter, setInteractNpcCounter] = useState<number>(0);
  const [exitHouseCounter, setExitHouseCounter] = useState<number>(0);
  const [houseLayoutMode, setHouseLayoutMode] =
    useState<HouseLayoutMode>('classic');
  const [npcDialogue, setNpcDialogue] = useState<NpcDialogueInfo | null>(null);
  const [weaponId, setWeaponId] = useState<WeaponId>('blaster');
  const [multiplayerRoomId, setMultiplayerRoomId] = useState<string>(
    DEFAULT_MULTIPLAYER_ROOM
  );
  const [multiplayerDriverName, setMultiplayerDriverName] = useState<string>('');
  const [multiplayerInfo, setMultiplayerInfo] =
    useState<MultiplayerSnapshotInfo | null>(null);
  const npcDialogueTimerRef = useRef<number | null>(null);

  const handleMultiplayerSignIn = useCallback(async () => {
    try {
      await signInWithGoogleForMultiplayer();
    } catch (err) {
      console.error('Multiplayer sign-in failed:', err);
    }
  }, []);

  const handleMultiplayerSignOut = useCallback(async () => {
    try {
      await signOutMultiplayer();
    } catch (err) {
      console.error('Multiplayer sign-out failed:', err);
    }
  }, []);

  const touchInputsRef = useRef<ControlInputs>({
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

  const initialHubTriggeredRef = useRef(false);
  const lastPlaceScanCenterRef = useRef<LatLngPoint | null>(null);
  const lastPlaceScanTimeRef = useRef<number>(0);
  const isScanningPlacesRef = useRef<boolean>(false);

  const loadOpenWorldHub = useCallback(
    async (
      params: {
        id: string;
        title: string;
        subtitle: string;
        location: string | LatLngPoint;
        originLabel: string;
        seedString?: string;
      },
      autoStartIfInGame: boolean
    ) => {
      if (!placesLib) return;
      setIsLoadingRoute(true);
      setRouteError(null);
      try {
        const session = await fetchOpenWorldHub({
          ...params,
          placesLib,
          elevationLib,
          streetViewLib,
          apiKey: MAPS_API_KEY,
        });
        lastPlaceScanCenterRef.current = session.originLatLng;
        lastPlaceScanTimeRef.current = performance.now();
        setActiveHubId(params.id);
        setDriveMode('openworld');
        setOpenWorldSession(session);
        setTelemetry(createTelemetryForOpenWorld(session));
        setMapExpanded(false);
        setResetCounter((c) => c + 1);
        setPlannerOpen(false);
        if (autoStartIfInGame) {
          setPhase('playing');
        }
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to load Open World location.';
        setRouteError(message);
      } finally {
        setIsLoadingRoute(false);
      }
    },
    [placesLib, elevationLib, streetViewLib]
  );

  const loadPresetRoute = useCallback(
    async (preset: CuratedPresetQuery, autoStartIfInGame: boolean) => {
      if (!routesLib) return;
      setIsLoadingRoute(true);
      setRouteError(null);
      try {
        const computed = await fetchRealDriveRoute({
          id: preset.id,
          title: preset.title,
          subtitle: preset.subtitle,
          origin: preset.originQuery,
          destination: preset.destinationQuery,
          originLabel: preset.originQuery.split(',')[0],
          destinationLabel: preset.destinationQuery.split(',')[0],
          routesLib,
          elevationLib,
          placesLib,
          streetViewLib,
          apiKey: MAPS_API_KEY,
        });
        setActivePresetId(preset.id);
        setDriveMode('route');
        setRoute(computed);
        setTelemetry(createTelemetryForRoute(computed));
        setResetCounter((c) => c + 1);
        setPlannerOpen(false);
        if (autoStartIfInGame) {
          setPhase('playing');
        }
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to load route from Google Maps.';
        setRouteError(message);
      } finally {
        setIsLoadingRoute(false);
      }
    },
    [routesLib, elevationLib, placesLib, streetViewLib]
  );

  useEffect(() => {
    if (
      initialHubTriggeredRef.current ||
      !placesLib ||
      !elevationLib ||
      !streetViewLib
    ) {
      return;
    }
    initialHubTriggeredRef.current = true;
    const hub = OPEN_WORLD_HUBS[0];
    void loadOpenWorldHub(
      {
        id: hub.id,
        title: hub.title,
        subtitle: hub.subtitle,
        location: hub.locationQuery,
        originLabel: hub.locationQuery.split(',')[0],
      },
      false
    );
  }, [placesLib, elevationLib, streetViewLib, loadOpenWorldHub]);

  const handleSelectDriveMode = useCallback(
    (nextMode: DriveMode) => {
      setDriveMode(nextMode);
      if (nextMode === 'route') {
        if (route) {
          setTelemetry(createTelemetryForRoute(route));
          setResetCounter((c) => c + 1);
        } else if (routesLib && !isLoadingRoute) {
          void loadPresetRoute(CURATED_DRIVE_PRESETS[0], phase !== 'title');
        }
      } else {
        if (openWorldSession) {
          setTelemetry(createTelemetryForOpenWorld(openWorldSession));
          setResetCounter((c) => c + 1);
        } else if (placesLib && !isLoadingRoute) {
          const hub = OPEN_WORLD_HUBS[0];
          void loadOpenWorldHub(
            {
              id: hub.id,
              title: hub.title,
              subtitle: hub.subtitle,
              location: hub.locationQuery,
              originLabel: hub.locationQuery.split(',')[0],
            },
            phase !== 'title'
          );
        }
      }
    },
    [
      route,
      routesLib,
      openWorldSession,
      placesLib,
      isLoadingRoute,
      phase,
      loadPresetRoute,
      loadOpenWorldHub,
    ]
  );

  // Continuously discover new real Google Places as player explores Open World
  useEffect(() => {
    if (
      driveMode !== 'openworld' ||
      phase !== 'playing' ||
      !openWorldSession ||
      !placesLib ||
      isScanningPlacesRef.current
    ) {
      return;
    }

    const cur: LatLngPoint = {lat: telemetry.lat, lng: telemetry.lng};
    if (cur.lat === 0 && cur.lng === 0) return;

    const lastCenter = lastPlaceScanCenterRef.current;
    const dist = lastCenter ? haversineMeters(lastCenter, cur) : 999;
    const now = performance.now();

    if (dist > 420 && now - lastPlaceScanTimeRef.current > 4000) {
      lastPlaceScanCenterRef.current = cur;
      lastPlaceScanTimeRef.current = now;
      isScanningPlacesRef.current = true;

      void fetchOpenWorldNearbyPlaces({
        originLatLng: openWorldSession.originLatLng,
        searchCenter: cur,
        placesLib,
        radiusM: 850,
        maxResultCount: 10,
      })
        .then((newPlaces) => {
          if (!newPlaces.length) return;
          setOpenWorldSession((prev) => {
            if (!prev) return prev;
            const seen = new Set(prev.landmarks.map((l) => l.id));
            const additions = newPlaces.filter((np) => !seen.has(np.id));
            if (!additions.length) return prev;
            const merged = [...prev.landmarks, ...additions].slice(-36);
            return {...prev, landmarks: merged};
          });
        })
        .finally(() => {
          isScanningPlacesRef.current = false;
        });
    }
  }, [
    driveMode,
    phase,
    openWorldSession,
    placesLib,
    telemetry.lat,
    telemetry.lng,
  ]);

  const handleComputeCustomRoute = useCallback(
    async (params: {
      origin: string | LatLngPoint;
      destination: string | LatLngPoint;
      originLabel: string;
      destinationLabel: string;
    }) => {
      if (!routesLib) return;
      setIsLoadingRoute(true);
      setRouteError(null);
      try {
        const computed = await fetchRealDriveRoute({
          id: `custom-${Date.now()}`,
          title: `${params.originLabel} → ${params.destinationLabel}`,
          subtitle: 'Custom Google Maps Real-World Drive',
          origin: params.origin,
          destination: params.destination,
          originLabel: params.originLabel,
          destinationLabel: params.destinationLabel,
          routesLib,
          elevationLib,
          placesLib,
          streetViewLib,
          apiKey: MAPS_API_KEY,
        });
        setActivePresetId('custom');
        setDriveMode('route');
        setRoute(computed);
        setTelemetry(createTelemetryForRoute(computed));
        setResetCounter((c) => c + 1);
        setPlannerOpen(false);
        if (phase !== 'title') {
          setPhase('playing');
        }
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Could not find a drivable route between those locations.';
        setRouteError(message);
      } finally {
        setIsLoadingRoute(false);
      }
    },
    [routesLib, elevationLib, placesLib, streetViewLib, phase]
  );

  const handleTeleportOpenWorld = useCallback(
    (loc: LatLngPoint) => {
      void loadOpenWorldHub(
        {
          id: `teleport-${Date.now()}`,
          title: 'Open World Teleport',
          subtitle: 'Custom map drop-in',
          location: loc,
          originLabel: `${loc.lat.toFixed(4)}, ${loc.lng.toFixed(4)}`,
        },
        true
      );
    },
    [loadOpenWorldHub]
  );

  const handleStartDrive = useCallback(() => {
    const ready =
      driveMode === 'openworld' ? Boolean(openWorldSession) : Boolean(route);
    if (!ready || isLoadingRoute) return;
    setHudHidden(false);
    setPhase('playing');
  }, [driveMode, openWorldSession, route, isLoadingRoute]);

  const handleRestartDrive = useCallback(() => {
    if (driveMode === 'openworld' && openWorldSession) {
      setTelemetry(createTelemetryForOpenWorld(openWorldSession));
      setResetCounter((c) => c + 1);
      setPhase('playing');
    } else if (driveMode === 'route' && route) {
      setTelemetry(createTelemetryForRoute(route));
      setResetCounter((c) => c + 1);
      setPhase('playing');
    }
  }, [driveMode, openWorldSession, route]);

  const handleCycleCamera = useCallback(() => {
    setCameraMode((prev) => {
      const idx = CAMERA_MODES.indexOf(prev);
      return CAMERA_MODES[(idx + 1) % CAMERA_MODES.length];
    });
  }, []);

  const handleCycleTime = useCallback(() => {
    setTimeOfDay((prev) => {
      const idx = TIME_OF_DAYS.indexOf(prev);
      return TIME_OF_DAYS[(idx + 1) % TIME_OF_DAYS.length];
    });
  }, []);

  const handleCycleWeather = useCallback(() => {
    setWeatherMode((prev) => {
      const idx = WEATHER_MODES.indexOf(prev);
      return WEATHER_MODES[(idx + 1) % WEATHER_MODES.length];
    });
  }, []);

  const handleFinish = useCallback((finalTelemetry: VehicleTelemetry) => {
    setTelemetry(finalTelemetry);
    setHudHidden(false);
    setPhase('finished');
  }, []);

  const handleNpcDialogue = useCallback((info: NpcDialogueInfo) => {
    setNpcDialogue(info);
    if (npcDialogueTimerRef.current) {
      window.clearTimeout(npcDialogueTimerRef.current);
    }
    npcDialogueTimerRef.current = window.setTimeout(() => {
      setNpcDialogue(null);
      npcDialogueTimerRef.current = null;
    }, 4500);
  }, []);

  const handleUploadNpcGlb = useCallback(
    (
      role: FeaturedNpcRole,
      file: {name: string; buffer: ArrayBuffer} | null
    ) => {
      if (role === 'palmy') {
        setCustomPalmyGlb(file);
      } else {
        setCustomMechaGlb(file);
      }
    },
    []
  );

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.code === 'Escape') {
        if (plannerOpen) {
          setPlannerOpen(false);
        } else if (mapExpanded) {
          setMapExpanded(false);
        } else if (phase === 'playing') {
          setPhase('paused');
        } else if (phase === 'paused') {
          setPhase('playing');
        }
        return;
      }

      if (e.code === 'Enter' && phase === 'title' && !plannerOpen) {
        handleStartDrive();
        return;
      }

      if (e.code === 'KeyF' && phase === 'playing' && !plannerOpen) {
        setToggleVehicleCounter((c) => c + 1);
        return;
      }

      if (e.code === 'KeyG' && phase === 'playing' && !plannerOpen) {
        setSummonVehicleCounter((c) => c + 1);
        return;
      }

      if (e.code === 'KeyE' && phase === 'playing' && !plannerOpen) {
        setInteractNpcCounter((c) => c + 1);
        return;
      }

      if (e.code === 'KeyQ' && phase === 'playing' && !plannerOpen) {
        setWeaponId((prev) => {
          const idx = WEAPON_ORDER.indexOf(prev);
          return WEAPON_ORDER[(idx + 1) % WEAPON_ORDER.length];
        });
        return;
      }

      if (phase === 'playing' && !plannerOpen) {
        if (e.code === 'Digit1') {
          setWeaponId('blaster');
          return;
        }
        if (e.code === 'Digit2') {
          setWeaponId('smg');
          return;
        }
        if (e.code === 'Digit3') {
          setWeaponId('launcher');
          return;
        }
        if (e.code === 'Digit0') {
          setWeaponId('none');
          return;
        }
      }

      if (e.code === 'KeyV' && !plannerOpen) {
        setViewMode((prev) => (prev === '3d' ? 'streetview' : '3d'));
        return;
      }

      if (e.code === 'KeyC' && !plannerOpen && viewMode === '3d') {
        handleCycleCamera();
        return;
      }

      if (e.code === 'KeyM' && !plannerOpen && phase !== 'title') {
        setMapExpanded((prev) => !prev);
        return;
      }

      if (e.code === 'KeyH' && !plannerOpen && phase === 'playing') {
        setHudHidden((prev) => !prev);
        return;
      }

      if (e.code === 'KeyR' && !plannerOpen && phase !== 'title') {
        handleRestartDrive();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    phase,
    viewMode,
    plannerOpen,
    mapExpanded,
    handleStartDrive,
    handleCycleCamera,
    handleRestartDrive,
  ]);

  const activeVehicle = VEHICLE_PRESETS[selectedVehicleId];

  const radioEngineRef = useRef<GameRadioEngine | null>(null);
  if (!radioEngineRef.current) {
    radioEngineRef.current = new GameRadioEngine();
  }
  useEffect(() => {
    radioEngineRef.current?.setMuted(muted);
  }, [muted]);
  useEffect(() => {
    return () => {
      radioEngineRef.current?.dispose();
    };
  }, []);

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-slate-950 select-none">
      {radioEngineRef.current && <RadioWidget radioEngine={radioEngineRef.current} />}
      <DrivingCanvas
        driveMode={driveMode}
        route={route}
        openWorldSession={openWorldSession}
        vehiclePreset={activeVehicle}
        phase={phase}
        viewMode={viewMode}
        cameraMode={cameraMode}
        timeOfDay={timeOfDay}
        weatherMode={weatherMode}
        muted={muted}
        resetCounter={resetCounter}
        toggleVehicleCounter={toggleVehicleCounter}
        summonVehicleCounter={summonVehicleCounter}
        npcsEnabled={npcsEnabled}
        customMechaGlbBuffer={customMechaGlb?.buffer ?? null}
        customPalmyGlbBuffer={customPalmyGlb?.buffer ?? null}
        interactNpcCounter={interactNpcCounter}
        exitHouseCounter={exitHouseCounter}
        houseLayoutMode={houseLayoutMode}
        weaponId={weaponId}
        touchInputsRef={touchInputsRef}
        onTelemetry={setTelemetry}
        onFinish={handleFinish}
        onNpcDialogue={handleNpcDialogue}
        multiplayerRoomId={multiplayerRoomId}
        multiplayerDriverName={multiplayerDriverName}
        onMultiplayerInfo={setMultiplayerInfo}
      />

      {viewMode === 'streetview' && (
        <StreetViewDriveLayer
          driveMode={driveMode}
          route={route}
          openWorldSession={openWorldSession}
          phase={phase}
          telemetry={telemetry}
          vehiclePreset={activeVehicle}
          hudHidden={hudHidden}
          resetCounter={resetCounter}
        />
      )}

      {phase !== 'title' && (!hudHidden || mapExpanded) && (
        <LiveGoogleMapHud
          driveMode={driveMode}
          route={route}
          openWorldSession={openWorldSession}
          telemetry={telemetry}
          expanded={mapExpanded}
          onToggleExpand={() => setMapExpanded((prev) => !prev)}
          onTeleportOpenWorld={handleTeleportOpenWorld}
        />
      )}

      {(!hudHidden || phase !== 'playing') && (
        <GameHud
          phase={phase}
          driveMode={driveMode}
          viewMode={viewMode}
          route={route}
          openWorldSession={openWorldSession}
          isLoadingRoute={isLoadingRoute}
          vehiclePreset={activeVehicle}
          telemetry={telemetry}
          cameraMode={cameraMode}
          timeOfDay={timeOfDay}
          weatherMode={weatherMode}
          muted={muted}
          touchInputsRef={touchInputsRef}
          onStartDrive={handleStartDrive}
          onResumeDrive={() => setPhase('playing')}
          onPauseDrive={() => setPhase('paused')}
          onRestartDrive={handleRestartDrive}
          onReturnTitle={() => {
            setMapExpanded(false);
            setHudHidden(false);
            if (driveMode === 'openworld' && openWorldSession) {
              setTelemetry(createTelemetryForOpenWorld(openWorldSession));
              setResetCounter((c) => c + 1);
            } else if (route) {
              setTelemetry(createTelemetryForRoute(route));
              setResetCounter((c) => c + 1);
            }
            setPhase('title');
          }}
          onOpenPlanner={() => setPlannerOpen(true)}
          onSelectDriveMode={handleSelectDriveMode}
          onToggleVehicle={() => setToggleVehicleCounter((c) => c + 1)}
          onSummonVehicle={() => setSummonVehicleCounter((c) => c + 1)}
          onSelectViewMode={setViewMode}
          onCycleCamera={handleCycleCamera}
          onCycleTime={handleCycleTime}
          onCycleWeather={handleCycleWeather}
          onToggleMute={() => setMuted((m) => !m)}
          npcDialogue={npcDialogue}
          onInteractNpc={() => setInteractNpcCounter((c) => c + 1)}
          onEnterHouse={() => setInteractNpcCounter((c) => c + 1)}
          onExitHouse={() => setExitHouseCounter((c) => c + 1)}
          weaponId={weaponId}
          onSelectWeapon={setWeaponId}
          onOpenTerrainGenerator={() => setTerrainGeneratorOpen(true)}
          multiplayerInfo={multiplayerInfo}
          multiplayerRoomId={multiplayerRoomId}
          onChangeMultiplayerRoom={(next) =>
            setMultiplayerRoomId(sanitizeRoomId(next))
          }
          onChangeDriverName={setMultiplayerDriverName}
          onMultiplayerSignIn={handleMultiplayerSignIn}
          onMultiplayerSignOut={handleMultiplayerSignOut}
        />
      )}

      {hudHidden && phase === 'playing' && !mapExpanded && (
        <div className="pointer-events-none fixed bottom-4 left-1/2 -translate-x-1/2 z-20 px-3 py-1 rounded-md bg-slate-950/80 border border-slate-800 text-[11px] font-mono-num text-slate-400">
          HUD Hidden · Press H to restore
        </div>
      )}

      {routeError && !plannerOpen && (
        <div className="pointer-events-auto fixed top-4 left-1/2 -translate-x-1/2 z-40 rounded-lg border border-rose-500/60 bg-slate-950/95 px-4 py-2 text-xs text-rose-300 shadow-xl flex items-center gap-3">
          <span>{routeError}</span>
          <button
            type="button"
            onClick={() => setPlannerOpen(true)}
            className="underline font-semibold text-white cursor-pointer"
          >
            Choose Location
          </button>
        </div>
      )}

      <RoutePlannerModal
        isOpen={plannerOpen}
        driveMode={driveMode}
        isLoadingRoute={isLoadingRoute}
        routeError={routeError}
        selectedVehicleId={selectedVehicleId}
        activePresetId={activePresetId}
        activeHubId={activeHubId}
        onSelectDriveMode={handleSelectDriveMode}
        onSelectVehicle={setSelectedVehicleId}
        onSelectOpenWorldHub={(hub: OpenWorldHubQuery) =>
          void loadOpenWorldHub(
            {
              id: hub.id,
              title: hub.title,
              subtitle: hub.subtitle,
              location: hub.locationQuery,
              originLabel: hub.locationQuery.split(',')[0],
            },
            phase !== 'title'
          )
        }
        onLaunchCustomOpenWorld={({location, label}) =>
          void loadOpenWorldHub(
            {
              id: `custom-ow-${Date.now()}`,
              title: label,
              subtitle: 'Custom Open World Spawn',
              location,
              originLabel: label,
            },
            phase !== 'title'
          )
        }
        onSelectPreset={(preset) =>
          void loadPresetRoute(preset, phase !== 'title')
        }
        onComputeCustomRoute={(params) => void handleComputeCustomRoute(params)}
        npcsEnabled={npcsEnabled}
        customMechaFileName={customMechaGlb?.name ?? null}
        customPalmyFileName={customPalmyGlb?.name ?? null}
        onToggleNpcs={() => setNpcsEnabled((prev) => !prev)}
        onUploadNpcGlb={handleUploadNpcGlb}
        houseLayoutMode={houseLayoutMode}
        onSelectHouseLayoutMode={setHouseLayoutMode}
        onClose={() => setPlannerOpen(false)}
      />

      {terrainGeneratorOpen && (
        <TerrainGeneratorView
          apiKey={MAPS_API_KEY}
          onClose={() => setTerrainGeneratorOpen(false)}
          onExploreDrive={(lat, lng, name) => {
            setTerrainGeneratorOpen(false);
            setDriveMode('openworld');
            void loadOpenWorldHub(
              {
                id: `terrain-hub-${Date.now()}`,
                title: name,
                subtitle: 'Generated Google Maps World Seed (Satellite + Street View)',
                location: {lat, lng},
                originLabel: name,
                seedString: name,
              },
              true
            );
          }}
        />
      )}
    </div>
  );
};

export default function App() {
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  useEffect(() => {
    const onQuota = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-slate-950">
      <div className="pointer-events-none select-none fixed top-2 left-1/2 -translate-x-1/2 z-[60] [font-family:Arial,sans-serif] text-[28px] md:text-[32px] leading-none whitespace-nowrap text-white/90 drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]">
        THIS IS AN ALPHA
      </div>
      {quotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {!MAPS_API_KEY ? (
        <div className="flex items-center justify-center w-full h-full bg-slate-950 text-slate-200 p-6">
          <div className="max-w-md rounded-xl border border-slate-800 bg-slate-900 p-6 text-center space-y-2">
            <h1 className="text-lg font-bold text-white">
              Google Maps API Key Required
            </h1>
            <p className="text-sm text-slate-400">
              Configure <code className="text-sky-400">VITE_GOOGLE_MAPS_API_KEY</code>{' '}
              in your environment to load live Google Maps routes, elevation
              profiles, and 3D driving worlds.
            </p>
          </div>
        </div>
      ) : (
        <APIProvider
          apiKey={MAPS_API_KEY}
          libraries={['routes', 'places', 'elevation', 'marker', 'streetView']}
        >
          <DrivingExperience />
        </APIProvider>
      )}
    </div>
  );
}
