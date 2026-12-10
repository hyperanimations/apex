import React, {useCallback, useEffect, useRef, useState} from 'react';
import {useMapsLibrary} from '@vis.gl/react-google-maps';
import {
  Car,
  Compass,
  Globe,
  Home,
  MapPin,
  Navigation,
  Route,
  Search,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {VEHICLE_LIST} from '../game/vehiclePresets';
import {
  CURATED_DRIVE_PRESETS,
  OPEN_WORLD_HUBS,
} from '../services/googleMapsRoute';
import type {
  CuratedPresetQuery,
  DriveMode,
  HouseLayoutMode,
  LatLngPoint,
  OpenWorldHubQuery,
  VehicleId,
} from '../types/driving';

interface RoutePlannerModalProps {
  isOpen: boolean;
  driveMode: DriveMode;
  isLoadingRoute: boolean;
  routeError: string | null;
  selectedVehicleId: VehicleId;
  activePresetId: string;
  activeHubId: string;
  onSelectDriveMode: (mode: DriveMode) => void;
  onSelectVehicle: (id: VehicleId) => void;
  onSelectOpenWorldHub: (hub: OpenWorldHubQuery) => void;
  onLaunchCustomOpenWorld: (params: {
    location: string | LatLngPoint;
    label: string;
  }) => void;
  onSelectPreset: (preset: CuratedPresetQuery) => void;
  onComputeCustomRoute: (params: {
    origin: string | LatLngPoint;
    destination: string | LatLngPoint;
    originLabel: string;
    destinationLabel: string;
  }) => void;
  npcsEnabled: boolean;
  customMechaFileName: string | null;
  customPalmyFileName: string | null;
  onToggleNpcs: () => void;
  onUploadNpcGlb: (
    role: 'mecha-pin' | 'palmy',
    file: {name: string; buffer: ArrayBuffer} | null
  ) => void;
  houseLayoutMode: HouseLayoutMode;
  onSelectHouseLayoutMode: (mode: HouseLayoutMode) => void;
  onClose: () => void;
}

function usePlaceSuggestions(query: string) {
  const placesLib = useMapsLibrary('places');
  const sessionTokenRef =
    useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const [suggestions, setSuggestions] = useState<
    google.maps.places.AutocompleteSuggestion[]
  >([]);

  useEffect(() => {
    if (!placesLib || query.trim().length < 2) {
      setSuggestions([]);
      return;
    }

    const {AutocompleteSessionToken, AutocompleteSuggestion} = placesLib;
    if (!sessionTokenRef.current) {
      sessionTokenRef.current = new AutocompleteSessionToken();
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: query,
        sessionToken: sessionTokenRef.current!,
      })
        .then((res) => {
          if (!cancelled) {
            setSuggestions(res.suggestions ?? []);
          }
        })
        .catch((err) => {
          const msg = String(err ?? '');
          if (
            msg.includes('OVER_QUERY_LIMIT') ||
            msg.includes('RESOURCE_EXHAUSTED') ||
            msg.includes('429')
          ) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          }
        });
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [placesLib, query]);

  const resetSession = useCallback(() => {
    sessionTokenRef.current = null;
    setSuggestions([]);
  }, []);

  return {placesLib, suggestions, resetSession};
}

export const RoutePlannerModal: React.FC<RoutePlannerModalProps> = ({
  isOpen,
  driveMode,
  isLoadingRoute,
  routeError,
  selectedVehicleId,
  activePresetId,
  activeHubId,
  onSelectDriveMode,
  onSelectVehicle,
  onSelectOpenWorldHub,
  onLaunchCustomOpenWorld,
  onSelectPreset,
  onComputeCustomRoute,
  npcsEnabled,
  customMechaFileName,
  customPalmyFileName,
  onToggleNpcs,
  onUploadNpcGlb,
  houseLayoutMode,
  onSelectHouseLayoutMode,
  onClose,
}) => {
  const [tab, setTab] = useState<DriveMode>(driveMode);
  const [hubText, setHubText] = useState('');
  const [hubLoc, setHubLoc] = useState<LatLngPoint | null>(null);
  const [hubFocused, setHubFocused] = useState(false);

  const [originText, setOriginText] = useState('');
  const [destText, setDestText] = useState('');
  const [originLoc, setOriginLoc] = useState<LatLngPoint | null>(null);
  const [destLoc, setDestLoc] = useState<LatLngPoint | null>(null);
  const [originFocused, setOriginFocused] = useState(false);
  const [destFocused, setDestFocused] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setTab(driveMode);
    }
  }, [isOpen, driveMode]);

  const hubAc = usePlaceSuggestions(hubText);
  const originAc = usePlaceSuggestions(originText);
  const destAc = usePlaceSuggestions(destText);

  if (!isOpen) return null;

  const pickHubSuggestion = async (
    s: google.maps.places.AutocompleteSuggestion
  ) => {
    if (!s.placePrediction) return;
    try {
      const place = s.placePrediction.toPlace();
      await place.fetchFields({
        fields: ['displayName', 'formattedAddress', 'location'],
      });
      const label =
        place.displayName || s.placePrediction.text.text || hubText;
      setHubText(label);
      if (place.location) {
        setHubLoc({
          lat: place.location.lat(),
          lng: place.location.lng(),
        });
      } else {
        setHubLoc(null);
      }
      setHubFocused(false);
      hubAc.resetSession();
    } catch (err) {
      const msg = String(err ?? '');
      if (
        msg.includes('OVER_QUERY_LIMIT') ||
        msg.includes('RESOURCE_EXHAUSTED')
      ) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
    }
  };

  const pickOriginSuggestion = async (
    s: google.maps.places.AutocompleteSuggestion
  ) => {
    if (!s.placePrediction) return;
    try {
      const place = s.placePrediction.toPlace();
      await place.fetchFields({
        fields: ['displayName', 'formattedAddress', 'location'],
      });
      const label =
        place.displayName || s.placePrediction.text.text || originText;
      setOriginText(label);
      if (place.location) {
        setOriginLoc({
          lat: place.location.lat(),
          lng: place.location.lng(),
        });
      } else {
        setOriginLoc(null);
      }
      setOriginFocused(false);
      originAc.resetSession();
    } catch (err) {
      const msg = String(err ?? '');
      if (
        msg.includes('OVER_QUERY_LIMIT') ||
        msg.includes('RESOURCE_EXHAUSTED')
      ) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
    }
  };

  const pickDestSuggestion = async (
    s: google.maps.places.AutocompleteSuggestion
  ) => {
    if (!s.placePrediction) return;
    try {
      const place = s.placePrediction.toPlace();
      await place.fetchFields({
        fields: ['displayName', 'formattedAddress', 'location'],
      });
      const label =
        place.displayName || s.placePrediction.text.text || destText;
      setDestText(label);
      if (place.location) {
        setDestLoc({
          lat: place.location.lat(),
          lng: place.location.lng(),
        });
      } else {
        setDestLoc(null);
      }
      setDestFocused(false);
      destAc.resetSession();
    } catch (err) {
      const msg = String(err ?? '');
      if (
        msg.includes('OVER_QUERY_LIMIT') ||
        msg.includes('RESOURCE_EXHAUSTED')
      ) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
    }
  };

  const handleOpenWorldSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!hubText.trim()) return;
    onLaunchCustomOpenWorld({
      location: hubLoc ?? hubText.trim(),
      label: hubText.trim(),
    });
  };

  const handleCustomRouteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!originText.trim() || !destText.trim()) return;
    onComputeCustomRoute({
      origin: originLoc ?? originText.trim(),
      destination: destLoc ?? destText.trim(),
      originLabel: originText.trim(),
      destinationLabel: destText.trim(),
    });
  };

  return (
    <div className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4">
      <div className="w-full max-w-4xl max-h-[90vh] overflow-y-auto atlas-scroll rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-sky-500/15 border border-sky-400/30 flex items-center justify-center text-sky-400">
              <Compass className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-100">
                World Explorer &amp; Garage
              </h2>
              <p className="text-xs text-slate-400">
                Roam infinitely in Open World or sprint along any real Google
                Maps route
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {/* Drive Mode Tabs */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                setTab('openworld');
                onSelectDriveMode('openworld');
              }}
              className={`flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border text-sm font-bold transition-all cursor-pointer ${
                tab === 'openworld'
                  ? 'border-emerald-400 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-800 bg-slate-950/70 text-slate-400 hover:text-slate-200'
              }`}
            >
              <Globe className="w-4 h-4" />
              Open World Free Roam
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('route');
                onSelectDriveMode('route');
              }}
              className={`flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border text-sm font-bold transition-all cursor-pointer ${
                tab === 'route'
                  ? 'border-sky-400 bg-sky-500/15 text-sky-300'
                  : 'border-slate-800 bg-slate-950/70 text-slate-400 hover:text-slate-200'
              }`}
            >
              <Route className="w-4 h-4" />
              Route Sprint
            </button>
          </div>

          {tab === 'openworld' ? (
            <>
              {/* Drop Anywhere in Open World */}
              <form
                onSubmit={handleOpenWorldSubmit}
                className="rounded-xl border border-slate-800 bg-slate-950/80 p-4 space-y-3"
              >
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-400">
                  <Search className="w-3.5 h-3.5" />
                  Generate Open World Seed (Address, Landmark, or Coords)
                </div>
                <div className="relative flex flex-col sm:flex-row gap-2.5">
                  <div className="relative flex-1">
                    <MapPin className="w-4 h-4 text-emerald-400 absolute left-3 top-3 pointer-events-none" />
                    <input
                      type="text"
                      value={hubText}
                      onFocus={() => setHubFocused(true)}
                      onChange={(e) => {
                        setHubText(e.target.value);
                        setHubLoc(null);
                      }}
                      placeholder="Enter any street address, neighborhood, landmark, or lat/lng seed..."
                      className="w-full pl-9 pr-3 py-2.5 rounded-lg bg-slate-900 border border-slate-700 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
                    />
                    {hubFocused && hubAc.suggestions.length > 0 && (
                      <ul className="absolute left-0 right-0 mt-1 z-30 max-h-48 overflow-y-auto atlas-scroll rounded-lg border border-slate-700 bg-slate-900 shadow-xl">
                        {hubAc.suggestions.map((s, idx) => (
                          <li
                            key={idx}
                            onMouseDown={() => void pickHubSuggestion(s)}
                            className="px-3 py-2 text-xs text-slate-200 hover:bg-emerald-500/20 cursor-pointer border-b border-slate-800/70 last:border-none"
                          >
                            {s.placePrediction?.text.text}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <button
                    type="submit"
                    disabled={isLoadingRoute || !hubText.trim()}
                    className="px-5 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-700 disabled:text-slate-400 text-slate-950 font-bold text-xs uppercase tracking-wider transition-colors cursor-pointer shrink-0"
                  >
                    {isLoadingRoute ? 'Generating World...' : 'Generate World'}
                  </button>
                </div>
                {routeError ? (
                  <p className="text-xs text-rose-400">{routeError}</p>
                ) : (
                  <p className="text-xs text-slate-500">
                    Generates real-world terrain &amp; Google Satellite relief
                    grounded to outdoor Street View streets.
                  </p>
                )}
              </form>

              {/* Featured Open World Hubs */}
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2.5">
                  Featured Open World Cities
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {OPEN_WORLD_HUBS.map((hub) => {
                    const active = hub.id === activeHubId;
                    return (
                      <button
                        key={hub.id}
                        type="button"
                        disabled={isLoadingRoute}
                        onClick={() => onSelectOpenWorldHub(hub)}
                        className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                          active
                            ? 'border-emerald-400 bg-emerald-500/12'
                            : 'border-slate-800 bg-slate-950/70 hover:border-slate-600'
                        }`}
                      >
                        <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                          {hub.regionTag}
                        </div>
                        <div className="text-sm font-bold text-slate-100 mt-0.5">
                          {hub.title}
                        </div>
                        <div className="text-xs text-slate-400 mt-1 line-clamp-2">
                          {hub.subtitle}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          ) : (
            <>
              {/* Custom Google Places Route Builder */}
              <form
                onSubmit={handleCustomRouteSubmit}
                className="rounded-xl border border-slate-800 bg-slate-950/80 p-4 space-y-3"
              >
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-sky-400">
                  <Search className="w-3.5 h-3.5" />
                  Custom Point-to-Point Route (Google Places &amp; Routes)
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="relative">
                    <label className="block text-[11px] uppercase tracking-wider text-slate-400 mb-1">
                      Start Location
                    </label>
                    <div className="relative flex items-center">
                      <MapPin className="w-4 h-4 text-sky-400 absolute left-3 pointer-events-none" />
                      <input
                        type="text"
                        value={originText}
                        onFocus={() => setOriginFocused(true)}
                        onChange={(e) => {
                          setOriginText(e.target.value);
                          setOriginLoc(null);
                        }}
                        placeholder="Search street, landmark, or city..."
                        className="w-full pl-9 pr-3 py-2.5 rounded-lg bg-slate-900 border border-slate-700 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                      />
                    </div>
                    {originFocused && originAc.suggestions.length > 0 && (
                      <ul className="absolute left-0 right-0 mt-1 z-30 max-h-48 overflow-y-auto atlas-scroll rounded-lg border border-slate-700 bg-slate-900 shadow-xl">
                        {originAc.suggestions.map((s, idx) => (
                          <li
                            key={idx}
                            onMouseDown={() => void pickOriginSuggestion(s)}
                            className="px-3 py-2 text-xs text-slate-200 hover:bg-sky-500/20 cursor-pointer border-b border-slate-800/70 last:border-none"
                          >
                            {s.placePrediction?.text.text}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="relative">
                    <label className="block text-[11px] uppercase tracking-wider text-slate-400 mb-1">
                      Destination
                    </label>
                    <div className="relative flex items-center">
                      <Navigation className="w-4 h-4 text-emerald-400 absolute left-3 pointer-events-none" />
                      <input
                        type="text"
                        value={destText}
                        onFocus={() => setDestFocused(true)}
                        onChange={(e) => {
                          setDestText(e.target.value);
                          setDestLoc(null);
                        }}
                        placeholder="Search destination address or POI..."
                        className="w-full pl-9 pr-3 py-2.5 rounded-lg bg-slate-900 border border-slate-700 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
                      />
                    </div>
                    {destFocused && destAc.suggestions.length > 0 && (
                      <ul className="absolute left-0 right-0 mt-1 z-30 max-h-48 overflow-y-auto atlas-scroll rounded-lg border border-slate-700 bg-slate-900 shadow-xl">
                        {destAc.suggestions.map((s, idx) => (
                          <li
                            key={idx}
                            onMouseDown={() => void pickDestSuggestion(s)}
                            className="px-3 py-2 text-xs text-slate-200 hover:bg-emerald-500/20 cursor-pointer border-b border-slate-800/70 last:border-none"
                          >
                            {s.placePrediction?.text.text}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1">
                  {routeError ? (
                    <p className="text-xs text-rose-400">{routeError}</p>
                  ) : (
                    <span className="text-xs text-slate-500">
                      Routes, Satellite terrain, Street View facades &amp;
                      elevation slopes load live from Google Maps.
                    </span>
                  )}
                  <button
                    type="submit"
                    disabled={
                      isLoadingRoute || !originText.trim() || !destText.trim()
                    }
                    className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:bg-slate-700 disabled:text-slate-400 text-slate-950 font-bold text-xs uppercase tracking-wider transition-colors cursor-pointer"
                  >
                    {isLoadingRoute
                      ? 'Computing Route...'
                      : 'Load Custom Route'}
                  </button>
                </div>
              </form>

              {/* Iconic Real-World Presets */}
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2.5">
                  Iconic Real-World Drives
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {CURATED_DRIVE_PRESETS.map((preset) => {
                    const active = preset.id === activePresetId;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        disabled={isLoadingRoute}
                        onClick={() => onSelectPreset(preset)}
                        className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                          active
                            ? 'border-sky-400 bg-sky-500/12'
                            : 'border-slate-800 bg-slate-950/70 hover:border-slate-600'
                        }`}
                      >
                        <div className="text-[10px] font-bold uppercase tracking-wider text-sky-400">
                          {preset.regionTag}
                        </div>
                        <div className="text-sm font-bold text-slate-100 mt-0.5">
                          {preset.title}
                        </div>
                        <div className="text-xs text-slate-400 mt-1 line-clamp-2">
                          {preset.subtitle}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {/* Vehicle Garage */}
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2.5 flex items-center gap-2">
              <Car className="w-3.5 h-3.5 text-amber-400" />
              Your Vehicle (Press F near your car or traffic to Enter / Steal)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {VEHICLE_LIST.map((car) => {
                  const selected = car.id === selectedVehicleId;
                  return (
                    <button
                      key={car.id}
                      type="button"
                      onClick={() => onSelectVehicle(car.id)}
                      className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                        selected
                          ? 'border-amber-400 bg-amber-500/10'
                          : 'border-slate-800 bg-slate-950/70 hover:border-slate-600'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-bold text-slate-100">
                          {car.name}
                        </span>
                        <span
                          className="w-4 h-4 rounded-sm border border-white/30"
                          style={{backgroundColor: car.paintHex}}
                        />
                      </div>
                      <p className="text-xs text-slate-400 mt-1">
                        {car.tagline}
                      </p>
                      <div className="mt-2.5 grid grid-cols-3 gap-1 text-[11px] font-mono-num text-slate-300">
                        <div>
                          <span className="text-slate-500 block text-[10px]">
                            TOP
                          </span>
                          {car.maxSpeedKmh} km/h
                        </div>
                        <div>
                          <span className="text-slate-500 block text-[10px]">
                            MASS
                          </span>
                          {car.massKg} kg
                        </div>
                        <div>
                          <span className="text-slate-500 block text-[10px]">
                            GRIP
                          </span>
                          {car.tireGrip.toFixed(2)} G
                        </div>
                      </div>
                    </button>
                  );
                })}
            </div>
          </div>

          {/* House Interior Floorplan Mode */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Home className="w-4 h-4 text-amber-400" />
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                  House Interior Floorplan
                </h3>
                <p className="text-[11px] text-slate-400">
                  Walk up to any residential house or McDonald&apos;s restaurant door and press E to
                  enter its 3D interior (or pull up to the McDonald&apos;s Drive-Thru in your car to order). Switch house layout anytime.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => onSelectHouseLayoutMode('classic')}
                className={`text-left px-3.5 py-2.5 rounded-xl border transition-all cursor-pointer ${
                  houseLayoutMode === 'classic'
                    ? 'border-amber-400 bg-amber-500/15 text-amber-200'
                    : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-600 hover:text-slate-200'
                }`}
              >
                <div className="text-xs font-bold">
                  2-Story Classic Floorplan
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  Foyer stairs, living room, den, sunroom, kitchen, dining,
                  garage &amp; 4 upstairs rooms
                </div>
              </button>
              <button
                type="button"
                onClick={() => onSelectHouseLayoutMode('placeholder')}
                className={`text-left px-3.5 py-2.5 rounded-xl border transition-all cursor-pointer ${
                  houseLayoutMode === 'placeholder'
                    ? 'border-sky-400 bg-sky-500/15 text-sky-200'
                    : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-600 hover:text-slate-200'
                }`}
              >
                <div className="text-xs font-bold">
                  Generic Placeholder Layout
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  Clean 2-story open modern loft floorplan with central spiral
                  stairway &amp; studio upper deck
                </div>
              </button>
            </div>
          </div>

          {/* NPCs & Custom Sketchfab GLB Models */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-sky-400" />
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                    World NPCs &amp; Custom 3D Models
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Includes Mecha Pin, BFDI Mini Palmy, pedestrians, and traffic
                    cars. Press E near NPCs on foot to talk.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onToggleNpcs}
                className={`px-3 py-1.5 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
                  npcsEnabled
                    ? 'border-emerald-400 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200'
                }`}
              >
                {npcsEnabled ? 'NPCs Enabled' : 'NPCs Disabled'}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
              {/* Mecha Pin slot */}
              <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-100">
                    Mecha Pin (BFDIA)
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">
                    {customMechaFileName
                      ? `Loaded: ${customMechaFileName}`
                      : 'Active: mecha_pin.glb (3D model)'}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <label className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-sky-500/50 bg-sky-500/10 hover:bg-sky-500/20 text-sky-300 text-[11px] font-bold cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Load .glb</span>
                    <input
                      type="file"
                      accept=".glb,.gltf"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        const buffer = await f.arrayBuffer();
                        onUploadNpcGlb('mecha-pin', {name: f.name, buffer});
                        e.target.value = '';
                      }}
                    />
                  </label>
                  {customMechaFileName && (
                    <button
                      type="button"
                      onClick={() => onUploadNpcGlb('mecha-pin', null)}
                      className="px-2 py-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] cursor-pointer"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>

              {/* Palmy slot */}
              <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-100">
                    Palmy (BFDI Mini)
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">
                    {customPalmyFileName
                      ? `Loaded: ${customPalmyFileName}`
                      : 'Active: palmy.glb (3D model)'}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <label className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-emerald-500/50 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 text-[11px] font-bold cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Load .glb</span>
                    <input
                      type="file"
                      accept=".glb,.gltf"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        const buffer = await f.arrayBuffer();
                        onUploadNpcGlb('palmy', {name: f.name, buffer});
                        e.target.value = '';
                      }}
                    />
                  </label>
                  {customPalmyFileName && (
                    <button
                      type="button"
                      onClick={() => onUploadNpcGlb('palmy', null)}
                      className="px-2 py-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] cursor-pointer"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
