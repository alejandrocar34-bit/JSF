export const MAX_FUEL_LBS = 18200;
export const JOKER_FUEL_LBS = 4500;
export const BINGO_FUEL_LBS = 3000;
export const CENTER_TANKS_FULL_LBS = 3400; // F3L (1700) + F3R (1700)

// Exact tank capacities matching the F-35B MFD 5 FUEL schematic (sum = 17,800 lbs + 400 reserve line = 18,200)
export const TANK_CAPS = {
  F1: 5300,
  F2L: 1500,
  F2R: 1500,
  F3L: 1700,
  F3R: 1700,
  LW: 1300,
  RW: 1300,
  F4L: 1150,
  F4R: 1150,
  F5L: 600,
  F5R: 600,
} as const;

export type TankId = keyof typeof TANK_CAPS;

// Conserved-volume sequential drain: outer/aft tanks drain first -> main F1 -> F2 -> F4 -> FEED (F3) last.
export function computeTankLevels(totalLbs: number): Record<TankId, number> {
  const tankTotal = Math.max(0, Math.min(17800, totalLbs));
  let remaining = tankTotal;

  const levels: Record<TankId, number> = {
    F1: 0,
    F2L: 0,
    F2R: 0,
    F3L: 0,
    F3R: 0,
    LW: 0,
    RW: 0,
    F4L: 0,
    F4R: 0,
    F5L: 0,
    F5R: 0,
  };

  const fillGroup = (ids: TankId[]) => {
    if (remaining <= 0) return;
    const capSum = ids.reduce((acc, id) => acc + TANK_CAPS[id], 0);
    const take = Math.min(capSum, remaining);
    const frac = take / capSum;
    for (const id of ids) {
      levels[id] = TANK_CAPS[id] * frac;
    }
    remaining -= take;
  };

  fillGroup(['F3L', 'F3R']);
  fillGroup(['F4L', 'F4R']);
  fillGroup(['F2L', 'F2R']);
  fillGroup(['F1']);
  fillGroup(['LW', 'RW', 'F5L', 'F5R']);

  return levels;
}

/**
 * True ONLY when both central feed tanks (F3L & F3R) are essentially full
 * AND all other 9 internal/wing tanks are essentially empty (~3.3 K – 3.6 K lbs).
 */
export function isCenterTanksOnlyFull(totalLbs: number): boolean {
  const levels = computeTankLevels(totalLbs);
  const f3lFull = levels.F3L >= TANK_CAPS.F3L * 0.95;
  const f3rFull = levels.F3R >= TANK_CAPS.F3R * 0.95;
  const othersLbs =
    levels.F1 +
    levels.F2L +
    levels.F2R +
    levels.LW +
    levels.RW +
    levels.F4L +
    levels.F4R +
    levels.F5L +
    levels.F5R;
  return f3lFull && f3rFull && othersLbs <= 250;
}
