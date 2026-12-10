import type {LatLngPoint, RouteNode} from '../types/driving';

const EARTH_RADIUS_M = 6371000;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

/**
 * Projects a geographic lat/lng coordinate into Three.js local metric space (1 unit = 1m).
 * Origin (0, 0) corresponds to `origin`.
 * +X = East, -Z = North (+Z = South, matching Three.js right-handed coordinates).
 */
export function latLngToLocalXZ(
  origin: LatLngPoint,
  point: LatLngPoint
): {x: number; z: number} {
  const lat0 = origin.lat * DEG_TO_RAD;
  const dLat = (point.lat - origin.lat) * DEG_TO_RAD;
  const dLng = (point.lng - origin.lng) * DEG_TO_RAD;

  const x = dLng * Math.cos(lat0) * EARTH_RADIUS_M;
  const z = -dLat * EARTH_RADIUS_M;
  return {x, z};
}

/**
 * Inverse projection from Three.js local metric (x, z) back to real-world lat/lng.
 */
export function localXZToLatLng(
  origin: LatLngPoint,
  x: number,
  z: number
): LatLngPoint {
  const lat0 = origin.lat * DEG_TO_RAD;
  const dLat = (-z / EARTH_RADIUS_M) * RAD_TO_DEG;
  const dLng = (x / (EARTH_RADIUS_M * Math.cos(lat0))) * RAD_TO_DEG;
  return {
    lat: origin.lat + dLat,
    lng: origin.lng + dLng,
  };
}

export function haversineMeters(a: LatLngPoint, b: LatLngPoint): number {
  const dLat = (b.lat - a.lat) * DEG_TO_RAD;
  const dLng = (b.lng - a.lng) * DEG_TO_RAD;
  const lat1 = a.lat * DEG_TO_RAD;
  const lat2 = b.lat * DEG_TO_RAD;
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/**
 * Resamples a raw GPS path into evenly spaced nodes (~stepMeters apart)
 * with smooth corners, tangent vectors, and compass headings.
 */
export function resamplePathToNodes(
  rawPath: LatLngPoint[],
  elevationsM: number[],
  stepMeters = 14
): {nodes: RouteNode[]; minElevM: number; maxElevM: number; gainM: number} {
  if (rawPath.length < 2) {
    return {nodes: [], minElevM: 0, maxElevM: 0, gainM: 0};
  }

  const origin = rawPath[0];
  const rawXZ = rawPath.map((p) => latLngToLocalXZ(origin, p));

  // Compute cumulative raw distances
  const rawCum: number[] = [0];
  for (let i = 1; i < rawXZ.length; i++) {
    const dx = rawXZ[i].x - rawXZ[i - 1].x;
    const dz = rawXZ[i].z - rawXZ[i - 1].z;
    rawCum.push(rawCum[i - 1] + Math.hypot(dx, dz));
  }
  const totalLen = rawCum[rawCum.length - 1];
  if (totalLen < 10) {
    return {nodes: [], minElevM: 0, maxElevM: 0, gainM: 0};
  }

  // Helper to sample elevation array along normalized distance [0, 1]
  const sampleElevation = (tNorm: number): number => {
    if (!elevationsM || elevationsM.length === 0) return 0;
    if (elevationsM.length === 1) return elevationsM[0];
    const idxFloat = Math.max(0, Math.min(1, tNorm)) * (elevationsM.length - 1);
    const i0 = Math.floor(idxFloat);
    const i1 = Math.min(elevationsM.length - 1, i0 + 1);
    const frac = idxFloat - i0;
    return elevationsM[i0] * (1 - frac) + elevationsM[i1] * frac;
  };

  // Resample at uniform arc length
  const numSamples = Math.max(12, Math.ceil(totalLen / stepMeters));
  const sampled: {x: number; z: number; alt: number; dist: number}[] = [];
  let rawPtr = 0;

  for (let i = 0; i <= numSamples; i++) {
    const targetDist = (i / numSamples) * totalLen;
    while (rawPtr < rawCum.length - 2 && rawCum[rawPtr + 1] < targetDist) {
      rawPtr++;
    }
    const segStart = rawCum[rawPtr];
    const segEnd = rawCum[rawPtr + 1];
    const segLen = Math.max(0.0001, segEnd - segStart);
    const u = Math.max(0, Math.min(1, (targetDist - segStart) / segLen));

    const x = rawXZ[rawPtr].x + (rawXZ[rawPtr + 1].x - rawXZ[rawPtr].x) * u;
    const z = rawXZ[rawPtr].z + (rawXZ[rawPtr + 1].z - rawXZ[rawPtr].z) * u;
    const alt = sampleElevation(targetDist / totalLen);
    sampled.push({x, z, alt, dist: targetDist});
  }

  // Gentle 2-pass spatial smoothing on XZ & elevation to avoid harsh vertex kinks on intersections
  for (let pass = 0; pass < 2; pass++) {
    const next = sampled.map((s) => ({...s}));
    for (let i = 1; i < sampled.length - 1; i++) {
      next[i].x = sampled[i - 1].x * 0.2 + sampled[i].x * 0.6 + sampled[i + 1].x * 0.2;
      next[i].z = sampled[i - 1].z * 0.2 + sampled[i].z * 0.6 + sampled[i + 1].z * 0.2;
      next[i].alt =
        sampled[i - 1].alt * 0.25 + sampled[i].alt * 0.5 + sampled[i + 1].alt * 0.25;
    }
    for (let i = 1; i < sampled.length - 1; i++) {
      sampled[i] = next[i];
    }
  }

  const baseAlt = sampled[0].alt;
  let minElevM = Infinity;
  let maxElevM = -Infinity;
  let gainM = 0;
  let cumDist = 0;

  const nodes: RouteNode[] = [];
  for (let i = 0; i < sampled.length; i++) {
    const cur = sampled[i];
    if (i > 0) {
      const prev = sampled[i - 1];
      cumDist += Math.hypot(cur.x - prev.x, cur.z - prev.z);
      const dAlt = cur.alt - prev.alt;
      if (dAlt > 0) gainM += dAlt;
    }
    if (cur.alt < minElevM) minElevM = cur.alt;
    if (cur.alt > maxElevM) maxElevM = cur.alt;

    const prevPt = sampled[Math.max(0, i - 1)];
    const nextPt = sampled[Math.min(sampled.length - 1, i + 1)];
    const tx = nextPt.x - prevPt.x;
    const tz = nextPt.z - prevPt.z;
    const tLen = Math.hypot(tx, tz) || 1;
    const tangentX = tx / tLen;
    const tangentZ = tz / tLen;
    // Compass heading in radians: 0 = North (-Z), +PI/2 = East (+X)
    const headingRad = Math.atan2(tangentX, -tangentZ);
    const segSpan = Math.hypot(nextPt.x - prevPt.x, nextPt.z - prevPt.z) || 1;
    const grade = (nextPt.alt - prevPt.alt) / segSpan;
    const latLng = localXZToLatLng(origin, cur.x, cur.z);

    nodes.push({
      lat: latLng.lat,
      lng: latLng.lng,
      x: cur.x,
      y: cur.alt - baseAlt,
      z: cur.z,
      altitudeM: cur.alt,
      distanceFromStart: cumDist,
      grade: Math.max(-0.22, Math.min(0.22, grade)),
      tangentX,
      tangentZ,
      headingRad,
    });
  }

  return {
    nodes,
    minElevM: Number.isFinite(minElevM) ? minElevM : 0,
    maxElevM: Number.isFinite(maxElevM) ? maxElevM : 0,
    gainM,
  };
}

export interface ClosestRouteSample {
  nearestIndex: number;
  projX: number;
  projY: number;
  projZ: number;
  lateralOffset: number; // Signed meters: + right, - left
  distanceAlongRoute: number;
  grade: number;
  tangentX: number;
  tangentZ: number;
  headingRad: number;
}

/**
 * Fast local-window + global-fallback projection onto the 3D route polyline.
 */
export function sampleRouteAtPosition(
  x: number,
  z: number,
  nodes: RouteNode[],
  hintIndex: number
): ClosestRouteSample {
  if (nodes.length < 2) {
    const n = nodes[0] ?? {
      x: 0,
      y: 0,
      z: 0,
      distanceFromStart: 0,
      grade: 0,
      tangentX: 0,
      tangentZ: -1,
      headingRad: 0,
    };
    return {
      nearestIndex: 0,
      projX: n.x,
      projY: n.y,
      projZ: n.z,
      lateralOffset: 0,
      distanceAlongRoute: 0,
      grade: 0,
      tangentX: n.tangentX,
      tangentZ: n.tangentZ,
      headingRad: n.headingRad,
    };
  }

  const maxIdx = nodes.length - 2;
  const searchStart = Math.max(0, hintIndex - 16);
  const searchEnd = Math.min(maxIdx, hintIndex + 24);

  let bestIdx = Math.min(maxIdx, Math.max(0, hintIndex));
  let bestDistSq = Infinity;
  let bestU = 0;

  const evalSegment = (i: number) => {
    const a = nodes[i];
    const b = nodes[i + 1];
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const abLenSq = abx * abx + abz * abz || 1;
    const apx = x - a.x;
    const apz = z - a.z;
    const u = Math.max(0, Math.min(1, (apx * abx + apz * abz) / abLenSq));
    const px = a.x + abx * u;
    const pz = a.z + abz * u;
    const dx = x - px;
    const dz = z - pz;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestIdx = i;
      bestU = u;
    }
  };

  for (let i = searchStart; i <= searchEnd; i++) {
    evalSegment(i);
  }

  // Fallback full scan if far from hint window
  if (bestDistSq > 45 * 45) {
    for (let i = 0; i <= maxIdx; i++) {
      evalSegment(i);
    }
  }

  const a = nodes[bestIdx];
  const b = nodes[bestIdx + 1];
  const projX = a.x + (b.x - a.x) * bestU;
  const projY = a.y + (b.y - a.y) * bestU;
  const projZ = a.z + (b.z - a.z) * bestU;
  const tangentX = a.tangentX + (b.tangentX - a.tangentX) * bestU;
  const tangentZ = a.tangentZ + (b.tangentZ - a.tangentZ) * bestU;
  const tLen = Math.hypot(tangentX, tangentZ) || 1;
  const tx = tangentX / tLen;
  const tz = tangentZ / tLen;
  // Right vector in XZ when forward = (tx, tz) is (-tz, tx)
  const rightX = -tz;
  const rightZ = tx;
  const lateralOffset = (x - projX) * rightX + (z - projZ) * rightZ;

  return {
    nearestIndex: bestIdx,
    projX,
    projY,
    projZ,
    lateralOffset,
    distanceAlongRoute:
      a.distanceFromStart + (b.distanceFromStart - a.distanceFromStart) * bestU,
    grade: a.grade + (b.grade - a.grade) * bestU,
    tangentX: tx,
    tangentZ: tz,
    headingRad: Math.atan2(tx, -tz),
  };
}
