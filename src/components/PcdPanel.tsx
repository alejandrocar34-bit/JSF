import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Maximize2, X } from 'lucide-react';
import {
  FlightMode,
  RadarMode,
  TelemetrySnapshot,
} from '../sim/types';
import { FlirSharedState } from '../sim/flirStore';
import { BINGO_FUEL_LBS, isCenterTanksOnlyFull } from '../sim/fuelModel';
import { Mfd3WeaponsPanel } from './Mfd3WeaponsPanel';
import { Mfd4FlirPanel } from './Mfd4FlirPanel';
import { Mfd5FuelPanel } from './Mfd5FuelPanel';
import { Mfd6StovlPanel } from './Mfd6StovlPanel';
import { Mfd7EicasPanel } from './Mfd7EicasPanel';

type PcdTabId = 'pcd' | 'mfd3' | 'mfd4' | 'mfd5' | 'mfd6' | 'mfd7';

interface PcdPanelProps {
  data: TelemetrySnapshot;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onSetFlightMode: (mode: FlightMode) => void;
  onSetThrottle: (val: number) => void;
  onSetNozzle: (deg: number) => void;
  onToggleGear: () => void;
  onToggleAirbrake: () => void;
  onToggleBay: () => void;
  onToggleDas: () => void;
  onToggleMute: () => void;
  onTogglePause: () => void;
  onSetRadarMode: (mode: RadarMode) => void;
  onSetRadarRange?: (nm: number) => void;
  onSetSelectedWeapon: (id: string) => void;
  onToggleMasterArm: () => void;
  onCycleDeliveryMode: () => void;
  onDispenseChaff: () => void;
  onDispenseFlare: () => void;
  onSetSelectedTrack: (id: string | null) => void;
  onAckAnnunciators: () => void;
  onVirtualControl: (key: 'pitch' | 'roll' | 'yaw', val: number) => void;
  // Embedded MFD tab sync callbacks
  selectedWeaponIds: string[];
  onToggleSelectedWeaponId: (id: string) => void;
  onClearSelectedWeaponIds: () => void;
  onFireStation: (id: string, keepLoaded?: boolean) => void;
  onBombLaunchedForFlir: (stationId: string) => void;
  onFireGun: () => void;
  onRearm: () => void;
  flirStoreRef: React.MutableRefObject<FlirSharedState>;
  flirImpactNotice: string | null;
  onLockChange: (id: string | null) => void;
  onPlaySound: (type: 'click' | 'lock' | 'explosion' | 'warning' | 'bomb' | 'empty' | 'bingo' | 'dump') => void;
  onDumpFuelStep: (amountLbs: number) => void;
  onRefuelFull: () => void;
  onTriggerBingoAlert: () => void;
  onSetFuelDumping: (active: boolean) => void;
  onToggleLiftFan: () => void;
  onToggleSp: () => void;
  onSetFuelCenterOnly: () => void;
  onOpenFullMfd: (tab: 'mfd3' | 'mfd4' | 'mfd5' | 'mfd6' | 'mfd7') => void;
}

const PCD_IMAGE_URL = '/assets/aistudio/IMG_d597e964-dd1b-42d7-99c2-813fde8741df_93cfa496.jpg';
const TSD_RANGES = [5, 10, 20, 40, 60];

const ICAWS_ROWS = [
  { id: 'ICAWS_FAIL', label: 'ICAWS FAIL', top: 27.6 },
  { id: 'BATT', label: 'BATT FAIL 28V', top: 32.0 },
  { id: 'ENG_DEGD', label: 'ENGINE DEGD', top: 36.4 },
  { id: 'ENG_FIRE', label: 'ENGINE FIRE', top: 40.8 },
  { id: 'RPM_LOW', label: 'ENGINE RPM LOW', top: 45.2 },
  { id: 'FCS_DEGD', label: 'FCS DEGD', top: 49.6 },
  { id: 'FCS_FAIL', label: 'FCS FAIL', top: 54.0 },
  { id: 'FUEL_LOW', label: 'FUEL LOW', top: 58.4 },
  { id: 'GEN_FAIL', label: 'GENER FAIL', top: 62.8 },
  { id: 'GPWS', label: 'GPWS', top: 67.2 },
  { id: 'REFUEL', label: 'REFUEL SYS OPN', top: 71.6 },
  { id: 'SEAT', label: 'SEAT/CANOPY', top: 76.0 },
  { id: 'STALL', label: 'STALL', top: 80.4 },
  { id: 'WEAP_DOOR', label: 'WEAP DOOR OPN', top: 84.8 },
];


/**
 * Authentic interactive F-35B Panoramic Cockpit Display (PCD) built directly on
 * the user's reference console image, overlaid with live dynamic telemetry,
 * clickable avionics buttons, real-time TSD radar tracks, weapons bay sync,
 * ICAWS warnings, countermeasures, and a matching STOVL/Flight quick menu.
 */
export const PcdPanel: React.FC<PcdPanelProps> = ({
  data,
  collapsed,
  onToggleCollapse,
  onSetFlightMode,
  onSetThrottle,
  onSetNozzle,
  onToggleGear,
  onToggleAirbrake,
  onToggleBay,
  onToggleDas,
  onToggleMute,
  onTogglePause,
  onSetRadarMode,
  onSetRadarRange,
  onSetSelectedWeapon,
  onToggleMasterArm,
  onCycleDeliveryMode,
  onDispenseChaff,
  onDispenseFlare,
  onSetSelectedTrack,
  onAckAnnunciators,
  onVirtualControl,
  selectedWeaponIds,
  onToggleSelectedWeaponId,
  onClearSelectedWeaponIds,
  onFireStation,
  onBombLaunchedForFlir,
  onFireGun,
  onRearm,
  flirStoreRef,
  flirImpactNotice,
  onLockChange,
  onPlaySound,
  onDumpFuelStep,
  onRefuelFull,
  onTriggerBingoAlert,
  onSetFuelDumping,
  onToggleLiftFan,
  onToggleSp,
  onSetFuelCenterOnly,
  onOpenFullMfd,
}) => {
  const [activeTab, setActiveTab] = useState<PcdTabId>('pcd');
  const [jammerOn, setJammerOn] = useState(false);
  const [dcltr, setDcltr] = useState(false);
  const [testIcaws, setTestIcaws] = useState(false);
  const [icawsAck, setIcawsAck] = useState(false);
  const [cmMode, setCmMode] = useState<'SEMI' | 'AUTO' | 'MAN'>('SEMI');
  const [showMenu, setShowMenu] = useState(false);
  const [clockStr, setClockStr] = useState('12:00:00');
  const [imgFailed, setImgFailed] = useState(false);
  const smsCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const smsBaseRef = useRef<ImageData | null>(null);
  const [smsReady, setSmsReady] = useState(false);

  // Cache just the SMS weapons silhouette region (x=900..1200, y=110..268) from the 1200x559 PCD image
  useEffect(() => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const off = document.createElement('canvas');
      off.width = 300;
      off.height = 158;
      const ctx = off.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 900, 110, 300, 158, 0, 0, 300, 158);
      smsBaseRef.current = ctx.getImageData(0, 0, 300, 158);
      setSmsReady(true);
    };
    img.src = PCD_IMAGE_URL;
  }, []);

  // Recolor selected weapon silhouette from green -> WHITE and erase fired weapons to BLACK
  useEffect(() => {
    if (!smsReady || !smsBaseRef.current || !smsCanvasRef.current) return;
    const ctx = smsCanvasRef.current.getContext('2d');
    if (!ctx) return;
    const src = smsBaseRef.current.data;
    const out = ctx.createImageData(300, 158);
    const dst = out.data;
    dst.set(src);

    for (const s of data.weaponStations) {
      const isSelected = data.selectedWeapon === s.id && !s.fired;
      if (!s.fired && !isSelected) continue;

      const x0 = Math.max(0, Math.floor((s.leftPct / 100) * 1200) - 900 - 2);
      const x1 = Math.min(299, Math.ceil(((s.leftPct + s.wPct) / 100) * 1200) - 900 + 2);
      const y0 = Math.max(0, Math.floor((s.topPct / 100) * 559) - 110 - 2);
      const y1 = Math.min(157, Math.ceil(((s.topPct + s.hPct) / 100) * 559) - 110 + 2);

      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const i = (y * 300 + x) * 4;
          const r = src[i];
          const g = src[i + 1];
          const b = src[i + 2];
          if (g > 38 && g - Math.max(r, b) > 14) {
            if (s.fired) {
              dst[i] = 0;
              dst[i + 1] = 0;
              dst[i + 2] = 0;
              dst[i + 3] = 255;
            } else {
              const lum = Math.min(255, Math.round(g * 1.18 + Math.max(0, r - 20) * 0.2));
              dst[i] = lum;
              dst[i + 1] = lum;
              dst[i + 2] = lum;
              dst[i + 3] = 255;
            }
          }
        }
      }
    }

    ctx.putImageData(out, 0, 0);
  }, [smsReady, data.selectedWeapon, data.weaponStations]);

  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      setClockStr(
        [now.getHours(), now.getMinutes(), now.getSeconds()]
          .map((n) => String(n).padStart(2, '0'))
          .join(':')
      );
    };
    updateClock();
    const id = window.setInterval(updateClock, 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!testIcaws) return;
    const t = window.setTimeout(() => setTestIcaws(false), 1800);
    return () => window.clearTimeout(t);
  }, [testIcaws]);

  const tsdRangeNm = data.radarRangeNm;
  const headingRounded = String(Math.round(data.headingDeg) % 360).padStart(3, '0');
  const altRounded = String(Math.round(data.altitudeFt)).padStart(5, '0');
  const spdRounded = Math.round(data.airspeedKts);
  const gsRounded = Math.round(data.groundSpeedKts);

  // Live ICAWS status mapping
  const rowActive = (id: string): 'warning' | 'caution' | null => {
    if (testIcaws) return id === 'WEAP_DOOR' || id === 'STALL' ? 'warning' : 'caution';
    if (icawsAck) return null;
    if (id === 'WEAP_DOOR' && data.bayOpen) return 'warning';
    if (id === 'STALL' && data.stalled) return 'warning';
    if (id === 'FUEL_LOW' && data.fuelLbs <= 3000) return data.fuelFlameout ? 'warning' : 'caution';
    if (id === 'GPWS' && !data.onGround && data.radarAltFt < 120 && data.verticalSpeedFpm < -800) {
      return 'warning';
    }
    if (id === 'RPM_LOW' && data.rpmPct < 60 && !data.onGround) return 'caution';
    return null;
  };

  const anyIcawsActive = ICAWS_ROWS.some((r) => rowActive(r.id) !== null);
  const mrmCount = data.weaponStations.filter((s) => s.code === 'MRM' && !s.fired).length;
  const srmCount = data.weaponStations.filter((s) => s.code === 'SRM' && !s.fired).length;
  const bombCount = data.weaponStations.filter((s) => s.code === 'BOMB-C' && !s.fired).length;
  const totalWeaponsLeft = mrmCount + srmCount + bombCount;
  const selectedStation =
    data.weaponStations.find((s) => s.id === data.selectedWeapon) ??
    data.weaponStations.find((s) => !s.fired) ??
    null;

  // Radar track projection inside TSD1 circle
  const rangeMeters = tsdRangeNm * 1852;
  const headingRad = (data.headingDeg * Math.PI) / 180;
  const projectTrack = (wx: number, wz: number) => {
    const dx = wx - data.x;
    const dz = wz - data.z;
    const cos = Math.cos(headingRad);
    const sin = Math.sin(headingRad);
    const rx = dx * cos + dz * sin;
    const ry = -dx * sin + dz * cos;
    const scale = 38 / Math.max(2000, rangeMeters * 0.25);
    return {
      x: 50 + Math.max(-39, Math.min(39, rx * scale)),
      y: 50 + Math.max(-39, Math.min(39, ry * scale)),
    };
  };

  const handleIcawsReset = () => {
    setIcawsAck(true);
    setTestIcaws(false);
    onAckAnnunciators();
  };

  // Clear ack automatically whenever weapons bay opens/closes or stall occurs
  useEffect(() => {
    if (data.bayOpen || data.stalled) {
      setIcawsAck((prev) => (prev ? false : prev));
    }
  }, [data.bayOpen, data.stalled]);

  const cycleMode = () => {
    const order: FlightMode[] = ['CTOL', 'STOVL', 'HOVER'];
    onSetFlightMode(order[(order.indexOf(data.flightMode) + 1) % order.length]);
  };

  const cycleRadarMode = () => {
    const order: RadarMode[] = ['NAV', 'A/A', 'A/G'];
    onSetRadarMode(order[(order.indexOf(data.radarMode) + 1) % order.length]);
  };

  const cycleCmMode = () => {
    const order: Array<'SEMI' | 'AUTO' | 'MAN'> = ['SEMI', 'AUTO', 'MAN'];
    setCmMode(order[(order.indexOf(cmMode) + 1) % order.length]);
  };

  const dispenseChaff = () => onDispenseChaff();
  const dispenseFlare = () => onDispenseFlare();

  const hitBtn =
    'absolute cursor-pointer transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-cyan-300';

  return (
    <div className="relative w-full">
      {/* Top Bezel Handle / Collapse Toggle */}
      <div className="flex justify-center">
        <button
          type="button"
          onClick={onToggleCollapse}
          className="flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-1 rounded-t-md bg-[#06090d]/95 border border-b-0 border-cyan-500/45 text-[10.5px] sm:text-[11px] font-mono text-cyan-200 hover:text-emerald-300 transition-colors cursor-pointer whitespace-nowrap max-w-full overflow-hidden"
        >
          {collapsed ? <ChevronUp className="w-3.5 h-3.5 shrink-0" /> : <ChevronDown className="w-3.5 h-3.5 shrink-0" />}
          <span>{collapsed ? 'Show PCD console' : 'Hide PCD console'}</span>
          <span className="text-slate-600">·</span>
          <span className="tabular-nums text-emerald-300">{spdRounded} KT</span>
          <span className="text-slate-600">·</span>
          <span className="tabular-nums text-slate-200">{Math.round(data.altitudeFt)} FT</span>
          <span className="hidden sm:inline text-slate-600">·</span>
          <span className="hidden sm:inline tabular-nums text-amber-300">
            {data.flightMode} · NOZ {Math.round(data.nozzleDeg)}°
          </span>
        </button>
      </div>

      {/* Main Panoramic Cockpit Display Image Frame flanked by compact left & right MFD tabs */}
      {!collapsed && (
      <div className="relative bg-black border-2 border-b-0 border-[#1b3a44] rounded-t-md shadow-2xl overflow-hidden flex flex-row items-stretch">
        {/* LEFT BEZEL SIDE TABS: PCD · MFD 3 · MFD 4 */}
        <div
          role="tablist"
          aria-label="PCD left MFD tabs"
          className="shrink-0 w-[28px] sm:w-[34px] bg-[#060c12] border-r border-[#1b3a44] flex flex-col gap-px p-[2px] z-20"
        >
          {(
            [
              { id: 'pcd' as const, label: 'PCD', title: 'Panoramic PCD Console' },
              { id: 'mfd3' as const, label: 'M3', title: 'MFD 3 · Weapons' },
              { id: 'mfd4' as const, label: 'M4', title: 'MFD 4 · FLIR' },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            const alertClass =
              tab.id === 'mfd3' && data.gunRounds <= 0
                ? 'text-red-400 border-red-500/60'
                : tab.id === 'mfd4' && data.flirLockedId
                ? 'text-[#39ff14] border-emerald-400/75'
                : '';
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                title={tab.title}
                onClick={() => {
                  onPlaySound('click');
                  setActiveTab((prev) => (prev === tab.id && tab.id !== 'pcd' ? 'pcd' : tab.id));
                }}
                className={`flex-1 min-h-0 rounded-sm border font-mono text-[8.5px] sm:text-[9.5px] font-bold tracking-tight flex items-center justify-center leading-none cursor-pointer touch-manipulation transition-colors ${
                  active
                    ? 'bg-cyan-500/25 border-cyan-300 text-white'
                    : alertClass
                    ? `bg-[#0a141c] ${alertClass}`
                    : 'bg-[#09121a] border-slate-700/70 text-slate-300 hover:text-white hover:border-cyan-500/60'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* CENTER CONSOLE VIEWPORT (PCD image OR active embedded MFD!) */}
        <div
          className="relative flex-1 min-w-0 overflow-hidden bg-black"
          style={
            activeTab === 'pcd'
              ? { aspectRatio: '1200 / 559' }
              : { height: 'clamp(225px, 38dvh, 320px)' }
          }
        >
          {activeTab === 'mfd3' && (
            <Mfd3WeaponsPanel
              embedded
              data={data}
              selectedIds={selectedWeaponIds}
              onToggleSelectedId={onToggleSelectedWeaponId}
              onClearSelectedIds={onClearSelectedWeaponIds}
              onOpenMfd4={() => setActiveTab('mfd4')}
              flirLockedLabel={flirStoreRef.current.lockedId}
              flirActiveTtiSec={
                flirStoreRef.current.bombs.length > 0
                  ? Math.max(
                      0,
                      (Math.min(...flirStoreRef.current.bombs.map((b) => b.impactMs)) -
                        performance.now()) /
                        1000
                    )
                  : null
              }
              flirImpactNotice={flirImpactNotice}
              onClose={() => setActiveTab('pcd')}
              onSelectWeapon={onSetSelectedWeapon}
              onFireStation={onFireStation}
              onBombLaunchedForFlir={onBombLaunchedForFlir}
              onFireGun={onFireGun}
              onToggleMasterArm={onToggleMasterArm}
              onToggleMute={onToggleMute}
              onCycleDeliveryMode={onCycleDeliveryMode}
              onToggleBay={onToggleBay}
              onDispenseChaff={onDispenseChaff}
              onDispenseFlare={onDispenseFlare}
              onRearm={onRearm}
            />
          )}

          {activeTab === 'mfd4' && (
            <Mfd4FlirPanel
              embedded
              data={data}
              flirStoreRef={flirStoreRef}
              onOpenMfd3={() => setActiveTab('mfd3')}
              onClose={() => setActiveTab('pcd')}
              onToggleMasterArm={onToggleMasterArm}
              onToggleMute={onToggleMute}
              onPlaySound={onPlaySound}
              onLockChange={onLockChange}
            />
          )}

          {activeTab === 'mfd5' && (
            <Mfd5FuelPanel
              embedded
              data={data}
              onClose={() => setActiveTab('pcd')}
              onOpenMfd3={() => setActiveTab('mfd3')}
              onOpenMfd6={() => setActiveTab('mfd6')}
              onDumpFuelStep={onDumpFuelStep}
              onRefuelFull={onRefuelFull}
              onTriggerBingoAlert={onTriggerBingoAlert}
              onPlayDumpSound={() => onPlaySound('dump')}
              onToggleMute={onToggleMute}
              onSetFuelDumping={onSetFuelDumping}
            />
          )}

          {activeTab === 'mfd6' && (
            <Mfd6StovlPanel
              embedded
              data={data}
              onClose={() => setActiveTab('pcd')}
              onOpenMfd3={() => setActiveTab('mfd3')}
              onOpenMfd5={() => setActiveTab('mfd5')}
              onSetFlightMode={onSetFlightMode}
              onSetNozzle={onSetNozzle}
              onSetThrottle={onSetThrottle}
              onToggleLiftFan={onToggleLiftFan}
              onToggleBay={onToggleBay}
              onSetRadarMode={onSetRadarMode}
              onSetRadarRange={(nm) => onSetRadarRange?.(nm)}
              onToggleSp={onToggleSp}
              onSetFuelCenterOnly={onSetFuelCenterOnly}
              onToggleMute={onToggleMute}
              onPlayClick={() => onPlaySound('click')}
            />
          )}

          {activeTab === 'mfd7' && (
            <Mfd7EicasPanel
              embedded
              data={data}
              onClose={() => setActiveTab('pcd')}
              onOpenMfd5={() => setActiveTab('mfd5')}
              onOpenMfd6={() => setActiveTab('mfd6')}
              onSetThrottle={onSetThrottle}
              onSetNozzle={onSetNozzle}
              onToggleMute={onToggleMute}
              onPlayClick={() => onPlaySound('click')}
              onRefuelFull={onRefuelFull}
            />
          )}

          {activeTab === 'pcd' && (
          <>
          {/* User's attached authentic F-35B PCD console image */}
          {!imgFailed ? (
            <img
              src={PCD_IMAGE_URL}
              alt="Interactive F-35B panoramic cockpit display"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-contain select-none pointer-events-none block"
              draggable={false}
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-black text-cyan-400 font-mono text-xs">
              F-35B PCD Console (image unavailable)
            </div>
          )}

          {/* ================= TOP BAR LIVE DATA & HIT ZONES ================= */}
          {/* Fuel TOT / INT live patch */}
          <div
            className="absolute bg-black/92 font-mono tabular-nums text-[clamp(6px,0.82vw,10px)] leading-none flex flex-col justify-center px-0.5 pointer-events-none"
            style={{ left: '10.6%', top: '4.1%', width: '3.2%', height: '6.6%' }}
          >
            <span className="text-fuchsia-400 font-bold">{(data.fuelLbs / 1000).toFixed(1)}</span>
            <span className="text-emerald-400 font-bold mt-[1px]">{(data.fuelLbs / 1000).toFixed(1)}</span>
          </div>

          {/* Live Top-Left Weapons Inventory Counts (synced with MFD 3) */}
          <div
            className="absolute bg-black font-mono tabular-nums text-[clamp(5px,0.68vw,8.5px)] leading-none flex flex-col justify-between py-[1px] pointer-events-none"
            style={{ left: '13.6%', top: '0.5%', width: '6.0%', height: '12.5%' }}
          >
            <span className={mrmCount === 0 ? 'text-red-400 font-bold' : 'text-[#39ff14] font-bold'}>
              {mrmCount} MRM
            </span>
            <span className={srmCount === 0 ? 'text-red-400 font-bold' : 'text-[#39ff14] font-bold'}>
              {srmCount} SRM
            </span>
            <span className={data.gunRounds === 0 ? 'text-red-400 font-bold' : 'text-[#39ff14] font-bold'}>
              {data.gunRounds} GUN
            </span>
            <span className={bombCount === 0 ? 'text-red-400 font-bold' : 'text-[#39ff14] font-bold'}>
              {bombCount} BOMB
            </span>
          </div>

          {/* CAUTION indicator — clickable to acknowledge */}
          <button
            type="button"
            onClick={handleIcawsReset}
            title="Acknowledge CAUTION alerts (ICAWS Reset)"
            className={`${hitBtn} flex items-center justify-center font-mono font-bold text-[clamp(6px,0.9vw,11px)] tracking-wide ${
              anyIcawsActive
                ? 'bg-amber-500/30 text-amber-300 border border-amber-400/80'
                : 'bg-black/45 text-amber-500/40 hover:bg-amber-500/15'
            }`}
            style={{ left: '26.2%', top: '6.8%', width: '7.4%', height: '5.5%' }}
          >
            CAUTION
          </button>

          {/* AP (Auto Hover) toggle */}
          <button
            type="button"
            onClick={() => onSetFlightMode(data.flightMode === 'HOVER' ? 'STOVL' : 'HOVER')}
            title="AP · Toggle Hover mode"
            className={`${hitBtn} flex items-center justify-center font-mono font-bold text-[clamp(6px,0.88vw,11px)] ${
              data.flightMode === 'HOVER'
                ? 'bg-cyan-500/35 text-cyan-200 border border-cyan-300'
                : 'hover:bg-cyan-500/20 text-transparent'
            }`}
            style={{ left: '36.8%', top: '1.2%', width: '4.6%', height: '6.4%' }}
          >
            AP
          </button>

          {/* AT (STOVL / CTOL toggle) */}
          <button
            type="button"
            onClick={() => onSetFlightMode(data.flightMode === 'CTOL' ? 'STOVL' : 'CTOL')}
            title="AT · Toggle CTOL / STOVL propulsion"
            className={`${hitBtn} flex items-center justify-center font-mono font-bold text-[clamp(6px,0.88vw,11px)] ${
              data.flightMode === 'STOVL'
                ? 'bg-amber-500/30 text-amber-200 border border-amber-300'
                : 'hover:bg-cyan-500/20 text-transparent'
            }`}
            style={{ left: '36.8%', top: '8.0%', width: '4.6%', height: '5.8%' }}
          >
            AT
          </button>

          {/* SW AP center diamond — cycles flight mode CTOL -> STOVL -> HOVER */}
          <button
            type="button"
            onClick={cycleMode}
            title={`Cycle flight mode (current: ${data.flightMode})`}
            className={`${hitBtn} hover:bg-cyan-400/20 rounded-sm`}
            style={{ left: '44.5%', top: '1.2%', width: '10.6%', height: '12.5%' }}
          />

          {/* COM circle — Audio Mute toggle */}
          <button
            type="button"
            onClick={onToggleMute}
            title={data.muted ? 'COM · Unmute audio' : 'COM · Mute audio'}
            className={`${hitBtn} rounded-full ${
              !data.muted
                ? 'bg-emerald-500/20 border border-emerald-400/70'
                : 'bg-red-500/18 border border-red-400/50 hover:bg-cyan-400/20'
            }`}
            style={{ left: '57.6%', top: '3.6%', width: '4.3%', height: '8.5%' }}
          />

          {/* NAV circle — Radar Mode toggle (NAV / A/A / A/G) */}
          <button
            type="button"
            onClick={cycleRadarMode}
            title={`NAV · Radar mode (${data.radarMode})`}
            className={`${hitBtn} rounded-full hover:bg-cyan-400/20 border border-transparent hover:border-cyan-300/60`}
            style={{ left: '62.2%', top: '3.6%', width: '4.3%', height: '8.5%' }}
          />

          {/* RECORDER — Pause/Resume simulation */}
          <button
            type="button"
            onClick={onTogglePause}
            title={data.paused ? 'Resume simulation' : 'Pause simulation'}
            className={`${hitBtn} hover:bg-cyan-400/20 rounded-sm ${
              data.paused ? 'bg-amber-500/25 border border-amber-400/70' : ''
            }`}
            style={{ left: '68.0%', top: '1.2%', width: '5.5%', height: '12.0%' }}
          />

          {/* MENU grid — Opens interactive STOVL / Engine / Systems drawer */}
          <button
            type="button"
            onClick={() => setShowMenu((v) => !v)}
            title="MENU · Throttle, STOVL nozzle, gear and airbrake controls"
            className={`${hitBtn} hover:bg-cyan-400/25 rounded-sm ${
              showMenu ? 'bg-cyan-400/30 border border-cyan-300' : ''
            }`}
            style={{ left: '77.0%', top: '1.0%', width: '5.9%', height: '12.4%' }}
          />

          {/* Live Top-Right ALT / HDG / SPD / Clock overlay */}
          <div
            className="absolute bg-black/94 font-mono tabular-nums text-[clamp(6px,0.72vw,9px)] text-slate-200 px-1 flex flex-col justify-between leading-tight pointer-events-none"
            style={{ left: '83.2%', top: '1.2%', width: '16.5%', height: '12.4%' }}
          >
            <div className="flex justify-between">
              <span className="text-emerald-300">ALT {altRounded}</span>
              <span className="text-cyan-300">30.26</span>
            </div>
            <div className="flex justify-between">
              <span>{data.flightMode}</span>
              <span>NOZ {Math.round(data.nozzleDeg)}°</span>
              <span>{clockStr}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-cyan-300">HDG {headingRounded}</span>
              <span className="text-emerald-300">SPD {spdRounded}</span>
              <span className="text-amber-300">{Math.round(data.throttle * 100)}%</span>
            </div>
          </div>

          {/* ================= PORTAL 1: ICAWS (Left 0-25%) ================= */}
          <button
            type="button"
            onClick={handleIcawsReset}
            title="ICAWS RESET · Acknowledge warnings"
            className={`${hitBtn} hover:bg-cyan-400/20 rounded-sm`}
            style={{ left: '20.5%', top: '15.8%', width: '4.4%', height: '7.5%' }}
          />
          <button
            type="button"
            onClick={() => {
              setIcawsAck(false);
              setTestIcaws(true);
            }}
            title="TEST ICAWS · Test alert panel"
            className={`${hitBtn} hover:bg-cyan-400/20 rounded-sm`}
            style={{ left: '20.5%', top: '44.5%', width: '4.4%', height: '9.5%' }}
          />

          {/* Live ICAWS status bar overrides */}
          {ICAWS_ROWS.map((row) => {
            const state = rowActive(row.id);
            const isDefaultRedOnImg = row.id === 'WEAP_DOOR';
            if (!state && !isDefaultRedOnImg) return null;
            return (
              <div
                key={row.id}
                onClick={row.id === 'WEAP_DOOR' ? onToggleBay : handleIcawsReset}
                title={row.id === 'WEAP_DOOR' ? 'Open/close weapons bay' : row.label}
                className={`absolute flex items-center px-1.5 font-mono font-bold text-[clamp(6px,0.75vw,9.5px)] cursor-pointer transition-colors ${
                  state === 'warning'
                    ? 'bg-[#e60000] text-black border border-red-300'
                    : state === 'caution'
                    ? 'bg-[#f59e0b] text-black border border-amber-200'
                    : 'bg-black text-[#00ff00] border border-[#00b800]'
                }`}
                style={{ left: '6.9%', top: `${row.top}%`, width: '11.8%', height: '3.6%' }}
              >
                <span className="truncate leading-none">{row.label}</span>
              </div>
            );
          })}

          {/* ================= PORTAL 2: TSD1 RADAR (25-50%) ================= */}
          {/* Live Heading readout over 331 */}
          <div
            className="absolute bg-black text-white font-mono tabular-nums font-bold text-[clamp(7px,0.9vw,11px)] flex items-center justify-center pointer-events-none"
            style={{ left: '38.4%', top: '14.5%', width: '2.9%', height: '4.0%' }}
          >
            {headingRounded}
          </div>

          {/* TSD Range Up/Down Arrows (synced with MFD 6 radar range) */}
          <button
            type="button"
            onClick={() => {
              const idx = TSD_RANGES.indexOf(data.radarRangeNm);
              const nextIdx = idx < 0 ? 3 : Math.min(TSD_RANGES.length - 1, idx + 1);
              onSetRadarRange?.(TSD_RANGES[nextIdx]);
            }}
            title="Increase TSD radar range"
            className={`${hitBtn} hover:bg-cyan-400/25 rounded-sm`}
            style={{ left: '25.8%', top: '28.0%', width: '2.2%', height: '6.5%' }}
          />
          <button
            type="button"
            onClick={() => {
              const idx = TSD_RANGES.indexOf(data.radarRangeNm);
              const nextIdx = idx < 0 ? 2 : Math.max(0, idx - 1);
              onSetRadarRange?.(TSD_RANGES[nextIdx]);
            }}
            title="Decrease TSD radar range"
            className={`${hitBtn} hover:bg-cyan-400/25 rounded-sm`}
            style={{ left: '25.8%', top: '39.0%', width: '2.2%', height: '6.5%' }}
          />
          {/* Live TSD Range Number */}
          <div
            className="absolute bg-black text-cyan-300 font-mono tabular-nums font-bold text-[clamp(6px,0.8vw,10px)] flex items-center justify-center pointer-events-none"
            style={{ left: '25.4%', top: '34.8%', width: '3.3%', height: '4.0%' }}
          >
            {tsdRangeNm.toFixed(1)}
          </div>

          {/* Live Dynamic Radar Tracks Overlay inside TSD1 scope */}
          <div
            className="absolute pointer-events-none"
            style={{ left: '28.8%', top: '22.0%', width: '19.5%', height: '64.0%' }}
          >
            <svg viewBox="0 0 100 100" className="w-full h-full">
              {data.tracks.map((t) => {
                const pos = projectTrack(t.x, t.z);
                const selected = t.id === data.selectedTrackId;
                const color =
                  t.type === 'carrier'
                    ? '#38bdf8'
                    : t.type === 'friendly'
                    ? '#42ff96'
                    : t.type === 'unknown'
                    ? '#f59e0b'
                    : '#e2e8f0';
                return (
                  <g
                    key={t.id}
                    transform={`translate(${pos.x}, ${pos.y})`}
                    onClick={() => onSetSelectedTrack(t.id)}
                    className="pointer-events-auto cursor-pointer"
                  >
                    {selected && (
                      <rect x="-5" y="-5" width="10" height="10" fill="none" stroke="#ffffff" strokeWidth="1" />
                    )}
                    {t.type === 'carrier' ? (
                      <rect x="-2.8" y="-4" width="5.6" height="8" fill={color} stroke="#000" strokeWidth="0.7" />
                    ) : t.type === 'unknown' ? (
                      <polygon points="0,-3.6 3.6,0 0,3.6 -3.6,0" fill={color} />
                    ) : (
                      <circle cx="0" cy="0" r="2.6" fill={color} />
                    )}
                    {!dcltr && (
                      <text
                        x="4.5"
                        y="1.5"
                        fill={color}
                        fontSize="5"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {t.type === 'carrier' ? 'LHD-6' : t.id}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Live GS / TAS readout */}
          <div
            className="absolute bg-black/95 text-white font-mono tabular-nums text-[clamp(6px,0.72vw,9px)] flex flex-col justify-center leading-tight px-1 pointer-events-none"
            style={{ left: '43.6%', top: '81.0%', width: '6.0%', height: '8.2%' }}
          >
            <span>GS {String(gsRounded).padStart(3, ' ')}</span>
            <span>TAS {String(spdRounded).padStart(3, ' ')}</span>
          </div>

          {/* ================= PORTAL 3: TWD / CM / AUDIO / ASR (50-75%) ================= */}
          {/* Live heading inside TWD box */}
          <div
            className="absolute bg-black text-white font-mono tabular-nums font-bold text-[clamp(7px,0.88vw,11px)] flex items-center justify-center pointer-events-none"
            style={{ left: '61.2%', top: '19.5%', width: '3.2%', height: '4.5%' }}
          >
            {headingRounded}
          </div>

          {/* Rotating bearing pointer inside TWD scope */}
          <div
            className="absolute pointer-events-none flex items-center justify-center"
            style={{ left: '53.3%', top: '26.0%', width: '18.7%', height: '40.0%' }}
          >
            <svg viewBox="-50 -50 100 100" className="w-full h-full">
              <g transform={`rotate(${data.carrierRelAngleDeg})`}>
                <polygon points="0,-36 -4,-28 4,-28" fill="#38bdf8" stroke="#000" strokeWidth="0.8" />
              </g>
            </svg>
          </div>

          {/* JAMMER toggle */}
          <button
            type="button"
            onClick={() => setJammerOn((v) => !v)}
            title="JAMMER · Toggle electronic countermeasures"
            className={`${hitBtn} rounded-sm ${
              jammerOn ? 'bg-amber-500/25 border border-amber-400/80' : 'hover:bg-cyan-400/20'
            }`}
            style={{ left: '56.2%', top: '15.0%', width: '5.5%', height: '4.5%' }}
          />

          {/* CM / SEMI mode toggle */}
          <button
            type="button"
            onClick={cycleCmMode}
            title={`Countermeasures: ${cmMode}`}
            className={`${hitBtn} hover:bg-cyan-400/20 flex items-center justify-center font-mono font-bold text-[clamp(6px,0.72vw,9px)] text-cyan-200 bg-black/75`}
            style={{ left: '66.4%', top: '18.0%', width: '4.6%', height: '3.6%' }}
          >
            {cmMode}
          </button>

          {/* AUDIO mute button */}
          <button
            type="button"
            onClick={onToggleMute}
            title={data.muted ? 'Unmute audio' : 'Mute audio'}
            className={`${hitBtn} rounded-sm ${
              data.muted ? 'bg-red-500/25 border border-red-400/60' : 'hover:bg-cyan-400/20'
            }`}
            style={{ left: '70.5%', top: '26.5%', width: '4.4%', height: '5.2%' }}
          />

          {/* DCLTR declutter button */}
          <button
            type="button"
            onClick={() => setDcltr((v) => !v)}
            title="DCLTR · Toggle TSD map labels"
            className={`${hitBtn} rounded-sm ${
              dcltr ? 'bg-cyan-500/25 border border-cyan-300/70' : 'hover:bg-cyan-400/20'
            }`}
            style={{ left: '70.5%', top: '60.0%', width: '4.4%', height: '5.2%' }}
          />

          {/* CHAFF & FLARE live clickable counters */}
          <button
            type="button"
            onClick={dispenseChaff}
            title="Deploy CHAFF (click to dispense)"
            className={`${hitBtn} bg-black/95 text-white font-mono tabular-nums font-bold text-[clamp(6px,0.78vw,10px)] flex items-center justify-center hover:text-amber-300`}
            style={{ left: '53.8%', top: '68.8%', width: '2.5%', height: '3.8%' }}
          >
            {String(data.chaffCount).padStart(2, '0')}
          </button>
          <button
            type="button"
            onClick={dispenseFlare}
            title="Deploy FLARE (click to dispense)"
            className={`${hitBtn} bg-black/95 text-white font-mono tabular-nums font-bold text-[clamp(6px,0.78vw,10px)] flex items-center justify-center hover:text-amber-300`}
            style={{ left: '72.0%', top: '68.8%', width: '2.5%', height: '3.8%' }}
          >
            {String(data.flareCount).padStart(2, '0')}
          </button>

          {/* ASR lower-right box — toggles DAS Night Vision */}
          <button
            type="button"
            onClick={onToggleDas}
            title="ASR / DAS · Toggle thermal night vision"
            className={`${hitBtn} flex items-center justify-center font-mono text-[clamp(6px,0.78vw,10px)] ${
              data.dasNightMode
                ? 'bg-emerald-950/85 text-emerald-300 border border-emerald-400/70'
                : 'hover:bg-cyan-400/15 text-transparent'
            }`}
            style={{ left: '63.0%', top: '74.5%', width: '11.5%', height: '19.0%' }}
          >
            {data.dasNightMode ? 'DAS ACTIVE' : 'ASR'}
          </button>

          {/* ================= PORTAL 4: SMS / WEAPONS / HUD / PHM (75-100%) ================= */}
          {/* ARM toggle */}
          <button
            type="button"
            onClick={onToggleMasterArm}
            title="ARM · Master Arm"
            className={`${hitBtn} flex items-center justify-center font-mono font-bold text-[clamp(5.5px,0.68vw,8.5px)] ${
              data.masterArm
                ? 'bg-red-600/85 text-white border border-red-300'
                : 'bg-black/95 text-slate-400 border border-slate-500'
            }`}
            style={{ left: '85.75%', top: '14.5%', width: '3.25%', height: '3.8%' }}
          >
            {data.masterArm ? 'ARM' : 'SAFE'}
          </button>

          {/* Pixel-accurate SMS weapon silhouette overlay (selected = WHITE, fired = BLACK) */}
          <canvas
            ref={smsCanvasRef}
            width={300}
            height={158}
            className={`absolute pointer-events-none block ${smsReady ? 'opacity-100' : 'opacity-0'}`}
            style={{
              left: '75%',
              top: `${(110 / 559) * 100}%`,
              width: '25%',
              height: `${(158 / 559) * 100}%`,
            }}
          />

          {/* Interactive Weapon Selection Stations (pixel-accurate white highlight & fired erase handled by canvas) */}
          {data.weaponStations.map((w) => {
            const active = data.selectedWeapon === w.id;
            return (
              <button
                key={w.id}
                type="button"
                onClick={() => onSetSelectedWeapon(w.id)}
                title={
                  w.fired
                    ? `Station ${w.station}: EMPTY`
                    : `Select Station ${w.station}: ${w.name}`
                }
                className={`${hitBtn} ${
                  w.fired
                    ? active
                      ? 'border border-dashed border-slate-600/80'
                      : 'border border-transparent'
                    : 'border border-transparent hover:border-white/45'
                }`}
                style={{
                  left: `${w.leftPct - 0.12}%`,
                  top: `${w.topPct - 0.25}%`,
                  width: `${w.wPct + 0.24}%`,
                  height: `${w.hPct + 0.5}%`,
                }}
              />
            );
          })}

          {/* Selected Weapon Readout Banner */}
          <div
            className={`absolute bg-black border font-mono font-bold text-[clamp(5.5px,0.68vw,8.5px)] flex items-center justify-center pointer-events-none ${
              selectedStation && !selectedStation.fired
                ? 'text-white border-slate-400'
                : 'text-amber-300 border-amber-500/70'
            }`}
            style={{ left: '82.3%', top: '44.3%', width: '10.1%', height: '4.75%' }}
          >
            <span className="truncate px-0.5 leading-none">
              {selectedStation && !selectedStation.fired
                ? selectedStation.shortLabel
                : totalWeaponsLeft === 0
                ? 'EMPTY'
                : 'EMPTY'}
            </span>
          </div>

          {/* Weapons Bay DOORS: OPEN / CLOSED — controls real 3D jet bay doors! */}
          <button
            type="button"
            onClick={() => {
              if (!data.bayOpen) onToggleBay();
            }}
            title="Open 3D weapons bay"
            className={`${hitBtn} bg-black/95 flex items-center justify-center font-mono font-bold text-[clamp(5px,0.6vw,7.5px)] ${
              data.bayOpen ? 'border border-amber-300 text-amber-300' : 'text-slate-400 hover:text-white'
            }`}
            style={{ left: '75.25%', top: '55.6%', width: '3.15%', height: '3.6%' }}
          >
            OPEN
          </button>
          <button
            type="button"
            onClick={() => {
              if (data.bayOpen) onToggleBay();
            }}
            title="Close 3D weapons bay"
            className={`${hitBtn} bg-black/95 flex items-center justify-center font-mono font-bold text-[clamp(5px,0.6vw,7.5px)] ${
              !data.bayOpen ? 'border border-emerald-400 text-emerald-300' : 'text-slate-400 hover:text-white'
            }`}
            style={{ left: '75.25%', top: '59.8%', width: '3.85%', height: '3.5%' }}
          >
            CLOSED
          </button>

          {/* SMS Chaff / Flare live readout */}
          <div
            onClick={dispenseChaff}
            title="Dispense CHAFF"
            className="absolute bg-black text-white font-mono tabular-nums text-[clamp(5.5px,0.7vw,8.8px)] flex items-center justify-center cursor-pointer hover:text-amber-300"
            style={{ left: '88.25%', top: '50.9%', width: '2.3%', height: '3.5%' }}
          >
            {String(data.chaffCount).padStart(2, '0')}
          </div>
          <div
            onClick={dispenseFlare}
            title="Dispense FLARE"
            className="absolute bg-black text-white font-mono tabular-nums text-[clamp(5.5px,0.7vw,8.8px)] flex items-center justify-center cursor-pointer hover:text-amber-300"
            style={{ left: '88.25%', top: '54.6%', width: '2.3%', height: '3.5%' }}
          >
            {String(data.flareCount).padStart(2, '0')}
          </div>

          {/* Delivery Mode LOFT / AUTO / CCIP */}
          <button
            type="button"
            onClick={onCycleDeliveryMode}
            title="Cycle delivery mode (LOFT / AUTO / CCIP)"
            className={`${hitBtn} bg-black/95 text-white hover:text-cyan-300 font-mono font-bold text-[clamp(5px,0.62vw,7.8px)] flex items-center justify-center`}
            style={{ left: '95.9%', top: '57.3%', width: '3.3%', height: '3.1%' }}
          >
            {data.weaponDeliveryMode}
          </button>

          {/* Live Mini-HUD numbers bottom-right */}
          <div
            className="absolute bg-black/88 font-mono tabular-nums text-[#3dff8b] text-[clamp(6px,0.78vw,10px)] flex flex-col items-center justify-center leading-tight pointer-events-none"
            style={{ left: '77.4%', top: '76.8%', width: '10.6%', height: '14.2%' }}
          >
            <span>{headingRounded}</span>
            <div className="flex gap-2">
              <span>{spdRounded}</span>
              <span>{Math.round(data.altitudeFt)}</span>
            </div>
            <span className="text-amber-300 text-[clamp(5.5px,0.68vw,8.5px)]">
              NOZ {Math.round(data.nozzleDeg)}°
            </span>
          </div>

          {/* PHM lower-right corner — toggles Flight/STOVL Control Menu */}
          <button
            type="button"
            onClick={() => setShowMenu((v) => !v)}
            title="PHM · Open throttle, STOVL nozzle, gear and airbrake controls"
            className={`${hitBtn} flex items-center justify-center font-mono font-bold text-[clamp(6px,0.75vw,9.5px)] ${
              showMenu
                ? 'bg-cyan-500/25 text-cyan-200 border border-cyan-300'
                : 'hover:bg-cyan-400/20 text-transparent'
            }`}
            style={{ left: '88.3%', top: '74.2%', width: '11.2%', height: '20.0%' }}
          >
            STOVL
          </button>

          {/* ================= QUICK FLIGHT / STOVL MENU OVERLAY (MENU / PHM) ================= */}
          {showMenu && (
            <div className="absolute inset-x-[12%] top-[15%] bottom-[10%] z-30 bg-[#05090d]/96 border border-cyan-400/75 rounded p-3 flex flex-col justify-between shadow-2xl">
              <div className="flex items-center justify-between pb-1.5 border-b border-cyan-500/35">
                <span className="font-mono text-xs font-bold text-cyan-300 tracking-wider">
                  F135 FLIGHT & PROPULSION CONTROL · STOVL
                </span>
                <button
                  type="button"
                  onClick={() => setShowMenu(false)}
                  className="text-cyan-300 hover:text-white cursor-pointer"
                  aria-label="Close menu"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2 my-1">
                {(['CTOL', 'STOVL', 'HOVER'] as FlightMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => onSetFlightMode(m)}
                    className={`py-1.5 text-xs font-mono font-bold rounded border cursor-pointer transition-colors ${
                      data.flightMode === m
                        ? 'bg-emerald-500/25 border-emerald-400 text-emerald-300'
                        : 'bg-black border-slate-700 text-slate-300 hover:border-cyan-400'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-4 py-1">
                <label className="flex flex-col gap-1">
                  <div className="flex justify-between text-[11px] font-mono tabular-nums text-cyan-200">
                    <span>{data.flightMode === 'HOVER' ? 'THROTTLE (HOVER LOCK)' : 'THROTTLE (Shift/Ctrl)'}</span>
                    <span className={data.flightMode === 'HOVER' ? 'text-amber-300/80' : 'text-emerald-300'}>{Math.round(data.throttle * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    disabled={data.flightMode === 'HOVER'}
                    value={Math.round(data.throttle * 100)}
                    onChange={(e) => onSetThrottle(Number(e.target.value) / 100)}
                    className={`cockpit-slider w-full ${data.flightMode === 'HOVER' ? 'opacity-45 cursor-not-allowed' : ''}`}
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <div className="flex justify-between text-[11px] font-mono tabular-nums text-cyan-200">
                    <span>3BSM NOZZLE (Q/E)</span>
                    <span className="text-amber-300">{Math.round(data.targetNozzleDeg)}°</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={95}
                    value={Math.round(data.targetNozzleDeg)}
                    onChange={(e) => onSetNozzle(Number(e.target.value))}
                    className="cockpit-slider w-full"
                  />
                </label>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-cyan-500/25">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={onToggleGear}
                    className={`px-2 py-1 text-[11px] font-mono rounded border cursor-pointer ${
                      data.gearDown
                        ? 'border-emerald-400 text-emerald-300 bg-emerald-500/15'
                        : 'border-slate-700 text-slate-400 bg-black'
                    }`}
                  >
                    GEAR: {data.gearDown ? 'DOWN' : 'UP'}
                  </button>
                  <button
                    type="button"
                    onClick={onToggleAirbrake}
                    className={`px-2 py-1 text-[11px] font-mono rounded border cursor-pointer ${
                      data.airbrake
                        ? 'border-amber-400 text-amber-300 bg-amber-500/15'
                        : 'border-slate-700 text-slate-400 bg-black'
                    }`}
                  >
                    BRK: {data.airbrake ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={onToggleDas}
                    className={`px-2 py-1 text-[11px] font-mono rounded border cursor-pointer ${
                      data.dasNightMode
                        ? 'border-emerald-400 text-emerald-300 bg-emerald-500/15'
                        : 'border-slate-700 text-slate-400 bg-black'
                    }`}
                  >
                    DAS: {data.dasNightMode ? 'ON' : 'OFF'}
                  </button>
                </div>

                <div className="flex items-center gap-1">
                  {[
                    { label: '←', key: 'roll' as const, val: -0.8 },
                    { label: '↓', key: 'pitch' as const, val: 0.7 },
                    { label: '↑', key: 'pitch' as const, val: -0.7 },
                    { label: '→', key: 'roll' as const, val: 0.8 },
                  ].map((btn) => (
                    <button
                      key={btn.label}
                      type="button"
                      onPointerDown={() => onVirtualControl(btn.key, btn.val)}
                      onPointerUp={() => onVirtualControl(btn.key, 0)}
                      onPointerLeave={() => onVirtualControl(btn.key, 0)}
                      className="w-7 h-6 flex items-center justify-center rounded bg-black border border-cyan-500/50 text-cyan-200 text-xs hover:bg-cyan-500/20 cursor-pointer"
                    >
                      {btn.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
          </>
          )}
        </div>

        {/* RIGHT BEZEL SIDE TABS: MFD 5 · MFD 6 · EXPAND FULL */}
        <div
          role="tablist"
          aria-label="PCD right MFD tabs"
          className="shrink-0 w-[28px] sm:w-[34px] bg-[#060c12] border-l border-[#1b3a44] flex flex-col gap-px p-[2px] z-20"
        >
          {(
            [
              { id: 'mfd5' as const, label: 'M5', title: 'MFD 5 · Fuel' },
              { id: 'mfd6' as const, label: 'M6', title: 'MFD 6 · STOVL' },
              { id: 'mfd7' as const, label: 'M7', title: 'MFD 7 · EICAS ENG' },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            const bingo = tab.id === 'mfd5' && data.fuelLbs <= BINGO_FUEL_LBS;
            const dumping = tab.id === 'mfd5' && data.fuelDumping;
            const centerReady = tab.id === 'mfd6' && isCenterTanksOnlyFull(data.fuelLbs);
            const engFlameout = tab.id === 'mfd7' && (data.fuelFlameout || data.fuelLbs <= 1);
            const engAb = tab.id === 'mfd7' && !engFlameout && data.throttle > 0.78;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                title={tab.title}
                onClick={() => {
                  onPlaySound('click');
                  setActiveTab((prev) => (prev === tab.id ? 'pcd' : tab.id));
                }}
                className={`flex-1 min-h-0 rounded-sm border font-mono text-[8.5px] sm:text-[9.5px] font-bold tracking-tight flex items-center justify-center leading-none cursor-pointer touch-manipulation transition-colors ${
                  active
                    ? 'bg-cyan-500/25 border-cyan-300 text-white'
                    : bingo || engFlameout
                    ? 'bg-red-950/75 border-red-400/80 text-red-300 animate-pulse'
                    : dumping || engAb
                    ? 'bg-amber-950/70 border-amber-400/75 text-amber-300'
                    : centerReady
                    ? 'bg-[#082213] border-[#39ff14]/80 text-[#39ff14]'
                    : 'bg-[#09121a] border-slate-700/70 text-slate-300 hover:text-white hover:border-cyan-500/60'
                }`}
              >
                {tab.label}
              </button>
            );
          })}

          <button
            type="button"
            disabled={activeTab === 'pcd'}
            title={activeTab === 'pcd' ? 'Select an MFD tab to expand' : 'Open full-screen MFD'}
            aria-label="Open full-screen MFD"
            onClick={() => {
              if (activeTab !== 'pcd') {
                onPlaySound('click');
                onOpenFullMfd(activeTab);
              }
            }}
            className={`flex-1 min-h-0 rounded-sm border flex items-center justify-center transition-colors ${
              activeTab === 'pcd'
                ? 'bg-[#060d14] border-slate-800 text-slate-600 cursor-default'
                : 'bg-[#0b1f29] border-cyan-500/60 text-cyan-200 hover:text-white cursor-pointer touch-manipulation'
            }`}
          >
            <Maximize2 className="w-3 h-3" />
          </button>
        </div>
      </div>
      )}
    </div>
  );
};
