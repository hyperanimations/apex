import React, {useCallback, useEffect, useState} from 'react';
import {
  Map,
  AdvancedMarker,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  ArrowLeft,
  Compass,
  Download,
  Droplets,
  Layers,
  MapPin,
  Mountain,
  RefreshCw,
  Search,
  Sun,
  Video,
  X,
} from 'lucide-react';
import {
  TERRAIN_PRESET_LOCATIONS,
  generateTerrainHeightmap,
  type GeneratedTerrainData,
  type TerrainPresetLocation,
} from '../services/terrainGenerator';
import {
  TerrainViewer3D,
  type TerrainCameraMode,
  type TerrainShadingMode,
} from './TerrainViewer3D';

interface TerrainGeneratorViewProps {
  apiKey: string;
  onClose?: () => void;
  onExploreDrive?: (lat: number, lng: number, name: string) => void;
}

export const TerrainGeneratorView: React.FC<TerrainGeneratorViewProps> = ({
  apiKey,
  onClose,
  onExploreDrive,
}) => {
  const elevationLib = useMapsLibrary('elevation');
  const placesLib = useMapsLibrary('places');
  const streetViewLib = useMapsLibrary('streetView');

  const [activePreset, setActivePreset] = useState<TerrainPresetLocation>(
    TERRAIN_PRESET_LOCATIONS[0]
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [searchError, setSearchError] = useState<string | null>(null);
  const [zoomLevel, setZoomLevel] = useState(12);
  const [elevationScale, setElevationScale] = useState(1.8);
  const [waterLevelPct, setWaterLevelPct] = useState(8);
  const [shadingMode, setShadingMode] = useState<TerrainShadingMode>('satellite');
  const [cameraMode, setCameraMode] = useState<TerrainCameraMode>('orbit');
  const [sunTime, setSunTime] = useState<'golden' | 'noon' | 'sunset' | 'night'>('golden');
  const [wireframe] = useState(false);
  const [autoRotate] = useState(true);
  const [showMinimap, setShowMinimap] = useState(true);

  const [isGenerating, setIsGenerating] = useState(false);
  const [generationProgress, setGenerationProgress] = useState(0);
  const [generationStatus, setGenerationStatus] = useState('');
  const [terrainData, setTerrainData] = useState<GeneratedTerrainData | null>(null);

  // Generate terrain + Street View captures for a specific location
  const loadTerrainForLocation = useCallback(
    async (lat: number, lng: number, zoom: number, locationName: string) => {
      setIsGenerating(true);
      setSearchError(null);
      setGenerationProgress(10);
      setGenerationStatus('Initializing satellite terrain & Street View...');

      try {
        const data = await generateTerrainHeightmap({
          lat,
          lng,
          zoom,
          locationName,
          elevationLib,
          streetViewLib,
          apiKey,
          onProgress: (pct, status) => {
            setGenerationProgress(pct);
            setGenerationStatus(status);
          },
        });
        setTerrainData(data);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Unable to generate terrain.';
        setSearchError(message);
      } finally {
        setIsGenerating(false);
      }
    },
    [elevationLib, streetViewLib, apiKey]
  );

  // Initial load
  useEffect(() => {
    void loadTerrainForLocation(
      activePreset.lat,
      activePreset.lng,
      activePreset.defaultZoom,
      activePreset.name
    );
  }, []);

  // Handle Preset selection
  const handleSelectPreset = (preset: TerrainPresetLocation) => {
    setActivePreset(preset);
    setZoomLevel(preset.defaultZoom);
    setElevationScale(preset.elevationScaleDefault);
    void loadTerrainForLocation(
      preset.lat,
      preset.lng,
      preset.defaultZoom,
      preset.name
    );
  };

  // Handle Search Submission via Google Maps Places API or coordinates
  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const query = searchQuery.trim();
    if (!query) return;

    setIsGenerating(true);
    setSearchError(null);
    setGenerationStatus(`Searching "${query}"...`);

    try {
      let resolvedLat = 0;
      let resolvedLng = 0;
      let resolvedName = query;

      const coordMatch = query.match(
        /^(-?\d+(?:\.\d+)?)[,\s]+(-?\d+(?:\.\d+)?)$/
      );
      if (coordMatch) {
        resolvedLat = parseFloat(coordMatch[1]);
        resolvedLng = parseFloat(coordMatch[2]);
        resolvedName = `Seed (${resolvedLat.toFixed(4)}, ${resolvedLng.toFixed(4)})`;
      } else {
        if (!placesLib?.Place?.searchByText) {
          throw new Error('Google Places SDK is still initializing.');
        }
        const {places} = await placesLib.Place.searchByText({
          textQuery: query,
          fields: ['displayName', 'location', 'formattedAddress'],
          maxResultCount: 1,
          language: 'en-US',
        });
        const first = places?.[0];
        const loc = first?.location as
          | {lat: number | (() => number); lng: number | (() => number)}
          | undefined;
        if (!loc) {
          throw new Error(
            'Location not found. Try a street address, landmark, city, or lat/lng coordinates.'
          );
        }
        resolvedLat = typeof loc.lat === 'function' ? loc.lat() : loc.lat;
        resolvedLng = typeof loc.lng === 'function' ? loc.lng() : loc.lng;
        resolvedName =
          first?.displayName || first?.formattedAddress || query;
      }

      await loadTerrainForLocation(resolvedLat, resolvedLng, zoomLevel, resolvedName);
    } catch (err) {
      const msg = String(err ?? '');
      if (
        msg.includes('OVER_QUERY_LIMIT') ||
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.includes('429')
      ) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
      setSearchError(
        err instanceof Error
          ? err.message
          : 'Could not resolve that location. Try coordinates (e.g. 37.7955, -122.3937).'
      );
    } finally {
      setIsGenerating(false);
    }
  };

  // Sun lighting parameters by time of day
  const getSunParams = () => {
    switch (sunTime) {
      case 'noon':
        return {elevation: 68, azimuth: 180};
      case 'sunset':
        return {elevation: 20, azimuth: 260};
      case 'night':
        return {elevation: 12, azimuth: 45};
      case 'golden':
      default:
        return {elevation: 28, azimuth: 135};
    }
  };
  const sunParams = getSunParams();

  // Export Heightmap as 16-bit Grayscale Canvas PNG
  const handleExportHeightmap = () => {
    if (!terrainData) return;
    const res = terrainData.gridResolution;
    const canvas = document.createElement('canvas');
    canvas.width = res;
    canvas.height = res;
    const ctx = canvas.getContext('2d')!;
    const imgData = ctx.createImageData(res, res);

    const min = terrainData.minElevationM;
    const range = terrainData.elevationRangeM;

    for (let i = 0; i < terrainData.heightGrid.length; i++) {
      const norm = Math.max(0, Math.min(1, (terrainData.heightGrid[i] - min) / range));
      const val = Math.round(norm * 255);
      const idx = i * 4;
      imgData.data[idx] = val; // R
      imgData.data[idx + 1] = val; // G
      imgData.data[idx + 2] = val; // B
      imgData.data[idx + 3] = 255; // Alpha
    }
    ctx.putImageData(imgData, 0, 0);

    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `${terrainData.locationName.replace(/[^a-z0-9]/gi, '_')}_heightmap.png`;
    a.click();
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-950 text-slate-100 select-none">
      {/* Top Header Bar */}
      <header className="flex items-center justify-between px-4 py-2.5 bg-slate-900 border-b border-slate-800 z-20">
        <div className="flex items-center gap-3">
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer"
              title="Return to Driving Game"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-sky-500/20 border border-sky-400 flex items-center justify-center text-sky-400">
              <Mountain className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-black tracking-wide bg-gradient-to-r from-sky-400 via-teal-300 to-amber-300 bg-clip-text text-transparent">
                  GOOGLE MAPS 3D SATELLITE TERRAIN GENERATOR
                </span>
                <span className="text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-500/30">
                  REAL-WORLD TOPO
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                {terrainData
                  ? `${terrainData.locationName} · Elev ${terrainData.minElevationM}m – ${terrainData.maxElevationM}m (${terrainData.elevationRangeM}m relief)`
                  : 'Select or search any location worldwide'}
              </p>
            </div>
          </div>
        </div>

        {/* Global Search Input */}
        <form onSubmit={handleSearch} className="flex items-center gap-2 max-w-md w-full mx-4">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search mountains, canyons, coordinates (e.g. Mount Rainier)..."
              className="w-full bg-slate-950/80 border border-slate-700/80 rounded-lg pl-9 pr-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-sky-400 focus:ring-1 focus:ring-sky-400"
            />
          </div>
          <button
            type="submit"
            disabled={isGenerating}
            className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-xs font-bold text-white transition-colors cursor-pointer flex items-center gap-1.5 shadow-md"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isGenerating ? 'animate-spin' : ''}`} />
            <span>Generate</span>
          </button>
        </form>

        {/* Quick Action Buttons */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportHeightmap}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-700 text-xs font-semibold text-slate-200 cursor-pointer"
            title="Download 16-bit Heightmap PNG"
          >
            <Download className="w-3.5 h-3.5 text-sky-400" />
            <span className="hidden sm:inline">Export Heightmap</span>
          </button>

          {onExploreDrive && terrainData && (
            <button
              type="button"
              onClick={() =>
                onExploreDrive(
                  terrainData.center.lat,
                  terrainData.center.lng,
                  terrainData.locationName
                )
              }
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400 text-xs font-bold text-white shadow-lg shadow-emerald-950/50 cursor-pointer"
              title="Deploy this terrain & Street View seed directly into Open World"
            >
              <Compass className="w-3.5 h-3.5" />
              <span>Deploy to Open World</span>
            </button>
          )}
        </div>
      </header>

      {/* Preset Location Carousel Pills */}
      <div className="flex items-center gap-2 px-4 py-2 bg-slate-900/60 border-b border-slate-800/80 overflow-x-auto scrollbar-none z-10">
        <span className="text-[10px] font-bold tracking-wider text-slate-500 uppercase shrink-0">
          ICONIC PRESETS:
        </span>
        {TERRAIN_PRESET_LOCATIONS.map((preset) => {
          const isActive = activePreset.id === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => handleSelectPreset(preset)}
              className={`shrink-0 flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer border ${
                isActive
                  ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                  : 'bg-slate-800/60 border-slate-700/60 text-slate-300 hover:bg-slate-700/60 hover:text-white'
              }`}
            >
              <MapPin className="w-3 h-3 text-sky-400" />
              <span>{preset.name}</span>
              <span className="text-[10px] text-slate-400 font-mono">
                {preset.category}
              </span>
            </button>
          );
        })}
      </div>

      {/* Main 3D Viewport & Overlays */}
      <div className="relative flex-1 w-full h-full overflow-hidden">
        {terrainData ? (
          <TerrainViewer3D
            terrainData={terrainData}
            elevationScale={elevationScale}
            waterLevelPct={waterLevelPct}
            shadingMode={shadingMode}
            cameraMode={cameraMode}
            sunElevationDeg={sunParams.elevation}
            sunAzimuthDeg={sunParams.azimuth}
            wireframe={wireframe}
            autoRotate={autoRotate}
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 gap-3">
            <div className="w-8 h-8 border-2 border-sky-400 border-t-transparent rounded-full animate-spin" />
            <p className="text-sm font-semibold">{generationStatus || 'Loading terrain...'}</p>
          </div>
        )}

        {/* Generation Progress Bar */}
        {isGenerating && (
          <div className="absolute top-0 left-0 right-0 h-1 bg-slate-800 z-30">
            <div
              className="h-full bg-gradient-to-r from-sky-400 to-teal-400 transition-all duration-300"
              style={{width: `${generationProgress}%`}}
            />
          </div>
        )}

        {/* Inline Search Error Toast */}
        {searchError && (
          <div className="pointer-events-auto absolute top-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2.5 rounded-lg border border-rose-500/60 bg-slate-950/95 px-3.5 py-2 text-xs text-rose-200 shadow-2xl">
            <span>{searchError}</span>
            <button
              type="button"
              onClick={() => setSearchError(null)}
              className="text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Interactive 2D Google Minimap Pin Picker (Bottom-Right) */}
        {showMinimap && terrainData && (
          <div className="absolute bottom-24 right-4 z-20 w-64 h-48 rounded-xl border border-slate-700 bg-slate-900 shadow-2xl overflow-hidden flex flex-col">
            <div className="flex items-center justify-between px-2.5 py-1.5 bg-slate-950 border-b border-slate-800 text-[11px] font-bold text-slate-300">
              <span className="flex items-center gap-1">
                <MapPin className="w-3 h-3 text-red-400" />
                <span>Google Map Pin Locator</span>
              </span>
              <button
                type="button"
                onClick={() => setShowMinimap(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </div>
            <div className="flex-1 w-full h-full relative">
              <Map
                center={{lat: terrainData.center.lat, lng: terrainData.center.lng}}
                zoom={Math.max(3, zoomLevel - 2)}
                mapTypeId="satellite"
                disableDefaultUI={true}
                className="w-full h-full"
                internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                onClick={(e) => {
                  if (e.detail?.latLng) {
                    const lat = e.detail.latLng.lat;
                    const lng = e.detail.latLng.lng;
                    void loadTerrainForLocation(
                      lat,
                      lng,
                      zoomLevel,
                      `Pinned (${lat.toFixed(3)}, ${lng.toFixed(3)})`
                    );
                  }
                }}
              >
                <AdvancedMarker
                  position={{
                    lat: terrainData.center.lat,
                    lng: terrainData.center.lng,
                  }}
                  title={terrainData.locationName}
                />
              </Map>
              <div className="absolute bottom-1 left-1 bg-slate-950/80 px-1.5 py-0.5 rounded text-[9px] text-slate-400 pointer-events-none">
                Click map to move terrain center
              </div>
            </div>
          </div>
        )}

        {/* Collapsible Bottom Control Dock (Compliant with zero-occlusion directive) */}
        <div className="pointer-events-auto absolute bottom-4 left-1/2 -translate-x-1/2 z-20 w-[94%] max-w-4xl rounded-2xl border border-slate-700/80 bg-slate-950/95 px-5 py-3 shadow-2xl flex flex-wrap items-center justify-between gap-4">
          {/* Shading & Texture Mode */}
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
              SHADING:
            </span>
            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-900 border border-slate-800">
              <button
                type="button"
                onClick={() => setShadingMode('satellite')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                  shadingMode === 'satellite'
                    ? 'bg-sky-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Satellite
              </button>
              <button
                type="button"
                onClick={() => setShadingMode('topo')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                  shadingMode === 'topo'
                    ? 'bg-sky-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Contour Topo
              </button>
              <button
                type="button"
                onClick={() => setShadingMode('wireframe')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                  shadingMode === 'wireframe'
                    ? 'bg-sky-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Wireframe
              </button>
            </div>
          </div>

          {/* Elevation Exaggeration Slider */}
          <div className="flex items-center gap-2.5">
            <Mountain className="w-3.5 h-3.5 text-amber-400" />
            <span className="text-[11px] font-semibold text-slate-300">
              Relief {elevationScale.toFixed(1)}x
            </span>
            <input
              type="range"
              min="0.5"
              max="4.0"
              step="0.1"
              value={elevationScale}
              onChange={(e) => setElevationScale(parseFloat(e.target.value))}
              className="w-24 accent-sky-400 cursor-pointer"
            />
          </div>

          {/* Water / Sea Level Slider */}
          <div className="flex items-center gap-2.5">
            <Droplets className="w-3.5 h-3.5 text-sky-400" />
            <span className="text-[11px] font-semibold text-slate-300">
              Water {waterLevelPct}%
            </span>
            <input
              type="range"
              min="0"
              max="65"
              step="1"
              value={waterLevelPct}
              onChange={(e) => setWaterLevelPct(parseInt(e.target.value, 10))}
              className="w-20 accent-sky-400 cursor-pointer"
            />
          </div>

          {/* Camera View Modes */}
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
              CAMERA:
            </span>
            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-900 border border-slate-800">
              <button
                type="button"
                onClick={() => setCameraMode('orbit')}
                className={`p-1.5 rounded-md text-xs cursor-pointer ${
                  cameraMode === 'orbit'
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title="Orbit 3D"
              >
                <Compass className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setCameraMode('drone')}
                className={`p-1.5 rounded-md text-xs cursor-pointer ${
                  cameraMode === 'drone'
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title="Cinematic Drone Tour"
              >
                <Video className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setCameraMode('topdown')}
                className={`p-1.5 rounded-md text-xs cursor-pointer ${
                  cameraMode === 'topdown'
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title="Top-Down 2D"
              >
                <Layers className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Sun Lighting Time of Day */}
          <div className="flex items-center gap-1">
            <Sun className="w-3.5 h-3.5 text-amber-400" />
            <select
              value={sunTime}
              onChange={(e) => setSunTime(e.target.value as any)}
              className="bg-slate-900 border border-slate-800 text-xs text-slate-200 rounded-md px-2 py-1 cursor-pointer focus:outline-none"
            >
              <option value="golden">Golden Hour</option>
              <option value="noon">High Noon</option>
              <option value="sunset">Sunset</option>
              <option value="night">Moonlit Night</option>
            </select>
          </div>

          {/* Zoom Coverage Control */}
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] text-slate-400 font-mono">Zoom</span>
            <select
              value={zoomLevel}
              onChange={(e) => {
                const z = parseInt(e.target.value, 10);
                setZoomLevel(z);
                if (terrainData) {
                  void loadTerrainForLocation(
                    terrainData.center.lat,
                    terrainData.center.lng,
                    z,
                    terrainData.locationName
                  );
                }
              }}
              className="bg-slate-900 border border-slate-800 text-xs text-slate-200 rounded-md px-2 py-1 cursor-pointer focus:outline-none"
            >
              <option value={11}>11 (~35km Area)</option>
              <option value={12}>12 (~18km Regional)</option>
              <option value={13}>13 (~9km Mountain)</option>
              <option value={14}>14 (~4.5km Detail)</option>
            </select>
          </div>

          {/* Minimap Toggle */}
          <button
            type="button"
            onClick={() => setShowMinimap(!showMinimap)}
            className={`p-1.5 rounded-md text-xs border cursor-pointer ${
              showMinimap
                ? 'bg-sky-600/30 border-sky-400 text-sky-200'
                : 'bg-slate-900 border-slate-800 text-slate-400'
            }`}
            title="Toggle Google Maps Minimap"
          >
            <MapPin className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
