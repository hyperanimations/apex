export type TrafficLightColor = 'green' | 'yellow' | 'red';

export interface IntersectionSignalState {
  ns: TrafficLightColor;
  ew: TrafficLightColor;
  /** True when pedestrians may cross the East-West street (walking N-S along x = ±11.6 crosswalks) */
  nsPedWalk: boolean;
  /** True when pedestrians may cross the North-South street (walking E-W along z = ±11.6 crosswalks) */
  ewPedWalk: boolean;
  /** Remaining seconds until current main phase changes (useful for ped/yellow anticipation) */
  phaseTimeLeft: number;
}

export const OPEN_WORLD_CHUNK_SIZE = 160;
export const SIGNAL_CYCLE_SECONDS = 20.0;

/**
 * Deterministic traffic-signal schedule for every Open World 4-way intersection (cx, cz).
 * Uses a checkerboard offset so adjacent blocks stagger green waves smoothly.
 */
export function getIntersectionSignalState(
  cx: number,
  cz: number,
  elapsed: number
): IntersectionSignalState {
  const parity = Math.abs(Math.round(cx) + Math.round(cz)) & 1;
  const raw = elapsed + parity * (SIGNAL_CYCLE_SECONDS * 0.5);
  const phase =
    ((raw % SIGNAL_CYCLE_SECONDS) + SIGNAL_CYCLE_SECONDS) % SIGNAL_CYCLE_SECONDS;

  if (phase < 7.5) {
    return {
      ns: 'green',
      ew: 'red',
      nsPedWalk: true,
      ewPedWalk: false,
      phaseTimeLeft: 7.5 - phase,
    };
  }
  if (phase < 9.5) {
    return {
      ns: 'yellow',
      ew: 'red',
      nsPedWalk: false,
      ewPedWalk: false,
      phaseTimeLeft: 9.5 - phase,
    };
  }
  if (phase < 10.0) {
    return {
      ns: 'red',
      ew: 'red',
      nsPedWalk: false,
      ewPedWalk: false,
      phaseTimeLeft: 10.0 - phase,
    };
  }
  if (phase < 17.5) {
    return {
      ns: 'red',
      ew: 'green',
      nsPedWalk: false,
      ewPedWalk: true,
      phaseTimeLeft: 17.5 - phase,
    };
  }
  if (phase < 19.5) {
    return {
      ns: 'red',
      ew: 'yellow',
      nsPedWalk: false,
      ewPedWalk: false,
      phaseTimeLeft: 19.5 - phase,
    };
  }
  return {
    ns: 'red',
    ew: 'red',
    nsPedWalk: false,
    ewPedWalk: false,
    phaseTimeLeft: SIGNAL_CYCLE_SECONDS - phase,
  };
}
