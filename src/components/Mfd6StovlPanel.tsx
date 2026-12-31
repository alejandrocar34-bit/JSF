import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Crosshair,
  Fan,
  Fuel,
  Shield,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { FlightMode, RadarMode, TelemetrySnapshot } from '../sim/types';
import {
  BINGO_FUEL_LBS,
  JOKER_FUEL_LBS,
  computeTankLevels,
  isCenterTanksOnlyFull,
  TANK_CAPS,
} from '../sim/fuelModel';

interface Mfd6StovlPanelProps {
  data: TelemetrySnapshot;
  onClose: () => void;
  onOpenMfd3: () => void;
  onOpenMfd5: () => void;
  onSetFlightMode: (mode: FlightMode) => void;
  onSetNozzle: (deg: number) => void;
  onSetThrottle: (val: number) => void;
  onToggleLiftFan: () => void;
  onToggleBay: () => void;
  onSetRadarMode: (mode: RadarMode) => void;
  onSetRadarRange: (nm: number) => void;
  onToggleSp: () => void;
  onSetFuelCenterOnly: () => void;
  onToggleMute: () => void;
  onPlayClick: () => void;
  splitView?: boolean;
  onToggleSplitView?: () => void;
  embedded?: boolean;
}

const RADAR_MODES: RadarMode[] = ['NAV', 'A/A', 'A/G'];
const RDR_RANGES = [10, 20, 40, 80] as const;

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

export const Mfd6StovlPanel: React.FC<Mfd6StovlPanelProps> = ({
  data,
  onClose,
  onOpenMfd3,
  onOpenMfd5,
  onSetFlightMode,
  onSetNozzle,
  onSetThrottle,
  onToggleLiftFan,
  onToggleBay,
  onSetRadarMode,
  onSetRadarRange,
  onToggleSp,
  onSetFuelCenterOnly,
  onToggleMute,
  onPlayClick,
  splitView = false,
  onToggleSplitView,
  embedded = false,
}) => {
  const [cduPage, setCduPage] = useState<'TAC' | 'FCS'>('TAC');
  const spEnabled = data.spEnabled;
  const activeRdrRange = data.radarRangeNm;

  // Strict single source of truth: ONLY true when F3L & F3R are full and all other 9 tanks are empty (~3.4 K)
  const centerOnly = isCenterTanksOnlyFull(data.fuelLbs);
  const levels = computeTankLevels(data.fuelLbs);
  const f3lPct = Math.round((levels.F3L / TANK_CAPS.F3L) * 100);
  const f3rPct = Math.round((levels.F3R / TANK_CAPS.F3R) * 100);

  const fuelK = data.fuelLbs / 1000;
  const isBingo = data.fuelLbs <= BINGO_FUEL_LBS;
  const isJoker = data.fuelLbs <= JOKER_FUEL_LBS && !isBingo;
  const isStovlTransition = data.nozzleDeg >= 12 || data.liftFanDoorOpen >= 0.08 || data.flightMode !== 'CTOL';

  // Displayed mode label strictly gates the special flight word on centerOnly === true
  const displayedMode =
    data.flightMode === 'CTOL'
      ? 'CTOL'
      : centerOnly && data.flightMode === 'HOVER'
      ? 'HOVER'
      : 'STOVL';

  // Transition progress 0 (CTOL horizontal) -> 1 (90 deg vertical)
  const transitionFrac = clamp(data.nozzleDeg / 90, 0, 1);

  // Side-profile 3BSM nozzle vector math (pivot at x=1080, y=215)
  const nozPivotX = 1080;
  const nozPivotY = 215;
  const nozRad = (clamp(data.nozzleDeg, 0, 95) * Math.PI) / 180;
  const thrustPower = clamp(0.32 + data.throttle * 0.68, 0.25, 1.0);
  const plumeLen = 58 + thrustPower * 72;
  const jetTipX = nozPivotX + Math.cos(nozRad) * plumeLen;
  const jetTipY = nozPivotY + Math.sin(nozRad) * plumeLen;
  const ductTipX = nozPivotX + Math.cos(nozRad) * 44;
  const ductTipY = nozPivotY + Math.sin(nozRad) * 44;

  // LiftFan hatch & cold-air arrow on side profile (dorsal x=474..619, y=134)
  const fanOpen = clamp(Math.max(data.liftFanDoorOpen, transitionFrac > 0.12 ? transitionFrac : 0), 0, 1);
  const fanAngleRad = (-fanOpen * 62 * Math.PI) / 180;
  const hatchHingeX = 486;
  const hatchHingeY = 133;
  const hatchLen = 112;
  const hatchTipX = hatchHingeX + Math.cos(fanAngleRad) * hatchLen;
  const hatchTipY = hatchHingeY + Math.sin(fanAngleRad) * hatchLen;
  const fanArrowLen = 28 + fanOpen * thrustPower * 46;

  // Right crosshair box tracking dot (center 1163.5, 551.5)
  const dotX = 1163.5 + clamp((data.rollDeg / 35 + data.aileronInput * 0.45), -1, 1) * 92;
  const dotY = 551.5 + clamp((-data.pitchDeg / 25 - data.elevatorInput * 0.45), -1, 1) * 86;

  // Lateral trim arrows intensity
  const leftActive = data.rollDeg < -2 || data.aileronInput < -0.08;
  const rightActive = data.rollDeg > 2 || data.aileronInput > 0.08;

  const fuelTextColor = centerOnly
    ? '#39ff14'
    : isBingo
    ? '#ff4a4a'
    : isJoker
    ? '#ffb838'
    : '#1be7ff';

  const gunEmpty = data.gunRounds <= 0;

  // Escape closes MFD 6
  useEffect(() => {
    if (embedded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, embedded]);

  const handleCycleRadar = () => {
    onPlayClick();
    const curIdx = RADAR_MODES.indexOf(data.radarMode);
    const nextMode = RADAR_MODES[(curIdx + 1) % RADAR_MODES.length];
    onSetRadarMode(nextMode);
  };

  const handleCycleRange = () => {
    onPlayClick();
    const idx = RDR_RANGES.indexOf(activeRdrRange as (typeof RDR_RANGES)[number]);
    const nextRange = RDR_RANGES[(idx + 1) % RDR_RANGES.length];
    onSetRadarRange(nextRange);
  };

  const handleToggleSp = () => {
    onToggleSp();
  };

  const handleToggleCdu = () => {
    onPlayClick();
    setCduPage((prev) => (prev === 'TAC' ? 'FCS' : 'TAC'));
  };

  return (
    <div
      role={embedded ? 'region' : 'dialog'}
      aria-modal={embedded ? undefined : true}
      aria-label={embedded ? 'Embedded MFD 6 STOVL display' : 'Separate MFD 6 STOVL display'}
      className={
        embedded
          ? 'w-full h-full flex flex-col bg-[#03070b] text-[#e6edf3] select-none overflow-hidden'
          : splitView
          ? 'fixed inset-x-0 bottom-0 h-[55dvh] z-40 flex flex-col bg-[#03070b]/96 border-t-2 border-cyan-400/75 shadow-2xl text-[#e6edf3] select-none overflow-hidden'
          : 'fixed inset-0 z-40 flex flex-col bg-[#03070b] text-[#e6edf3] select-none overflow-hidden'
      }
    >
      {/* Top Header Bar matching MFD 3 / 4 / 5 */}
      {!embedded && (
      <header className="shrink-0 flex items-center justify-between gap-2 px-3 py-2 bg-[#071118] border-b border-[#16414f]">
        <button
          type="button"
          onClick={onClose}
          aria-label="Back to 3D cockpit"
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-700/80 bg-[#0d141c] text-slate-200 hover:text-white hover:bg-slate-800/80 font-mono text-xs font-bold cursor-pointer touch-manipulation"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          <span>Back</span>
        </button>

        <div className="flex items-center gap-1.5 min-w-0">
          <Crosshair
            className={`w-4 h-4 shrink-0 ${centerOnly ? 'text-[#39ff14]' : 'text-cyan-400'}`}
          />
          <span className="font-mono text-xs sm:text-sm font-bold tracking-wider text-cyan-200 truncate">
            {centerOnly ? 'MFD 6 · STOVL / HOVER' : 'MFD 6 · STOVL'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onToggleSplitView && (
            <button
              type="button"
              onClick={onToggleSplitView}
              aria-pressed={splitView}
              title={splitView ? 'Expand full MFD' : 'Show live 3D jet above MFD'}
              className={`px-2 py-1.5 rounded border font-mono text-[11px] font-bold cursor-pointer touch-manipulation ${
                splitView
                  ? 'border-cyan-400 bg-cyan-500/25 text-white'
                  : 'border-slate-600/80 bg-[#0d141c] text-cyan-300'
              }`}
            >
              {splitView ? 'FULL' : '3D'}
            </button>
          )}
          <button
            type="button"
            onClick={onToggleMute}
            aria-pressed={!data.muted}
            aria-label={data.muted ? 'Unmute sound' : 'Mute sound'}
            title={data.muted ? 'Unmute sound' : 'Mute sound'}
            className={`w-8 h-8 rounded border flex items-center justify-center cursor-pointer touch-manipulation ${
              data.muted
                ? 'bg-[#211012] border-red-400/65 text-red-300'
                : 'bg-[#0a1720] border-emerald-400/50 text-emerald-300 hover:text-white'
            }`}
          >
            {data.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={onOpenMfd5}
            aria-label="Open MFD 5 Fuel display"
            className={`flex items-center gap-1 px-2 py-1.5 rounded border font-mono text-[11px] font-bold cursor-pointer touch-manipulation ${
              centerOnly
                ? 'border-emerald-400/75 bg-[#082213] text-[#39ff14]'
                : isBingo
                ? 'border-red-400/75 bg-red-950/70 text-red-300 animate-pulse'
                : 'border-fuchsia-400/50 bg-[#1a0d21] text-fuchsia-200 hover:text-white'
            }`}
          >
            <Fuel className="w-3.5 h-3.5 shrink-0" />
            <span>MFD 5</span>
          </button>

          <button
            type="button"
            onClick={onOpenMfd3}
            aria-label="Open MFD 3 Weapons display"
            className="flex items-center gap-1 px-2 py-1.5 rounded border border-emerald-500/50 bg-[#0a1b16] text-emerald-200 hover:text-white font-mono text-[11px] font-bold cursor-pointer touch-manipulation"
          >
            <Shield className="w-3.5 h-3.5 shrink-0" />
            <span>MFD 3</span>
          </button>
        </div>
      </header>
      )}

      {/* Main Responsive Content */}
      <main
        className={
          embedded
            ? 'flex-1 min-h-0 flex flex-row items-stretch justify-between w-full h-full px-2 py-1.5 gap-2 overflow-hidden'
            : 'flex-1 min-h-0 flex flex-col items-center justify-between w-full max-w-[540px] mx-auto px-2.5 py-2 gap-1.5'
        }
      >
        <div className={embedded ? 'order-2 flex-1 min-w-0 h-full flex flex-col justify-between gap-1.5 overflow-hidden' : 'contents'}>
        {/* Live Telemetry Summary Strip */}
        <div className={embedded ? 'shrink-0 order-1 w-full grid grid-cols-2 gap-px rounded overflow-hidden bg-[#16414f] border border-[#16414f] font-mono tabular-nums text-xs' : 'shrink-0 order-1 w-full grid grid-cols-4 gap-px rounded overflow-hidden bg-[#16414f] border border-[#16414f] font-mono tabular-nums text-xs'}>
          <div className="bg-black py-1.5 px-1 flex flex-col items-center leading-tight">
            <span className="font-bold text-sm text-[#1be7ff]">{Math.round(data.nozzleDeg)}°</span>
            <span className="text-[10px] text-slate-400">NOZ</span>
          </div>
          <div className="bg-black py-1.5 px-1 flex flex-col items-center leading-tight">
            <span className="font-bold text-sm text-[#39ff14]">
              {Math.round(data.liftFanPct)}%
            </span>
            <span className="text-[10px] text-slate-400">FAN</span>
          </div>
          <div className="bg-black py-1.5 px-1 flex flex-col items-center leading-tight">
            <span
              className="font-bold text-sm"
              style={{ color: fuelTextColor }}
            >
              {fuelK.toFixed(1)}K
            </span>
            <span className="text-[10px] text-slate-400">
              {centerOnly ? 'F3L/R 100%' : `F3 ${f3lPct}/${f3rPct}%`}
            </span>
          </div>
          <div className="bg-black py-1.5 px-1 flex flex-col items-center leading-tight">
            <span
              className={`font-bold text-sm ${
                centerOnly && data.flightMode === 'HOVER'
                  ? 'text-[#39ff14]'
                  : displayedMode === 'STOVL'
                  ? 'text-cyan-300'
                  : 'text-slate-200'
              }`}
            >
              {displayedMode}
            </span>
            <span className="text-[10px] text-slate-400">MODE</span>
          </div>
        </div>

        {/* Embedded compact controls rendered cleanly on right rail */}
        {embedded && (
          <div className="shrink-0 order-2 w-full flex flex-col gap-1.5">
            <div className="flex flex-col gap-1 px-2 py-1.5 rounded bg-[#071118] border border-[#16414f]">
              <label className="flex flex-col gap-0.5 font-mono text-[10px]">
                <div className="flex items-center justify-between text-cyan-200">
                  <span>NOZZLE</span>
                  <span className="font-bold tabular-nums text-[#1be7ff]">{Math.round(data.nozzleDeg)}°</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={95}
                  step={1}
                  value={Math.round(data.targetNozzleDeg)}
                  onChange={(e) => onSetNozzle(Number(e.target.value))}
                  aria-label="3BSM nozzle angle"
                  className="cockpit-slider w-full cursor-pointer"
                />
              </label>
              <label className="flex flex-col gap-0.5 font-mono text-[10px]">
                <div className="flex items-center justify-between text-emerald-200">
                  <span>{data.flightMode === 'HOVER' ? 'THRUST (AUTO)' : 'THRUST'}</span>
                  <span className={`font-bold tabular-nums ${data.flightMode === 'HOVER' ? 'text-amber-300/80' : 'text-[#39ff14]'}`}>
                    {Math.round(data.throttle * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  disabled={data.flightMode === 'HOVER'}
                  value={Math.round(data.throttle * 100)}
                  onChange={(e) => onSetThrottle(Number(e.target.value) / 100)}
                  aria-label="Engine thrust"
                  className={`cockpit-slider w-full ${data.flightMode === 'HOVER' ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'}`}
                />
              </label>
            </div>

            <div className="grid grid-cols-3 gap-1 font-mono text-[10px] font-bold">
              <button
                type="button"
                onClick={() => { onPlayClick(); onSetFlightMode('CTOL'); }}
                className={`py-1.5 px-1 rounded border cursor-pointer touch-manipulation ${
                  data.flightMode === 'CTOL'
                    ? 'bg-cyan-500/25 border-[#1be7ff] text-white'
                    : 'bg-[#0a141c] border-slate-700/80 text-slate-300'
                }`}
              >
                CTOL
              </button>
              <button
                type="button"
                onClick={() => { onPlayClick(); onSetFlightMode('STOVL'); }}
                className={`py-1.5 px-1 rounded border cursor-pointer touch-manipulation ${
                  data.flightMode === 'STOVL' || (!centerOnly && data.flightMode === 'HOVER')
                    ? 'bg-cyan-500/25 border-[#1be7ff] text-white'
                    : 'bg-[#0a141c] border-slate-700/80 text-slate-300'
                }`}
              >
                STOVL
              </button>
              {centerOnly ? (
                <button
                  type="button"
                  onClick={() => { onPlayClick(); onSetFlightMode('HOVER'); }}
                  className={`py-1.5 px-1 rounded border cursor-pointer touch-manipulation ${
                    data.flightMode === 'HOVER'
                      ? 'bg-[#39ff14]/25 border-[#39ff14] text-[#39ff14]'
                      : 'bg-[#092112] border-[#39ff14]/70 text-[#39ff14]'
                  }`}
                >
                  HOVER
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => { onPlayClick(); onSetFuelCenterOnly(); }}
                  title="Set fuel to central tanks only (F3L & F3R full · 3.4 K)"
                  aria-label="Trim fuel to central tanks only 3.4 K"
                  className="py-1.5 px-1 rounded border border-emerald-500/60 bg-[#0a1f16] text-emerald-300 cursor-pointer touch-manipulation truncate"
                >
                  3.4K
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-1 font-mono text-[10px] font-bold">
              <button
                type="button"
                onClick={() => { onPlayClick(); onToggleLiftFan(); }}
                aria-pressed={data.liftFanOpen}
                className={`py-1.5 px-1 rounded border cursor-pointer touch-manipulation flex items-center justify-center gap-1 ${
                  data.liftFanOpen
                    ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                    : 'bg-[#0a141c] border-slate-700/80 text-slate-300'
                }`}
              >
                <Fan className="w-3 h-3 shrink-0" />
                <span>FAN</span>
              </button>
              <button
                type="button"
                onClick={() => { onPlayClick(); onToggleBay(); }}
                aria-pressed={data.bayOpen}
                className={`py-1.5 px-1 rounded border cursor-pointer touch-manipulation ${
                  data.bayOpen
                    ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                    : 'bg-[#0a141c] border-slate-700/80 text-slate-300'
                }`}
              >
                BAY
              </button>
            </div>
          </div>
        )}
        </div>

        {/* Center Neon Tactical Display using exact attached image */}
        <div
          className={
            embedded
              ? 'order-1 h-full min-h-0 flex items-center justify-center shrink-0 overflow-hidden'
              : 'order-2 flex-1 min-h-0 w-full flex items-center justify-center overflow-hidden'
          }
        >
          <div
            className={`relative rounded overflow-hidden bg-black border-2 shadow-2xl transition-colors ${
              centerOnly
                ? 'border-[#39ff14] shadow-emerald-950/60'
                : 'border-[#1be7ff]/80 shadow-cyan-950/50'
            }`}
            style={
              embedded
                ? {
                    aspectRatio: '1317 / 1194',
                    height: '100%',
                    maxWidth: '50vw',
                  }
                : {
                    aspectRatio: '1317 / 1194',
                    width: splitView
                      ? 'min(100%, calc((55dvh - 185px) * 1317 / 1194), 460px)'
                      : 'min(100%, calc((100dvh - 260px) * 1317 / 1194), 500px)',
                  }
            }
          >
            {/* Base Tactical Avionics Artwork */}
            <img
              src="/assets/aistudio/Pantalla_t_ctica_de_avi_nica_ne_n_e4669090.png"
              alt="MFD 6 STOVL tactical aircraft display"
              draggable={false}
              className="w-full h-full object-fill block pointer-events-none select-none"
            />

            {/* Crisp Interactive Vector Overlay (exact 1317x1194 pixel alignment) */}
            <svg
              viewBox="0 0 1317 1194"
              className="absolute inset-0 w-full h-full font-mono"
              shapeRendering="geometricPrecision"
              textRendering="geometricPrecision"
            >
              <defs>
                <linearGradient id="stovlJetGrad" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#39ff14" stopOpacity="0.95" />
                  <stop offset="100%" stopColor="#1be7ff" stopOpacity="0.2" />
                </linearGradient>
                <radialGradient id="liftFanGlow" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#1be7ff" stopOpacity="0.35" />
                  <stop offset="65%" stopColor="#39ff14" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="#000000" stopOpacity="0" />
                </radialGradient>
              </defs>

              {/* Top-left interactive SP OFF / ON toggle (masks static pixels) */}
              <g
                role="button"
                tabIndex={0}
                onClick={handleToggleSp}
                aria-label={spEnabled ? 'Turn speed stabilization off' : 'Turn speed stabilization on'}
                className="cursor-pointer"
              >
                <rect x="34" y="4" width="150" height="142" fill="#000000" />
                <rect
                  x="38"
                  y="10"
                  width="140"
                  height="128"
                  rx="8"
                  fill={spEnabled ? 'rgba(57,255,20,0.16)' : 'transparent'}
                  stroke={spEnabled ? '#39ff14' : 'transparent'}
                  strokeWidth="3"
                />
                <text
                  x="52"
                  y="66"
                  fill="#39ff14"
                  fontSize="58"
                  fontWeight="700"
                  letterSpacing="2"
                >
                  SP
                </text>
                <text
                  x="52"
                  y="122"
                  fill={spEnabled ? '#1be7ff' : '#39ff14'}
                  fontSize="52"
                  fontWeight="700"
                  letterSpacing="2"
                >
                  {spEnabled ? 'ON' : 'OFF'}
                </text>
              </g>

              {/* Top-center interactive CDU / TAC button (masks static pixels) */}
              <g
                role="button"
                tabIndex={0}
                onClick={handleToggleCdu}
                aria-label="Toggle CDU page"
                className="cursor-pointer"
              >
                <rect x="572" y="4" width="174" height="136" fill="#000000" />
                <text
                  x="659"
                  y="64"
                  textAnchor="middle"
                  fill="#1be7ff"
                  fontSize="52"
                  fontWeight="700"
                  letterSpacing="2"
                >
                  CDU
                </text>
                <text
                  x="659"
                  y="118"
                  textAnchor="middle"
                  fill={cduPage === 'TAC' ? '#1be7ff' : '#39ff14'}
                  fontSize="50"
                  fontWeight="700"
                  letterSpacing="2"
                >
                  {cduPage}
                </text>
              </g>

              {/* Side-Profile Animated LiftFan Hatch & Cold-Air Vector Arrow */}
              {fanOpen > 0.04 && (
                <g pointerEvents="none">
                  {/* Open dorsal hatch door */}
                  <line
                    x1={hatchHingeX}
                    y1={hatchHingeY}
                    x2={hatchTipX}
                    y2={hatchTipY}
                    stroke="#39ff14"
                    strokeWidth="6"
                    strokeLinecap="round"
                  />
                  {/* Hatch hinge dot */}
                  <circle cx={hatchHingeX} cy={hatchHingeY} r="6" fill="#39ff14" />
                  {/* Cold-air downward intake arrow */}
                  <line
                    x1="546"
                    y1={115}
                    x2="546"
                    y2={132 + fanArrowLen}
                    stroke="#1be7ff"
                    strokeWidth="5"
                    strokeDasharray="10 6"
                  />
                  <polygon
                    points={`534,${130 + fanArrowLen} 558,${130 + fanArrowLen} 546,${150 + fanArrowLen}`}
                    fill="#1be7ff"
                  />
                </g>
              )}

              {/* Side-Profile Animated 3BSM Swiveling Nozzle Duct & Thrust Plume */}
              <g pointerEvents="none">
                {/* Faint sweep reference arc 0° -> 90° */}
                <path
                  d={`M ${nozPivotX + 58},${nozPivotY} A 58 58 0 0 1 ${nozPivotX},${nozPivotY + 58}`}
                  fill="none"
                  stroke="#1be7ff"
                  strokeOpacity="0.4"
                  strokeWidth="2.5"
                  strokeDasharray="5 5"
                />
                {/* Thrust vector plume line */}
                <line
                  x1={nozPivotX}
                  y1={nozPivotY}
                  x2={jetTipX}
                  y2={jetTipY}
                  stroke={isStovlTransition ? '#39ff14' : '#1be7ff'}
                  strokeWidth={6 + thrustPower * 6}
                  strokeOpacity="0.6"
                  strokeLinecap="round"
                />
                {/* Swiveling 3BSM nozzle collar */}
                <line
                  x1={nozPivotX}
                  y1={nozPivotY}
                  x2={ductTipX}
                  y2={ductTipY}
                  stroke="#ffffff"
                  strokeWidth="12"
                  strokeLinecap="round"
                />
                <circle cx={nozPivotX} cy={nozPivotY} r="9" fill="#1be7ff" />
                {/* Arrowhead at thrust tip */}
                <circle cx={jetTipX} cy={jetTipY} r="7" fill={isStovlTransition ? '#39ff14' : '#1be7ff'} />
              </g>

              {/* Clean Black Transition Band (y: 268..336) */}
              <g pointerEvents="none">
                <rect x="0" y="268" width="1317" height="72" fill="#000000" />
                {/* Track baseline */}
                <line
                  x1="280"
                  y1="304"
                  x2="1036"
                  y2="304"
                  stroke="#16414f"
                  strokeWidth="6"
                  strokeLinecap="round"
                />
                {/* Animated active transition bar */}
                <line
                  x1="280"
                  y1="304"
                  x2={280 + transitionFrac * 756}
                  y2="304"
                  stroke={centerOnly ? '#39ff14' : '#1be7ff'}
                  strokeWidth="6"
                  strokeLinecap="round"
                />
                {/* Moving indicator marker */}
                <circle
                  cx={280 + transitionFrac * 756}
                  cy="304"
                  r="11"
                  fill={centerOnly ? '#39ff14' : '#1be7ff'}
                  stroke="#000000"
                  strokeWidth="3"
                />

                {/* Left label: CTOL */}
                <text
                  x="150"
                  y="316"
                  textAnchor="middle"
                  fill={data.flightMode === 'CTOL' ? '#39ff14' : '#4a8594'}
                  fontSize="36"
                  fontWeight="700"
                  letterSpacing="2"
                >
                  CTOL
                </text>

                {/* Center label: STOVL (and nozzle deg) */}
                <text
                  x="659"
                  y="293"
                  textAnchor="middle"
                  fill={isStovlTransition ? '#1be7ff' : '#4a8594'}
                  fontSize="28"
                  fontWeight="700"
                  letterSpacing="2"
                >
                  {`STOVL · NOZ ${Math.round(data.nozzleDeg)}°`}
                </text>

                {/* Right slot: Strictly renders HOVER ONLY when centerOnly === true! */}
                {centerOnly ? (
                  <g>
                    <rect
                      x="1062"
                      y="278"
                      width="216"
                      height="52"
                      rx="6"
                      fill="rgba(57,255,20,0.22)"
                      stroke="#39ff14"
                      strokeWidth="3"
                    />
                    <text
                      x="1170"
                      y="316"
                      textAnchor="middle"
                      fill="#39ff14"
                      fontSize="36"
                      fontWeight="700"
                      letterSpacing="3"
                    >
                      HOVER
                    </text>
                  </g>
                ) : (
                  <text
                    x="1170"
                    y="316"
                    textAnchor="middle"
                    fill="#1be7ff"
                    fontSize="32"
                    fontWeight="700"
                    letterSpacing="2"
                  >
                    {`FAN ${Math.round(data.liftFanPct)}%`}
                  </text>
                )}
              </g>

              {/* Top-Down Interactive [F] LiftFan Box */}
              <g
                role="button"
                tabIndex={0}
                onClick={() => {
                  onPlayClick();
                  onToggleLiftFan();
                }}
                aria-label="Toggle dorsal LiftFan door"
                className="cursor-pointer"
              >
                <rect
                  x="622"
                  y="359"
                  width="74"
                  height="74"
                  rx="4"
                  fill={fanOpen > 0.08 ? '#39ff14' : '#082213'}
                  stroke="#39ff14"
                  strokeWidth="4"
                />
                <text
                  x="659"
                  y="414"
                  textAnchor="middle"
                  fill={fanOpen > 0.08 ? '#000000' : '#39ff14'}
                  fontSize="54"
                  fontWeight="700"
                >
                  F
                </text>
              </g>

              {/* Top-Down Animated LiftFan Turbine Disc */}
              {fanOpen > 0.06 && (
                <g pointerEvents="none" opacity={Math.min(1, fanOpen * 1.1)}>
                  <circle cx="659" cy="549" r="78" fill="url(#liftFanGlow)" />
                  <circle
                    cx="659"
                    cy="549"
                    r="64"
                    fill="none"
                    stroke="#1be7ff"
                    strokeWidth="4"
                    strokeDasharray="16 10"
                  >
                    <animateTransform
                      attributeName="transform"
                      type="rotate"
                      from="0 659 549"
                      to="360 659 549"
                      dur={`${Math.max(0.45, 2.2 - thrustPower * 1.6).toFixed(2)}s`}
                      repeatCount="indefinite"
                    />
                  </circle>
                  <circle
                    cx="659"
                    cy="549"
                    r="38"
                    fill="none"
                    stroke="#39ff14"
                    strokeWidth="3"
                    strokeDasharray="10 10"
                  >
                    <animateTransform
                      attributeName="transform"
                      type="rotate"
                      from="360 659 549"
                      to="0 659 549"
                      dur={`${Math.max(0.35, 1.8 - thrustPower * 1.3).toFixed(2)}s`}
                      repeatCount="indefinite"
                    />
                  </circle>
                  <circle cx="659" cy="549" r="9" fill="#1be7ff" />
                </g>
              )}

              {/* Top-Down Left/Right Trim Arrows Pulse */}
              {leftActive && (
                <polygon
                  points="474,751 545,698 545,804"
                  fill="#39ff14"
                  opacity="0.85"
                  pointerEvents="none"
                />
              )}
              {rightActive && (
                <polygon
                  points="843,751 772,698 772,804"
                  fill="#39ff14"
                  opacity="0.85"
                  pointerEvents="none"
                />
              )}

              {/* Mask & replace central "- 2.7 -" with live fuel K readout (click opens MFD 5) */}
              <g
                role="button"
                tabIndex={0}
                onClick={onOpenMfd5}
                aria-label="Open MFD 5 Fuel display"
                className="cursor-pointer"
              >
                <rect x="556" y="712" width="206" height="78" fill="#000000" />
                <text
                  x="659"
                  y="768"
                  textAnchor="middle"
                  fill={fuelTextColor}
                  fontSize="52"
                  fontWeight="700"
                  letterSpacing="2"
                >
                  {`- ${fuelK.toFixed(1)} -`}
                </text>
              </g>

              {/* Top-Down Rear Nozzle Exhaust Plume */}
              <g pointerEvents="none">
                <ellipse
                  cx="659"
                  cy={1016 + (1 - transitionFrac) * thrustPower * 42}
                  rx={32 - transitionFrac * 8}
                  ry={18 + (1 - transitionFrac) * thrustPower * 54}
                  fill={isStovlTransition ? '#39ff14' : '#1be7ff'}
                  opacity={0.18 + thrustPower * 0.35}
                />
              </g>

              {/* Center-only indicator ring around central tank bay (no word when false) */}
              {centerOnly && (
                <g pointerEvents="none">
                  <rect
                    x="576"
                    y="618"
                    width="166"
                    height="72"
                    rx="8"
                    fill="rgba(57,255,20,0.14)"
                    stroke="#39ff14"
                    strokeWidth="3"
                  />
                  <text
                    x="659"
                    y="664"
                    textAnchor="middle"
                    fill="#39ff14"
                    fontSize="32"
                    fontWeight="700"
                    letterSpacing="2"
                  >
                    F3L / F3R
                  </text>
                </g>
              )}

              {/* Live Moving Velocity/Attitude Reticle Dot inside 40G Crosshair Box */}
              <g pointerEvents="none">
                <circle
                  cx={dotX}
                  cy={dotY}
                  r="14"
                  fill="none"
                  stroke={centerOnly ? '#39ff14' : '#1be7ff'}
                  strokeWidth="4"
                />
                <circle
                  cx={dotX}
                  cy={dotY}
                  r="5"
                  fill={centerOnly ? '#39ff14' : '#1be7ff'}
                />
              </g>

              {/* Lower-left interactive A / A/G radar mode cycler (masks static pixels) */}
              <g
                role="button"
                tabIndex={0}
                onClick={handleCycleRadar}
                aria-label="Cycle radar mode"
                className="cursor-pointer"
              >
                <rect x="34" y="828" width="144" height="122" fill="#000000" />
                <text x="48" y="880" fill="#1be7ff" fontSize="50" fontWeight="700">
                  A
                </text>
                <text x="48" y="936" fill="#39ff14" fontSize="48" fontWeight="700">
                  {data.radarMode}
                </text>
              </g>

              {/* Lower-left live GUN rounds readout synced with MFD 3 (click opens MFD 3) */}
              <g
                role="button"
                tabIndex={0}
                onClick={onOpenMfd3}
                aria-label="Open MFD 3 Weapons display"
                className="cursor-pointer"
              >
                <rect x="28" y="1068" width="194" height="92" fill="#000000" />
                <text
                  x="125"
                  y="1138"
                  textAnchor="middle"
                  fill={gunEmpty ? '#ff4a4a' : '#1be7ff'}
                  fontSize="66"
                  fontWeight="700"
                  letterSpacing="2"
                >
                  {data.gunRounds}
                </text>
              </g>

              {/* Lower-right interactive RDR range cycler (masks static 40) */}
              <g
                role="button"
                tabIndex={0}
                onClick={handleCycleRange}
                aria-label="Cycle radar range"
                className="cursor-pointer"
              >
                <rect x="1130" y="1058" width="144" height="94" fill="#000000" />
                <text
                  x="1202"
                  y="1132"
                  textAnchor="middle"
                  fill="#1be7ff"
                  fontSize="66"
                  fontWeight="700"
                  letterSpacing="2"
                >
                  {activeRdrRange}
                </text>
              </g>
            </svg>
          </div>
        </div>

        {/* Bottom Interactive Transition Controls */}
        <div className={embedded ? 'hidden' : 'shrink-0 order-3 w-full flex flex-col gap-1.5 pt-0.5'}>
          {/* Sliders: Nozzle & Throttle */}
          <div className="grid grid-cols-2 gap-2 px-2.5 py-1.5 rounded bg-[#071118] border border-[#16414f]">
            <label className="flex flex-col gap-0.5 font-mono text-[10.5px]">
              <div className="flex items-center justify-between text-cyan-200">
                <span>NOZZLE</span>
                <span className="font-bold tabular-nums text-[#1be7ff]">
                  {Math.round(data.nozzleDeg)}°
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={95}
                step={1}
                value={Math.round(data.targetNozzleDeg)}
                onChange={(e) => onSetNozzle(Number(e.target.value))}
                aria-label="3BSM nozzle angle"
                className="cockpit-slider w-full cursor-pointer"
              />
            </label>

            <label className="flex flex-col gap-0.5 font-mono text-[10.5px]">
              <div className="flex items-center justify-between text-emerald-200">
                <span>{data.flightMode === 'HOVER' ? 'THRUST (AUTO)' : 'THRUST'}</span>
                <span className={`font-bold tabular-nums ${data.flightMode === 'HOVER' ? 'text-amber-300/80' : 'text-[#39ff14]'}`}>
                  {Math.round(data.throttle * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                disabled={data.flightMode === 'HOVER'}
                value={Math.round(data.throttle * 100)}
                onChange={(e) => onSetThrottle(Number(e.target.value) / 100)}
                aria-label="Engine thrust"
                className={`cockpit-slider w-full ${data.flightMode === 'HOVER' ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'}`}
              />
            </label>
          </div>

          {/* Mode & Action Row */}
          <div className="grid grid-cols-5 gap-1.5 font-mono text-[11px] font-bold">
            <button
              type="button"
              onClick={() => {
                onPlayClick();
                onSetFlightMode('CTOL');
              }}
              className={`py-2 px-1 rounded border cursor-pointer touch-manipulation transition-colors ${
                data.flightMode === 'CTOL'
                  ? 'bg-cyan-500/25 border-[#1be7ff] text-white'
                  : 'bg-[#0a141c] border-slate-700/80 text-slate-300'
              }`}
            >
              CTOL
            </button>

            <button
              type="button"
              onClick={() => {
                onPlayClick();
                onSetFlightMode('STOVL');
              }}
              className={`py-2 px-1 rounded border cursor-pointer touch-manipulation transition-colors ${
                data.flightMode === 'STOVL' || (!centerOnly && data.flightMode === 'HOVER')
                  ? 'bg-cyan-500/25 border-[#1be7ff] text-white'
                  : 'bg-[#0a141c] border-slate-700/80 text-slate-300'
              }`}
            >
              STOVL
            </button>

            {centerOnly ? (
              <button
                type="button"
                onClick={() => {
                  onPlayClick();
                  onSetFlightMode('HOVER');
                }}
                className={`py-2 px-1 rounded border cursor-pointer touch-manipulation transition-colors ${
                  data.flightMode === 'HOVER'
                    ? 'bg-[#39ff14]/25 border-[#39ff14] text-[#39ff14]'
                    : 'bg-[#092112] border-[#39ff14]/70 text-[#39ff14]'
                }`}
              >
                HOVER
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onPlayClick();
                  onSetFuelCenterOnly();
                }}
                title="Set fuel to central tanks only (F3L & F3R full · 3.4 K)"
                aria-label="Trim fuel to central tanks only 3.4 K"
                className="py-2 px-1 rounded border border-emerald-500/60 bg-[#0a1f16] text-emerald-300 cursor-pointer touch-manipulation transition-colors"
              >
                TRIM 3.4K
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                onPlayClick();
                onToggleLiftFan();
              }}
              aria-pressed={data.liftFanOpen}
              className={`py-2 px-1 rounded border cursor-pointer touch-manipulation flex items-center justify-center gap-1 transition-colors ${
                data.liftFanOpen
                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                  : 'bg-[#0a141c] border-slate-700/80 text-slate-300'
              }`}
            >
              <Fan className="w-3.5 h-3.5 shrink-0" />
              <span>FAN</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onPlayClick();
                onToggleBay();
              }}
              aria-pressed={data.bayOpen}
              className={`py-2 px-1 rounded border cursor-pointer touch-manipulation transition-colors ${
                data.bayOpen
                  ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                  : 'bg-[#0a141c] border-slate-700/80 text-slate-300'
              }`}
            >
              BAY
            </button>
          </div>
        </div>
      </main>
    </div>
  );
};
