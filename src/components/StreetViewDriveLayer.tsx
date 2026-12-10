import React, {useEffect, useRef, useState} from 'react';
import {useMapsLibrary} from '@vis.gl/react-google-maps';
import {AlertTriangle, Eye, MapPin} from 'lucide-react';
import {haversineMeters} from '../game/geoMath';
import type {
  ComputedDriveRoute,
  DriveMode,
  GamePhase,
  LatLngPoint,
  OpenWorldSession,
  VehiclePreset,
  VehicleTelemetry,
} from '../types/driving';

interface StreetViewDriveLayerProps {
  driveMode: DriveMode;
  route: ComputedDriveRoute | null;
  openWorldSession: OpenWorldSession | null;
  phase: GamePhase;
  telemetry: VehicleTelemetry;
  vehiclePreset: VehiclePreset;
  hudHidden: boolean;
  resetCounter: number;
}

function isQuotaError(err: unknown): boolean {
  const msg = String(err ?? '');
  return (
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('429')
  );
}

export const StreetViewDriveLayer: React.FC<StreetViewDriveLayerProps> = ({
  driveMode,
  route,
  openWorldSession,
  phase,
  telemetry,
  vehiclePreset,
  hudHidden,
  resetCounter,
}) => {
  const streetViewLib = useMapsLibrary('streetView');
  const panoContainerRef = useRef<HTMLDivElement | null>(null);
  const panoramaRef = useRef<google.maps.StreetViewPanorama | null>(null);
  const svServiceRef = useRef<google.maps.StreetViewService | null>(null);

  const currentPanoIdRef = useRef<string | null>(null);
  const lastQueryPosRef = useRef<LatLngPoint | null>(null);
  const lastSnapTimeRef = useRef<number>(0);
  const inFlightRef = useRef<boolean>(false);
  const lastPovRef = useRef<{heading: number; pitch: number}>({
    heading: 0,
    pitch: -1.5,
  });

  const [streetLabel, setStreetLabel] = useState<string>('');
  const [coverageMissing, setCoverageMissing] = useState<boolean>(false);
  const [panoReady, setPanoReady] = useState<boolean>(false);

  // Initialize StreetViewPanorama & StreetViewService once when Street View library is loaded
  useEffect(() => {
    if (!streetViewLib || !panoContainerRef.current) return;

    const pano = new streetViewLib.StreetViewPanorama(panoContainerRef.current, {
      visible: true,
      disableDefaultUI: true,
      addressControl: false,
      linksControl: false,
      panControl: false,
      zoomControl: false,
      fullscreenControl: false,
      enableCloseButton: false,
      clickToGo: false,
      scrollwheel: false,
      disableDoubleClickZoom: true,
      motionTracking: false,
      motionTrackingControl: false,
      showRoadLabels: true,
      pov: {
        heading: telemetry.headingDeg,
        pitch: -1.5,
      },
      zoom: 1,
    });

    const sv = new streetViewLib.StreetViewService();
    panoramaRef.current = pano;
    svServiceRef.current = sv;
    setPanoReady(true);

    return () => {
      pano.setVisible(false);
      panoramaRef.current = null;
      svServiceRef.current = null;
      currentPanoIdRef.current = null;
      lastQueryPosRef.current = null;
      setPanoReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [streetViewLib]);

  const activeSessionOrigin =
    driveMode === 'openworld'
      ? openWorldSession?.originLatLng
      : route?.originLatLng;
  const activeSessionId =
    driveMode === 'openworld' ? openWorldSession?.id : route?.id;

  // Snap to initial panorama when route/open-world session loads, resets, or Street View first mounts
  useEffect(() => {
    const pano = panoramaRef.current;
    const sv = svServiceRef.current;
    if (!pano || !sv || !streetViewLib || !activeSessionOrigin) return;

    let cancelled = false;
    const startTarget: LatLngPoint =
      telemetry.lat !== 0 || telemetry.lng !== 0
        ? {lat: telemetry.lat, lng: telemetry.lng}
        : activeSessionOrigin;

    lastQueryPosRef.current = startTarget;
    lastSnapTimeRef.current = performance.now();
    inFlightRef.current = true;

    sv.getPanorama({
      location: startTarget,
      radius: 85,
      preference: streetViewLib.StreetViewPreference.NEAREST,
      source: streetViewLib.StreetViewSource.OUTDOOR,
    })
      .then(({data}) => {
        if (cancelled || !panoramaRef.current) return;
        const loc = data?.location;
        if (loc?.pano) {
          currentPanoIdRef.current = loc.pano;
          panoramaRef.current.setPano(loc.pano);
          panoramaRef.current.setPov({
            heading: telemetry.headingDeg,
            pitch: -1.5,
          });
          lastPovRef.current = {heading: telemetry.headingDeg, pitch: -1.5};
          setStreetLabel(loc.description || loc.shortDescription || '');
          setCoverageMissing(false);
        } else {
          setCoverageMissing(true);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        setCoverageMissing(true);
      })
      .finally(() => {
        inFlightRef.current = false;
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panoReady, streetViewLib, driveMode, activeSessionId, resetCounter]);

  // Continuous real-time sync of vehicle heading, elevation pitch, and street progression
  useEffect(() => {
    const pano = panoramaRef.current;
    const sv = svServiceRef.current;
    if (!pano || !sv || !streetViewLib) return;

    // Update POV smoothly while actively driving so steering turns the 360 camera
    if (phase === 'playing') {
      const targetPitch = Math.max(
        -8,
        Math.min(8, -1.5 - telemetry.gradePct * 0.35)
      );
      let headingDiff = Math.abs(telemetry.headingDeg - lastPovRef.current.heading);
      if (headingDiff > 180) headingDiff = 360 - headingDiff;
      const pitchDiff = Math.abs(targetPitch - lastPovRef.current.pitch);

      if (headingDiff >= 0.25 || pitchDiff >= 0.4) {
        pano.setPov({
          heading: telemetry.headingDeg,
          pitch: targetPitch,
        });
        lastPovRef.current = {
          heading: telemetry.headingDeg,
          pitch: targetPitch,
        };
      }
    }

    // Query next Street View panorama node every ~13 meters along driven trajectory
    const curPos: LatLngPoint = {lat: telemetry.lat, lng: telemetry.lng};
    if (curPos.lat === 0 && curPos.lng === 0) return;

    const prevPos = lastQueryPosRef.current;
    const distMoved = prevPos ? haversineMeters(prevPos, curPos) : 999;
    const now = performance.now();

    if (
      distMoved >= 13 &&
      !inFlightRef.current &&
      now - lastSnapTimeRef.current >= 260
    ) {
      lastQueryPosRef.current = curPos;
      lastSnapTimeRef.current = now;
      inFlightRef.current = true;

      sv.getPanorama({
        location: curPos,
        radius: 55,
        preference: streetViewLib.StreetViewPreference.NEAREST,
        source: streetViewLib.StreetViewSource.OUTDOOR,
      })
        .then(({data}) => {
          const loc = data?.location;
          if (loc?.pano && panoramaRef.current) {
            if (loc.pano !== currentPanoIdRef.current) {
              currentPanoIdRef.current = loc.pano;
              panoramaRef.current.setPano(loc.pano);
            }
            const desc = loc.description || loc.shortDescription || '';
            if (desc) setStreetLabel(desc);
            setCoverageMissing(false);
          }
        })
        .catch((err) => {
          if (isQuotaError(err)) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          } else {
            // Normal gap in Street View coverage (e.g. tunnel or private road)
            setCoverageMissing(true);
          }
        })
        .finally(() => {
          inFlightRef.current = false;
        });
    }
  }, [
    streetViewLib,
    phase,
    telemetry.lat,
    telemetry.lng,
    telemetry.headingDeg,
    telemetry.gradePct,
  ]);

  // Normalized lateral road offset (-1 to +1 across 21m corridor)
  const lanePct = Math.max(
    4,
    Math.min(96, 50 + (telemetry.lateralOffsetM / 10.5) * 46)
  );
  const wheelDeg = ((-telemetry.steerAngle * 180) / Math.PI) * 3.1;

  return (
    <div className="fixed inset-0 w-screen h-screen z-0 bg-slate-950 overflow-hidden">
      {/* Live Google Street View 360 Viewport (explicit full dimensions) */}
      <div
        ref={panoContainerRef}
        className={`w-full h-full ${
          phase === 'playing' ? 'pointer-events-none' : 'pointer-events-auto'
        }`}
      />

      {/* Subtle windshield hood edge + drift/boost vignette (CSS only, zero backdrop-filter) */}
      {phase === 'playing' && (
        <div
          className="pointer-events-none fixed inset-0 z-10"
          style={{
            boxShadow: telemetry.isDrifting
              ? 'inset 0 0 90px rgba(245, 158, 11, 0.28)'
              : telemetry.offRoadPenalty
                ? 'inset 0 0 90px rgba(239, 68, 68, 0.32)'
                : 'inset 0 -80px 90px rgba(2, 6, 23, 0.72)',
          }}
        />
      )}

      {/* Top-Center Street View Location & Coverage Status Pill */}
      {phase === 'playing' && !hudHidden && (
        <div className="pointer-events-none fixed top-4 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-1.5">
          <div className="rounded-lg border border-slate-700/90 bg-slate-950/90 px-3 py-1.5 shadow-xl flex items-center gap-2 text-xs">
            <Eye className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span className="font-bold uppercase tracking-wider text-sky-300">
              Street View
            </span>
            {streetLabel && (
              <>
                <span className="text-slate-600">·</span>
                <span className="text-slate-200 font-medium max-w-[240px] truncate flex items-center gap-1">
                  <MapPin className="w-3 h-3 text-emerald-400 shrink-0" />
                  {streetLabel}
                </span>
              </>
            )}
          </div>

          {coverageMissing && (
            <div className="rounded-md border border-amber-500/60 bg-slate-950/95 px-2.5 py-1 text-[11px] text-amber-300 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              No Street View coverage on this stretch — holding nearest view
            </div>
          )}
        </div>
      )}

      {/* Bottom Windshield Cockpit: Steering Wheel + Lane Corridor Tracker */}
      {phase === 'playing' && !hudHidden && (
        <div className="pointer-events-none fixed bottom-20 left-1/2 -translate-x-1/2 z-20 flex items-center gap-4 rounded-xl border border-slate-700/80 bg-slate-950/90 px-4 py-2 shadow-2xl">
          {/* Dynamic Steering Wheel */}
          <div
            className="w-10 h-10 flex items-center justify-center transition-transform duration-75"
            style={{transform: `rotate(${wheelDeg}deg)`}}
            title="Steering Wheel"
          >
            <svg viewBox="0 0 40 40" className="w-10 h-10">
              <circle
                cx="20"
                cy="20"
                r="16"
                fill="none"
                stroke="#334155"
                strokeWidth="4.2"
              />
              <path
                d="M 14 5.5 A 16 16 0 0 1 26 5.5"
                fill="none"
                stroke={vehiclePreset.paintHex}
                strokeWidth="4.4"
                strokeLinecap="round"
              />
              <line
                x1="5"
                y1="20"
                x2="35"
                y2="20"
                stroke="#64748b"
                strokeWidth="3"
              />
              <line
                x1="20"
                y1="20"
                x2="20"
                y2="35"
                stroke="#64748b"
                strokeWidth="3"
              />
              <circle cx="20" cy="20" r="4" fill="#0f172a" stroke="#94a3b8" strokeWidth="1.5" />
            </svg>
          </div>

          {/* Lateral Road Position Bar */}
          <div className="w-40 space-y-1">
            <div className="flex items-center justify-between text-[10px] font-mono-num uppercase tracking-wider">
              <span className="text-slate-400">Road Lane</span>
              <span
                className={
                  telemetry.offRoadPenalty
                    ? 'text-rose-400 font-bold'
                    : 'text-sky-300 font-bold'
                }
              >
                {telemetry.lateralOffsetM > 0 ? '+' : ''}
                {telemetry.lateralOffsetM.toFixed(1)}m
              </span>
            </div>
            <div className="relative h-2.5 w-full rounded bg-slate-800 border border-slate-700 overflow-hidden">
              {/* Centerline tick */}
              <div className="absolute left-1/2 top-0 bottom-0 w-px bg-amber-400/60" />
              {/* Car position marker */}
              <div
                className="absolute top-0.5 bottom-0.5 w-2.5 -ml-1.25 rounded-xs transition-all duration-75"
                style={{
                  left: `${lanePct}%`,
                  backgroundColor: telemetry.offRoadPenalty
                    ? '#f43f5e'
                    : vehiclePreset.paintHex,
                }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
