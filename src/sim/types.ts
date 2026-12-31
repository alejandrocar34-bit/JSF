export type FlightMode = 'CTOL' | 'STOVL' | 'HOVER';
export type CameraMode = 'cockpit' | 'chase' | 'orbit';
export type CameraViewPreset = 'hero' | 'front' | 'left' | 'right' | 'rear' | 'top' | 'stovl';
export type TimeOfDay = 'day' | 'sunset' | 'night';
export type ScenarioId = 'deck' | 'hover' | 'approach' | 'cruise';
export type RadarMode = 'NAV' | 'A/A' | 'A/G';
export type PcdPortalId = 'tsd' | 'eng' | 'fcs' | 'sms';
export type WeaponCode = 'MRM' | 'SRM' | 'BOMB-C' | 'GUN';
export type DeliveryMode = 'LOFT' | 'AUTO' | 'CCIP';

export interface WeaponStation {
  id: string;
  station: number;
  code: WeaponCode;
  name: string;
  shortLabel: string;
  type: string;
  internal: boolean;
  fired: boolean;
  side: number; // -1 left, 0 center, 1 right
  // Exact bounding box in full 1200x559 console image percentages (for masks & hitboxes)
  leftPct: number;
  topPct: number;
  wPct: number;
  hPct: number;
}

export interface LastFiredEvent {
  seq: number;
  stationId: string;
  code: WeaponCode | 'GUN';
  side: number;
  internal: boolean;
}

export interface AirTrack {
  id: string;
  callsign: string;
  type: 'friendly' | 'unknown' | 'surface' | 'carrier';
  x: number; // world meters
  z: number; // world meters
  altFt: number;
  headingDeg: number;
  speedKts: number;
}

export interface Annunciator {
  id: string;
  label: string;
  level: 'warning' | 'caution' | 'advisory';
  active: boolean;
  acknowledged: boolean;
}

export interface TelemetrySnapshot {
  // Position & orientation
  x: number;
  y: number;
  z: number;
  headingDeg: number; // 0..360
  pitchDeg: number; // -90..90
  rollDeg: number; // -180..180
  // Velocity
  airspeedKts: number;
  mach: number;
  groundSpeedKts: number;
  verticalSpeedFpm: number;
  altitudeFt: number;
  radarAltFt: number;
  aoaDeg: number;
  gLoad: number;
  vxLocal: number; // lateral drift (m/s)
  vzLocal: number; // forward velocity (m/s)
  // Propulsion & STOVL
  flightMode: FlightMode;
  throttle: number; // 0..1
  afterburner: boolean;
  rpmPct: number; // 0..108
  egtC: number; // 280..980
  nozzleDeg: number; // 0..95
  targetNozzleDeg: number;
  liftFanDoorOpen: number; // 0..1
  liftFanPct: number; // 0..100
  fuelLbs: number;
  fuelFlowPph: number;
  // Configuration & surfaces
  gearDown: boolean;
  gearPos: number; // 0..1
  airbrake: boolean;
  airbrakePos: number; // 0..1
  bayOpen: boolean;
  bayPos: number; // 0..1
  aileronInput: number; // -1..1
  elevatorInput: number; // -1..1
  rudderInput: number; // -1..1
  onGround: boolean;
  onCarrier: boolean;
  stalled: boolean;
  // Carrier relative info
  carrierDistNm: number;
  carrierBearingDeg: number;
  carrierRelAngleDeg: number; // offset from nose
  carrierOffsetX: number; // lateral meters relative to deck centerline
  carrierDeckZ: number; // longitudinal meters relative to spot 1
  // Combat/Sensors
  radarMode: RadarMode;
  radarRangeNm: number;
  spEnabled: boolean;
  flirLockedId: string | null;
  fuelDumping: boolean;
  fuelFlameout: boolean;
  dasNightMode: boolean;
  masterArm: boolean;
  weaponDeliveryMode: DeliveryMode;
  selectedWeapon: string;
  weaponStations: WeaponStation[];
  gunRounds: number;
  chaffCount: number;
  flareCount: number;
  lastFiredEvent: LastFiredEvent | null;
  selectedTrackId: string | null;
  tracks: AirTrack[];
  annunciators: Annunciator[];
  // UI status
  cameraMode: CameraMode;
  cameraPreset: CameraViewPreset;
  autoRotate: boolean;
  surfaceTest: boolean;
  liftFanOpen: boolean;
  orbitDist: number;
  timeOfDay: TimeOfDay;
  muted: boolean;
  paused: boolean;
  notice: { text: string; tone: 'info' | 'good' | 'warn' } | null;
}

export interface ControlInputs {
  pitch: number; // -1..1 (positive nose up)
  roll: number; // -1..1 (positive roll right)
  yaw: number; // -1..1 (positive yaw right)
  throttleDelta: number; // -1..1
  nozzleDelta: number; // -1..1
}

export interface CarrierDimensions {
  deckHeightY: number; // height of flight deck above sea level (m)
  length: number; // m
  width: number; // m
  spot1Z: number; // local Z of landing Spot 1 (center-ish aft/mid)
  centerX: number;
  centerZ: number;
}

export const CARRIER_DIMS: CarrierDimensions = {
  deckHeightY: 22.0,
  length: 257,
  width: 34,
  spot1Z: -12, // Jet starts facing -Z (north / bow toward -Z)
  centerX: 0,
  centerZ: 0,
};

export const SCENARIO_LABELS: Record<ScenarioId, { title: string; subtitle: string }> = {
  deck: { title: 'LHD Deck', subtitle: 'Ready at Spot 1' },
  hover: { title: 'Hover', subtitle: 'Vertical flight over deck' },
  approach: { title: 'Approach', subtitle: 'Final 1.2 NM to ship' },
  cruise: { title: 'Free Flight', subtitle: 'Cruise over archipelago' },
};

export const INITIAL_WEAPON_STATIONS: WeaponStation[] = [
  {
    id: 'srm-1',
    station: 1,
    code: 'SRM',
    name: 'AIM-9X Sidewinder',
    shortLabel: 'AIM-9X SELECTED',
    type: 'A/A IR',
    internal: false,
    fired: false,
    side: -1,
    leftPct: 76.0,
    topPct: 31.1,
    wPct: 1.25,
    hPct: 16.3,
  },
  {
    id: 'bomb-4',
    station: 4,
    code: 'BOMB-C',
    name: 'GBU-31 JDAM',
    shortLabel: 'GBU-31 SELECTED',
    type: 'A/G GPS',
    internal: true,
    fired: false,
    side: -0.6,
    leftPct: 82.65,
    topPct: 22.3,
    wPct: 2.05,
    hPct: 20.5,
  },
  {
    id: 'mrm-5',
    station: 5,
    code: 'MRM',
    name: 'AIM-120D AMRAAM',
    shortLabel: 'AIM-120 SELECTED',
    type: 'A/A BVR',
    internal: true,
    fired: false,
    side: -0.34,
    leftPct: 84.78,
    topPct: 20.5,
    wPct: 1.45,
    hPct: 22.5,
  },
  {
    id: 'bomb-6',
    station: 6,
    code: 'GUN',
    name: 'Pod Gatling GAU-22/A 25 mm',
    shortLabel: 'GAU-22/A 25MM',
    type: '25MM POD',
    internal: false,
    fired: false,
    side: 0,
    leftPct: 86.42,
    topPct: 24.4,
    wPct: 1.92,
    hPct: 17.8,
  },
  {
    id: 'mrm-7',
    station: 7,
    code: 'MRM',
    name: 'AIM-120D AMRAAM',
    shortLabel: 'AIM-120 SELECTED',
    type: 'A/A BVR',
    internal: true,
    fired: false,
    side: 0.34,
    leftPct: 88.45,
    topPct: 20.7,
    wPct: 1.45,
    hPct: 22.3,
  },
  {
    id: 'bomb-8',
    station: 8,
    code: 'BOMB-C',
    name: 'GBU-31 JDAM',
    shortLabel: 'GBU-31 SELECTED',
    type: 'A/G GPS',
    internal: true,
    fired: false,
    side: 0.6,
    leftPct: 90.08,
    topPct: 22.3,
    wPct: 2.05,
    hPct: 20.5,
  },
  {
    id: 'srm-11',
    station: 11,
    code: 'SRM',
    name: 'AIM-9X Sidewinder',
    shortLabel: 'AIM-9X SELECTED',
    type: 'A/A IR',
    internal: false,
    fired: false,
    side: 1,
    leftPct: 97.5,
    topPct: 31.1,
    wPct: 1.25,
    hPct: 16.3,
  },
];

export const WEAPON_LOADOUT = INITIAL_WEAPON_STATIONS.map((s) => ({
  id: s.id,
  bay: s.internal ? 'Internal bay' : s.side < 0 ? 'Left wing' : 'Right wing',
  name: s.name,
  type: s.type,
  count: 1,
}));
