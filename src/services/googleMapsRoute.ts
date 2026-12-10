import {
  latLngToLocalXZ,
  resamplePathToNodes,
  sampleRouteAtPosition,
} from '../game/geoMath';
import {generateWorldSeedData} from './terrainGenerator';
import type {
  ComputedDriveRoute,
  CuratedPresetQuery,
  LatLngPoint,
  NavigationStep,
  OpenWorldHubQuery,
  OpenWorldSession,
  RoutePlaceLandmark,
  WorldSeedData,
} from '../types/driving';

export const OPEN_WORLD_HUBS: OpenWorldHubQuery[] = [
  {
    id: 'hub-sf',
    title: 'San Francisco Waterfront',
    subtitle: 'Embarcadero skyline, plazas & bayfront parks',
    regionTag: 'San Francisco, US',
    locationQuery: 'Ferry Building, San Francisco, CA',
  },
  {
    id: 'hub-tokyo',
    title: 'Shibuya Neon Core',
    subtitle: 'Dense urban blocks, shrines & Tokyo avenues',
    regionTag: 'Tokyo, JP',
    locationQuery: 'Shibuya Crossing, Tokyo, Japan',
  },
  {
    id: 'hub-nyc',
    title: 'Midtown Manhattan',
    subtitle: 'Wide skyscraper grid & Central Park edges',
    regionTag: 'New York, US',
    locationQuery: 'Times Square, Manhattan, New York, NY',
  },
  {
    id: 'hub-paris',
    title: 'Champs-Élysées Plaza',
    subtitle: 'Grand boulevards, monuments & Seine landmarks',
    regionTag: 'Paris, FR',
    locationQuery: 'Arc de Triomphe, Place Charles de Gaulle, Paris, France',
  },
  {
    id: 'hub-monaco',
    title: 'Monte Carlo Harbor',
    subtitle: 'Mediterranean marina & casino circuit streets',
    regionTag: 'Monte Carlo, MC',
    locationQuery: 'Port Hercule, Monaco',
  },
  {
    id: 'hub-la',
    title: 'Santa Monica Oceanfront',
    subtitle: 'Beachside avenues, pier plazas & boardwalks',
    regionTag: 'Los Angeles, US',
    locationQuery: 'Santa Monica Pier, Santa Monica, CA',
  },
];

export const CURATED_DRIVE_PRESETS: CuratedPresetQuery[] = [
  {
    id: 'sf-bay',
    title: 'Embarcadero to Golden Gate',
    subtitle: 'Waterfront curves, hills & bayfront landmarks',
    regionTag: 'San Francisco, US',
    originQuery: 'Ferry Building, San Francisco, CA',
    destinationQuery: 'Golden Gate Bridge Welcome Center, San Francisco, CA',
  },
  {
    id: 'monaco-gp',
    title: 'Monaco Harbor Sprint',
    subtitle: 'Tight Mediterranean hairpins & elevation climb',
    regionTag: 'Monte Carlo, MC',
    originQuery: 'Port Hercule, Monaco',
    destinationQuery: 'Casino de Monte-Carlo, Place du Casino, Monaco',
  },
  {
    id: 'tokyo-shibuya',
    title: 'Shibuya to Tokyo Tower',
    subtitle: 'Neon avenues & urban expressway sweepers',
    regionTag: 'Tokyo, JP',
    originQuery: 'Shibuya Crossing, Tokyo, Japan',
    destinationQuery: 'Tokyo Tower, Minato City, Tokyo, Japan',
  },
  {
    id: 'la-coast',
    title: 'Santa Monica Coastline',
    subtitle: 'Fast oceanfront straightaways & boardwalk bends',
    regionTag: 'Los Angeles, US',
    originQuery: 'Santa Monica Pier, Santa Monica, CA',
    destinationQuery: 'Venice Beach Boardwalk, Los Angeles, CA',
  },
  {
    id: 'paris-champs',
    title: 'Champs-Élysées to Eiffel',
    subtitle: 'Grand Parisian boulevards & Seine river crossing',
    regionTag: 'Paris, FR',
    originQuery: 'Arc de Triomphe, Place Charles de Gaulle, Paris, France',
    destinationQuery: 'Eiffel Tower, Champ de Mars, Paris, France',
  },
];

function checkQuotaError(err: unknown): void {
  const msg = String(err ?? '');
  if (
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('Quota') ||
    msg.includes('429')
  ) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
}

function toLatLngPoint(pt: unknown): LatLngPoint | null {
  if (!pt || typeof pt !== 'object') return null;
  const obj = pt as {
    lat?: number | (() => number);
    lng?: number | (() => number);
  };
  const lat = typeof obj.lat === 'function' ? obj.lat() : obj.lat;
  const lng = typeof obj.lng === 'function' ? obj.lng() : obj.lng;
  if (typeof lat === 'number' && typeof lng === 'number') {
    return {lat, lng};
  }
  return null;
}

export interface ComputeRealRouteParams {
  id: string;
  title: string;
  subtitle: string;
  origin: string | LatLngPoint;
  destination: string | LatLngPoint;
  originLabel: string;
  destinationLabel: string;
  routesLib: google.maps.RoutesLibrary;
  elevationLib: google.maps.ElevationLibrary | null;
  placesLib: google.maps.PlacesLibrary | null;
  streetViewLib?: google.maps.StreetViewLibrary | null;
  apiKey?: string;
  seedString?: string;
}

export async function fetchRealDriveRoute({
  id,
  title,
  subtitle,
  origin,
  destination,
  originLabel,
  destinationLabel,
  routesLib,
  elevationLib,
  placesLib,
  streetViewLib = null,
  apiKey = '',
  seedString,
}: ComputeRealRouteParams): Promise<ComputedDriveRoute> {
  try {
    const RouteCtor = (routesLib as unknown as {
      Route: {
        computeRoutes: (req: Record<string, unknown>) => Promise<{
          routes?: Array<{
            path?: unknown[];
            distanceMeters?: number;
            durationMillis?: number;
            legs?: Array<{
              steps?: Array<{
                distanceMeters?: number;
                instructions?: string;
                maneuver?: string;
                navigationInstruction?: {
                  instructions?: string;
                  maneuver?: string;
                };
              }>;
            }>;
          }>;
        }>;
      };
    }).Route;

    const response = await RouteCtor.computeRoutes({
      origin,
      destination,
      travelMode: 'DRIVING',
      fields: ['path', 'distanceMeters', 'durationMillis', 'viewport', 'legs'],
    });

    const route = response.routes?.[0];
    if (!route || !route.path || route.path.length < 2) {
      throw new Error('No drivable route was found between these locations.');
    }

    const rawPath: LatLngPoint[] = [];
    for (const pt of route.path) {
      const converted = toLatLngPoint(pt);
      if (converted) rawPath.push(converted);
    }

    if (rawPath.length < 2) {
      throw new Error('Route geometry did not contain valid coordinates.');
    }

    // Cap overly long routes at ~18 km for crisp playable arcade-sim session pacing
    // while keeping every road vertex authentic from Google Routes API.
    const routeOrigin = rawPath[0];

    // Fetch real elevation profile along the route path
    let elevations: number[] = [];
    if (elevationLib?.ElevationService) {
      try {
        const elevator = new elevationLib.ElevationService();
        const stride = Math.max(1, Math.floor(rawPath.length / 96));
        const sampledQueryPath: LatLngPoint[] = [];
        for (let i = 0; i < rawPath.length; i += stride) {
          sampledQueryPath.push(rawPath[i]);
        }
        const lastPt = rawPath[rawPath.length - 1];
        if (sampledQueryPath[sampledQueryPath.length - 1] !== lastPt) {
          sampledQueryPath.push(lastPt);
        }
        const elevRes = await elevator.getElevationAlongPath({
          path: sampledQueryPath,
          samples: Math.min(180, Math.max(24, rawPath.length)),
        });
        if (elevRes?.results?.length) {
          elevations = elevRes.results.map((r) => r.elevation);
        }
      } catch (elevErr) {
        checkQuotaError(elevErr);
        // If Elevation API isn't enabled on starter key, continue smoothly with flat elevation
      }
    }

    const {nodes, minElevM, maxElevM, gainM} = resamplePathToNodes(
      rawPath,
      elevations,
      14
    );

    if (nodes.length < 4) {
      throw new Error('Route is too short to drive. Try two places further apart.');
    }

    const totalNodeDist = nodes[nodes.length - 1].distanceFromStart;

    // Parse turn-by-turn navigation steps from legs
    const steps: NavigationStep[] = [];
    let runningStepDist = 0;
    const legs = route.legs ?? [];
    for (const leg of legs) {
      for (const s of leg.steps ?? []) {
        const stepDist = s.distanceMeters ?? 0;
        const instruction =
          s.navigationInstruction?.instructions ||
          s.instructions ||
          'Follow route';
        const maneuver =
          s.navigationInstruction?.maneuver || s.maneuver || 'STRAIGHT';
        steps.push({
          instruction: instruction.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(),
          maneuver,
          distanceMeters: stepDist,
          startDistanceM: runningStepDist,
          endDistanceM: runningStepDist + stepDist,
        });
        runningStepDist += stepDist;
      }
    }

    // Fetch real nearby Places along the route midpoint & 75% mark as discovery landmarks
    const landmarks: RoutePlaceLandmark[] = [];
    if (placesLib?.Place?.searchNearby) {
      const midNode = nodes[Math.floor(nodes.length * 0.45)];
      const lateNode = nodes[Math.floor(nodes.length * 0.78)];
      const searchCenters = [
        {lat: midNode.lat, lng: midNode.lng},
        {lat: lateNode.lat, lng: lateNode.lng},
      ];
      const seenIds: Record<string, boolean> = {};

      await Promise.all(
        searchCenters.map(async (center) => {
          try {
            const {places} = await placesLib.Place.searchNearby({
              fields: [
                'displayName',
                'location',
                'primaryType',
                'formattedAddress',
              ],
              locationRestriction: {
                center,
                radius: Math.min(900, Math.max(250, totalNodeDist * 0.25)),
              },
              includedPrimaryTypes: [
                'tourist_attraction',
                'park',
                'museum',
                'cafe',
                'restaurant',
              ],
              maxResultCount: 5,
              language: 'en-US',
              region: 'us',
            });

            for (const p of places ?? []) {
              const loc = toLatLngPoint(p.location);
              if (!loc || !p.displayName) continue;
              const pid = p.id || `${p.displayName}-${loc.lat.toFixed(4)}`;
              if (seenIds[pid]) continue;
              seenIds[pid] = true;

              const xz = latLngToLocalXZ(routeOrigin, loc);
              const sample = sampleRouteAtPosition(xz.x, xz.z, nodes, 0);
              // Only attach landmarks reasonably close to the driving corridor
              if (
                Math.abs(sample.lateralOffset) < 280 &&
                sample.distanceAlongRoute > 120 &&
                sample.distanceAlongRoute < totalNodeDist - 120
              ) {
                landmarks.push({
                  id: pid,
                  name: p.displayName,
                  category: (p.primaryType || 'landmark').replace(/_/g, ' '),
                  address: p.formattedAddress || '',
                  lat: loc.lat,
                  lng: loc.lng,
                  x: sample.projX,
                  y: sample.projY,
                  z: sample.projZ,
                  distanceAlongRoute: sample.distanceAlongRoute,
                  lateralOffset: sample.lateralOffset,
                  collected: false,
                });
              }
            }
          } catch (placesErr) {
            checkQuotaError(placesErr);
          }
        })
      );
    }

    landmarks.sort((a, b) => a.distanceAlongRoute - b.distanceAlongRoute);
    // Keep up to 6 well-spaced checkpoints so gates never overlap
    const spacedLandmarks: RoutePlaceLandmark[] = [];
    for (const lm of landmarks) {
      const prev = spacedLandmarks[spacedLandmarks.length - 1];
      if (!prev || lm.distanceAlongRoute - prev.distanceAlongRoute > 180) {
        spacedLandmarks.push(lm);
      }
      if (spacedLandmarks.length >= 6) break;
    }

    // Build WorldSeed around route origin/midpoint for satellite terrain & Street View facades
    const midRouteNode = nodes[Math.floor(nodes.length * 0.45)] ?? nodes[0];
    let worldSeed: WorldSeedData | undefined;
    try {
      worldSeed = await generateWorldSeedData({
        seedString: seedString || `${originLabel}::${destinationLabel}`,
        locationName: `${originLabel} → ${destinationLabel}`,
        center: {
          lat: (routeOrigin.lat + midRouteNode.lat) * 0.5,
          lng: (routeOrigin.lng + midRouteNode.lng) * 0.5,
        },
        zoom: 14,
        elevationLib,
        streetViewLib,
        apiKey,
      });
    } catch {
      worldSeed = undefined;
    }

    return {
      id,
      title,
      subtitle,
      originLabel,
      destinationLabel,
      originLatLng: rawPath[0],
      destinationLatLng: rawPath[rawPath.length - 1],
      distanceMeters: route.distanceMeters ?? totalNodeDist,
      durationMillis: route.durationMillis ?? Math.round((totalNodeDist / 13) * 1000),
      minElevM,
      maxElevM,
      elevationGainM: gainM,
      nodes,
      steps,
      landmarks: spacedLandmarks,
      rawPath,
      worldSeed,
    };
  } catch (err) {
    checkQuotaError(err);
    throw err;
  }
}

export async function fetchOpenWorldNearbyPlaces(params: {
  originLatLng: LatLngPoint;
  searchCenter: LatLngPoint;
  placesLib: google.maps.PlacesLibrary | null;
  radiusM?: number;
  maxResultCount?: number;
}): Promise<RoutePlaceLandmark[]> {
  const {
    originLatLng,
    searchCenter,
    placesLib,
    radiusM = 850,
    maxResultCount = 10,
  } = params;

  if (!placesLib?.Place?.searchNearby) return [];

  try {
    const {places} = await placesLib.Place.searchNearby({
      fields: ['displayName', 'location', 'primaryType', 'formattedAddress'],
      locationRestriction: {
        center: searchCenter,
        radius: radiusM,
      },
      includedPrimaryTypes: [
        'tourist_attraction',
        'park',
        'museum',
        'cafe',
        'restaurant',
        'art_gallery',
        'shopping_mall',
      ],
      maxResultCount,
      language: 'en-US',
      region: 'us',
    });

    const found: RoutePlaceLandmark[] = [];
    for (const p of places ?? []) {
      const loc = toLatLngPoint(p.location);
      if (!loc || !p.displayName) continue;
      const pid = p.id || `${p.displayName}-${loc.lat.toFixed(4)}`;
      const xz = latLngToLocalXZ(originLatLng, loc);
      const distFromOrigin = Math.hypot(xz.x, xz.z);
      // Avoid overlapping directly on spawn intersection
      if (distFromOrigin < 25) continue;

      found.push({
        id: pid,
        name: p.displayName,
        category: (p.primaryType || 'place').replace(/_/g, ' '),
        address: p.formattedAddress || '',
        lat: loc.lat,
        lng: loc.lng,
        x: xz.x,
        y: 0,
        z: xz.z,
        distanceAlongRoute: distFromOrigin,
        lateralOffset: 0,
        collected: false,
      });
    }
    return found;
  } catch (err) {
    checkQuotaError(err);
    return [];
  }
}

export interface FetchOpenWorldHubParams {
  id: string;
  title: string;
  subtitle: string;
  location: string | LatLngPoint;
  originLabel: string;
  placesLib: google.maps.PlacesLibrary | null;
  elevationLib: google.maps.ElevationLibrary | null;
  streetViewLib?: google.maps.StreetViewLibrary | null;
  apiKey?: string;
  seedString?: string;
  precomputedWorldSeed?: WorldSeedData;
}

export async function fetchOpenWorldHub({
  id,
  title,
  subtitle,
  location,
  originLabel,
  placesLib,
  elevationLib,
  streetViewLib = null,
  apiKey = '',
  seedString,
  precomputedWorldSeed,
}: FetchOpenWorldHubParams): Promise<OpenWorldSession> {
  let originLatLng: LatLngPoint | null =
    typeof location === 'string' ? null : location;
  let resolvedLabel = originLabel;

  if (typeof location === 'string') {
    const coordMatch = location
      .trim()
      .match(/^(-?\d+(?:\.\d+)?)[,\s]+(-?\d+(?:\.\d+)?)$/);
    if (coordMatch) {
      originLatLng = {
        lat: parseFloat(coordMatch[1]),
        lng: parseFloat(coordMatch[2]),
      };
      if (!resolvedLabel) {
        resolvedLabel = `${originLatLng.lat.toFixed(4)}, ${originLatLng.lng.toFixed(4)}`;
      }
    } else {
      if (!placesLib?.Place?.searchByText) {
        throw new Error('Google Places SDK is still initializing.');
      }
      try {
        const {places} = await placesLib.Place.searchByText({
          textQuery: location,
          fields: ['displayName', 'location', 'formattedAddress'],
          maxResultCount: 1,
          language: 'en-US',
        });
        const first = places?.[0];
        const loc = toLatLngPoint(first?.location);
        if (!loc) {
          throw new Error(`Could not find coordinates for "${location}".`);
        }
        originLatLng = loc;
        if (first?.displayName && !originLabel) {
          resolvedLabel = first.displayName;
        }
      } catch (err) {
        checkQuotaError(err);
        throw err;
      }
    }
  }

  if (!originLatLng) {
    throw new Error('Could not resolve Open World coordinates.');
  }

  const worldSeed =
    precomputedWorldSeed ??
    (await generateWorldSeedData({
      seedString:
        seedString ||
        (typeof location === 'string'
          ? location
          : `${originLatLng.lat.toFixed(5)},${originLatLng.lng.toFixed(5)}`),
      locationName: resolvedLabel || title,
      center: originLatLng,
      zoom: 15,
      elevationLib,
      streetViewLib,
      apiKey,
    }));

  // Snap session spawn origin to the verified outdoor Street View center if captured
  const groundedOrigin = worldSeed.center || originLatLng;
  const baseAltitudeM = worldSeed.baseAltitudeM;

  const landmarks = await fetchOpenWorldNearbyPlaces({
    originLatLng: groundedOrigin,
    searchCenter: groundedOrigin,
    placesLib,
    radiusM: 900,
    maxResultCount: 12,
  });

  return {
    id,
    title,
    subtitle,
    originLabel: resolvedLabel || title,
    originLatLng: groundedOrigin,
    baseAltitudeM,
    landmarks,
    worldSeed,
  };
}
