export type FlirPolarity = 'WHOT' | 'BHOT' | 'NVG';
export type TargetKind = 'convoy' | 'sam' | 'fuel' | 'radar' | 'hangar' | 'artillery';

export interface GroundTarget {
  id: string;
  name: string;
  kind: TargetKind;
  x: number; // world normalized [-1..1]
  y: number; // world normalized [-1..1]
  baseX: number;
  baseY: number;
  distKm: number;
  elevM: number;
  mgrs: string;
  destroyed: boolean;
  speed: number;
}

export interface ActiveBomb {
  id: number;
  targetId: string;
  targetX: number;
  targetY: number;
  launchMs: number;
  impactMs: number;
  stationId: string;
  stationLabel: string;
}

export interface SparkParticle {
  vx: number;
  vy: number;
  size: number;
  life: number;
}

export interface SmokePuff {
  ox: number;
  oy: number;
  vx: number;
  vy: number;
  r: number;
}

export interface ExplosionState {
  id: number;
  x: number;
  y: number;
  startMs: number;
  sparks: SparkParticle[];
  puffs: SmokePuff[];
}

export interface FlirSharedState {
  targets: GroundTarget[];
  bombs: ActiveBomb[];
  explosions: ExplosionState[];
  craters: Array<{ x: number; y: number; r: number }>;
  seq: number;
  cam: { x: number; y: number };
  selectedId: string | null;
  lockedId: string | null;
  polarity: FlirPolarity;
  zoomIdx: number;
}

export const BOMB_FLIGHT_MS = 20_000; // Exact 20 seconds to impact
export const CENTER_STATION_ID = 'bomb-6';
export const BOMB_STATION_IDS = ['bomb-4', 'bomb-8'] as const;

export const createInitialFlirTargets = (): GroundTarget[] => [
  {
    id: 'T-01',
    name: 'Armored convoy',
    kind: 'convoy',
    x: -0.52,
    y: 0.24,
    baseX: -0.52,
    baseY: 0.24,
    distKm: 5.4,
    elevM: 120,
    mgrs: '18T WL 4128 7301',
    destroyed: false,
    speed: 0.022,
  },
  {
    id: 'T-02',
    name: 'SAM battery',
    kind: 'sam',
    x: 0.44,
    y: -0.26,
    baseX: 0.44,
    baseY: -0.26,
    distKm: 6.1,
    elevM: 148,
    mgrs: '18T WL 4295 7388',
    destroyed: false,
    speed: 0,
  },
  {
    id: 'T-03',
    name: 'Fuel depot',
    kind: 'fuel',
    x: -0.14,
    y: -0.34,
    baseX: -0.14,
    baseY: -0.34,
    distKm: 4.8,
    elevM: 112,
    mgrs: '18T WL 4189 7404',
    destroyed: false,
    speed: 0,
  },
  {
    id: 'T-04',
    name: 'Air radar',
    kind: 'radar',
    x: 0.06,
    y: 0.02,
    baseX: 0.06,
    baseY: 0.02,
    distKm: 4.2,
    elevM: 164,
    mgrs: '18T WL 4211 7342',
    destroyed: false,
    speed: 0,
  },
  {
    id: 'T-05',
    name: 'Command hangar',
    kind: 'hangar',
    x: -0.44,
    y: -0.18,
    baseX: -0.44,
    baseY: -0.18,
    distKm: 5.0,
    elevM: 115,
    mgrs: '18T WL 4142 7376',
    destroyed: false,
    speed: 0,
  },
  {
    id: 'T-06',
    name: 'Artillery site',
    kind: 'artillery',
    x: 0.42,
    y: 0.34,
    baseX: 0.42,
    baseY: 0.34,
    distKm: 5.8,
    elevM: 136,
    mgrs: '18T WL 4288 7285',
    destroyed: false,
    speed: 0,
  },
];

export const makeFlirExplosion = (
  id: number,
  x: number,
  y: number,
  nowMs: number
): ExplosionState => {
  const sparks: SparkParticle[] = [];
  for (let i = 0; i < 34; i++) {
    const angle = (Math.PI * 2 * i) / 34 + (Math.random() - 0.5) * 0.25;
    const speed = 0.06 + Math.random() * 0.24;
    sparks.push({
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      size: 1.5 + Math.random() * 2.8,
      life: 0.8 + Math.random() * 2.2,
    });
  }
  const puffs: SmokePuff[] = [];
  for (let i = 0; i < 14; i++) {
    const angle = Math.random() * Math.PI * 2;
    const dist = Math.random() * 0.03;
    puffs.push({
      ox: Math.cos(angle) * dist,
      oy: Math.sin(angle) * dist,
      vx: Math.cos(angle) * (0.008 + Math.random() * 0.022),
      vy: Math.sin(angle) * (0.008 + Math.random() * 0.02) - 0.012,
      r: 0.032 + Math.random() * 0.04,
    });
  }
  return { id, x, y, startMs: nowMs, sparks, puffs };
};

export const createInitialFlirState = (): FlirSharedState => ({
  targets: createInitialFlirTargets(),
  bombs: [],
  explosions: [],
  craters: [],
  seq: 0,
  cam: { x: 0.02, y: -0.02 },
  selectedId: 'T-04',
  lockedId: null,
  polarity: 'WHOT',
  zoomIdx: 0,
});
