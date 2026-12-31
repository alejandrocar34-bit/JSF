import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Crosshair,
  Fuel,
  RotateCcw,
  Shield,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { TelemetrySnapshot } from '../sim/types';
import {
  BINGO_FUEL_LBS,
  JOKER_FUEL_LBS,
  MAX_FUEL_LBS,
  TANK_CAPS,
  TankId,
  computeTankLevels,
  isCenterTanksOnlyFull,
} from '../sim/fuelModel';

interface Mfd5FuelPanelProps {
  data: TelemetrySnapshot;
  onClose: () => void;
  onOpenMfd3: () => void;
  onOpenMfd6?: () => void;
  onDumpFuelStep: (amountLbs: number) => void;
  onRefuelFull: () => void;
  onTriggerBingoAlert: () => void;
  onPlayDumpSound: () => void;
  onToggleMute: () => void;
  onSetFuelDumping?: (active: boolean) => void;
  splitView?: boolean;
  onToggleSplitView?: () => void;
  embedded?: boolean;
}

const DUMP_RATE_LBS_PER_SEC = 2600; // ~7s from 18.2 down to 0.0 so every tank drain is crisp and clear

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

interface RectTankGeom {
  id: TankId;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  labelY: number;
  valY: number;
}

const RECT_TANKS: RectTankGeom[] = [
  { id: 'F1', label: 'F1', x: 186, y: 66, w: 128, h: 72, labelY: 84, valY: 106 },
  { id: 'F2L', label: 'F2L', x: 184, y: 150, w: 62, h: 74, labelY: 168, valY: 194 },
  { id: 'F2R', label: 'F2R', x: 254, y: 150, w: 62, h: 74, labelY: 168, valY: 194 },
  { id: 'F3L', label: 'F3L', x: 168, y: 248, w: 76, h: 78, labelY: 266, valY: 290 },
  { id: 'F3R', label: 'F3R', x: 256, y: 248, w: 76, h: 78, labelY: 266, valY: 290 },
  { id: 'F4L', label: 'F4L', x: 168, y: 362, w: 76, h: 78, labelY: 380, valY: 406 },
  { id: 'F4R', label: 'F4R', x: 256, y: 362, w: 76, h: 78, labelY: 380, valY: 406 },
  { id: 'F5L', label: 'F5L', x: 186, y: 452, w: 56, h: 76, labelY: 472, valY: 498 },
  { id: 'F5R', label: 'F5R', x: 258, y: 452, w: 56, h: 76, labelY: 472, valY: 498 },
];

const LW_POINTS = '158,266 116,320 116,422 158,476';
const RW_POINTS = '342,266 384,320 384,422 342,476';

export const Mfd5FuelPanel: React.FC<Mfd5FuelPanelProps> = ({
  data,
  onClose,
  onOpenMfd3,
  onOpenMfd6,
  onDumpFuelStep,
  onRefuelFull,
  onTriggerBingoAlert,
  onPlayDumpSound,
  onToggleMute,
  onSetFuelDumping,
  splitView = false,
  onToggleSplitView,
  embedded = false,
}) => {
  const [dumpActive, setDumpActive] = useState(false);

  const dumpActiveRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const lastMsRef = useRef(0);
  const lastSoundMsRef = useRef(0);
  const prevFuelRef = useRef(data.fuelLbs);
  const fuelRef = useRef(data.fuelLbs);
  const lastBingoAlertMsRef = useRef(0);
  const pointerDownTimeRef = useRef(0);
  const pointerHandledRef = useRef(false);

  const onDumpFuelStepRef = useRef(onDumpFuelStep);
  const onPlayDumpSoundRef = useRef(onPlayDumpSound);
  const onTriggerBingoAlertRef = useRef(onTriggerBingoAlert);
  const onSetFuelDumpingRef = useRef(onSetFuelDumping);

  fuelRef.current = data.fuelLbs;
  onDumpFuelStepRef.current = onDumpFuelStep;
  onPlayDumpSoundRef.current = onPlayDumpSound;
  onTriggerBingoAlertRef.current = onTriggerBingoAlert;
  onSetFuelDumpingRef.current = onSetFuelDumping;

  // Trigger visual & audible "Bingo, fuel low" immediately when crossing BINGO (3.0) or hitting 0
  useEffect(() => {
    const cur = data.fuelLbs;
    const prev = prevFuelRef.current;
    prevFuelRef.current = cur;

    const justCrossedBingo = prev > BINGO_FUEL_LBS && cur <= BINGO_FUEL_LBS;
    const justHitMin = prev > 50 && cur <= 50;

    if (justCrossedBingo || justHitMin) {
      lastBingoAlertMsRef.current = performance.now();
      onTriggerBingoAlertRef.current();
    }
  }, [data.fuelLbs]);

  const isBingoLow = data.fuelLbs <= BINGO_FUEL_LBS;

  // Repeat audible Bingo alert every 4.2s while stuck at BINGO/minimum (respects mute icon)
  useEffect(() => {
    if (!isBingoLow) return;
    const timer = window.setInterval(() => {
      const now = performance.now();
      if (fuelRef.current <= BINGO_FUEL_LBS && now - lastBingoAlertMsRef.current >= 4200) {
        lastBingoAlertMsRef.current = now;
        onTriggerBingoAlertRef.current();
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isBingoLow]);

  // Continuous RAF dump engine — works cleanly for BOTH tap-toggle AND press-and-hold!
  useEffect(() => {
    if (!dumpActive) {
      dumpActiveRef.current = false;
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }

    dumpActiveRef.current = true;
    onSetFuelDumpingRef.current?.(true);
    lastMsRef.current = performance.now();
    lastSoundMsRef.current = 0;

    const tick = (nowMs: number) => {
      if (!dumpActiveRef.current) return;
      const dt = Math.min(0.08, Math.max(0.008, (nowMs - lastMsRef.current) / 1000));
      lastMsRef.current = nowMs;

      if (fuelRef.current <= 0) {
        dumpActiveRef.current = false;
        rafRef.current = null;
        onSetFuelDumpingRef.current?.(false);
        setDumpActive(false);
        return;
      }

      onDumpFuelStepRef.current(DUMP_RATE_LBS_PER_SEC * dt);

      if (nowMs - lastSoundMsRef.current >= 270) {
        lastSoundMsRef.current = nowMs;
        onPlayDumpSoundRef.current();
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);

    return () => {
      dumpActiveRef.current = false;
      onSetFuelDumpingRef.current?.(false);
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [dumpActive]);

  // Escape closes MFD 5
  useEffect(() => {
    if (embedded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, embedded]);

  // Pressing DUMP immediately starts draining!
  // Short tap toggles ON/OFF (so tapping DUMP keeps draining visibly),
  // Long hold (> 320ms) stops cleanly as soon as you release!
  const handleDumpPointerDown = (e: React.PointerEvent<Element>) => {
    e.preventDefault();
    pointerHandledRef.current = true;
    pointerDownTimeRef.current = performance.now();

    if (fuelRef.current <= 0) {
      onTriggerBingoAlertRef.current();
      return;
    }

    if (dumpActiveRef.current) {
      setDumpActive(false);
    } else {
      setDumpActive(true);
    }
  };

  const handleDumpPointerUp = () => {
    const heldMs = performance.now() - pointerDownTimeRef.current;
    // If user held down (>320ms), treat as momentary hold and stop on release
    if (heldMs > 320 && dumpActiveRef.current) {
      setDumpActive(false);
    }
    window.setTimeout(() => {
      pointerHandledRef.current = false;
    }, 0);
  };

  const handleDumpClickFallback = () => {
    if (pointerHandledRef.current) {
      pointerHandledRef.current = false;
      return;
    }
    if (fuelRef.current <= 0) {
      onTriggerBingoAlertRef.current();
      return;
    }
    setDumpActive((prev) => !prev);
  };

  const handleRefuel = () => {
    setDumpActive(false);
    onRefuelFull();
  };

  const levels = useMemo(() => computeTankLevels(data.fuelLbs), [data.fuelLbs]);
  const fuelFrac = clamp(data.fuelLbs / MAX_FUEL_LBS, 0, 1);
  const fuelK = data.fuelLbs / 1000;
  const isJoker = data.fuelLbs <= JOKER_FUEL_LBS && data.fuelLbs > BINGO_FUEL_LBS;
  const isBingo = data.fuelLbs <= BINGO_FUEL_LBS;
  const isCenterOnly = isCenterTanksOnlyFull(data.fuelLbs);
  const isEmpty = data.fuelLbs <= 25;
  const grossWeightK = 30.2 + fuelK; // 48.4 at 18.2
  const cgPct = 28.4 + fuelFrac * 1.6; // 30.0 at 18.2
  const statusLabel = isEmpty ? 'EMPTY' : isBingo ? 'BINGO' : isJoker ? 'JOKER' : 'NORMAL';

  const fillGradId = isBingo ? 'fuelGradRed' : isJoker ? 'fuelGradAmber' : 'fuelGradPurple';
  const surfaceColor = isBingo ? '#ffc0c0' : isJoker ? '#ffea9f' : '#f2c8ff';
  const totColor = isBingo ? '#ff4a4a' : isJoker ? '#ffb838' : '#39ff14';

  const renderValveDot = (cx: number, cy: number, tankId: TankId) => {
    const hasFuel = levels[tankId] > 10;
    const isDrainingThis = dumpActive && hasFuel;
    const dotFill = !hasFuel ? '#3f454d' : isDrainingThis ? '#ffdf4d' : '#2eff54';
    return (
      <g>
        <circle cx={cx} cy={cy} r={8} fill={dotFill} stroke="#ffffff" strokeWidth={1.6} />
        {isDrainingThis && (
          <circle
            cx={cx}
            cy={cy}
            r={11}
            fill="none"
            stroke="#ffdf4d"
            strokeWidth={1.3}
            opacity={0.75}
          />
        )}
      </g>
    );
  };

  return (
    <div
      role={embedded ? 'region' : 'dialog'}
      aria-modal={embedded ? undefined : true}
      aria-label={embedded ? 'Embedded MFD 5 Fuel display' : 'Separate MFD 5 Fuel display'}
      className={
        embedded
          ? 'w-full h-full flex flex-col bg-[#04080c] text-[#e6edf3] select-none overflow-hidden'
          : splitView
          ? 'fixed inset-x-0 bottom-0 h-[55dvh] z-40 flex flex-col bg-[#04080c]/96 border-t-2 border-fuchsia-500/70 shadow-2xl text-[#e6edf3] select-none overflow-hidden'
          : 'fixed inset-0 z-40 flex flex-col bg-[#04080c] text-[#e6edf3] select-none overflow-hidden'
      }
    >
      {/* Top Header Bar */}
      {!embedded && (
      <header className="shrink-0 flex items-center justify-between gap-2 px-3 py-2.5 bg-[#081219] border-b border-[#1b3a44]">
        <button
          type="button"
          onClick={() => {
            setDumpActive(false);
            onClose();
          }}
          aria-label="Back to 3D cockpit"
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-700/80 bg-[#0d141c] text-slate-200 hover:text-white hover:bg-slate-800/80 font-mono text-xs font-bold cursor-pointer touch-manipulation"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          <span>Back</span>
        </button>

        <div className="flex items-center gap-1.5 min-w-0">
          <Fuel className={`w-4 h-4 shrink-0 ${isBingo ? 'text-red-400' : 'text-fuchsia-400'}`} />
          <span className="font-mono text-xs sm:text-sm font-bold tracking-wider text-cyan-200 truncate">
            MFD 5 · FUEL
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

          {onOpenMfd6 && (
            <button
              type="button"
              onClick={() => {
                setDumpActive(false);
                onOpenMfd6();
              }}
              aria-label="Open MFD 6 STOVL display"
              className={`flex items-center gap-1 px-2 py-1.5 rounded border font-mono text-[11px] font-bold cursor-pointer touch-manipulation ${
                isCenterOnly
                  ? 'border-emerald-400/75 bg-[#082213] text-[#39ff14]'
                  : 'border-cyan-500/50 bg-[#081921] text-cyan-200 hover:text-white'
              }`}
            >
              <Crosshair className="w-3.5 h-3.5 shrink-0" />
              <span>MFD 6</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setDumpActive(false);
              onOpenMfd3();
            }}
            aria-label="Open MFD 3 Weapons display"
            className="flex items-center gap-1 px-2 py-1.5 rounded border border-emerald-500/50 bg-[#0a1b16] text-emerald-200 hover:text-white font-mono text-[11px] font-bold cursor-pointer touch-manipulation"
          >
            <Shield className="w-3.5 h-3.5 shrink-0" />
            <span>MFD 3</span>
          </button>
        </div>
      </header>
      )}

      {/* Main Content */}
      <main
        className={
          embedded
            ? 'flex-1 min-h-0 flex flex-row items-stretch justify-between w-full h-full px-2 py-1.5 gap-2 overflow-hidden'
            : 'flex-1 min-h-0 flex flex-col items-center justify-between w-full max-w-[490px] mx-auto px-2.5 py-2 gap-1.5'
        }
      >
        <div className={embedded ? 'order-2 flex-1 min-w-0 h-full flex flex-col justify-between gap-1.5 overflow-hidden' : 'contents'}>
        {/* Crisp Live Fuel Summary Strip */}
        <div className={embedded ? 'shrink-0 order-1 w-full grid grid-cols-2 gap-px rounded overflow-hidden bg-[#1b3a44] border border-[#1b3a44] font-mono tabular-nums text-xs' : 'shrink-0 order-1 w-full grid grid-cols-4 gap-px rounded overflow-hidden bg-[#1b3a44] border border-[#1b3a44] font-mono tabular-nums text-xs'}>
          <div className="bg-black py-1.5 px-1 flex flex-col items-center leading-tight">
            <span
              className={`font-bold text-sm ${
                isBingo ? 'text-red-400 animate-pulse' : isJoker ? 'text-amber-300' : 'text-[#39ff14]'
              }`}
            >
              {fuelK.toFixed(1)}
            </span>
            <span className="text-[10px] text-slate-400">TOT K</span>
          </div>
          <div className="bg-black py-1.5 px-1 flex flex-col items-center leading-tight">
            <span
              className={`font-bold text-sm ${
                isBingo ? 'text-red-400' : isJoker ? 'text-amber-300' : 'text-fuchsia-300'
              }`}
            >
              {Math.round(fuelFrac * 100)}%
            </span>
            <span className="text-[10px] text-slate-400">LEVEL</span>
          </div>
          <div className="bg-black py-1.5 px-1 flex flex-col items-center leading-tight">
            <span className={`font-bold text-sm ${dumpActive ? 'text-amber-300' : 'text-cyan-300'}`}>
              {dumpActive ? 'DUMP' : Math.round(data.fuelFlowPph)}
            </span>
            <span className="text-[10px] text-slate-400">{dumpActive ? 'DUMPING' : 'PPH'}</span>
          </div>
          <div className="bg-black py-1.5 px-1 flex flex-col items-center leading-tight">
            <span
              className={`font-bold text-sm ${
                isBingo ? 'text-red-400 animate-pulse' : isJoker ? 'text-amber-300' : 'text-emerald-300'
              }`}
            >
              {statusLabel}
            </span>
            <span className="text-[10px] text-slate-400">STATUS</span>
          </div>
        </div>

        {/* High-Contrast BINGO / DUMP Visual Alert Banner */}
        {(isBingo || dumpActive || isJoker) && (
          <div
            role="alert"
            className={`shrink-0 order-2 w-full px-2 py-1.5 rounded border font-mono text-[10.5px] sm:text-xs font-bold flex items-center justify-center gap-1 text-center ${
              isBingo
                ? 'bg-red-950/95 border-red-400 text-red-100 animate-pulse'
                : dumpActive
                ? 'bg-[#2a1a06] border-amber-400 text-amber-200'
                : 'bg-[#211509] border-amber-400/65 text-amber-300'
            }`}
          >
            {isBingo && <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-red-300" />}
            <span className="truncate">
              {isBingo
                ? `BINGO · FUEL LOW (${fuelK.toFixed(1)} K)`
                : dumpActive
                ? `DUMPING TANKS · ${fuelK.toFixed(1)} / 18.2 K`
                : `JOKER · FUEL AT ${fuelK.toFixed(1)} K`}
            </span>
          </div>
        )}

        {embedded && (
          <div className="shrink-0 order-3 w-full flex flex-col gap-1.5">
            <button
              type="button"
              onPointerDown={handleDumpPointerDown}
              onPointerUp={handleDumpPointerUp}
              onPointerCancel={handleDumpPointerUp}
              onClick={handleDumpClickFallback}
              onContextMenu={(e) => e.preventDefault()}
              aria-pressed={dumpActive}
              className={`py-2.5 px-3 rounded-md font-mono text-xs font-bold tracking-wide border touch-none select-none [-webkit-touch-callout:none] transition-colors cursor-pointer ${
                dumpActive
                  ? 'bg-red-600 text-white border-white'
                  : isEmpty
                  ? 'bg-red-950/85 text-red-300 border-red-500/80'
                  : isBingo
                  ? 'bg-amber-700/90 hover:bg-amber-600 text-white border-red-400'
                  : 'bg-amber-600/85 hover:bg-amber-500 text-white border-amber-300'
              }`}
            >
              {isEmpty
                ? 'BINGO · EMPTY (0.0)'
                : dumpActive
                ? `STOP DUMP (${fuelK.toFixed(1)} K)`
                : 'DUMP (DRAIN TANKS)'}
            </button>

            <button
              type="button"
              onClick={handleRefuel}
              title="Refuel to max capacity (18.2)"
              aria-label="Refuel"
              className="py-2 px-3 rounded-md bg-[#0c1a24] hover:bg-[#132938] text-emerald-300 border border-emerald-500/45 cursor-pointer flex items-center justify-center gap-1.5 font-mono text-xs font-bold touch-manipulation"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span>REFUEL (18.2 K)</span>
            </button>
          </div>
        )}
        </div>

        {/* Razor-Sharp Vector High-DPI MFD 5 FUEL Display */}
        <div
          className={
            embedded
              ? 'order-1 h-full min-h-0 flex items-center justify-center shrink-0 overflow-hidden'
              : 'order-3 flex-1 min-h-0 w-full flex items-center justify-center overflow-hidden'
          }
        >
          <div
            className={`relative rounded-md overflow-hidden bg-[#171a1d] border-2 shadow-2xl transition-colors ${
              isBingo
                ? 'border-red-500 shadow-red-900/40'
                : dumpActive
                ? 'border-amber-400 shadow-amber-900/30'
                : 'border-[#1b3a44]'
            }`}
            style={
              embedded
                ? {
                    aspectRatio: '500 / 610',
                    height: '100%',
                    maxWidth: '46vw',
                  }
                : {
                    aspectRatio: '500 / 610',
                    width: splitView
                      ? 'min(100%, calc((55dvh - 165px) * 500 / 610), 420px)'
                      : 'min(100%, calc((100dvh - 215px) * 500 / 610), 450px)',
                  }
            }
          >
            <svg
              viewBox="0 0 500 610"
              className="w-full h-full block font-mono"
              shapeRendering="geometricPrecision"
              textRendering="geometricPrecision"
            >
              <defs>
                {/* Vivid high-contrast liquid fuel gradients */}
                <linearGradient id="fuelGradPurple" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#c45cff" />
                  <stop offset="100%" stopColor="#7a18d6" />
                </linearGradient>
                <linearGradient id="fuelGradAmber" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#ffc43d" />
                  <stop offset="100%" stopColor="#b85c00" />
                </linearGradient>
                <linearGradient id="fuelGradRed" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#ff4f4f" />
                  <stop offset="100%" stopColor="#a30e14" />
                </linearGradient>

                {/* Crisp diagonal hazard stripes for DUMP button matching attached image */}
                <pattern
                  id="dumpStripes"
                  width="12"
                  height="12"
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(45)"
                >
                  <rect width="12" height="12" fill={dumpActive ? '#5c1808' : '#14171a'} />
                  <rect width="6" height="12" fill={dumpActive ? '#ff8c24' : '#e0cc6b'} />
                </pattern>

                {/* Subtle inner dark grid background */}
                <linearGradient id="emptyTankBg" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#0a0d10" />
                  <stop offset="100%" stopColor="#14181d" />
                </linearGradient>

                {/* Clip paths for every tank (including exact angled LW/RW wing polygons!) */}
                {RECT_TANKS.map((t) => (
                  <clipPath key={`clip-${t.id}`} id={`clip-${t.id}`}>
                    <rect x={t.x + 1} y={t.y + 1} width={t.w - 2} height={t.h - 2} />
                  </clipPath>
                ))}
                <clipPath id="clip-LW">
                  <polygon points={LW_POINTS} />
                </clipPath>
                <clipPath id="clip-RW">
                  <polygon points={RW_POINTS} />
                </clipPath>
              </defs>

              {/* Crisp Dark Avionics Screen Background */}
              <rect x="0" y="0" width="500" height="610" fill="#1b1e21" />

              {/* Top-left FUEL / POP-UP header */}
              <text x="12" y="28" fill="#39ff14" fontSize="22" fontWeight="700" letterSpacing="1">
                FUEL
              </text>
              <text x="12" y="48" fill="#e864ff" fontSize="15" fontWeight="700" letterSpacing="0.5">
                POP-UP
              </text>

              {/* Interactive REFUEL button matching image position */}
              <g
                role="button"
                tabIndex={0}
                onClick={handleRefuel}
                aria-label="Refuel to full capacity"
                className="cursor-pointer"
              >
                <rect
                  x="96"
                  y="8"
                  width="92"
                  height="28"
                  rx="3"
                  fill="rgba(94, 245, 255, 0.08)"
                  stroke="#5ef5ff"
                  strokeWidth="1.2"
                  strokeOpacity="0.6"
                />
                <text
                  x="142"
                  y="27"
                  textAnchor="middle"
                  fill="#67f7ff"
                  fontSize="16"
                  fontWeight="700"
                  letterSpacing="0.8"
                >
                  REFUEL
                </text>
              </g>

              {/* Upper-left Weight & Temp Readouts */}
              <text x="48" y="88" fill="#5ef5ff" fontSize="14" fontWeight="700">
                GW:
              </text>
              <text x="166" y="88" textAnchor="end" fill="#5ef5ff" fontSize="14" fontWeight="700">
                {grossWeightK.toFixed(1)}
              </text>
              <text x="26" y="109" fill="#5ef5ff" fontSize="14" fontWeight="700">
                INLET:
              </text>
              <text x="166" y="109" textAnchor="end" fill="#5ef5ff" fontSize="14" fontWeight="700">
                43
              </text>
              <text x="34" y="130" fill="#5ef5ff" fontSize="14" fontWeight="700">
                FEED:
              </text>
              <text x="166" y="130" textAnchor="end" fill="#5ef5ff" fontSize="14" fontWeight="700">
                44
              </text>

              {/* Top-Right TOT / INT / EXT Green Frame */}
              <rect
                x="326"
                y="48"
                width="156"
                height="94"
                fill={isBingo ? '#2a090c' : '#111518'}
                stroke={totColor}
                strokeWidth="2.4"
              />
              <text x="336" y="76" fill={totColor} fontSize="18" fontWeight="700">
                TOT:{fuelK.toFixed(1)}
              </text>
              <text x="336" y="103" fill={totColor} fontSize="18" fontWeight="700">
                INT:{fuelK.toFixed(1)}
              </text>
              <text x="336" y="130" fill="#39ff14" fontSize="18" fontWeight="700">
                EXT:0.0
              </text>

              {/* Mid-Left Striped Hazard DUMP Control (tap to toggle OR hold to dump!) */}
              <g
                role="button"
                tabIndex={0}
                aria-pressed={dumpActive}
                aria-label="Toggle fuel dump"
                onPointerDown={handleDumpPointerDown}
                onPointerUp={handleDumpPointerUp}
                onPointerCancel={handleDumpPointerUp}
                onClick={handleDumpClickFallback}
                onContextMenu={(e) => e.preventDefault()}
                className="cursor-pointer touch-none [-webkit-touch-callout:none]"
              >
                <rect
                  x="6"
                  y="194"
                  width="96"
                  height="52"
                  rx="2"
                  fill="url(#dumpStripes)"
                  stroke={dumpActive ? '#ff4a4a' : '#e0cc6b'}
                  strokeWidth={dumpActive ? 2.6 : 1.4}
                />
                <rect x="20" y="206" width="68" height="28" fill="#101316" rx="1" />
                <text
                  x="54"
                  y="226"
                  textAnchor="middle"
                  fill={dumpActive ? '#ff6464' : '#67f7ff'}
                  fontSize="19"
                  fontWeight="700"
                  letterSpacing="0.8"
                >
                  DUMP
                </text>
                {dumpActive && (
                  <text
                    x="54"
                    y="264"
                    textAnchor="middle"
                    fill="#ffb838"
                    fontSize="11"
                    fontWeight="700"
                  >
                    ● DUMPING
                  </text>
                )}
              </g>

              {/* Lower-left DUMP CO readout */}
              <text x="10" y="346" fill="#5ef5ff" fontSize="16" fontWeight="700">
                DUMP CO
              </text>
              <text x="10" y="368" fill="#5ef5ff" fontSize="16" fontWeight="700">
                7.0
              </text>

              {/* Right Side JOKER / BINGO / FUEL JP4 */}
              <g>
                {isJoker && (
                  <rect
                    x="408"
                    y="190"
                    width="84"
                    height="56"
                    rx="3"
                    fill="rgba(255, 184, 56, 0.16)"
                    stroke="#ffb838"
                    strokeWidth="2"
                  />
                )}
                <text
                  x="450"
                  y="214"
                  textAnchor="middle"
                  fill={isJoker ? '#ffcb52' : '#5ef5ff'}
                  fontSize="17"
                  fontWeight="700"
                >
                  JOKER
                </text>
                <text
                  x="450"
                  y="236"
                  textAnchor="middle"
                  fill={isJoker ? '#ffcb52' : '#5ef5ff'}
                  fontSize="18"
                  fontWeight="700"
                >
                  4.5
                </text>
              </g>

              <g>
                {isBingo && (
                  <rect
                    x="408"
                    y="270"
                    width="84"
                    height="56"
                    rx="3"
                    fill="rgba(255, 42, 42, 0.24)"
                    stroke="#ff3b3b"
                    strokeWidth="2.4"
                  />
                )}
                <text
                  x="450"
                  y="294"
                  textAnchor="middle"
                  fill={isBingo ? '#ff5454' : '#5ef5ff'}
                  fontSize="17"
                  fontWeight="700"
                >
                  BINGO
                </text>
                <text
                  x="450"
                  y="316"
                  textAnchor="middle"
                  fill={isBingo ? '#ff5454' : '#5ef5ff'}
                  fontSize="18"
                  fontWeight="700"
                >
                  3.0
                </text>
              </g>

              <text x="450" y="366" textAnchor="middle" fill="#5ef5ff" fontSize="16" fontWeight="700">
                FUEL
              </text>
              <line x1="422" y1="373" x2="478" y2="373" stroke="#5ef5ff" strokeWidth="1.6" />
              <text x="450" y="394" textAnchor="middle" fill="#5ef5ff" fontSize="17" fontWeight="700">
                JP4
              </text>

              {/* Center FEED Headers */}
              <text x="206" y="242" textAnchor="middle" fill="#ffffff" fontSize="14" fontWeight="700">
                FEED
              </text>
              <text x="294" y="242" textAnchor="middle" fill="#ffffff" fontSize="14" fontWeight="700">
                FEED
              </text>

              {/* Live Center of Gravity (CG) */}
              <text
                x="250"
                y="349"
                textAnchor="middle"
                fill="#39ff14"
                fontSize="16"
                fontWeight="700"
                letterSpacing="0.5"
              >
                CG {cgPct.toFixed(1)}
              </text>

              {/* Animated Fuel Dump Flow Arrows out of Wingtips when DUMP is active */}
              {dumpActive && (
                <g stroke="#ffb838" strokeWidth="2.4" fill="none" strokeLinecap="round">
                  <path d="M 110,368 L 88,368 M 96,360 L 88,368 L 96,376" />
                  <path d="M 390,368 L 412,368 M 404,360 L 412,368 L 404,376" />
                </g>
              )}

              {/* Rectangular Internal Fuel Tanks (F1, F2L/R, F3L/R, F4L/R, F5L/R) */}
              {RECT_TANKS.map((t) => {
                const lbs = levels[t.id];
                const cap = TANK_CAPS[t.id];
                const frac = clamp(lbs / cap, 0, 1);
                const fillH = Math.max(0, (t.h - 2) * frac);
                const fillY = t.y + t.h - 1 - fillH;
                const pct = Math.round(frac * 100);

                return (
                  <g key={t.id}>
                    {/* Dark empty tank cavity */}
                    <rect
                      x={t.x}
                      y={t.y}
                      width={t.w}
                      height={t.h}
                      fill="url(#emptyTankBg)"
                    />

                    {/* Subtle horizontal gauge tick marks (25% / 50% / 75%) inside empty tank */}
                    {[0.25, 0.5, 0.75].map((tick) => {
                      const ty = t.y + t.h * tick;
                      return (
                        <line
                          key={tick}
                          x1={t.x + 4}
                          y1={ty}
                          x2={t.x + t.w - 4}
                          y2={ty}
                          stroke="rgba(255,255,255,0.12)"
                          strokeWidth="1"
                          strokeDasharray="3,3"
                        />
                      );
                    })}

                    {/* Live Liquid Fuel Fill clipped cleanly inside tank */}
                    <g clipPath={`url(#clip-${t.id})`}>
                      {fillH > 0.5 && (
                        <>
                          <rect
                            x={t.x + 1}
                            y={fillY}
                            width={t.w - 2}
                            height={fillH + 1}
                            fill={`url(#${fillGradId})`}
                          />
                          {/* Bright crisp liquid surface line so every pixel drop is clearly visible! */}
                          <line
                            x1={t.x + 1}
                            y1={fillY}
                            x2={t.x + t.w - 1}
                            y2={fillY}
                            stroke={surfaceColor}
                            strokeWidth="2.5"
                          />
                        </>
                      )}
                    </g>

                    {/* Razor-sharp outer white tank border */}
                    <rect
                      x={t.x}
                      y={t.y}
                      width={t.w}
                      height={t.h}
                      fill="none"
                      stroke={frac <= 0.01 ? '#707985' : '#ffffff'}
                      strokeWidth="2"
                    />

                    {/* Tank Name */}
                    <text
                      x={t.x + t.w * 0.5}
                      y={t.labelY}
                      textAnchor="middle"
                      fill="#ffffff"
                      fontSize="13"
                      fontWeight="700"
                    >
                      {t.label}
                    </text>

                    {/* Crisp Live LBS Value with subtle text halo */}
                    <text
                      x={t.x + t.w * 0.5}
                      y={t.valY}
                      textAnchor="middle"
                      fill={lbs <= 5 ? '#ff7676' : '#ffffff'}
                      fontSize={t.id === 'F1' ? '18' : '15'}
                      fontWeight="700"
                      style={{ paintOrder: 'stroke', stroke: 'rgba(0,0,0,0.7)', strokeWidth: 3 }}
                    >
                      {Math.round(lbs)}
                    </text>

                    {/* Crisp % readout neatly in top-right corner when draining */}
                    {(dumpActive || frac < 0.99) && (
                      <text
                        x={t.x + t.w - 5}
                        y={t.y + 12}
                        textAnchor="end"
                        fill={pct <= 20 ? '#ff8b8b' : '#d8f3ff'}
                        fontSize="9.5"
                        fontWeight="700"
                        style={{ paintOrder: 'stroke', stroke: 'rgba(0,0,0,0.65)', strokeWidth: 2 }}
                      >
                        {pct}%
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Left Wing Tank (LW) exact angled polygon */}
              {(() => {
                const lbs = levels.LW;
                const frac = clamp(lbs / TANK_CAPS.LW, 0, 1);
                const topY = 266;
                const botY = 476;
                const fillH = (botY - topY) * frac;
                const fillY = botY - fillH;
                return (
                  <g>
                    <polygon points={LW_POINTS} fill="url(#emptyTankBg)" />
                    <g clipPath="url(#clip-LW)">
                      {[0.25, 0.5, 0.75].map((tick) => (
                        <line
                          key={tick}
                          x1={116}
                          y1={topY + (botY - topY) * tick}
                          x2={158}
                          y2={topY + (botY - topY) * tick}
                          stroke="rgba(255,255,255,0.12)"
                          strokeWidth="1"
                          strokeDasharray="3,3"
                        />
                      ))}
                      {fillH > 0.5 && (
                        <>
                          <rect x={115} y={fillY} width={45} height={fillH + 2} fill={`url(#${fillGradId})`} />
                          <line x1={115} y1={fillY} x2={160} y2={fillY} stroke={surfaceColor} strokeWidth="2.6" />
                        </>
                      )}
                    </g>
                    <polygon
                      points={LW_POINTS}
                      fill="none"
                      stroke={frac <= 0.01 ? '#707985' : '#ffffff'}
                      strokeWidth="2"
                    />
                    <text x="137" y="348" textAnchor="middle" fill="#ffffff" fontSize="13" fontWeight="700">
                      LW
                    </text>
                    <text
                      x="137"
                      y="374"
                      textAnchor="middle"
                      fill={lbs <= 5 ? '#ff7676' : '#ffffff'}
                      fontSize="13"
                      fontWeight="700"
                      style={{ paintOrder: 'stroke', stroke: 'rgba(0,0,0,0.7)', strokeWidth: 3 }}
                    >
                      {Math.round(lbs)}
                    </text>
                    {(dumpActive || frac < 0.99) && (
                      <text x="137" y="392" textAnchor="middle" fill="#d8f3ff" fontSize="10" fontWeight="700">
                        {Math.round(frac * 100)}%
                      </text>
                    )}
                  </g>
                );
              })()}

              {/* Right Wing Tank (RW) exact angled polygon */}
              {(() => {
                const lbs = levels.RW;
                const frac = clamp(lbs / TANK_CAPS.RW, 0, 1);
                const topY = 266;
                const botY = 476;
                const fillH = (botY - topY) * frac;
                const fillY = botY - fillH;
                return (
                  <g>
                    <polygon points={RW_POINTS} fill="url(#emptyTankBg)" />
                    <g clipPath="url(#clip-RW)">
                      {[0.25, 0.5, 0.75].map((tick) => (
                        <line
                          key={tick}
                          x1={342}
                          y1={topY + (botY - topY) * tick}
                          x2={384}
                          y2={topY + (botY - topY) * tick}
                          stroke="rgba(255,255,255,0.12)"
                          strokeWidth="1"
                          strokeDasharray="3,3"
                        />
                      ))}
                      {fillH > 0.5 && (
                        <>
                          <rect x={340} y={fillY} width={45} height={fillH + 2} fill={`url(#${fillGradId})`} />
                          <line x1={340} y1={fillY} x2={385} y2={fillY} stroke={surfaceColor} strokeWidth="2.6" />
                        </>
                      )}
                    </g>
                    <polygon
                      points={RW_POINTS}
                      fill="none"
                      stroke={frac <= 0.01 ? '#707985' : '#ffffff'}
                      strokeWidth="2"
                    />
                    <text x="363" y="348" textAnchor="middle" fill="#ffffff" fontSize="13" fontWeight="700">
                      RW
                    </text>
                    <text
                      x="363"
                      y="374"
                      textAnchor="middle"
                      fill={lbs <= 5 ? '#ff7676' : '#ffffff'}
                      fontSize="13"
                      fontWeight="700"
                      style={{ paintOrder: 'stroke', stroke: 'rgba(0,0,0,0.7)', strokeWidth: 3 }}
                    >
                      {Math.round(lbs)}
                    </text>
                    {(dumpActive || frac < 0.99) && (
                      <text x="363" y="392" textAnchor="middle" fill="#d8f3ff" fontSize="10" fontWeight="700">
                        {Math.round(frac * 100)}%
                      </text>
                    )}
                  </g>
                );
              })()}

              {/* Transfer Pump & Valve Green Dots matching attached image */}
              {renderValveDot(234, 126, 'F1')}
              {renderValveDot(266, 126, 'F1')}
              {renderValveDot(188, 314, 'F3L')}
              {/* White pump symbol inside F3L */}
              <g>
                <circle cx={220} cy={314} r={8} fill="#14181c" stroke="#ffffff" strokeWidth={1.8} />
                <text x={220} y={317} textAnchor="middle" fill="#ffffff" fontSize="9" fontWeight="700">
                  M
                </text>
              </g>
              {renderValveDot(294, 314, 'F3R')}
              {renderValveDot(206, 428, 'F4L')}
              {renderValveDot(294, 428, 'F4R')}

              {/* Subtle Bottom Hint Bar inside Display */}
              <text
                x="250"
                y="574"
                textAnchor="middle"
                fill={isBingo ? '#ff6464' : dumpActive ? '#ffb838' : '#7b8b98'}
                fontSize="12"
                fontWeight="700"
                letterSpacing="0.5"
              >
                {isBingo
                  ? '⚠ ALERT: BINGO FUEL LOW · PRESS REFUEL'
                  : dumpActive
                  ? 'DUMPING FUEL · TAP DUMP TO STOP'
                  : 'TAP OR HOLD DUMP TO DRAIN'}
              </text>
            </svg>
          </div>
        </div>

        {/* Bottom Touch Controls */}
        <div className={embedded ? 'hidden' : 'shrink-0 order-4 w-full grid grid-cols-[1fr_auto] gap-2 pt-1'}>
          <button
            type="button"
            onPointerDown={handleDumpPointerDown}
            onPointerUp={handleDumpPointerUp}
            onPointerCancel={handleDumpPointerUp}
            onClick={handleDumpClickFallback}
            onContextMenu={(e) => e.preventDefault()}
            aria-pressed={dumpActive}
            className={`py-3 px-4 rounded-md font-mono text-sm font-bold tracking-wide border touch-none select-none [-webkit-touch-callout:none] transition-colors cursor-pointer ${
              dumpActive
                ? 'bg-red-600 text-white border-white'
                : isEmpty
                ? 'bg-red-950/85 text-red-300 border-red-500/80'
                : isBingo
                ? 'bg-amber-700/90 hover:bg-amber-600 text-white border-red-400'
                : 'bg-amber-600/85 hover:bg-amber-500 text-white border-amber-300'
            }`}
          >
            {isEmpty
              ? 'BINGO · EMPTY (0.0)'
              : dumpActive
              ? `STOP DUMP (${fuelK.toFixed(1)} K)`
              : 'DUMP (DRAIN TANKS)'}
          </button>

          <button
            type="button"
            onClick={handleRefuel}
            title="Refuel to max capacity (18.2)"
            aria-label="Refuel"
            className="py-3 px-3.5 rounded-md bg-[#0c1a24] hover:bg-[#132938] text-emerald-300 border border-emerald-500/45 cursor-pointer flex items-center gap-1.5 font-mono text-xs font-bold touch-manipulation"
          >
            <RotateCcw className="w-4 h-4 shrink-0" />
            <span>REFUEL</span>
          </button>
        </div>
      </main>
    </div>
  );
};
