import React, {useEffect, useRef, useState} from 'react';
import {
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
  useMap,
} from '@vis.gl/react-google-maps';
import {Maximize2, Minimize2, Satellite, Map as MapIcon} from 'lucide-react';
import type {
  ComputedDriveRoute,
  DriveMode,
  LatLngPoint,
  OpenWorldSession,
  VehicleTelemetry,
} from '../types/driving';

interface LiveGoogleMapHudProps {
  driveMode: DriveMode;
  route: ComputedDriveRoute | null;
  openWorldSession: OpenWorldSession | null;
  telemetry: VehicleTelemetry;
  expanded: boolean;
  onToggleExpand: () => void;
  onTeleportOpenWorld: (loc: LatLngPoint) => void;
}

const RoutePolylineOverlay: React.FC<{
  driveMode: DriveMode;
  route: ComputedDriveRoute | null;
}> = ({driveMode, route}) => {
  const map = useMap('gps-live-map');
  const polyRef = useRef<google.maps.Polyline | null>(null);

  useEffect(() => {
    if (polyRef.current) {
      polyRef.current.setMap(null);
      polyRef.current = null;
    }

    if (!map || driveMode !== 'route' || !route || route.rawPath.length < 2) {
      return;
    }

    const line = new google.maps.Polyline({
      path: route.rawPath,
      geodesic: true,
      strokeColor: '#38bdf8',
      strokeOpacity: 0.92,
      strokeWeight: 5,
      map,
    });
    polyRef.current = line;

    return () => {
      line.setMap(null);
      polyRef.current = null;
    };
  }, [map, driveMode, route]);

  return null;
};

const CameraFollower: React.FC<{
  driveMode: DriveMode;
  lat: number;
  lng: number;
  expanded: boolean;
  route: ComputedDriveRoute | null;
}> = ({driveMode, lat, lng, expanded, route}) => {
  const map = useMap('gps-live-map');
  const lastPanRef = useRef(0);

  useEffect(() => {
    if (!map) return;
    if (expanded && driveMode === 'route' && route) {
      const bounds = new google.maps.LatLngBounds();
      for (const p of route.rawPath) {
        bounds.extend(p);
      }
      map.fitBounds(bounds, 48);
      return;
    }

    if (expanded && driveMode === 'openworld') {
      map.panTo({lat, lng});
      map.setZoom(15);
      return;
    }

    const now = performance.now();
    if (now - lastPanRef.current < 160) return;
    lastPanRef.current = now;
    map.panTo({lat, lng});
  }, [map, driveMode, lat, lng, expanded, route]);

  return null;
};

export const LiveGoogleMapHud: React.FC<LiveGoogleMapHudProps> = ({
  driveMode,
  route,
  openWorldSession,
  telemetry,
  expanded,
  onToggleExpand,
  onTeleportOpenWorld,
}) => {
  const [mapType, setMapType] = useState<'roadmap' | 'hybrid'>('hybrid');

  const fallbackCenter =
    driveMode === 'openworld'
      ? openWorldSession?.originLatLng
      : route?.originLatLng;

  const center =
    telemetry.lat !== 0 || telemetry.lng !== 0
      ? {lat: telemetry.lat, lng: telemetry.lng}
      : fallbackCenter ?? {lat: 37.7955, lng: -122.3937};

  const activeLandmarks =
    driveMode === 'openworld'
      ? openWorldSession?.landmarks ?? []
      : route?.landmarks ?? [];

  return (
    <div
      className={
        expanded
          ? 'pointer-events-auto fixed inset-6 z-40 rounded-xl border border-slate-700 bg-slate-950 shadow-2xl overflow-hidden flex flex-col'
          : 'pointer-events-auto fixed bottom-4 left-4 z-20 w-[236px] h-[168px] rounded-xl border border-slate-700/90 bg-slate-950 shadow-2xl overflow-hidden flex flex-col'
      }
    >
      {/* Top bar */}
      <div className="flex items-center justify-between px-2.5 py-1.5 bg-slate-900 border-b border-slate-800 text-[11px] font-semibold tracking-wide text-slate-200">
        <div className="flex items-center gap-1.5 truncate">
          <span className="inline-block w-2 h-2 rounded-full bg-sky-400" />
          <span className="uppercase tracking-wider text-sky-300">
            {driveMode === 'openworld' ? 'Open World GPS' : 'Live GPS'}
          </span>
          {expanded && driveMode === 'route' && route && (
            <span className="text-slate-400 font-normal truncate ml-2">
              {route.originLabel} → {route.destinationLabel}
            </span>
          )}
          {expanded && driveMode === 'openworld' && (
            <span className="text-emerald-300 font-normal truncate ml-2">
              Click anywhere on map to teleport
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() =>
              setMapType((prev) => (prev === 'hybrid' ? 'roadmap' : 'hybrid'))
            }
            title="Toggle Satellite / Roadmap"
            className="p-1 rounded hover:bg-slate-800 text-slate-300 transition-colors cursor-pointer"
          >
            {mapType === 'hybrid' ? (
              <MapIcon className="w-3.5 h-3.5" />
            ) : (
              <Satellite className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={onToggleExpand}
            title={expanded ? 'Minimize Map (M)' : 'Expand Map (M)'}
            className="p-1 rounded hover:bg-slate-800 text-slate-300 transition-colors cursor-pointer"
          >
            {expanded ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Map Container with explicit dimensions (CF2) */}
      <div className="relative flex-1 w-full h-full min-h-[120px]">
        <GoogleMap
          id="gps-live-map"
          mapId="DEMO_MAP_ID"
          defaultCenter={center}
          defaultZoom={expanded ? 14 : 16}
          mapTypeId={mapType}
          disableDefaultUI={true}
          gestureHandling={expanded ? 'greedy' : 'none'}
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          onClick={(e) => {
            if (expanded && driveMode === 'openworld' && e.detail.latLng) {
              onTeleportOpenWorld({
                lat: e.detail.latLng.lat,
                lng: e.detail.latLng.lng,
              });
            }
          }}
          style={{width: '100%', height: '100%'}}
        >
          <RoutePolylineOverlay driveMode={driveMode} route={route} />
          <CameraFollower
            driveMode={driveMode}
            lat={center.lat}
            lng={center.lng}
            expanded={expanded}
            route={route}
          />

          {driveMode === 'route' && route && (
            <>
              <AdvancedMarker
                position={route.originLatLng}
                title={route.originLabel}
              >
                <Pin
                  background="#0ea5e9"
                  borderColor="#0369a1"
                  glyphColor="#ffffff"
                  scale={0.75}
                />
              </AdvancedMarker>
              <AdvancedMarker
                position={route.destinationLatLng}
                title={route.destinationLabel}
              >
                <Pin
                  background="#10b981"
                  borderColor="#047857"
                  glyphColor="#ffffff"
                  scale={0.85}
                />
              </AdvancedMarker>
            </>
          )}

          {driveMode === 'openworld' && openWorldSession && (
            <AdvancedMarker
              position={openWorldSession.originLatLng}
              title={openWorldSession.originLabel}
            >
              <Pin
                background="#f59e0b"
                borderColor="#b45309"
                glyphColor="#ffffff"
                scale={0.75}
              />
            </AdvancedMarker>
          )}

          {activeLandmarks.map((lm) => (
            <AdvancedMarker
              key={lm.id}
              position={{lat: lm.lat, lng: lm.lng}}
              title={lm.name}
            >
              <div
                className={`w-3 h-3 rounded-full border-2 ${
                  lm.collected
                    ? 'bg-emerald-400 border-emerald-950'
                    : 'bg-amber-400 border-amber-950'
                }`}
              />
            </AdvancedMarker>
          ))}

          {/* Parked Hero Car Marker when player is on foot */}
          {!telemetry.inVehicle &&
            (telemetry.carLat !== 0 || telemetry.carLng !== 0) && (
              <AdvancedMarker
                position={{lat: telemetry.carLat, lng: telemetry.carLng}}
                title="Parked Car (Press G to Summon)"
              >
                <div className="px-1.5 py-0.5 rounded bg-amber-500 border border-slate-950 text-[9px] font-extrabold text-slate-950 shadow-md">
                  CAR
                </div>
              </AdvancedMarker>
            )}

          {/* Live Player Arrow */}
          <AdvancedMarker position={center} title="Your Position">
            <div
              style={{
                transform: `rotate(${telemetry.headingDeg}deg)`,
              }}
              className="w-6 h-6 flex items-center justify-center"
            >
              <svg
                viewBox="0 0 24 24"
                className="w-6 h-6 drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]"
              >
                <polygon
                  points="12,2 20,20 12,16 4,20"
                  fill="#38bdf8"
                  stroke="#0f172a"
                  strokeWidth="2"
                />
              </svg>
            </div>
          </AdvancedMarker>
        </GoogleMap>
      </div>
    </div>
  );
};
