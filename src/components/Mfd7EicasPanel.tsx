import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Crosshair,
  Fuel,
  Gauge,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { TelemetrySnapshot } from '../sim/types';

interface Mfd7EicasPanelProps {
  data: TelemetrySnapshot;
  onClose: () => void;
  onOpenMfd5: () => void;
  onOpenMfd6: () => void;
  onSetThrottle: (val: number) => void;
  onSetNozzle: (deg: number) => void;
  onToggleMute: () => void;
  onPlayClick: () => void;
  onRefuelFull?: () => void;
  splitView?: boolean;
  onToggleSplitView?: () => void;
  embedded?: boolean;
}

const EICAS_IMAGE_URL = '/assets/aistudio/Pantalla_EICAS_de_motores_neonores_fde93d80.png';

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

interface GaugeSpec {
  id: 'thrust' | 'egt' | 'nozzle' | 'n1' | 'n2' | 'oil';
  label: string;
  cx: number;
  cy: number;
  r: number;
  startDeg: number;
  endDeg: number;
  redStartDeg: number | null;
  hasRightTick: boolean;
  minVal: number;
  maxVal: number;
  warnRatio: number;
  critRatio: number;
}

// Arc runs clockwise from 12 o'clock (-90°) through 3 o'clock (0°) & 6 o'clock (90°)
// to 9 o'clock (180°) with the red warning segment rising up to ~10:30 (218°),
// matching the attached neon EICAS display geometry.
const GAUGE_SPECS: GaugeSpec[] = [
  {
    id: 'thrust',
    label: 'THRUST',
    cx: 230,
    cy: 362,
    r: 102,
    startDeg: -88,
    endDeg: 218,
    redStartDeg: 180,
    hasRightTick: false,
    minVal: 0,
    maxVal: 100,
    warnRatio: 0.85,
    critRatio: 0.94,
  },
  {
    id: 'egt',
    label: 'EGT',
    cx: 618,
    cy: 362,
    r: 102,
    startDeg: -88,
    endDeg: 218,
    redStartDeg: 180,
    hasRightTick: false,
    minVal: 160,
    maxVal: 1050,
    warnRatio: 0.78,
    critRatio: 0.88,
  },
  {
    id: 'nozzle',
    label: 'NOZZLE',
    cx: 1004,
    cy: 362,
    r: 102,
    startDeg: -88,
    endDeg: 180,
    redStartDeg: null,
    hasRightTick: false,
    minVal: 0,
    maxVal: 95,
    warnRatio: 1.05,
    critRatio: 1.1,
  },
  {
    id: 'n1',
    label: 'N1 RPM',
    cx: 230,
    cy: 938,
    r: 102,
    startDeg: -88,
    endDeg: 218,
    redStartDeg: 180,
    hasRightTick: true,
    minVal: 0,
    maxVal: 105,
    warnRatio: 0.88,
    critRatio: 0.96,
  },
  {
    id: 'n2',
    label: 'N2 RPM',
    cx: 618,
    cy: 938,
    r: 102,
    startDeg: -88,
    endDeg: 218,
    redStartDeg: 180,
    hasRightTick: true,
    minVal: 0,
    maxVal: 105,
    warnRatio: 0.9,
    critRatio: 0.96,
  },
  {
    id: 'oil',
    label: 'OIL',
    cx: 1004,
    cy: 938,
    r: 102,
    startDeg: -88,
    endDeg: 218,
    redStartDeg: 180,
    hasRightTick: true,
    minVal: 0,
    maxVal: 95,
    warnRatio: 0.86,
    critRatio: 0.94,
  },
];

function polar(cx: number, cy: number, r: number, deg: number): { x: number; y: number } {
  const rad = (deg * Math.PI) / 180;
  return { x: cx + Math.cos(rad) * r, y: cy + Math.sin(rad) * r };
}

function arcPath(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
  const p0 = polar(cx, cy, r, startDeg);
  const p1 = polar(cx, cy, r, endDeg);
  const sweep = endDeg - startDeg;
  const large = Math.abs(sweep) > 180 ? 1 : 0;
  return `M ${p0.x.toFixed(1)} ${p0.y.toFixed(1)} A ${r} ${r} 0 ${large} 1 ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
}

interface EicasState {
  thrust: number;
  egt: number;
  nozzle: number;
  ff: number;
  hyd1: number;
  hyd2: number;
  n1: number;
  n2: number;
  oil: number;
}

function computeTargetEicas(data: TelemetrySnapshot, antiIce: boolean, t: number): EicasState {
  const flameout = data.fuelFlameout || data.fuelLbs <= 1;
  const thr = flameout ? 0 : clamp(data.throttle, 0, 1);
  const ab = !flameout && thr > 0.78 ? (thr - 0.78) / 0.22 : 0;

  // Hydraulic actuator load dip when gear, bay, lift fan or nozzle vector actively move
  const actuatorLoad =
    (data.bayOpen ? 28 : 0) +
    (data.liftFanDoorOpen > 0.1 && data.liftFanDoorOpen < 0.95 ? 55 : 0) +
    (data.gearPos > 0.05 && data.gearPos < 0.95 ? 85 : 0) +
    (data.airbrake ? 32 : 0) +
    (data.nozzleDeg > 15 ? 22 : 0);

  // Authentic subtle harmonic jitter proportional to spool speed
  const vib = flameout ? 0 : 0.3 + thr * 0.9;
  const j1 = Math.sin(t * 7.3) * vib;
  const j2 = Math.cos(t * 11.1) * vib;
  const j3 = Math.sin(t * 5.7 + 1.4) * vib;

  if (flameout) {
    return {
      thrust: 0,
      egt: 165 + Math.sin(t * 1.1) * 1.5,
      nozzle: clamp(data.nozzleDeg, 0, 95),
      ff: 0,
      hyd1: 0,
      hyd2: 0,
      n1: 0,
      n2: 0,
      oil: 0,
    };
  }

  // Matches the attached reference image closely at idle (THRUST~2, EGT~425, FF~2333, HYD~3511, N1~20.0, N2~61.0, OIL~65.3)
  const thrust = Math.max(2, thr * 100 + j1 * 0.4);
  const egt = 425 + thr * 395 + ab * 165 + (antiIce ? 28 : 0) + j2 * 2.5;
  const ff = Math.max(2300, 2333 + thr * 6950 + ab * 9100 + (antiIce ? 310 : 0) + j3 * 22);
  const hyd1 = 3511 - actuatorLoad + Math.sin(t * 4.2) * (6 + vib * 4);
  const hyd2 = 3511 - actuatorLoad * 0.8 + Math.cos(t * 3.8 + 0.9) * (6 + vib * 4);
  const n1 = clamp(20.0 + thr * 75.5 + ab * 6.9 + j1 * 0.35, 0, 104.5);
  const n2 = clamp(61.0 + thr * 36.2 + ab * 3.6 + j2 * 0.25, 0, 102.5);
  const oil = clamp(65.3 + thr * 20.5 + ab * 3.8 + j3 * 0.35, 0, 94.0);

  return {
    thrust,
    egt,
    nozzle: clamp(data.nozzleDeg, 0, 95),
    ff,
    hyd1,
    hyd2,
    n1,
    n2,
    oil,
  };
}

const NEON_GREEN = '#22ff1a';
const NEON_AMBER = '#ffb82e';
const NEON_RED = '#ff2929';
const NEON_CYAN = '#28e6ff';

export const Mfd7EicasPanel: React.FC<Mfd7EicasPanelProps> = ({
  data,
  onClose,
  onOpenMfd5,
  onOpenMfd6,
  onSetThrottle,
  onSetNozzle,
  onToggleMute,
  onPlayClick,
  onRefuelFull,
  splitView = false,
  onToggleSplitView,
  embedded = false,
}) => {
  const [antiIce, setAntiIce] = useState(false);
  const [page, setPage] = useState<'ENG' | 'NAV'>('ENG');
  const [imgFailed, setImgFailed] = useState(false);

  // Keep live telemetry in a ref so the 60 FPS gauge damping loop never restarts
  const dataRef = useRef(data);
  const antiIceRef = useRef(antiIce);
  const smoothedRef = useRef<EicasState>(computeTargetEicas(data, antiIce, 0));

  useEffect(() => {
    dataRef.current = data;
  }, [data]);
  useEffect(() => {
    antiIceRef.current = antiIce;
  }, [antiIce]);

  // Direct SVG element refs for ultra-smooth 60 FPS needle sweeps & digital jitter
  const needleRefs = useRef<Record<string, SVGGElement | null>>({});
  const valueTextRefs = useRef<Record<string, SVGTextElement | null>>({});
  const boxTextRefs = useRef<Record<string, SVGTextElement | null>>({});
  const boxRectRefs = useRef<Record<string, SVGRectElement | null>>({});
  const [liveSummary, setLiveSummary] = useState<EicasState>(() =>
    computeTargetEicas(data, false, 0)
  );

  // Escape closes full-screen panel (ignored when embedded inside PCD console)
  useEffect(() => {
    if (embedded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [embedded, onClose]);

  useEffect(() => {
    let rafId = 0;
    let lastMs = performance.now();
    let lastSummaryMs = 0;

    const tick = (nowMs: number) => {
      const dt = clamp((nowMs - lastMs) / 1000, 0.001, 0.1);
      lastMs = nowMs;
      const tSec = nowMs / 1000;

      const curData = dataRef.current;
      const target = computeTargetEicas(curData, antiIceRef.current, tSec);
      const s = smoothedRef.current;
      const k = 1 - Math.exp(-7.5 * dt);
      const kFast = 1 - Math.exp(-12 * dt);

      s.thrust += (target.thrust - s.thrust) * k;
      s.egt += (target.egt - s.egt) * (1 - Math.exp(-3.8 * dt));
      s.nozzle += (target.nozzle - s.nozzle) * kFast;
      s.ff += (target.ff - s.ff) * k;
      s.hyd1 += (target.hyd1 - s.hyd1) * k;
      s.hyd2 += (target.hyd2 - s.hyd2) * k;
      s.n1 += (target.n1 - s.n1) * (1 - Math.exp(-4.8 * dt));
      s.n2 += (target.n2 - s.n2) * (1 - Math.exp(-5.4 * dt));
      s.oil += (target.oil - s.oil) * (1 - Math.exp(-4.2 * dt));

      const flameout = curData.fuelFlameout || curData.fuelLbs <= 1;

      // Update the 6 circular SVG needles and numeric readouts directly
      for (const spec of GAUGE_SPECS) {
        const val = s[spec.id];
        const ratio = clamp((val - spec.minVal) / (spec.maxVal - spec.minVal), 0, 1);
        const angle = spec.startDeg + ratio * (spec.endDeg - spec.startDeg);

        const isRed =
          (flameout && spec.id !== 'nozzle') ||
          ratio >= spec.critRatio;
        const isWarn = !isRed && ratio >= spec.warnRatio;
        const strokeColor = isRed ? NEON_RED : isWarn ? NEON_AMBER : NEON_GREEN;

        const ng = needleRefs.current[spec.id];
        if (ng) {
          ng.setAttribute('transform', `rotate(${angle.toFixed(2)} ${spec.cx} ${spec.cy})`);
          const lineEl = ng.querySelector('line');
          const tipEl = ng.querySelector('polygon');
          if (lineEl) lineEl.setAttribute('stroke', strokeColor);
          if (tipEl) tipEl.setAttribute('fill', strokeColor);
        }

        const txt = valueTextRefs.current[spec.id];
        if (txt) {
          const formatted =
            spec.id === 'n1' || spec.id === 'n2' || spec.id === 'oil'
              ? val.toFixed(1)
              : String(Math.round(val));
          txt.textContent = formatted;
          txt.setAttribute('fill', strokeColor);
        }
      }

      // Update the 3 middle digital boxes (FF, HYD1, HYD2)
      const boxes: Array<{ key: 'ff' | 'hyd1' | 'hyd2'; val: number; warn: boolean; crit: boolean }> = [
        { key: 'ff', val: s.ff, warn: s.ff > 11500, crit: flameout || s.ff > 16500 },
        { key: 'hyd1', val: s.hyd1, warn: !flameout && s.hyd1 < 3250, crit: flameout || s.hyd1 < 2500 },
        { key: 'hyd2', val: s.hyd2, warn: !flameout && s.hyd2 < 3250, crit: flameout || s.hyd2 < 2500 },
      ];
      for (const b of boxes) {
        const col = b.crit ? NEON_RED : b.warn ? NEON_AMBER : NEON_GREEN;
        const tx = boxTextRefs.current[b.key];
        const rc = boxRectRefs.current[b.key];
        if (tx) {
          tx.textContent = String(Math.round(b.val));
          tx.setAttribute('fill', col);
        }
        if (rc) {
          rc.setAttribute('stroke', col);
        }
      }

      if (nowMs - lastSummaryMs > 120) {
        lastSummaryMs = nowMs;
        setLiveSummary({ ...s });
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const flameout = data.fuelFlameout || data.fuelLbs <= 1;
  const throttlePct = Math.round(data.throttle * 100);
  const abActive = !flameout && data.throttle > 0.78;
  const overTemp = liveSummary.egt >= 910;
  const machEst = (data.airspeedKts / 661).toFixed(2);
  const carrierTrack = data.tracks.find((t) => t.type === 'carrier');
  const distCarrierNm = carrierTrack
    ? (Math.hypot(carrierTrack.x - data.x, carrierTrack.z - data.z) / 1852).toFixed(1)
    : '0.0';

  const statusText = flameout
    ? 'FLAMEOUT · NO FUEL'
    : overTemp
    ? 'MAX AB · HIGH EGT'
    : abActive
    ? 'AFTERBURNER ACTIVE'
    : antiIce
    ? 'A-ICE BLEED ON'
    : 'ENGINES NOMINAL';

  const statusClass = flameout
    ? 'bg-red-950/90 border-red-400/80 text-red-200 animate-pulse'
    : overTemp
    ? 'bg-red-950/80 border-red-400/75 text-red-300'
    : abActive
    ? 'bg-amber-950/75 border-amber-400/75 text-amber-300'
    : antiIce
    ? 'bg-cyan-950/75 border-cyan-400/75 text-cyan-200'
    : 'bg-[#081f12] border-emerald-500/60 text-[#39ff14]';

  return (
    <div
      role="dialog"
      aria-label="MFD 7 · EICAS Engine Display"
      className={
        embedded
          ? 'w-full h-full flex flex-col bg-[#03070b] text-[#e6edf3] select-none overflow-hidden'
          : splitView
          ? 'fixed inset-x-0 bottom-0 h-[55dvh] z-40 flex flex-col bg-[#03070b]/96 border-t-2 border-emerald-400/75 shadow-2xl text-[#e6edf3] select-none overflow-hidden'
          : 'fixed inset-0 z-40 flex flex-col bg-[#03070b] text-[#e6edf3] select-none overflow-hidden'
      }
    >
      {/* Top Header Bar (omitted when embedded inside PCD console) */}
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
            <Gauge
              className={`w-4 h-4 shrink-0 ${
                flameout || overTemp ? 'text-red-400' : 'text-[#39ff14]'
              }`}
            />
            <span className="font-mono text-xs sm:text-sm font-bold tracking-wider text-emerald-200 truncate">
              MFD 7 · EICAS ENG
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
                    ? 'border-emerald-400 bg-emerald-500/25 text-white'
                    : 'border-slate-600/80 bg-[#0d141c] text-emerald-300'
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
              className="flex items-center gap-1 px-2 py-1.5 rounded border border-fuchsia-400/50 bg-[#1a0d21] text-fuchsia-200 hover:text-white font-mono text-[11px] font-bold cursor-pointer touch-manipulation"
            >
              <Fuel className="w-3.5 h-3.5 shrink-0" />
              <span>MFD 5</span>
            </button>

            <button
              type="button"
              onClick={onOpenMfd6}
              aria-label="Open MFD 6 STOVL display"
              className="flex items-center gap-1 px-2 py-1.5 rounded border border-cyan-400/50 bg-[#091c24] text-cyan-200 hover:text-white font-mono text-[11px] font-bold cursor-pointer touch-manipulation"
            >
              <Crosshair className="w-3.5 h-3.5 shrink-0" />
              <span>MFD 6</span>
            </button>
          </div>
        </header>
      )}

      {/* Main Content */}
      <main
        className={
          embedded
            ? 'flex-1 min-h-0 flex flex-row items-stretch justify-center gap-1.5 p-1.5 overflow-hidden bg-black'
            : 'flex-1 min-h-0 flex flex-col lg:flex-row items-center justify-center gap-2 sm:gap-4 p-2 sm:p-3 overflow-auto bg-[#020508]'
        }
      >
        {/* Dynamic EICAS Neon Screen anchored to user's attached bezel image */}
        <div
          className={`relative shrink-0 bg-black rounded-sm overflow-hidden shadow-2xl border border-[#2a343b] ${
            embedded ? 'order-1 h-full max-w-[60%]' : 'w-full max-w-[540px]'
          }`}
          style={{
            aspectRatio: '1224 / 1285',
            maxHeight: embedded ? '100%' : splitView ? 'calc(55dvh - 110px)' : 'calc(100dvh - 170px)',
          }}
        >
          {!imgFailed && (
            <img
              src={EICAS_IMAGE_URL}
              alt="F-35B EICAS neon engine display frame"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-contain block select-none pointer-events-none"
              draggable={false}
            />
          )}

          <svg
            viewBox="0 0 1224 1285"
            className="absolute inset-0 w-full h-full block"
            style={{ fontFamily: '"JetBrains Mono", "Share Tech Mono", monospace' }}
          >
            {/* Clean black display interior preserving the authentic metallic outer bezel */}
            <rect x="24" y="24" width="1176" height="1237" fill="#000000" />

            {/* Subtle top bar: ENG / NAV toggle (left) + A-ICE toggle (right) */}
            <g
              className="cursor-pointer"
              onClick={() => {
                onPlayClick();
                setPage('ENG');
              }}
            >
              <rect
                x="56"
                y="32"
                width="148"
                height="56"
                rx="4"
                fill={page === 'ENG' ? 'rgba(34,255,26,0.14)' : 'transparent'}
                stroke={page === 'ENG' ? NEON_GREEN : 'transparent'}
                strokeWidth="3"
              />
              <text
                x="72"
                y="76"
                fill={page === 'ENG' ? NEON_GREEN : 'rgba(34,255,26,0.48)'}
                fontSize="50"
                fontWeight="700"
                letterSpacing="3"
              >
                ENG
              </text>
            </g>

            <g
              className="cursor-pointer"
              onClick={() => {
                onPlayClick();
                setPage('NAV');
              }}
            >
              <rect
                x="56"
                y="92"
                width="148"
                height="56"
                rx="4"
                fill={page === 'NAV' ? 'rgba(34,255,26,0.14)' : 'transparent'}
                stroke={page === 'NAV' ? NEON_GREEN : 'transparent'}
                strokeWidth="3"
              />
              <text
                x="72"
                y="136"
                fill={page === 'NAV' ? NEON_GREEN : 'rgba(34,255,26,0.48)'}
                fontSize="50"
                fontWeight="700"
                letterSpacing="3"
              >
                NAV
              </text>
            </g>

            {/* Right top: clickable A-ICE cyan anti-ice bleed toggle */}
            <g
              className="cursor-pointer"
              onClick={() => {
                onPlayClick();
                setAntiIce((v) => !v);
              }}
            >
              <rect
                x="972"
                y="40"
                width="206"
                height="68"
                rx="6"
                fill={antiIce ? 'rgba(40,230,255,0.22)' : 'transparent'}
                stroke={antiIce ? NEON_CYAN : 'rgba(40,230,255,0.28)'}
                strokeWidth="4"
              />
              <text
                x="1075"
                y="91"
                textAnchor="middle"
                fill={NEON_CYAN}
                fontSize="50"
                fontWeight="700"
                letterSpacing="2"
              >
                A-ICE
              </text>
            </g>

            {/* Live mode indicator center-top */}
            <text
              x="612"
              y="88"
              textAnchor="middle"
              fill={flameout ? NEON_RED : overTemp ? NEON_AMBER : abActive ? NEON_AMBER : 'rgba(34,255,26,0.68)'}
              fontSize="36"
              fontWeight="700"
              letterSpacing="4"
            >
              {flameout ? 'FLAMEOUT' : abActive ? 'MAX AB' : page === 'NAV' ? 'NAV PAGE' : 'F135-PW-600'}
            </text>

            {/* ================= 6 DYNAMIC EICAS CIRCULAR GAUGES ================= */}
            {GAUGE_SPECS.map((spec) => {
              const greenEnd = spec.redStartDeg !== null ? spec.redStartDeg : spec.endDeg;
              const startTickInner = polar(spec.cx, spec.cy, spec.r - 12, spec.endDeg);
              const startTickOuter = polar(spec.cx, spec.cy, spec.r + 14, spec.endDeg);
              const zeroTickInner = polar(spec.cx, spec.cy, spec.r - 10, spec.redStartDeg ?? spec.endDeg);
              const zeroTickOuter = polar(spec.cx, spec.cy, spec.r + 16, spec.redStartDeg ?? spec.endDeg);
              const rightTickInner = polar(spec.cx, spec.cy, spec.r - 2, 0);
              const rightTickOuter = polar(spec.cx, spec.cy, spec.r + 18, 0);

              // Hide lower row gauges when viewing NAV sub-page
              if (page === 'NAV' && spec.cy > 600) return null;

              return (
                <g key={spec.id}>
                  {/* Subtle dark track */}
                  <path
                    d={arcPath(spec.cx, spec.cy, spec.r, spec.startDeg, spec.endDeg)}
                    fill="none"
                    stroke="rgba(34,255,26,0.12)"
                    strokeWidth="12"
                    strokeLinecap="round"
                  />

                  {/* Neon green main operating arc */}
                  <path
                    d={arcPath(spec.cx, spec.cy, spec.r, spec.startDeg, greenEnd)}
                    fill="none"
                    stroke={NEON_GREEN}
                    strokeWidth="9"
                    strokeLinecap="butt"
                  />

                  {/* Red warning arc segment matching reference image */}
                  {spec.redStartDeg !== null && (
                    <path
                      d={arcPath(spec.cx, spec.cy, spec.r, spec.redStartDeg, spec.endDeg)}
                      fill="none"
                      stroke={NEON_RED}
                      strokeWidth="11"
                      strokeLinecap="butt"
                    />
                  )}

                  {/* Outer reference tick marks */}
                  {spec.id === 'nozzle' && (
                    <line
                      x1={startTickInner.x}
                      y1={startTickInner.y}
                      x2={startTickOuter.x}
                      y2={startTickOuter.y}
                      stroke={NEON_GREEN}
                      strokeWidth="6"
                    />
                  )}
                  <line
                    x1={zeroTickInner.x}
                    y1={zeroTickInner.y}
                    x2={zeroTickOuter.x}
                    y2={zeroTickOuter.y}
                    stroke={NEON_GREEN}
                    strokeWidth="6"
                  />
                  {spec.hasRightTick && (
                    <line
                      x1={rightTickInner.x}
                      y1={rightTickInner.y}
                      x2={rightTickOuter.x}
                      y2={rightTickOuter.y}
                      stroke={NEON_GREEN}
                      strokeWidth="6"
                    />
                  )}

                  {/* Rotating dynamic needle group */}
                  <g
                    ref={(el) => {
                      needleRefs.current[spec.id] = el;
                    }}
                    transform={`rotate(${spec.startDeg} ${spec.cx} ${spec.cy})`}
                  >
                    <line
                      x1={spec.cx}
                      y1={spec.cy}
                      x2={spec.cx + spec.r - 12}
                      y2={spec.cy}
                      stroke={NEON_GREEN}
                      strokeWidth="10"
                      strokeLinecap="round"
                    />
                    <polygon
                      points={`${spec.cx + spec.r - 2},${spec.cy} ${spec.cx + spec.r - 24},${spec.cy - 10} ${spec.cx + spec.r - 24},${spec.cy + 10}`}
                      fill={NEON_GREEN}
                    />
                  </g>

                  {/* Center hub dot */}
                  <circle cx={spec.cx} cy={spec.cy} r="9" fill={NEON_GREEN} />

                  {/* Live numeric readout above arc */}
                  <text
                    ref={(el) => {
                      valueTextRefs.current[spec.id] = el;
                    }}
                    x={spec.cx - 44}
                    y={spec.cy - spec.r - 16}
                    textAnchor="middle"
                    fill={NEON_GREEN}
                    fontSize="56"
                    fontWeight="700"
                    style={{ fontVariantNumeric: 'tabular-nums' }}
                  >
                    {spec.id === 'egt'
                      ? '425'
                      : spec.id === 'nozzle'
                      ? '95'
                      : spec.id === 'n1'
                      ? '20.0'
                      : spec.id === 'n2'
                      ? '61.0'
                      : spec.id === 'oil'
                      ? '65.3'
                      : '2'}
                  </text>

                  {/* Gauge label underneath */}
                  <text
                    x={spec.cx}
                    y={spec.cy + spec.r + 62}
                    textAnchor="middle"
                    fill={NEON_GREEN}
                    fontSize="44"
                    fontWeight="700"
                    letterSpacing="2"
                  >
                    {spec.label}
                  </text>
                </g>
              );
            })}

            {/* ================= MIDDLE ROW: FF / HYD1 / HYD2 BOXES ================= */}
            {page === 'ENG' ? (
              <g>
                {(
                  [
                    { key: 'ff' as const, label: 'FF', lx: 118, bx: 180, bw: 188, init: '2333' },
                    { key: 'hyd1' as const, label: 'HYD1', lx: 492, bx: 564, bw: 196, init: '3511' },
                    { key: 'hyd2' as const, label: 'HYD2', lx: 882, bx: 956, bw: 200, init: '3511' },
                  ] as const
                ).map((item) => (
                  <g key={item.key}>
                    <text
                      x={item.lx}
                      y="724"
                      textAnchor="middle"
                      fill={NEON_GREEN}
                      fontSize="44"
                      fontWeight="700"
                      letterSpacing="1"
                    >
                      {item.label}
                    </text>
                    <rect
                      ref={(el) => {
                        boxRectRefs.current[item.key] = el;
                      }}
                      x={item.bx}
                      y="664"
                      width={item.bw}
                      height="84"
                      fill="rgba(0,0,0,0.9)"
                      stroke={NEON_GREEN}
                      strokeWidth="7"
                    />
                    <text
                      ref={(el) => {
                        boxTextRefs.current[item.key] = el;
                      }}
                      x={item.bx + item.bw / 2}
                      y="724"
                      textAnchor="middle"
                      fill={NEON_GREEN}
                      fontSize="50"
                      fontWeight="700"
                      style={{ fontVariantNumeric: 'tabular-nums' }}
                    >
                      {item.init}
                    </text>
                  </g>
                ))}
              </g>
            ) : (
              /* NAV sub-page live neon flight telemetry grid */
              <g>
                <rect
                  x="64"
                  y="620"
                  width="1096"
                  height="520"
                  rx="8"
                  fill="rgba(10,24,14,0.65)"
                  stroke={NEON_GREEN}
                  strokeWidth="5"
                />
                <text
                  x="612"
                  y="688"
                  textAnchor="middle"
                  fill={NEON_CYAN}
                  fontSize="42"
                  fontWeight="700"
                  letterSpacing="4"
                >
                  NAVIGATION &amp; PERFORMANCE
                </text>
                {(
                  [
                    { label: 'HDG', val: `${String(Math.round(data.headingDeg) % 360).padStart(3, '0')}°`, x: 240, y: 790 },
                    { label: 'IAS', val: `${Math.round(data.airspeedKts)} KT`, x: 612, y: 790 },
                    { label: 'ALT', val: `${Math.round(data.altitudeFt)} FT`, x: 980, y: 790 },
                    { label: 'MACH', val: machEst, x: 240, y: 940 },
                    { label: 'V/S', val: `${Math.round(data.verticalSpeedFpm)}`, x: 612, y: 940 },
                    { label: 'FUEL', val: `${(data.fuelLbs / 1000).toFixed(1)} K`, x: 980, y: 940 },
                    { label: 'LHD-6', val: `${distCarrierNm} NM`, x: 240, y: 1080 },
                    { label: 'MODE', val: data.flightMode, x: 612, y: 1080 },
                    { label: 'RANGE', val: `${data.radarRangeNm} NM`, x: 980, y: 1080 },
                  ] as const
                ).map((cell) => (
                  <g key={cell.label}>
                    <text x={cell.x} y={cell.y - 36} textAnchor="middle" fill="rgba(40,230,255,0.85)" fontSize="28" fontWeight="700">
                      {cell.label}
                    </text>
                    <text
                      x={cell.x}
                      y={cell.y + 18}
                      textAnchor="middle"
                      fill={NEON_GREEN}
                      fontSize="50"
                      fontWeight="700"
                      style={{ fontVariantNumeric: 'tabular-nums' }}
                    >
                      {cell.val}
                    </text>
                  </g>
                ))}
              </g>
            )}

            {/* Bottom status strip inside bezel */}
            <text
              x="612"
              y="1212"
              textAnchor="middle"
              fill={flameout ? NEON_RED : antiIce ? NEON_CYAN : abActive ? NEON_AMBER : 'rgba(34,255,26,0.72)'}
              fontSize="30"
              fontWeight="700"
              letterSpacing="3"
            >
              {statusText}
            </text>
          </svg>
        </div>

        {/* Interactive Engine Controls Panel (side column on embedded & desktop) */}
        <aside
          className={
            embedded
              ? 'order-2 flex-1 min-w-[138px] max-w-[230px] h-full flex flex-col justify-between gap-1 bg-[#071118] border border-emerald-500/35 rounded p-1.5 overflow-hidden'
              : 'w-full max-w-[540px] lg:max-w-[290px] flex flex-col gap-2.5 bg-[#071118] border border-emerald-500/35 rounded-md p-2.5 sm:p-3 shadow-xl'
          }
        >
          {/* Compact 2-col live summary */}
          <div className={`grid grid-cols-2 gap-1 font-mono tabular-nums ${embedded ? 'text-[10px]' : 'text-xs'}`}>
            <div className="bg-black/70 border border-slate-700/70 rounded px-1.5 py-1 flex items-center justify-between">
              <span className="text-slate-400">THR</span>
              <span className={flameout ? 'text-red-400 font-bold' : 'text-[#39ff14] font-bold'}>
                {flameout ? '0' : throttlePct}%
              </span>
            </div>
            <div className="bg-black/70 border border-slate-700/70 rounded px-1.5 py-1 flex items-center justify-between">
              <span className="text-slate-400">EGT</span>
              <span className={overTemp ? 'text-red-400 font-bold' : 'text-[#39ff14] font-bold'}>
                {Math.round(liveSummary.egt)}°
              </span>
            </div>
            <div className="bg-black/70 border border-slate-700/70 rounded px-1.5 py-1 flex items-center justify-between">
              <span className="text-slate-400">FF</span>
              <span className="text-emerald-300 font-bold">{Math.round(liveSummary.ff)}</span>
            </div>
            <div className="bg-black/70 border border-slate-700/70 rounded px-1.5 py-1 flex items-center justify-between">
              <span className="text-slate-400">NOZ</span>
              <span className="text-cyan-300 font-bold">{Math.round(data.nozzleDeg)}°</span>
            </div>
          </div>

          {/* Live status alert banner */}
          <div className={`rounded border px-2 py-1 text-center font-mono font-bold tracking-wider truncate ${embedded ? 'text-[9.5px]' : 'text-[11px]'} ${statusClass}`}>
            {statusText}
          </div>

          {/* Throttle & Nozzle Sliders */}
          <div className="flex flex-col gap-1.5 font-mono">
            <label className="flex flex-col gap-0.5">
              <div className={`flex justify-between ${embedded ? 'text-[9.5px]' : 'text-[11px]'} text-slate-300`}>
                <span>{data.flightMode === 'HOVER' ? 'THROTTLE (LOCK)' : 'THROTTLE'}</span>
                <span className={`font-bold tabular-nums ${data.flightMode === 'HOVER' ? 'text-amber-300/80' : 'text-[#39ff14]'}`}>{throttlePct}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                disabled={data.flightMode === 'HOVER'}
                value={throttlePct}
                onChange={(e) => onSetThrottle(Number(e.target.value) / 100)}
                className={`w-full accent-[#22ff1a] ${data.flightMode === 'HOVER' ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'}`}
              />
            </label>

            <label className="flex flex-col gap-0.5">
              <div className={`flex justify-between ${embedded ? 'text-[9.5px]' : 'text-[11px]'} text-slate-300`}>
                <span>NOZZLE</span>
                <span className="text-cyan-300 font-bold tabular-nums">{Math.round(data.nozzleDeg)}°</span>
              </div>
              <input
                type="range"
                min={0}
                max={95}
                step={1}
                value={Math.round(data.nozzleDeg)}
                onChange={(e) => onSetNozzle(Number(e.target.value))}
                className="w-full accent-cyan-400 cursor-pointer"
              />
            </label>
          </div>

          {/* Quick Throttle Presets: IDLE / MIL / MAX AB */}
          <div className={`grid grid-cols-3 gap-1 font-mono font-bold ${embedded ? 'text-[9.5px]' : 'text-[11px]'}`}>
            <button
              type="button"
              onClick={() => {
                onPlayClick();
                onSetThrottle(0.02);
              }}
              className={`py-1.5 rounded border cursor-pointer touch-manipulation transition-colors ${
                throttlePct <= 10
                  ? 'bg-emerald-500/25 border-[#39ff14] text-white'
                  : 'bg-[#0a141c] border-slate-700/80 text-slate-300'
              }`}
            >
              IDLE
            </button>
            <button
              type="button"
              onClick={() => {
                onPlayClick();
                onSetThrottle(0.75);
              }}
              className={`py-1.5 rounded border cursor-pointer touch-manipulation transition-colors ${
                throttlePct > 65 && throttlePct <= 82
                  ? 'bg-emerald-500/25 border-[#39ff14] text-white'
                  : 'bg-[#0a141c] border-slate-700/80 text-slate-300'
              }`}
            >
              MIL
            </button>
            <button
              type="button"
              onClick={() => {
                onPlayClick();
                onSetThrottle(1.0);
              }}
              className={`py-1.5 rounded border cursor-pointer touch-manipulation transition-colors ${
                throttlePct > 82
                  ? 'bg-amber-500/30 border-amber-400 text-amber-200'
                  : 'bg-[#0a141c] border-slate-700/80 text-amber-300/90'
              }`}
            >
              MAX AB
            </button>
          </div>

          {/* System Toggles: A-ICE & ENG/NAV */}
          <div className={`grid grid-cols-2 gap-1 font-mono font-bold ${embedded ? 'text-[9.5px]' : 'text-[11px]'}`}>
            <button
              type="button"
              onClick={() => {
                onPlayClick();
                setAntiIce((v) => !v);
              }}
              className={`py-1.5 rounded border cursor-pointer touch-manipulation transition-colors ${
                antiIce
                  ? 'bg-cyan-500/25 border-cyan-300 text-cyan-200'
                  : 'bg-[#0a141c] border-slate-700/80 text-slate-300'
              }`}
            >
              A-ICE {antiIce ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={() => {
                onPlayClick();
                setPage((p) => (p === 'ENG' ? 'NAV' : 'ENG'));
              }}
              className="py-1.5 rounded border border-emerald-500/55 bg-[#081d12] text-emerald-300 cursor-pointer touch-manipulation"
            >
              {page === 'ENG' ? 'NAV PAGE' : 'ENG PAGE'}
            </button>
          </div>

          {flameout && onRefuelFull && (
            <button
              type="button"
              onClick={() => {
                onPlayClick();
                onRefuelFull();
              }}
              className={`w-full py-1.5 rounded border border-emerald-400 bg-emerald-600/30 text-white font-mono font-bold cursor-pointer touch-manipulation ${
                embedded ? 'text-[10px]' : 'text-xs'
              }`}
            >
              REFUEL (18.2 K)
            </button>
          )}
        </aside>
      </main>
    </div>
  );
};
