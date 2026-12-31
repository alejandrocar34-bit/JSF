import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Eye, RotateCcw, Shield, Volume2, VolumeX } from 'lucide-react';
import { TelemetrySnapshot } from '../sim/types';

interface Mfd3WeaponsPanelProps {
  data: TelemetrySnapshot;
  selectedIds: string[];
  onToggleSelectedId: (id: string) => void;
  onClearSelectedIds: () => void;
  onOpenMfd4: () => void;
  flirLockedLabel?: string | null;
  flirActiveTtiSec?: number | null;
  flirImpactNotice?: string | null;
  onClose: () => void;
  onSelectWeapon: (id: string) => void;
  onFireStation: (id: string, keepLoaded?: boolean) => void;
  onBombLaunchedForFlir?: (stationId: string) => void;
  onFireGun: () => void;
  onToggleMasterArm: () => void;
  onToggleMute?: () => void;
  onCycleDeliveryMode: () => void;
  onToggleBay: () => void;
  onDispenseChaff: () => void;
  onDispenseFlare: () => void;
  onRearm: () => void;
  splitView?: boolean;
  onToggleSplitView?: () => void;
  embedded?: boolean;
}

const MFD3_IMAGE_URL = '/assets/aistudio/Pantalla_HUD_de_armamento_ne_n_de0c344b.png';
const CENTER_STATION_ID = 'bomb-6';
const IMG_W = 1148;
const IMG_H = 1370;

// Exact green-silhouette bounding boxes measured in the 1148x1370 attached PNG
const PIXEL_BOXES: Record<
  string,
  { x0: number; y0: number; x1: number; y1: number }
> = {
  'srm-1': { x0: 42, y0: 400, x1: 90, y1: 758 },
  'bomb-4': { x0: 366, y0: 198, x1: 454, y1: 650 },
  'mrm-5': { x0: 468, y0: 158, x1: 530, y1: 652 },
  'bomb-6': { x0: 552, y0: 255, x1: 632, y1: 622 },
  'mrm-7': { x0: 652, y0: 158, x1: 714, y1: 652 },
  'bomb-8': { x0: 730, y0: 198, x1: 820, y1: 648 },
  'srm-11': { x0: 1090, y0: 400, x1: 1138, y1: 758 },
};

// Non-overlapping finger-friendly touch hitboxes partitioned cleanly between stations
const TOUCH_BOXES: Record<
  string,
  { x0: number; y0: number; x1: number; y1: number }
> = {
  'srm-1': { x0: 0, y0: 340, x1: 170, y1: 790 },
  'bomb-4': { x0: 320, y0: 150, x1: 462, y1: 668 },
  'mrm-5': { x0: 462, y0: 135, x1: 542, y1: 668 },
  'bomb-6': { x0: 542, y0: 215, x1: 642, y1: 668 },
  'mrm-7': { x0: 642, y0: 135, x1: 722, y1: 668 },
  'bomb-8': { x0: 722, y0: 150, x1: 865, y1: 668 },
  'srm-11': { x0: 990, y0: 340, x1: 1148, y1: 790 },
};

const toPctStyle = (x0: number, y0: number, x1: number, y1: number) => ({
  left: `${(x0 / IMG_W) * 100}%`,
  top: `${(y0 / IMG_H) * 100}%`,
  width: `${((x1 - x0) / IMG_W) * 100}%`,
  height: `${((y1 - y0) / IMG_H) * 100}%`,
});

export const Mfd3WeaponsPanel: React.FC<Mfd3WeaponsPanelProps> = ({
  data,
  selectedIds,
  onToggleSelectedId,
  onClearSelectedIds,
  onOpenMfd4,
  flirLockedLabel = null,
  flirActiveTtiSec = null,
  flirImpactNotice = null,
  onClose,
  onSelectWeapon,
  onFireStation,
  onBombLaunchedForFlir,
  onFireGun,
  onToggleMasterArm,
  onToggleMute,
  onCycleDeliveryMode,
  onToggleBay,
  onDispenseChaff,
  onDispenseFlare,
  onRearm,
  splitView = false,
  onToggleSplitView,
  embedded = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const boxDataRef = useRef<Record<string, ImageData>>({});
  const timersRef = useRef<number[]>([]);
  const flashTimerRef = useRef<number | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const holdHandledRef = useRef(false);
  const gunRoundsRef = useRef(data.gunRounds);
  const masterArmRef = useRef(data.masterArm);
  const [imgReady, setImgReady] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const [isHoldingFire, setIsHoldingFire] = useState(false);
  // Brief visual pulse on the center station when it fires (stays visible permanently)
  const [centerFlash, setCenterFlash] = useState(false);

  gunRoundsRef.current = data.gunRounds;
  masterArmRef.current = data.masterArm;

  // Cache only the 7 small weapon pixel regions from the crisp 1148x1370 PNG for instant <1ms recoloring
  useEffect(() => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const off = document.createElement('canvas');
      off.width = IMG_W;
      off.height = IMG_H;
      const ctx = off.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, IMG_W, IMG_H);
      const cache: Record<string, ImageData> = {};
      for (const [id, box] of Object.entries(PIXEL_BOXES)) {
        cache[id] = ctx.getImageData(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0);
      }
      boxDataRef.current = cache;
      setImgReady(true);
    };
    img.onerror = () => setImgFailed(true);
    img.src = MFD3_IMAGE_URL;
  }, []);

  // Clear any pending salvo timers on unmount and allow Escape to return to cockpit
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!embedded && e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      for (const id of timersRef.current) {
        window.clearTimeout(id);
      }
      timersRef.current = [];
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current);
        flashTimerRef.current = null;
      }
      if (holdTimerRef.current !== null) {
        window.clearInterval(holdTimerRef.current);
        holdTimerRef.current = null;
      }
      activePointerIdRef.current = null;
    };
  }, [onClose]);

  // Global pointer release & blur guard so continuous fire keeps going smoothly even if finger drifts slightly
  useEffect(() => {
    const onGlobalPointerUp = (e: PointerEvent) => {
      if (activePointerIdRef.current !== null && e.pointerId === activePointerIdRef.current) {
        activePointerIdRef.current = null;
        if (holdTimerRef.current !== null) {
          window.clearInterval(holdTimerRef.current);
          holdTimerRef.current = null;
        }
        setIsHoldingFire(false);
        window.setTimeout(() => {
          holdHandledRef.current = false;
        }, 0);
      }
    };
    const onGlobalStop = () => {
      if (holdTimerRef.current !== null) {
        window.clearInterval(holdTimerRef.current);
        holdTimerRef.current = null;
      }
      activePointerIdRef.current = null;
      setIsHoldingFire(false);
      holdHandledRef.current = false;
    };
    window.addEventListener('pointerup', onGlobalPointerUp);
    window.addEventListener('pointercancel', onGlobalPointerUp);
    window.addEventListener('blur', onGlobalStop);
    return () => {
      window.removeEventListener('pointerup', onGlobalPointerUp);
      window.removeEventListener('pointercancel', onGlobalPointerUp);
      window.removeEventListener('blur', onGlobalStop);
    };
  }, []);

  // Derive still-loaded selection cleanly without calling setState inside useEffect
  const activeSelectedIds = useMemo(
    () =>
      selectedIds.filter((id) => {
        if (id === CENTER_STATION_ID) return true;
        const st = data.weaponStations.find((s) => s.id === id);
        return Boolean(st && !st.fired);
      }),
    [selectedIds, data.weaponStations]
  );

  // Fast partial-region overlay recolor directly over the native 1148x1370 PNG:
  // Selected = crisp white, Fired (non-center) = erased pure black, Center depleted = warning red
  useEffect(() => {
    if (!imgReady || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, IMG_W, IMG_H);
    const selectedSet = new Set(activeSelectedIds);

    for (const station of data.weaponStations) {
      const box = PIXEL_BOXES[station.id];
      const base = boxDataRef.current[station.id];
      if (!box || !base) continue;

      const isCenter = station.id === CENTER_STATION_ID;
      const shouldErase = station.fired && !isCenter;
      const isCenterEmpty = isCenter && data.gunRounds <= 0;
      const isSelectedWhite =
        !shouldErase && !isCenterEmpty && (selectedSet.has(station.id) || (isCenter && centerFlash));

      if (!shouldErase && !isCenterEmpty && !isSelectedWhite) continue;

      const bw = box.x1 - box.x0;
      const bh = box.y1 - box.y0;
      const src = base.data;
      const out = ctx.createImageData(bw, bh);
      const dst = out.data;

      for (let i = 0; i < src.length; i += 4) {
        const r = src[i];
        const g = src[i + 1];
        const b = src[i + 2];
        const greenExcess = g - Math.max(r, b);
        if (g > 45 && greenExcess > 24) {
          if (shouldErase) {
            dst[i] = 0;
            dst[i + 1] = 0;
            dst[i + 2] = 0;
            dst[i + 3] = 255;
          } else if (isCenterEmpty) {
            const lum = Math.min(255, Math.round(g * 1.15));
            dst[i] = lum;
            dst[i + 1] = Math.round(lum * 0.14);
            dst[i + 2] = Math.round(lum * 0.14);
            dst[i + 3] = 255;
          } else {
            const lum = Math.min(255, Math.round(g * 1.18 + Math.max(0, r - 18) * 0.2));
            dst[i] = lum;
            dst[i + 1] = lum;
            dst[i + 2] = lum;
            dst[i + 3] = 255;
          }
        }
      }
      ctx.putImageData(out, box.x0, box.y0);
    }
  }, [imgReady, activeSelectedIds, centerFlash, data.weaponStations, data.gunRounds]);

  const handleToggleStation = (id: string) => {
    const station = data.weaponStations.find((s) => s.id === id);
    if (!station) return;
    const isCenter = id === CENTER_STATION_ID;
    if (station.fired && !isCenter) return;

    onToggleSelectedId(id);
    onSelectWeapon(id);
  };

  const stopHoldFire = (pointerId?: number) => {
    if (pointerId !== undefined && activePointerIdRef.current !== null && pointerId !== activePointerIdRef.current) {
      return;
    }
    if (holdTimerRef.current !== null) {
      window.clearInterval(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    activePointerIdRef.current = null;
    setIsHoldingFire(false);
    window.setTimeout(() => {
      holdHandledRef.current = false;
    }, 0);
  };

  const fireSingleGunBurst = () => {
    onFireGun();
    setCenterFlash(true);
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
    }
    flashTimerRef.current = window.setTimeout(() => {
      flashTimerRef.current = null;
      setCenterFlash(false);
    }, 150);
  };

  const startGunHoldFire = (pointerId?: number) => {
    if (holdTimerRef.current !== null) return;
    activePointerIdRef.current = pointerId ?? null;
    fireSingleGunBurst();
    if (!masterArmRef.current || gunRoundsRef.current <= 0) {
      return;
    }
    setIsHoldingFire(true);
    holdTimerRef.current = window.setInterval(() => {
      if (!masterArmRef.current) {
        stopHoldFire();
        return;
      }
      if (gunRoundsRef.current <= 0) {
        onFireGun(); // play exhausted empty sound once at 0
        stopHoldFire();
        return;
      }
      fireSingleGunBurst();
    }, 280);
  };

  const handleFireSelected = () => {
    const queue = activeSelectedIds;
    if (queue.length === 0) return;

    // Single center GAU-22/A selected: fire a 25-round burst and keep it selected!
    if (queue.length === 1 && queue[0] === CENTER_STATION_ID) {
      fireSingleGunBurst();
      return;
    }

    if (!data.masterArm) {
      // Let the engine surface the SAFE warning tone/notice
      onFireStation(queue[0], queue[0] === CENTER_STATION_ID);
      return;
    }

    onClearSelectedIds();
    queue.forEach((id, idx) => {
      const isCenter = id === CENTER_STATION_ID;
      const fireNow = () => {
        onFireStation(id, isCenter);
        const st = data.weaponStations.find((s) => s.id === id);
        if (st?.code === 'BOMB-C') {
          onBombLaunchedForFlir?.(id);
        }
        if (isCenter) {
          setCenterFlash(true);
          const ft = window.setTimeout(() => setCenterFlash(false), 180);
          timersRef.current.push(ft);
        }
      };
      if (idx === 0) {
        fireNow();
      } else {
        const t = window.setTimeout(fireNow, idx * 110);
        timersRef.current.push(t);
      }
    });
  };

  const handleRearmAll = () => {
    stopHoldFire();
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
    onClearSelectedIds();
    setCenterFlash(false);
    onRearm();
  };

  // Count visible weapons on MFD 3 (center station always remains counted as 1!)
  const visibleLeft = data.weaponStations.filter(
    (s) => s.id === CENTER_STATION_ID || !s.fired
  );
  const mrmLeft = visibleLeft.filter((s) => s.code === 'MRM').length;
  const srmLeft = visibleLeft.filter((s) => s.code === 'SRM').length;
  const bombLeft = visibleLeft.filter((s) => s.code === 'BOMB-C').length;
  const nonCenterRemaining = data.weaponStations.filter(
    (s) => s.id !== CENTER_STATION_ID && !s.fired
  ).length;

  const isOnlyCenterSelected =
    activeSelectedIds.length === 1 && activeSelectedIds[0] === CENTER_STATION_ID;
  const isGunEmpty = data.gunRounds <= 0;

  const bannerText =
    activeSelectedIds.length === 1
      ? activeSelectedIds[0] === CENTER_STATION_ID
        ? isGunEmpty
          ? 'GAU-22 DEPLETED'
          : `GAU-22/A · ${data.gunRounds}`
        : data.weaponStations.find((s) => s.id === activeSelectedIds[0])?.shortLabel ?? 'SELECTED'
      : activeSelectedIds.length > 1
      ? `${activeSelectedIds.length} WEAPONS SEL.`
      : nonCenterRemaining === 0
      ? isGunEmpty
        ? 'GAU-22 DEPLETED'
        : `GAU-22/A · ${data.gunRounds}`
      : 'TAP A WEAPON';

  const canFire = data.masterArm && activeSelectedIds.length > 0 && !(isOnlyCenterSelected && isGunEmpty);
  const canFireGun = data.masterArm && !isGunEmpty;

  return (
    <div
      role={embedded ? 'region' : 'dialog'}
      aria-modal={embedded ? undefined : true}
      aria-label={embedded ? 'Embedded MFD 3 Weapons display' : 'Separate MFD 3 Weapons display'}
      className={
        embedded
          ? 'w-full h-full flex flex-col bg-[#04080c] text-[#e6edf3] select-none touch-manipulation overflow-hidden'
          : splitView
          ? 'fixed inset-x-0 bottom-0 h-[55dvh] z-40 flex flex-col bg-[#04080c]/96 border-t-2 border-cyan-500/70 shadow-2xl text-[#e6edf3] select-none touch-manipulation overflow-hidden'
          : 'fixed inset-0 z-40 flex flex-col bg-[#04080c] text-[#e6edf3] select-none touch-manipulation overflow-hidden'
      }
    >
      {/* Top Header Bar */}
      {!embedded && (
      <header className="shrink-0 flex items-center justify-between gap-2 px-3 py-2.5 bg-[#081219] border-b border-[#1b3a44]">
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
          <Shield className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="font-mono text-xs sm:text-sm font-bold tracking-wider text-cyan-200 truncate">
            MFD 3 · WEAPONS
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
          {onToggleMute && (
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
          )}

          <button
            type="button"
            onClick={onOpenMfd4}
            aria-label="Open MFD 4 FLIR display"
            className="flex items-center gap-1 px-2 py-1.5 rounded border border-cyan-500/55 bg-[#0a1720] text-cyan-200 hover:text-white font-mono text-[11px] font-bold cursor-pointer touch-manipulation"
          >
            <Eye className="w-3.5 h-3.5 shrink-0" />
            <span>MFD 4</span>
          </button>

          <button
            type="button"
            onClick={onToggleMasterArm}
            className={`px-2 py-1.5 rounded font-mono text-[11px] font-bold border cursor-pointer touch-manipulation ${
              data.masterArm
                ? 'bg-red-600/85 text-white border-red-300'
                : 'bg-slate-900 text-slate-400 border-slate-600'
            }`}
          >
            {data.masterArm ? 'ARMED' : 'SAFE'}
          </button>
        </div>
      </header>
      )}

      {/* Main Centered MFD 3 Bezel */}
      <main
        className={
          embedded
            ? 'flex-1 min-h-0 flex flex-row items-stretch justify-between w-full h-full px-2 py-1.5 gap-2 overflow-hidden'
            : 'flex-1 min-h-0 flex flex-col items-center justify-between w-full max-w-[460px] mx-auto px-2.5 py-2 gap-2'
        }
      >
        <div className={embedded ? 'flex-1 min-w-0 h-full flex flex-col justify-between gap-1.5 overflow-hidden order-2' : 'contents'}>
        {/* Live Inventory Counters (center station always stays visible = min 1 BOMB) */}
        <div className="shrink-0 w-full order-1 grid grid-cols-4 gap-px rounded overflow-hidden bg-[#1b3a44] border border-[#1b3a44] font-mono tabular-nums text-xs">
          {[
            { label: 'MRM', value: mrmLeft, warn: mrmLeft === 0 },
            { label: 'SRM', value: srmLeft, warn: srmLeft === 0 },
            { label: 'BOMB', value: bombLeft, warn: bombLeft === 0 },
            { label: '25MM', value: data.gunRounds, warn: data.gunRounds === 0 },
          ].map((item) => (
            <div key={item.label} className="bg-black py-1.5 px-1 flex flex-col items-center leading-tight">
              <span className={item.warn ? 'text-red-400 font-bold text-sm' : 'text-[#39ff14] font-bold text-sm'}>
                {item.value}
              </span>
              <span className="text-[10px] text-slate-400">{item.label}</span>
            </div>
          ))}
        </div>

        {/* Live MFD 4 FLIR Sync Pill (jump straight to MFD 4 with selected bombs) */}
        {(flirLockedLabel || flirActiveTtiSec !== null) && (
          <button
            type="button"
            onClick={onOpenMfd4}
            className={`shrink-0 order-2 w-full px-3 py-1 rounded border font-mono text-[11px] font-bold text-center truncate tabular-nums cursor-pointer touch-manipulation ${
              flirActiveTtiSec !== null
                ? 'bg-[#211509] border-amber-400/65 text-amber-300'
                : 'bg-[#081924] border-cyan-400/55 text-cyan-200 hover:text-white'
            }`}
          >
            {flirActiveTtiSec !== null
              ? `FLIR: BOMB IN FLIGHT (${Math.ceil(flirActiveTtiSec)}s) · Open MFD 4`
              : `FLIR: ${flirLockedLabel} LOCKED · Open MFD 4`}
          </button>
        )}

        {/* Transient Notice inside MFD 3 Screen */}
        {(flirImpactNotice || data.notice) && (
          <div
            className={`shrink-0 order-2 w-full px-3 py-1 rounded border font-mono text-[11px] text-center truncate ${
              flirImpactNotice || data.notice?.tone === 'good'
                ? 'bg-[#091c13] border-emerald-400/55 text-emerald-300'
                : data.notice?.tone === 'warn'
                ? 'bg-[#211509] border-amber-400/55 text-amber-300'
                : 'bg-[#0b131d] border-sky-400/45 text-sky-200'
            }`}
          >
            {flirImpactNotice ?? data.notice?.text}
          </div>
        )}

        {/* Embedded mode quick ARM, BAY, FIRE, GUN, REARM controls */}
        {embedded && (
          <div className="shrink-0 order-3 flex flex-col gap-1.5 font-mono text-[10.5px] font-bold">
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={onToggleMasterArm}
                className={`py-1.5 px-2 rounded border cursor-pointer touch-manipulation ${
                  data.masterArm
                    ? 'bg-red-600/85 text-white border-red-300'
                    : 'bg-slate-900 text-slate-400 border-slate-600'
                }`}
              >
                {data.masterArm ? 'MASTER ARM' : 'SAFE'}
              </button>
              <button
                type="button"
                onClick={onToggleBay}
                className={`py-1.5 px-2 rounded border cursor-pointer touch-manipulation ${
                  data.bayOpen
                    ? 'bg-amber-500/20 text-amber-200 border-amber-400'
                    : 'bg-[#0a141c] text-slate-300 border-slate-700'
                }`}
              >
                {data.bayOpen ? 'BAY: OPEN' : 'BAY: CLOSED'}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={onDispenseChaff}
                className="py-1 px-2 rounded border border-slate-700 bg-[#0a141c] text-cyan-200 cursor-pointer touch-manipulation tabular-nums"
              >
                CHAFF {String(data.chaffCount).padStart(2, '0')}
              </button>
              <button
                type="button"
                onClick={onDispenseFlare}
                className="py-1 px-2 rounded border border-slate-700 bg-[#0a141c] text-amber-200 cursor-pointer touch-manipulation tabular-nums"
              >
                FLARE {String(data.flareCount).padStart(2, '0')}
              </button>
            </div>

            <div className="grid grid-cols-[1fr_auto_auto] gap-1.5">
              <button
                type="button"
                onPointerDown={(e) => {
                  if (!isOnlyCenterSelected) return;
                  e.preventDefault();
                  try {
                    e.currentTarget.setPointerCapture(e.pointerId);
                  } catch {
                    // Ignore synthetic events
                  }
                  holdHandledRef.current = true;
                  startGunHoldFire(e.pointerId);
                }}
                onPointerUp={(e) => stopHoldFire(e.pointerId)}
                onPointerCancel={(e) => stopHoldFire(e.pointerId)}
                onContextMenu={(e) => e.preventDefault()}
                onClick={() => {
                  if (holdHandledRef.current) {
                    holdHandledRef.current = false;
                    return;
                  }
                  handleFireSelected();
                }}
                disabled={activeSelectedIds.length === 0}
                className={`py-2 px-2 rounded-md text-xs font-bold border touch-none select-none truncate ${
                  isOnlyCenterSelected && isGunEmpty
                    ? 'bg-red-950/70 text-red-300 border-red-500/70 cursor-pointer'
                    : isHoldingFire
                    ? 'bg-red-500 text-white border-white cursor-pointer'
                    : canFire
                    ? 'bg-red-600 hover:bg-red-500 text-white border-red-300 cursor-pointer'
                    : activeSelectedIds.length > 0
                    ? 'bg-amber-900/60 text-amber-200 border-amber-500/60 cursor-pointer'
                    : 'bg-slate-900 text-slate-500 border-slate-700 cursor-not-allowed'
                }`}
              >
                {isOnlyCenterSelected
                  ? isGunEmpty
                    ? 'DEPLETED'
                    : isHoldingFire
                    ? `FIRE (${data.gunRounds})`
                    : `BURST 25`
                  : activeSelectedIds.length > 0
                  ? `FIRE (${activeSelectedIds.length})`
                  : 'SELECT'}
              </button>
              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  try {
                    e.currentTarget.setPointerCapture(e.pointerId);
                  } catch {
                    // Ignore synthetic events
                  }
                  holdHandledRef.current = true;
                  startGunHoldFire(e.pointerId);
                }}
                onPointerUp={(e) => stopHoldFire(e.pointerId)}
                onPointerCancel={(e) => stopHoldFire(e.pointerId)}
                onContextMenu={(e) => e.preventDefault()}
                onClick={() => {
                  if (holdHandledRef.current) {
                    holdHandledRef.current = false;
                    return;
                  }
                  fireSingleGunBurst();
                }}
                className={`py-2 px-2.5 rounded-md text-xs font-bold border touch-none select-none ${
                  isGunEmpty
                    ? 'bg-red-950/60 text-red-300 border-red-500/60 cursor-pointer'
                    : isHoldingFire
                    ? 'bg-amber-500 text-white border-white cursor-pointer'
                    : canFireGun
                    ? 'bg-amber-600/85 hover:bg-amber-500 text-white border-amber-300 cursor-pointer'
                    : 'bg-slate-900 text-slate-500 border-slate-700 cursor-pointer'
                }`}
              >
                {isGunEmpty ? '0' : 'GUN'}
              </button>
              <button
                type="button"
                onClick={handleRearmAll}
                title="Rearm all weapons"
                aria-label="Rearm MFD 3 weapons"
                className="py-2 px-2 rounded-md bg-[#0c1a24] text-emerald-300 border border-emerald-500/45 cursor-pointer flex items-center justify-center touch-manipulation"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
        </div>

        {/* Full-Height Responsive Touch-Interactive SMS Image Surface */}
        <div
          className={
            embedded
              ? 'order-1 h-full min-h-0 flex items-center justify-center shrink-0 overflow-hidden'
              : 'order-3 flex-1 min-h-0 w-full flex items-center justify-center overflow-hidden'
          }
        >
          <div
            className="relative rounded-md overflow-hidden bg-black border-2 border-[#1b3a44] shadow-2xl touch-manipulation"
            style={
              embedded
                ? {
                    aspectRatio: `${IMG_W} / ${IMG_H}`,
                    height: '100%',
                    maxWidth: '46vw',
                  }
                : {
                    aspectRatio: `${IMG_W} / ${IMG_H}`,
                    width: `min(100%, calc((100dvh - 215px) * ${IMG_W} / ${IMG_H}), 430px)`,
                  }
            }
          >
            {!imgFailed ? (
              <>
                <img
                  src={MFD3_IMAGE_URL}
                  alt="MFD 3 Weapons HUD"
                  referrerPolicy="no-referrer"
                  draggable={false}
                  className="w-full h-full block select-none pointer-events-none"
                />
                <canvas
                  ref={canvasRef}
                  width={IMG_W}
                  height={IMG_H}
                  className={`absolute inset-0 w-full h-full block pointer-events-none transition-opacity duration-75 ${
                    imgReady ? 'opacity-100' : 'opacity-0'
                  }`}
                />
              </>
            ) : (
              <div className="w-full h-full flex items-center justify-center bg-black text-cyan-400 font-mono text-sm">
                MFD 3 SMS
              </div>
            )}

            {/* ARM / SAFE Interactive Box (over top AIM box) */}
            <button
              type="button"
              onClick={onToggleMasterArm}
              title={data.masterArm ? 'Disarm (SAFE)' : 'Arm weapons (ARM)'}
              className={`absolute flex items-center justify-center font-mono font-bold text-xs leading-none cursor-pointer touch-manipulation transition-colors ${
                data.masterArm
                  ? 'bg-red-600/90 text-white border border-red-200'
                  : 'bg-black/95 text-slate-300 border border-slate-500'
              }`}
              style={toPctStyle(518, 30, 658, 107)}
            >
              {data.masterArm ? 'ARM' : 'SAFE'}
            </button>

            {/* 7 Finger-Friendly Non-Overlapping Touch Zones */}
            {data.weaponStations.map((s) => {
              const touch = TOUCH_BOXES[s.id];
              if (!touch) return null;
              const isCenter = s.id === CENTER_STATION_ID;
              const isErased = s.fired && !isCenter;
              const isSelected = activeSelectedIds.includes(s.id) && !isErased;
              return (
                <button
                  key={s.id}
                  type="button"
                  disabled={isErased}
                  onClick={() => handleToggleStation(s.id)}
                  aria-pressed={isSelected}
                  aria-label={
                    isErased
                      ? `Station ${s.station} fired`
                      : isCenter
                      ? `GAU-22/A 25 mm Gatling pod with ${data.gunRounds} rounds`
                      : `Tap ${s.name} station ${s.station}`
                  }
                  title={
                    isErased
                      ? `Station ${s.station}: fired`
                      : isCenter
                      ? `GAU-22/A 25 mm Gatling pod — ${data.gunRounds}/500 rounds`
                      : `Station ${s.station}: ${s.name} — Tap to select`
                  }
                  className={`absolute touch-manipulation focus:outline-none rounded-sm ${
                    isErased
                      ? 'cursor-default'
                      : isSelected
                      ? 'cursor-pointer ring-1 ring-white/45 bg-white/5'
                      : 'cursor-pointer active:bg-white/15'
                  }`}
                  style={toPctStyle(touch.x0, touch.y0, touch.x1, touch.y1)}
                />
              );
            })}

            {/* Center GAU-22/A DEPLETED badge overlay when ammo reaches 0 */}
            {isGunEmpty && (
              <div
                className="absolute pointer-events-none flex items-center justify-center"
                style={toPctStyle(505, 420, 680, 485)}
              >
                <span className="px-1 py-0.5 rounded bg-red-950/90 border border-red-500 text-red-300 font-mono font-bold text-[8.5px] leading-none tracking-tight">
                  DEPLETED
                </span>
              </div>
            )}

            {/* Status Readout Banner (exact match over AIM-120 SELECTED box) */}
            <div
              className={`absolute bg-black font-mono font-bold text-[11px] sm:text-xs tracking-tight flex items-center justify-center pointer-events-none border ${
                (isOnlyCenterSelected || nonCenterRemaining === 0) && isGunEmpty
                  ? 'text-red-400 border-red-500/85'
                  : activeSelectedIds.length > 0
                  ? 'text-white border-white/85'
                  : nonCenterRemaining === 0
                  ? 'text-[#39ff14] border-[#39ff14]/65'
                  : 'text-slate-200 border-white/75'
              }`}
              style={toPctStyle(341, 683, 838, 788)}
            >
              <span className="truncate px-1 leading-none">{bannerText}</span>
            </div>

            {/* Weapons Bay OPEN / CLOSED */}
            <button
              type="button"
              onClick={() => {
                if (!data.bayOpen) onToggleBay();
              }}
              title="Open center weapons bay doors"
              className={`absolute bg-black/95 flex items-center justify-center font-mono font-bold text-[10px] sm:text-[11px] leading-none cursor-pointer touch-manipulation ${
                data.bayOpen
                  ? 'border border-amber-300 text-amber-300'
                  : 'border border-transparent text-cyan-400/75 hover:text-white'
              }`}
              style={toPctStyle(9, 933, 157, 1008)}
            >
              OPEN
            </button>
            <button
              type="button"
              onClick={() => {
                if (data.bayOpen) onToggleBay();
              }}
              title="Close center weapons bay doors"
              className={`absolute bg-black/95 flex items-center justify-center font-mono font-bold text-[10px] sm:text-[11px] leading-none cursor-pointer touch-manipulation ${
                !data.bayOpen
                  ? 'border border-emerald-400 text-emerald-300'
                  : 'border border-transparent text-cyan-400/75 hover:text-white'
              }`}
              style={toPctStyle(9, 1016, 206, 1084)}
            >
              CLOSED
            </button>

            {/* CHAFF / FLARE Live Counters */}
            <button
              type="button"
              onClick={onDispenseChaff}
              title="Dispense CHAFF"
              className="absolute bg-black text-white hover:text-amber-300 font-mono tabular-nums font-bold text-xs leading-none flex items-center justify-center cursor-pointer touch-manipulation"
              style={toPctStyle(650, 835, 752, 912)}
            >
              {String(data.chaffCount).padStart(2, '0')}
            </button>
            <button
              type="button"
              onClick={onDispenseFlare}
              title="Dispense FLARE"
              className="absolute bg-black text-white hover:text-amber-300 font-mono tabular-nums font-bold text-xs leading-none flex items-center justify-center cursor-pointer touch-manipulation"
              style={toPctStyle(650, 918, 752, 998)}
            >
              {String(data.flareCount).padStart(2, '0')}
            </button>

            {/* Delivery Mode LOFT / AUTO / CCIP */}
            <button
              type="button"
              onClick={onCycleDeliveryMode}
              title="Cycle delivery mode (LOFT / AUTO / CCIP)"
              className="absolute bg-black/95 text-cyan-300 hover:text-white font-mono font-bold text-[10.5px] sm:text-xs leading-none flex items-center justify-center cursor-pointer touch-manipulation border border-transparent hover:border-cyan-400/60"
              style={toPctStyle(1002, 954, 1144, 1044)}
            >
              {data.weaponDeliveryMode}
            </button>
          </div>
        </div>

        {/* Bottom Touch Action Controls */}
        <div
          className={
            embedded
              ? 'hidden'
              : 'shrink-0 order-4 w-full grid grid-cols-[1fr_auto_auto] gap-2 pt-1'
          }
        >
          <button
            type="button"
            onPointerDown={(e) => {
              if (!isOnlyCenterSelected) return;
              e.preventDefault();
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // Ignore synthetic events
              }
              holdHandledRef.current = true;
              startGunHoldFire(e.pointerId);
            }}
            onPointerUp={(e) => stopHoldFire(e.pointerId)}
            onPointerCancel={(e) => stopHoldFire(e.pointerId)}
            onContextMenu={(e) => e.preventDefault()}
            onClick={() => {
              if (holdHandledRef.current) {
                holdHandledRef.current = false;
                return;
              }
              handleFireSelected();
            }}
            disabled={activeSelectedIds.length === 0}
            title={
              isOnlyCenterSelected
                ? 'Tap for a 25-round burst or hold for continuous fire'
                : 'Fire the selected weapons'
            }
            className={`py-3 px-3 rounded-md font-mono text-sm font-bold tracking-wide transition-colors border touch-none select-none [-webkit-touch-callout:none] truncate ${
              isOnlyCenterSelected && isGunEmpty
                ? 'bg-red-950/70 text-red-300 border-red-500/70 cursor-pointer'
                : isHoldingFire
                ? 'bg-red-500 text-white border-white cursor-pointer'
                : canFire
                ? 'bg-red-600 hover:bg-red-500 text-white border-red-300 cursor-pointer'
                : activeSelectedIds.length > 0
                ? 'bg-amber-900/60 text-amber-200 border-amber-500/60 cursor-pointer'
                : 'bg-slate-900 text-slate-500 border-slate-700 cursor-not-allowed'
            }`}
          >
            {isOnlyCenterSelected
              ? isGunEmpty
                ? 'DEPLETED'
                : isHoldingFire
                ? `FIRING (${data.gunRounds})`
                : `BURST 25 (${data.gunRounds})`
              : activeSelectedIds.length > 0
              ? `FIRE (${activeSelectedIds.length})`
              : 'TAP A WEAPON'}
          </button>

          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // Ignore synthetic events
              }
              holdHandledRef.current = true;
              startGunHoldFire(e.pointerId);
            }}
            onPointerUp={(e) => stopHoldFire(e.pointerId)}
            onPointerCancel={(e) => stopHoldFire(e.pointerId)}
            onContextMenu={(e) => e.preventDefault()}
            onClick={() => {
              if (holdHandledRef.current) {
                holdHandledRef.current = false;
                return;
              }
              fireSingleGunBurst();
            }}
            title="Tap for a 25-round burst or hold for continuous GAU-22/A fire"
            className={`py-3 px-3.5 rounded-md font-mono text-xs font-bold transition-colors border touch-none select-none [-webkit-touch-callout:none] ${
              isGunEmpty
                ? 'bg-red-950/60 text-red-300 border-red-500/60 cursor-pointer'
                : isHoldingFire
                ? 'bg-amber-500 text-white border-white cursor-pointer'
                : canFireGun
                ? 'bg-amber-600/85 hover:bg-amber-500 text-white border-amber-300 cursor-pointer'
                : 'bg-slate-900 text-slate-500 border-slate-700 cursor-pointer'
            }`}
          >
            {isGunEmpty ? 'EMPTY' : 'GUN'}
          </button>

          <button
            type="button"
            onClick={handleRearmAll}
            title="Rearm all weapons"
            className="py-3 px-3.5 rounded-md bg-[#0c1a24] hover:bg-[#132938] text-emerald-300 border border-emerald-500/45 cursor-pointer flex items-center justify-center touch-manipulation"
            aria-label="Rearm MFD 3 weapons"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>
      </main>
    </div>
  );
};
