import * as THREE from 'three';
import {
  AirTrack,
  Annunciator,
  CARRIER_DIMS,
  ControlInputs,
  DeliveryMode,
  FlightMode,
  INITIAL_WEAPON_STATIONS,
  LastFiredEvent,
  RadarMode,
  ScenarioId,
  TelemetrySnapshot,
  WeaponStation,
} from './types';

const METERS_TO_FEET = 3.28084;
const MPS_TO_KNOTS = 1.94384;
const METERS_TO_NM = 1 / 1852;
const GRAVITY = 9.81;

const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _quat = new THREE.Quaternion();
const _invQuat = new THREE.Quaternion();
const _localVel = new THREE.Vector3();

/**
 * Simplified yet rewarding 6-DOF F-35B Lightning II flight physics supporting
 * CTOL forward flight, STOVL vectored-thrust transition, and stabilized Auto-Hover.
 */
export class F35BFlightPhysics {
  public position = new THREE.Vector3();
  public velocity = new THREE.Vector3();
  public headingRad = 0; // 0 = facing -Z (north / carrier bow)
  public pitchRad = 0;
  public rollRad = 0;
  public pitchRate = 0;
  public rollRate = 0;
  public yawRate = 0;

  public flightMode: FlightMode = 'STOVL';
  public throttle = 0.08;
  public rpmPct = 62;
  public egtC = 490;
  public nozzleDeg = 90; // 0 = aft (forward thrust), 90 = straight down (hover), 95 = slight reverse brake
  public targetNozzleDeg = 90;
  public liftFanDoorOpen = 1;
  public liftFanDoorOpenTarget: boolean | null = null;
  public liftFanPct = 20;
  public fuelLbs = 18200;
  public fuelFlowPph = 1800;

  public gearDown = true;
  public gearPos = 1;
  public airbrake = false;
  public airbrakePos = 0;
  public bayOpen = false;
  public bayPos = 0;

  public aileronInput = 0;
  public elevatorInput = 0;
  public rudderInput = 0;

  public onGround = true;
  public onCarrier = true;
  public stalled = false;
  public gLoad = 1.0;
  public aoaDeg = 0;

  public radarMode: RadarMode = 'NAV';
  public radarRangeNm = 40;
  public spEnabled = false;
  public flirLockedId: string | null = null;
  public fuelDumping = false;
  private fuelDumpTimer = 0;
  public masterArm = true;
  public weaponDeliveryMode: DeliveryMode = 'LOFT';
  public weaponStations: WeaponStation[] = INITIAL_WEAPON_STATIONS.map((s) => ({ ...s }));
  private weaponStationsSnapshot: WeaponStation[] = this.weaponStations.map((s) => ({ ...s }));
  public selectedWeapon = 'mrm-5';
  public gunRounds = 500;
  public chaffCount = 30;
  public flareCount = 30;
  public lastFiredEvent: LastFiredEvent | null = null;
  private fireSeq = 0;
  public selectedTrackId: string | null = 'TRK-01';

  public notice: { text: string; tone: 'info' | 'good' | 'warn'; timer: number } | null = null;
  public acknowledgedAnnunciators = new Set<string>();

  private elapsedTime = 0;
  private gearHeightOffset = 2.42; // height of aircraft center above lengthened wheels
  private tracks: AirTrack[] = [];

  constructor() {
    this.initTracks();
    this.loadScenario('deck');
  }

  private initTracks(): void {
    this.tracks = [
      {
        id: 'LHD-06',
        callsign: 'LHD-6 AMERICA',
        type: 'carrier',
        x: CARRIER_DIMS.centerX,
        z: CARRIER_DIMS.centerZ,
        altFt: 0,
        headingDeg: 0,
        speedKts: 0,
      },
      {
        id: 'DDG-108',
        callsign: 'ESCORT DDG-108',
        type: 'surface',
        x: 680,
        z: -540,
        altFt: 0,
        headingDeg: 0,
        speedKts: 12,
      },
      {
        id: 'TRK-01',
        callsign: 'VIPER 2 (F-35B)',
        type: 'friendly',
        x: -1400,
        z: -2100,
        altFt: 3200,
        headingDeg: 65,
        speedKts: 310,
      },
      {
        id: 'TRK-02',
        callsign: 'FALCON 4',
        type: 'friendly',
        x: 2400,
        z: -1500,
        altFt: 5400,
        headingDeg: 210,
        speedKts: 340,
      },
      {
        id: 'TRK-03',
        callsign: 'UNKNOWN 01',
        type: 'unknown',
        x: -4800,
        z: -5200,
        altFt: 11200,
        headingDeg: 135,
        speedKts: 440,
      },
    ];
  }

  public setNotice(text: string, tone: 'info' | 'good' | 'warn', duration = 3.2): void {
    this.notice = { text, tone, timer: duration };
  }

  public loadScenario(id: ScenarioId): void {
    this.velocity.set(0, 0, 0);
    this.pitchRate = 0;
    this.rollRate = 0;
    this.yawRate = 0;
    this.pitchRad = 0;
    this.rollRad = 0;
    this.headingRad = 0;
    this.stalled = false;
    this.gLoad = 1.0;
    this.aoaDeg = 0;
    this.acknowledgedAnnunciators.clear();
    this.fuelLbs = 18200;
    this.fuelDumping = false;
    this.fuelDumpTimer = 0;
    this.liftFanDoorOpenTarget = null;

    if (id === 'deck') {
      this.position.set(0, CARRIER_DIMS.deckHeightY + this.gearHeightOffset, CARRIER_DIMS.spot1Z + 48);
      this.flightMode = 'STOVL';
      this.throttle = 0.08;
      this.nozzleDeg = 90;
      this.targetNozzleDeg = 90;
      this.liftFanDoorOpen = 1;
      this.liftFanDoorOpenTarget = null;
      this.gearDown = true;
      this.gearPos = 1;
      this.airbrake = false;
      this.airbrakePos = 0;
      this.bayOpen = true;
      this.bayPos = 1;
      this.onGround = true;
      this.onCarrier = true;
      this.setNotice('LHD Deck · Ready for vertical (Shift) or short takeoff', 'info', 4.0);
    } else if (id === 'hover') {
      this.position.set(0, CARRIER_DIMS.deckHeightY + 26, CARRIER_DIMS.spot1Z + 42);
      this.flightMode = 'HOVER';
      this.throttle = 0.68;
      this.nozzleDeg = 90;
      this.targetNozzleDeg = 90;
      this.liftFanDoorOpen = 1;
      this.gearDown = true;
      this.gearPos = 1;
      this.airbrake = false;
      this.airbrakePos = 0;
      this.bayOpen = true;
      this.bayPos = 1;
      this.onGround = false;
      this.onCarrier = false;
      this.setNotice('Hover active · ↑/↓ climb/descend · Throttle locked', 'info', 4.0);
    } else if (id === 'approach') {
      this.position.set(0, 118, 1380);
      this.velocity.set(0, -3.5, -72);
      this.pitchRad = THREE.MathUtils.degToRad(3.2);
      this.flightMode = 'STOVL';
      this.throttle = 0.56;
      this.nozzleDeg = 55;
      this.targetNozzleDeg = 55;
      this.liftFanDoorOpen = 1;
      this.gearDown = true;
      this.gearPos = 1;
      this.airbrake = false;
      this.airbrakePos = 0;
      this.bayOpen = true;
      this.bayPos = 1;
      this.onGround = false;
      this.onCarrier = false;
      this.setNotice('Final approach to LHD · 1.2 NM', 'info', 4.0);
    } else {
      // cruise
      this.position.set(-420, 480, 1850);
      this.velocity.set(0, 0, -195);
      this.headingRad = THREE.MathUtils.degToRad(-8);
      this.flightMode = 'CTOL';
      this.throttle = 0.78;
      this.nozzleDeg = 0;
      this.targetNozzleDeg = 0;
      this.liftFanDoorOpen = 0;
      this.gearDown = false;
      this.gearPos = 0;
      this.airbrake = false;
      this.airbrakePos = 0;
      this.bayOpen = false;
      this.bayPos = 0;
      this.onGround = false;
      this.onCarrier = false;
      this.setNotice('Free flight · Supersonic cruise available', 'info', 3.5);
    }
  }

  public setFlightMode(mode: FlightMode): void {
    if (this.flightMode === mode) return;
    this.flightMode = mode;
    this.liftFanDoorOpenTarget = null;
    if (mode === 'CTOL') {
      this.targetNozzleDeg = 0;
      this.bayOpen = false;
      this.setNotice('CTOL mode · Conventional flight', 'info', 2.4);
    } else if (mode === 'STOVL') {
      this.targetNozzleDeg = Math.max(this.targetNozzleDeg, 45);
      this.bayOpen = true;
      this.setNotice('STOVL mode · Vector thrust active', 'info', 2.4);
    } else {
      this.targetNozzleDeg = 90;
      this.gearDown = true;
      this.bayOpen = true;
      if (this.position.y > CARRIER_DIMS.deckHeightY + 4 && !this.onGround) {
        this.throttle = Math.max(this.throttle, 0.54 + (this.fuelLbs / 18200) * 0.14);
      }
      this.setNotice('HOVER mode · ↑/↓ climb/descend · Throttle locked', 'info', 2.6);
    }
  }

  public toggleGear(): void {
    if (this.onGround) {
      this.setNotice('Gear locked on deck', 'warn', 2.0);
      return;
    }
    this.gearDown = !this.gearDown;
    this.setNotice(this.gearDown ? 'Landing gear down' : 'Landing gear up', 'info', 2.0);
  }

  public toggleAirbrake(): void {
    this.airbrake = !this.airbrake;
    this.setNotice(this.airbrake ? 'Airbrake deployed' : 'Airbrake stowed', 'info', 1.8);
  }

  public toggleBay(): void {
    this.bayOpen = !this.bayOpen;
    this.setNotice(this.bayOpen ? 'Weapons bay open' : 'Weapons bay closed', 'info', 1.8);
  }

  public toggleLiftFanDoor(): void {
    const currentlyOpen = this.liftFanDoorOpenTarget ?? (this.flightMode !== 'CTOL' || this.nozzleDeg >= 5);
    const nextOpen = !currentlyOpen;
    this.liftFanDoorOpenTarget = nextOpen;
    this.setNotice(nextOpen ? 'LiftFan door open' : 'LiftFan door closed', 'info', 2.0);
  }

  public setTargetNozzle(deg: number): void {
    if (this.flightMode === 'CTOL') {
      this.flightMode = 'STOVL';
    }
    this.targetNozzleDeg = THREE.MathUtils.clamp(deg, 0, 95);
  }

  public setThrottle(val: number): void {
    if (this.flightMode === 'HOVER') return;
    this.throttle = THREE.MathUtils.clamp(val, 0, 1);
  }

  public acknowledgeAllAnnunciators(): void {
    const active = this.getAnnunciators();
    for (const a of active) {
      if (a.active) this.acknowledgedAnnunciators.add(a.id);
    }
  }

  public toggleMasterArm(): void {
    this.masterArm = !this.masterArm;
    this.setNotice(
      this.masterArm ? 'Master Arm: ARM · Weapons hot' : 'Master Arm: SAFE · Weapons safe',
      this.masterArm ? 'warn' : 'info',
      2.2
    );
  }

  public cycleDeliveryMode(): void {
    const order: DeliveryMode[] = ['LOFT', 'AUTO', 'CCIP'];
    this.weaponDeliveryMode = order[(order.indexOf(this.weaponDeliveryMode) + 1) % order.length];
    this.setNotice(`Delivery mode: ${this.weaponDeliveryMode}`, 'info', 1.8);
  }

  public fireSelectedWeapon(): LastFiredEvent | null {
    if (!this.masterArm) {
      this.setNotice('Master Arm in SAFE · Switch to ARM to fire', 'warn', 2.4);
      return null;
    }

    let station = this.weaponStations.find((s) => s.id === this.selectedWeapon);
    if (!station || station.fired) {
      station = this.weaponStations.find((s) => !s.fired);
    }

    if (!station) {
      this.setNotice('Inventory empty · Press Rearm to reload', 'warn', 2.5);
      return null;
    }

    if (station.code === 'GUN') {
      return this.fireGunBurst();
    }

    station.fired = true;
    this.weaponStationsSnapshot = this.weaponStations.map((s) => ({ ...s }));
    if (station.internal && !this.bayOpen) {
      this.bayOpen = true;
    }

    this.fireSeq += 1;
    const evt: LastFiredEvent = {
      seq: this.fireSeq,
      stationId: station.id,
      code: station.code,
      side: station.side,
      internal: station.internal,
    };
    this.lastFiredEvent = evt;

    const actionWord = station.code === 'BOMB-C' ? 'released' : 'fired';
    this.setNotice(`${station.name} ${actionWord} · Station ${station.station}`, 'good', 2.6);

    // Auto-select next loaded station of same code, otherwise next remaining station
    const nextSame = this.weaponStations.find((s) => !s.fired && s.code === station!.code);
    const nextAny = this.weaponStations.find((s) => !s.fired);
    if (nextSame) {
      this.selectedWeapon = nextSame.id;
    } else if (nextAny) {
      this.selectedWeapon = nextAny.id;
    }
    return evt;
  }

  public fireWeaponStation(stationId: string, keepLoaded = false): LastFiredEvent | null {
    if (!this.masterArm) {
      this.setNotice('Master Arm in SAFE · Switch to ARM to fire', 'warn', 2.4);
      return null;
    }

    const station = this.weaponStations.find((s) => s.id === stationId);
    if (!station) return null;
    if (station.fired && !keepLoaded) {
      this.setNotice(`Station ${station.station} already fired`, 'warn', 1.8);
      return null;
    }

    if (station.code === 'GUN') {
      return this.fireGunBurst();
    }

    if (!keepLoaded) {
      station.fired = true;
      this.weaponStationsSnapshot = this.weaponStations.map((s) => ({ ...s }));
    }
    if (station.internal && !this.bayOpen) {
      this.bayOpen = true;
    }

    this.fireSeq += 1;
    const evt: LastFiredEvent = {
      seq: this.fireSeq,
      stationId: station.id,
      code: station.code,
      side: station.side,
      internal: station.internal,
    };
    this.lastFiredEvent = evt;

    const actionWord = station.code === 'BOMB-C' ? 'released' : 'fired';
    this.setNotice(
      keepLoaded
        ? `${station.name} ${actionWord} · Station ${station.station} (persistent)`
        : `${station.name} ${actionWord} · Station ${station.station}`,
      'good',
      2.4
    );

    if (!keepLoaded && this.selectedWeapon === station.id) {
      const nextSame = this.weaponStations.find((s) => !s.fired && s.code === station.code);
      const nextAny = this.weaponStations.find((s) => !s.fired);
      if (nextSame) {
        this.selectedWeapon = nextSame.id;
      } else if (nextAny) {
        this.selectedWeapon = nextAny.id;
      }
    }
    return evt;
  }

  public fireGunBurst(): LastFiredEvent | null {
    if (!this.masterArm) {
      this.setNotice('Master Arm in SAFE · Switch to ARM to fire', 'warn', 2.4);
      return null;
    }
    if (this.gunRounds <= 0) {
      this.setNotice('GAU-22/A DEPLETED (0/500) · Press Rearm', 'warn', 2.4);
      return null;
    }
    const burst = Math.min(25, this.gunRounds);
    this.gunRounds -= burst;
    this.fireSeq += 1;
    const evt: LastFiredEvent = {
      seq: this.fireSeq,
      stationId: 'gun',
      code: 'GUN',
      side: 0,
      internal: false,
    };
    this.lastFiredEvent = evt;
    if (this.gunRounds <= 0) {
      this.setNotice('GAU-22/A DEPLETED (0/500) · Press Rearm', 'warn', 2.8);
    } else {
      this.setNotice(`GAU-22/A burst (-${burst}) · ${this.gunRounds}/500 left`, 'info', 1.6);
    }
    return evt;
  }

  public dispenseChaff(): void {
    if (this.chaffCount > 0) {
      this.chaffCount -= 1;
      this.setNotice(`CHAFF deployed · ${this.chaffCount} left`, 'info', 1.4);
    } else {
      this.setNotice('No CHAFF remaining', 'warn', 1.6);
    }
  }

  public dispenseFlare(): void {
    if (this.flareCount > 0) {
      this.flareCount -= 1;
      this.setNotice(`FLARE deployed · ${this.flareCount} left`, 'info', 1.4);
    } else {
      this.setNotice('No FLARES remaining', 'warn', 1.6);
    }
  }

  public rearmWeapons(): void {
    this.weaponStations = INITIAL_WEAPON_STATIONS.map((s) => ({ ...s }));
    this.weaponStationsSnapshot = this.weaponStations.map((s) => ({ ...s }));
    this.selectedWeapon = 'mrm-5';
    this.gunRounds = 500;
    this.chaffCount = 30;
    this.flareCount = 30;
    this.lastFiredEvent = null;
    this.setNotice('Weapons rearmed · 7 stations ready and 500 GAU-22/A rounds', 'good', 2.6);
  }

  public dumpFuelStep(amountLbs: number): number {
    this.fuelLbs = Math.max(0, this.fuelLbs - Math.max(0, amountLbs));
    this.fuelDumping = this.fuelLbs > 10;
    this.fuelDumpTimer = this.fuelDumping ? 0.35 : 0;
    if (this.fuelLbs <= 3000 && this.fuelLbs > 10) {
      this.setNotice('BINGO · Fuel low', 'warn', 2.0);
    } else if (this.fuelLbs <= 10) {
      this.setNotice('FUEL OUT · Engine flameout', 'warn', 2.8);
    }
    return this.fuelLbs;
  }

  public setFuelDumping(active: boolean): void {
    this.fuelDumping = active && this.fuelLbs > 10;
    this.fuelDumpTimer = this.fuelDumping ? 0.6 : 0;
  }

  public setRadarRangeNm(nm: number): void {
    this.radarRangeNm = Math.max(5, Math.min(80, nm));
  }

  public toggleSpEnabled(): void {
    this.spEnabled = !this.spEnabled;
    this.setNotice(
      this.spEnabled ? 'SP HOLD ON · Attitude & altitude stabilized' : 'SP HOLD OFF · Manual attitude',
      'info',
      2.0
    );
  }

  public setFlirLockedId(id: string | null): void {
    this.flirLockedId = id;
    if (id) {
      this.setNotice(`EOTS Laser locked · ${id}`, 'good', 2.0);
    }
  }

  public refuelFull(): void {
    this.fuelLbs = 18200;
    this.fuelDumping = false;
    this.fuelDumpTimer = 0;
    this.setNotice('Fuel refilled · 18,200 lbs (TOT 18.2)', 'good', 2.4);
  }

  public setFuelLbs(lbs: number): void {
    this.fuelLbs = Math.max(0, Math.min(18200, lbs));
    this.fuelDumping = false;
    this.fuelDumpTimer = 0;
    if (this.fuelLbs === 3400) {
      this.setNotice('Central feed tanks full · F3L/F3R 100% (3.4 K)', 'good', 2.8);
    } else {
      this.setNotice(`Fuel set · ${(this.fuelLbs / 1000).toFixed(1)} K`, 'info', 2.0);
    }
  }

  private isOverCarrierDeck(x: number, z: number): boolean {
    const halfW = CARRIER_DIMS.width * 0.5 - 1.2;
    const halfL = CARRIER_DIMS.length * 0.5 - 2.0;
    return (
      Math.abs(x - CARRIER_DIMS.centerX) <= halfW &&
      Math.abs(z - CARRIER_DIMS.centerZ) <= halfL
    );
  }

  public step(dt: number, inputs: ControlInputs): void {
    const clampedDt = Math.min(dt, 0.05);
    this.elapsedTime += clampedDt;

    if (this.notice) {
      this.notice.timer -= clampedDt;
      if (this.notice.timer <= 0) this.notice = null;
    }

    // Update ambient air tracks on gentle patrol circles
    for (const t of this.tracks) {
      if (t.type === 'friendly' || t.type === 'unknown') {
        const angRate = t.type === 'unknown' ? 0.045 : -0.06;
        const speedMps = t.speedKts / MPS_TO_KNOTS * 0.25;
        t.headingDeg = (t.headingDeg + THREE.MathUtils.radToDeg(angRate * clampedDt) + 360) % 360;
        const rad = THREE.MathUtils.degToRad(t.headingDeg);
        t.x += Math.sin(rad) * speedMps * clampedDt;
        t.z -= Math.cos(rad) * speedMps * clampedDt;
      }
    }

    // Smooth control surface feedback
    this.aileronInput = THREE.MathUtils.damp(this.aileronInput, inputs.roll, 10, clampedDt);
    this.elevatorInput = THREE.MathUtils.damp(this.elevatorInput, inputs.pitch, 10, clampedDt);
    this.rudderInput = THREE.MathUtils.damp(this.rudderInput, inputs.yaw, 10, clampedDt);

    // Throttle control (inactive / locked in HOVER mode — ↑/↓ arrows control vertical propulsion)
    if (this.flightMode !== 'HOVER' && inputs.throttleDelta !== 0) {
      this.throttle = THREE.MathUtils.clamp(this.throttle + inputs.throttleDelta * 0.42 * clampedDt, 0, 1);
    }

    // Nozzle control
    if (inputs.nozzleDelta !== 0) {
      if (this.flightMode === 'CTOL' && inputs.nozzleDelta > 0) {
        this.flightMode = 'STOVL';
      }
      this.targetNozzleDeg = THREE.MathUtils.clamp(this.targetNozzleDeg + inputs.nozzleDelta * 48 * clampedDt, 0, 95);
    }

    // Smooth nozzle & LiftFan door articulation
    this.nozzleDeg = THREE.MathUtils.damp(this.nozzleDeg, this.targetNozzleDeg, 2.4, clampedDt);
    const autoDoor = this.flightMode === 'CTOL' && this.nozzleDeg < 5 ? 0 : 1;
    const desiredDoor = this.liftFanDoorOpenTarget === null ? autoDoor : (this.liftFanDoorOpenTarget ? 1 : 0);
    this.liftFanDoorOpen = THREE.MathUtils.damp(this.liftFanDoorOpen, desiredDoor, 2.6, clampedDt);

    // Gear, airbrake, bay articulation
    this.gearPos = THREE.MathUtils.damp(this.gearPos, this.gearDown ? 1 : 0, 2.2, clampedDt);
    this.airbrakePos = THREE.MathUtils.damp(this.airbrakePos, this.airbrake ? 1 : 0, 3.6, clampedDt);
    this.bayPos = THREE.MathUtils.damp(this.bayPos, this.bayOpen ? 1 : 0, 2.6, clampedDt);

    // Clear fuel dump indicator automatically if no dump step arrives
    if (this.fuelDumpTimer > 0) {
      this.fuelDumpTimer -= clampedDt;
      if (this.fuelDumpTimer <= 0 || this.fuelLbs <= 10) {
        this.fuelDumping = false;
      }
    }

    // Engine spool & metrics (real fuel flameout at 0 lbs!)
    const hasFuel = this.fuelLbs > 1;
    const fuelMassFactor = 0.78 + (this.fuelLbs / 18200) * 0.28; // lighter jet = better T/W ratio
    const effThrottle = hasFuel ? this.throttle : 0;
    const afterburner = hasFuel && this.throttle > 0.85 && this.nozzleDeg < 22;
    const targetRpm = hasFuel ? 56 + effThrottle * 44 + (afterburner ? 6 : 0) : 8;
    this.rpmPct = THREE.MathUtils.damp(this.rpmPct, targetRpm, 2.5, clampedDt);
    this.egtC = THREE.MathUtils.damp(
      this.egtC,
      hasFuel ? 390 + effThrottle * 420 + (afterburner ? 160 : 0) : 140,
      2.0,
      clampedDt
    );
    const fanShare = THREE.MathUtils.clamp((this.nozzleDeg - 8) / 80, 0, 1) * this.liftFanDoorOpen;
    this.liftFanPct = THREE.MathUtils.damp(
      this.liftFanPct,
      hasFuel ? fanShare * this.rpmPct * 0.96 : 0,
      3.0,
      clampedDt
    );

    // Fuel consumption
    this.fuelFlowPph = hasFuel ? 1800 + effThrottle * 9500 + (afterburner ? 19000 : 0) : 0;
    this.fuelLbs = Math.max(0, this.fuelLbs - (this.fuelFlowPph / 3600) * clampedDt);

    // Build orientation basis vectors
    _euler.set(this.pitchRad, this.headingRad, this.rollRad, 'YXZ');
    _quat.setFromEuler(_euler);
    _forward.set(0, 0, -1).applyQuaternion(_quat);
    _right.set(1, 0, 0).applyQuaternion(_quat);
    _up.set(0, 1, 0).applyQuaternion(_quat);

    const speedMps = this.velocity.length();
    const airspeedKts = speedMps * MPS_TO_KNOTS;

    // Auto-switch off HOVER if player tilts nozzle far forward
    if (this.flightMode === 'HOVER' && this.targetNozzleDeg < 50) {
      this.flightMode = 'STOVL';
    }

    // HOVER mode: throttle locked/inactive; ↑/↓ flight control arrows drive vertical propulsion
    if (this.flightMode === 'HOVER') {
      // Keep pitch level since Up/Down arrows command vertical thrust (climb/descend)
      const desiredRoll = -inputs.roll * THREE.MathUtils.degToRad(12);
      this.pitchRad = THREE.MathUtils.damp(this.pitchRad, 0, 3.8, clampedDt);
      this.rollRad = THREE.MathUtils.damp(this.rollRad, desiredRoll, 3.2, clampedDt);
      this.headingRad -= inputs.yaw * 0.85 * clampedDt;

      // Ground effect cushion near deck
      const deckSurfaceY = this.isOverCarrierDeck(this.position.x, this.position.z)
        ? CARRIER_DIMS.deckHeightY
        : 0;
      const agl = Math.max(0, this.position.y - this.gearHeightOffset - deckSurfaceY);
      const groundEffect = 1 + 0.14 * Math.exp(-agl / 8);

      // Up arrow (inputs.pitch = -1) climbs; Down arrow (inputs.pitch = +1) descends; released holds steady
      const hoverBalance = 0.54 + (this.fuelLbs / 18200) * 0.14;
      const climbCmd = -inputs.pitch; // +1 climb (↑), 0 hold, -1 descend (↓)
      const targetAutoThrottle = hasFuel
        ? this.onGround && climbCmd <= 0
          ? 0.22
          : THREE.MathUtils.clamp(hoverBalance + climbCmd * 0.30, 0.20, 0.98)
        : 0;
      this.throttle = THREE.MathUtils.damp(this.throttle, targetAutoThrottle, 3.6, clampedDt);

      const verticalCmd = hasFuel
        ? climbCmd === 0
          ? 0
          : climbCmd > 0
          ? climbCmd * (20 / fuelMassFactor) * groundEffect
          : climbCmd * 16
        : -9.5;
      const targetVy = this.onGround && verticalCmd < 0 ? 0 : verticalCmd;
      this.velocity.y = THREE.MathUtils.damp(this.velocity.y, targetVy, this.spEnabled ? 4.4 : 3.2, clampedDt);

      // Lateral drift translation from left/right roll input while hovering
      const flatRightX = Math.cos(this.headingRad);
      const flatRightZ = -Math.sin(this.headingRad);
      const moveRight = inputs.roll * 18;
      const desiredVx = flatRightX * moveRight;
      const desiredVz = flatRightZ * moveRight;

      this.velocity.x = THREE.MathUtils.damp(this.velocity.x, this.onGround ? 0 : desiredVx, 1.4, clampedDt);
      this.velocity.z = THREE.MathUtils.damp(this.velocity.z, this.onGround ? 0 : desiredVz, 1.4, clampedDt);

      this.position.addScaledVector(this.velocity, clampedDt);
      this.gLoad = THREE.MathUtils.damp(this.gLoad, 1.0 + Math.abs(this.velocity.y) * 0.015, 4, clampedDt);
      this.aoaDeg = 0;
      this.stalled = false;
    } else {
      // CTOL & STOVL unified aerodynamics + vectored thrust (scaled by live fuel weight & flameout)
      const maxThrustAccel = ((afterburner ? 1.55 : 1.18) * GRAVITY) / fuelMassFactor;
      const thrustMag = effThrottle * maxThrustAccel;
      const nozzleRad = THREE.MathUtils.degToRad(this.nozzleDeg);
      const groundSurfaceY = this.isOverCarrierDeck(this.position.x, this.position.z)
        ? CARRIER_DIMS.deckHeightY
        : 0;
      const agl = Math.max(0, this.position.y - this.gearHeightOffset - groundSurfaceY);
      const groundEffect = 1 + 0.12 * Math.exp(-agl / 9);

      const thrustForward = thrustMag * Math.cos(nozzleRad);
      const thrustUp = thrustMag * Math.sin(nozzleRad) * (this.nozzleDeg > 15 ? groundEffect : 1);

      // Rotational rates blend smoothly between jet-RCS in low speed and aero authority
      const aeroAuth = THREE.MathUtils.clamp((airspeedKts - 40) / 160, 0.25, 1.0);
      const targetPitchRate = inputs.pitch * (1.25 * aeroAuth + 0.45 * (1 - aeroAuth));
      const targetRollRate = -inputs.roll * (2.35 * aeroAuth + 0.65 * (1 - aeroAuth));
      const targetYawRate = -inputs.yaw * 0.95;

      this.pitchRate = THREE.MathUtils.damp(this.pitchRate, targetPitchRate, 5.5, clampedDt);
      this.rollRate = THREE.MathUtils.damp(this.rollRate, targetRollRate, 6.2, clampedDt);
      this.yawRate = THREE.MathUtils.damp(this.yawRate, targetYawRate, 4.5, clampedDt);

      if (this.onGround) {
        // On deck: limit roll, gentle nose pitch on takeoff rotation
        this.rollRad = THREE.MathUtils.damp(this.rollRad, 0, 8, clampedDt);
        const allowRotate = airspeedKts > 70 || this.nozzleDeg > 40;
        const targetDeckPitch = allowRotate ? THREE.MathUtils.clamp(inputs.pitch * 0.24, 0, 0.24) : 0;
        this.pitchRad = THREE.MathUtils.damp(this.pitchRad, targetDeckPitch, 3.5, clampedDt);
        this.headingRad += this.yawRate * clampedDt * 0.85;
      } else {
        this.pitchRad = THREE.MathUtils.clamp(
          this.pitchRad + this.pitchRate * clampedDt,
          -THREE.MathUtils.degToRad(84),
          THREE.MathUtils.degToRad(84)
        );
        this.rollRad += this.rollRate * clampedDt;

        // SP HOLD stabilization gently levels wings & pitch when pilot releases controls
        if (this.spEnabled && Math.abs(inputs.roll) < 0.05) {
          this.rollRad = THREE.MathUtils.damp(this.rollRad, 0, 2.4, clampedDt);
        }
        if (this.spEnabled && Math.abs(inputs.pitch) < 0.05) {
          this.pitchRad = THREE.MathUtils.damp(this.pitchRad, 0, 1.8, clampedDt);
        }

        // Wrap roll to -PI..PI
        if (this.rollRad > Math.PI) this.rollRad -= Math.PI * 2;
        if (this.rollRad < -Math.PI) this.rollRad += Math.PI * 2;

        // Coordinated turn yaw from banking
        const turnCoupling = Math.sin(this.rollRad) * (airspeedKts > 50 ? 0.46 : 0.14);
        this.headingRad += (this.yawRate - turnCoupling) * clampedDt;
      }

      // Recompute forward/up vectors after orientation update
      _euler.set(this.pitchRad, this.headingRad, this.rollRad, 'YXZ');
      _quat.setFromEuler(_euler);
      _forward.set(0, 0, -1).applyQuaternion(_quat);
      _up.set(0, 1, 0).applyQuaternion(_quat);
      _right.set(1, 0, 0).applyQuaternion(_quat);

      // Compute Angle of Attack
      _invQuat.copy(_quat).invert();
      _localVel.copy(this.velocity).applyQuaternion(_invQuat);
      if (speedMps > 8) {
        this.aoaDeg = THREE.MathUtils.clamp(
          THREE.MathUtils.radToDeg(Math.atan2(-_localVel.y, Math.max(1, -_localVel.z))),
          -20,
          38
        );
      } else {
        this.aoaDeg = 0;
      }

      // Wing lift increases smoothly with forward speed
      const liftRatio = Math.min(1.6, Math.pow(Math.max(0, airspeedKts) / 142, 1.85));
      const baseLiftAccel = liftRatio * GRAVITY;
      const aoaLift = THREE.MathUtils.clamp(this.aoaDeg * 0.095, -0.4, 0.9) * liftRatio * GRAVITY;
      const totalLiftAccel = Math.min(baseLiftAccel + aoaLift, 4.8 * GRAVITY);

      // Drag model
      const dragCoeff =
        0.00055 +
        (this.gearPos * 0.00045) +
        (this.airbrakePos * 0.0028) +
        (this.liftFanDoorOpen * 0.00035);
      const dragDecel = dragCoeff * speedMps * speedMps + 0.04 * speedMps;

      // Net acceleration
      let ax = _forward.x * thrustForward + _up.x * thrustUp;
      let ay = _forward.y * thrustForward + _up.y * thrustUp - GRAVITY;
      let az = _forward.z * thrustForward + _up.z * thrustUp;

      if (!this.onGround || totalLiftAccel > GRAVITY * 0.65) {
        ax += _up.x * totalLiftAccel;
        ay += _up.y * totalLiftAccel;
        az += _up.z * totalLiftAccel;
      }

      // Apply velocity drag
      if (speedMps > 0.1) {
        const dragFactor = Math.min(1, (dragDecel * clampedDt) / speedMps);
        this.velocity.multiplyScalar(1 - dragFactor);
      }

      // Weathercock alignment pulls velocity toward nose direction smoothly at flying speeds
      if (!this.onGround && speedMps > 20) {
        const fwdSpeed = Math.max(0, this.velocity.dot(_forward));
        const alignRate = THREE.MathUtils.clamp(speedMps / 120, 0.3, 2.2) * (this.nozzleDeg < 35 ? 1.0 : 0.35);
        this.velocity.lerp(_forward.clone().multiplyScalar(Math.max(fwdSpeed, speedMps * 0.96)), alignRate * clampedDt);
      }

      this.velocity.x += ax * clampedDt;
      this.velocity.y += ay * clampedDt;
      this.velocity.z += az * clampedDt;

      // Deck brake/friction when resting on carrier
      if (this.onGround && this.throttle < 0.25) {
        const brakeDecel = this.airbrake ? 14 : 6;
        const hSpeed = Math.hypot(this.velocity.x, this.velocity.z);
        if (hSpeed > 0.1) {
          const red = Math.max(0, hSpeed - brakeDecel * clampedDt) / hSpeed;
          this.velocity.x *= red;
          this.velocity.z *= red;
        }
      }

      // Stall check (only in CTOL without powered lift)
      this.stalled =
        !this.onGround &&
        this.nozzleDeg < 35 &&
        airspeedKts < 102 &&
        this.position.y > 40;

      // Compute approximate G-load
      const targetG = this.onGround ? 1.0 : THREE.MathUtils.clamp((totalLiftAccel + thrustUp) / GRAVITY, -1.5, 9.0);
      this.gLoad = THREE.MathUtils.damp(this.gLoad, targetG, 4.5, clampedDt);

      // Cap max speed ~ Mach 1.65 (560 m/s)
      const maxSpeed = 540;
      if (this.velocity.length() > maxSpeed) {
        this.velocity.setLength(maxSpeed);
      }

      // Altitude ceiling
      if (this.position.y > 7500) {
        this.position.y = 7500;
        if (this.velocity.y > 0) this.velocity.y = 0;
      }

      this.position.addScaledVector(this.velocity, clampedDt);
    }

    // Wrap world gently if pilot flies super far (> 18km from carrier)
    const distFromOrigin = Math.hypot(this.position.x, this.position.z);
    if (distFromOrigin > 16000) {
      const pull = 15800 / distFromOrigin;
      this.position.x *= pull;
      this.position.z *= pull;
    }

    // Ground & Carrier Deck collision check
    const overDeck = this.isOverCarrierDeck(this.position.x, this.position.z);
    const supportHeight = overDeck ? CARRIER_DIMS.deckHeightY : 0;
    const minY = supportHeight + this.gearHeightOffset;

    if (this.position.y <= minY) {
      const impactVsi = this.velocity.y;
      if (overDeck) {
        if (!this.onGround && impactVsi < -2.0) {
          if (!this.gearDown) {
            this.setNotice('Gear retracted! Resetting to deck', 'warn', 3.5);
            this.loadScenario('deck');
            return;
          } else if (impactVsi < -9.5) {
            this.setNotice(`Hard landing (${Math.round(impactVsi * 196.85)} fpm)`, 'warn', 3.2);
          } else if (impactVsi < -5.0) {
            this.setNotice('Firm landing on LHD deck', 'info', 3.0);
          } else {
            this.setNotice('Perfect landing on LHD deck', 'good', 3.8);
          }
        }
        this.position.y = minY;
        if (this.velocity.y < 0) this.velocity.y = 0;
        this.onGround = true;
        this.onCarrier = true;
      } else {
        // Touched water
        this.setNotice('Water impact · Resetting to LHD deck', 'warn', 3.5);
        this.loadScenario('deck');
        return;
      }
    } else {
      this.onGround = false;
      this.onCarrier = false;
    }

    // Wrap heading 0..2PI
    this.headingRad = ((this.headingRad % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  }

  public getAnnunciators(): Annunciator[] {
    const overDeck = this.isOverCarrierDeck(this.position.x, this.position.z);
    const surfaceY = overDeck ? CARRIER_DIMS.deckHeightY : 0;
    const radAltFt = Math.max(0, (this.position.y - this.gearHeightOffset - surfaceY) * METERS_TO_FEET);
    const lowAltWarn = !this.onGround && radAltFt < 120 && this.velocity.y < -12;
    const gearWarn = !this.onGround && !this.gearDown && radAltFt < 380 && this.velocity.y < -2;
    const bingoFuel = this.fuelLbs <= 3000;

    const defs: Array<{ id: string; label: string; level: 'warning' | 'caution' | 'advisory'; active: boolean }> = [
      { id: 'STALL', label: 'STALL', level: 'warning', active: this.stalled },
      { id: 'ALT', label: 'LOW ALT', level: 'warning', active: lowAltWarn },
      { id: 'FLAME', label: 'FUEL OUT', level: 'warning', active: this.fuelLbs <= 1 },
      { id: 'GEAR', label: 'GEAR UP', level: 'caution', active: gearWarn },
      { id: 'FUEL', label: 'BINGO FUEL', level: 'caution', active: bingoFuel },
      { id: 'DUMP', label: 'FUEL DUMP', level: 'caution', active: this.fuelDumping },
      { id: 'TGT', label: 'TGT LOCK', level: 'advisory', active: this.flirLockedId !== null },
      { id: 'SP', label: 'SP HOLD', level: 'advisory', active: this.spEnabled },
      { id: 'STOVL', label: 'STOVL MODE', level: 'advisory', active: this.flightMode !== 'CTOL' },
      { id: 'HOVER', label: 'HOVER', level: 'advisory', active: this.flightMode === 'HOVER' },
      { id: 'BRK', label: 'AIRBRAKE', level: 'advisory', active: this.airbrake },
      { id: 'BAY', label: 'BAY OPEN', level: 'advisory', active: this.bayOpen },
    ];

    return defs.map((d) => ({
      ...d,
      acknowledged: this.acknowledgedAnnunciators.has(d.id),
    }));
  }

  public getSnapshot(
    cameraMode: TelemetrySnapshot['cameraMode'],
    cameraPreset: TelemetrySnapshot['cameraPreset'],
    autoRotate: boolean,
    orbitDist: number,
    timeOfDay: TelemetrySnapshot['timeOfDay'],
    muted: boolean,
    paused: boolean,
    dasNightMode: boolean,
    surfaceTest: boolean
  ): TelemetrySnapshot {
    const speedMps = this.velocity.length();
    const airspeedKts = speedMps * MPS_TO_KNOTS;
    const groundSpeedKts = Math.hypot(this.velocity.x, this.velocity.z) * MPS_TO_KNOTS;
    const mach = airspeedKts / 661.5;
    const overDeck = this.isOverCarrierDeck(this.position.x, this.position.z);
    const surfaceY = overDeck ? CARRIER_DIMS.deckHeightY : 0;
    const radarAltFt = Math.max(0, (this.position.y - this.gearHeightOffset - surfaceY) * METERS_TO_FEET);
    const altitudeFt = Math.max(0, (this.position.y - this.gearHeightOffset) * METERS_TO_FEET);
    const headingDeg = ((THREE.MathUtils.radToDeg(-this.headingRad) % 360) + 360) % 360;

    // Carrier relative bearing & distance
    const dx = CARRIER_DIMS.centerX - this.position.x;
    const dz = CARRIER_DIMS.centerZ - this.position.z;
    const distMeters = Math.hypot(dx, dz);
    const carrierBearingDeg = ((THREE.MathUtils.radToDeg(Math.atan2(dx, -dz)) % 360) + 360) % 360;
    let carrierRelAngleDeg = carrierBearingDeg - headingDeg;
    if (carrierRelAngleDeg > 180) carrierRelAngleDeg -= 360;
    if (carrierRelAngleDeg < -180) carrierRelAngleDeg += 360;

    // Local horizontal velocity for hover drift crosshair
    const cosH = Math.cos(this.headingRad);
    const sinH = Math.sin(this.headingRad);
    const vxLocal = this.velocity.x * cosH - this.velocity.z * sinH;
    const vzLocal = -this.velocity.x * sinH - this.velocity.z * cosH;

    return {
      x: this.position.x,
      y: this.position.y,
      z: this.position.z,
      headingDeg,
      pitchDeg: THREE.MathUtils.radToDeg(this.pitchRad),
      rollDeg: THREE.MathUtils.radToDeg(this.rollRad),
      airspeedKts,
      mach,
      groundSpeedKts,
      verticalSpeedFpm: this.velocity.y * METERS_TO_FEET * 60,
      altitudeFt,
      radarAltFt,
      aoaDeg: this.aoaDeg,
      gLoad: this.gLoad,
      vxLocal,
      vzLocal,
      flightMode: this.flightMode,
      throttle: this.throttle,
      afterburner: this.throttle > 0.85 && this.nozzleDeg < 22,
      rpmPct: this.rpmPct,
      egtC: this.egtC,
      nozzleDeg: this.nozzleDeg,
      targetNozzleDeg: this.targetNozzleDeg,
      liftFanDoorOpen: this.liftFanDoorOpen,
      liftFanPct: this.liftFanPct,
      fuelLbs: this.fuelLbs,
      fuelFlowPph: this.fuelFlowPph,
      gearDown: this.gearDown,
      gearPos: this.gearPos,
      airbrake: this.airbrake,
      airbrakePos: this.airbrakePos,
      bayOpen: this.bayOpen,
      bayPos: this.bayPos,
      aileronInput: this.aileronInput,
      elevatorInput: this.elevatorInput,
      rudderInput: this.rudderInput,
      onGround: this.onGround,
      onCarrier: this.onCarrier,
      stalled: this.stalled,
      carrierDistNm: distMeters * METERS_TO_NM,
      carrierBearingDeg,
      carrierRelAngleDeg,
      carrierOffsetX: this.position.x - CARRIER_DIMS.centerX,
      carrierDeckZ: this.position.z - (CARRIER_DIMS.spot1Z + 48),
      radarMode: this.radarMode,
      radarRangeNm: this.radarRangeNm,
      spEnabled: this.spEnabled,
      flirLockedId: this.flirLockedId,
      fuelDumping: this.fuelDumping,
      fuelFlameout: this.fuelLbs <= 1,
      dasNightMode,
      masterArm: this.masterArm,
      weaponDeliveryMode: this.weaponDeliveryMode,
      selectedWeapon: this.selectedWeapon,
      weaponStations: this.weaponStationsSnapshot,
      gunRounds: this.gunRounds,
      chaffCount: this.chaffCount,
      flareCount: this.flareCount,
      lastFiredEvent: this.lastFiredEvent,
      selectedTrackId: this.selectedTrackId,
      tracks: this.tracks,
      annunciators: this.getAnnunciators(),
      cameraMode,
      cameraPreset,
      autoRotate,
      surfaceTest,
      liftFanOpen: this.liftFanDoorOpen > 0.35,
      orbitDist,
      timeOfDay,
      muted,
      paused,
      notice: this.notice ? { text: this.notice.text, tone: this.notice.tone } : null,
    };
  }
}
