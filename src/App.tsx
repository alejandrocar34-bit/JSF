/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Sun,
  Sunset,
  Moon,
  Pause,
  Play,
  HelpCircle,
  X,
  RotateCw,
  ZoomIn,
  ZoomOut,
  Activity,
  Fan,
  ChevronDown,
  ChevronUp,
  Download,
  Check,
  Loader2,
  Shield,
  Gamepad2,
  Eye,
  Volume2,
  VolumeX,
  Fuel,
  Crosshair,
  Gauge,
} from 'lucide-react';
import {
  CockpitEngine,
  ORBIT_DEFAULT_DIST,
  ORBIT_MAX_DIST,
  ORBIT_MIN_DIST,
} from './sim/CockpitEngine';
import {
  CameraMode,
  CameraViewPreset,
  SCENARIO_LABELS,
  ScenarioId,
  TelemetrySnapshot,
  TimeOfDay,
} from './sim/types';
import { HmdsOverlay } from './components/HmdsOverlay';
import { PcdPanel } from './components/PcdPanel';
import { Mfd3WeaponsPanel } from './components/Mfd3WeaponsPanel';
import { Mfd4FlirPanel } from './components/Mfd4FlirPanel';
import { Mfd5FuelPanel } from './components/Mfd5FuelPanel';
import { Mfd6StovlPanel } from './components/Mfd6StovlPanel';
import { Mfd7EicasPanel } from './components/Mfd7EicasPanel';
import { FlightControlsBar } from './components/FlightControlsBar';
import {
  BOMB_FLIGHT_MS,
  FlirSharedState,
  createInitialFlirState,
  makeFlirExplosion,
} from './sim/flirStore';
import { CENTER_TANKS_FULL_LBS, isCenterTanksOnlyFull } from './sim/fuelModel';

const SCENARIO_ORDER: ScenarioId[] = ['deck', 'hover', 'approach', 'cruise'];
const CAMERA_MODES: Array<{ id: CameraMode; label: string }> = [
  { id: 'cockpit', label: 'Cockpit' },
  { id: 'chase', label: 'Chase' },
  { id: 'orbit', label: '3D View' },
];
const VIEW_PRESETS: Array<{ id: CameraViewPreset; label: string; keyHint: string }> = [
  { id: 'hero', label: '3/4', keyHint: 'Home' },
  { id: 'front', label: 'Front', keyHint: '1' },
  { id: 'left', label: 'Left', keyHint: '2' },
  { id: 'right', label: 'Right', keyHint: '3' },
  { id: 'rear', label: 'Rear', keyHint: '4' },
  { id: 'top', label: 'Top', keyHint: '5' },
  { id: 'stovl', label: 'STOVL', keyHint: '6' },
];

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<CockpitEngine | null>(null);

  const [telemetry, setTelemetry] = useState<TelemetrySnapshot | null>(null);
  const [pcdCollapsed, setPcdCollapsed] = useState(false);
  const [controlsCollapsed, setControlsCollapsed] = useState(false);
  const [mfd3Open, setMfd3Open] = useState(false);
  const [mfd4Open, setMfd4Open] = useState(false);
  const [mfd5Open, setMfd5Open] = useState(false);
  const [mfd6Open, setMfd6Open] = useState(false);
  const [mfd7Open, setMfd7Open] = useState(false);
  const [mfdSplitView, setMfdSplitView] = useState(false);
  const [flightControlsOpen, setFlightControlsOpen] = useState(true);

  const toggleMfdSplitView = () => {
    setMfdSplitView((prev) => {
      const next = !prev;
      if (next && telemetry?.cameraMode === 'cockpit') {
        engineRef.current?.setCameraMode('orbit');
      }
      return next;
    });
  };

  const handleFlirLockChange = useCallback((id: string | null) => {
    engineRef.current?.setFlirLocked(id);
  }, []);

  const handleSetFuelDumping = useCallback((active: boolean) => {
    engineRef.current?.setFuelDumping(active);
  }, []);
  const [selectedWeaponIds, setSelectedWeaponIds] = useState<string[]>([]);
  const flirStoreRef = useRef<FlirSharedState>(createInitialFlirState());
  const [flirImpactNotice, setFlirImpactNotice] = useState<string | null>(null);
  const [activeScenario, setActiveScenario] = useState<ScenarioId>('deck');
  const [showHelp, setShowHelp] = useState(false);
  const [downloadState, setDownloadState] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [webglError, setWebglError] = useState<string | null>(null);

  const [flirSyncTick, setFlirSyncTick] = useState(0);
  void flirSyncTick;

  const toggleSelectedWeaponId = (id: string) => {
    setSelectedWeaponIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleBombLaunchedForFlir = (stationId: string) => {
    const store = flirStoreRef.current;
    const lockedId = store.lockedId;
    if (!lockedId) return;
    const target = store.targets.find((t) => t.id === lockedId && !t.destroyed);
    if (!target) return;

    const station = telemetry?.weaponStations.find((s) => s.id === stationId);
    const stationLabel = station ? `STA ${station.station}` : stationId.toUpperCase();
    const nowMs = performance.now();

    store.bombs.push({
      id: ++store.seq,
      targetId: target.id,
      targetX: target.x,
      targetY: target.y,
      launchMs: nowMs,
      impactMs: nowMs + BOMB_FLIGHT_MS,
      stationId,
      stationLabel,
    });
    setFlirSyncTick((v) => v + 1);
    setFlirImpactNotice(
      `${stationLabel} released toward ${target.id} · Impact in 20s · Open MFD 4`
    );
  };

  // Background 20s bomb impact tracker when MFD 4 is closed so switching to MFD 3 never loses a strike
  useEffect(() => {
    if (mfd4Open) return;
    const id = window.setInterval(() => {
      const store = flirStoreRef.current;
      if (store.bombs.length === 0) return;
      const nowMs = performance.now();
      let impacted = false;
      for (let i = store.bombs.length - 1; i >= 0; i--) {
        const b = store.bombs[i];
        const target = store.targets.find((t) => t.id === b.targetId);
        if (nowMs >= b.impactMs) {
          store.bombs.splice(i, 1);
          store.explosions.push(makeFlirExplosion(++store.seq, b.targetX, b.targetY, nowMs));
          store.craters.push({ x: b.targetX, y: b.targetY, r: 0.048 });
          if (target) target.destroyed = true;
          engineRef.current?.playSound('explosion');
          engineRef.current?.triggerCameraShake(0.65);
          setFlirImpactNotice(
            `FLIR IMPACT! · ${b.stationLabel} destroyed ${b.targetId}${target ? ` (${target.name})` : ''}`
          );
          impacted = true;
        }
      }
      if (mfd3Open || impacted) {
        setFlirSyncTick((v) => v + 1);
      }
    }, 250);
    return () => window.clearInterval(id);
  }, [mfd4Open, mfd3Open]);

  useEffect(() => {
    if (!flirImpactNotice) return;
    const t = window.setTimeout(() => setFlirImpactNotice(null), 3800);
    return () => window.clearTimeout(t);
  }, [flirImpactNotice]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    try {
      const engine = new CockpitEngine(container, (snapshot) => {
        setTelemetry(snapshot);
      });
      engineRef.current = engine;
    } catch (err) {
      setWebglError(
        err instanceof Error
          ? err.message
          : 'Could not initialize the 3D graphics engine (WebGL).'
      );
    }

    return () => {
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleScenario = (id: ScenarioId) => {
    setActiveScenario(id);
    engineRef.current?.loadScenario(id);
  };

  const handleTimeOfDay = (tod: TimeOfDay) => {
    engineRef.current?.setTimeOfDay(tod);
  };

  const handleDownloadGlb = async () => {
    if (downloadState === 'loading') return;
    setDownloadState('loading');
    try {
      const response = await fetch('/assets/models/f35b-vtol.glb');
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const raw = await response.arrayBuffer();
      const blob = new Blob([raw], { type: 'model/gltf-binary' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'f35b-vtol.glb';
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      setDownloadState('done');
      window.setTimeout(() => setDownloadState('idle'), 2600);
    } catch {
      setDownloadState('error');
      window.setTimeout(() => setDownloadState('idle'), 2600);
    }
  };

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#070a0e] text-[#e6edf3]">
      {/* Isolated Full-Viewport 3D WebGL Canvas */}
      <div
        ref={mountRef}
        className="absolute inset-0 w-full h-full cursor-grab active:cursor-grabbing"
        aria-label="F-35B Lightning II 3D cockpit view"
      />

      {/* WebGL Fallback */}
      {webglError && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-[#070a0e] p-6">
          <div className="max-w-md border border-slate-700 bg-[#0d1218] p-6 rounded-lg text-center space-y-2">
            <h1 className="font-display text-lg font-semibold text-white">
              F-35B Cockpit Simulator
            </h1>
            <p className="text-sm text-slate-400">{webglError}</p>
          </div>
        </div>
      )}

      {/* HMDS Visor HUD Overlay (Cockpit view only) */}
      {telemetry && <HmdsOverlay data={telemetry} />}

      {/* Floating Sound On/Off Icon Button (always visible on 3D view) */}
      {telemetry && !mfd3Open && !mfd4Open && !mfd5Open && !mfd6Open && !mfd7Open && (
        <button
          type="button"
          onClick={() => engineRef.current?.toggleMute()}
          aria-pressed={!telemetry.muted}
          aria-label={telemetry.muted ? 'Unmute sound' : 'Mute sound'}
          title={telemetry.muted ? 'Unmute sound (M)' : 'Mute sound (M)'}
          className={`fixed top-2.5 right-2.5 z-30 w-9 h-9 rounded-full border flex items-center justify-center shadow-lg transition-colors cursor-pointer touch-manipulation ${
            telemetry.muted
              ? 'bg-[#211012]/92 border-red-400/65 text-red-300 hover:bg-[#31171a]'
              : 'bg-[#081219]/92 border-emerald-400/55 text-emerald-300 hover:bg-[#0e202c] hover:text-white'
          }`}
        >
          {telemetry.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
        </button>
      )}

      {/* Transient Flight / Touchdown / Background FLIR Impact Notice */}
      {(flirImpactNotice || telemetry?.notice) && (
        <div className="fixed top-2.5 left-1/2 -translate-x-1/2 z-30 pointer-events-none max-w-[calc(100vw-112px)]">
          <div
            className={`px-3 py-1.5 rounded border text-[11px] sm:text-xs font-medium tracking-wide whitespace-nowrap truncate ${
              flirImpactNotice || telemetry?.notice?.tone === 'good'
                ? 'bg-[#091c13]/92 border-emerald-400/55 text-emerald-300'
                : telemetry?.notice?.tone === 'warn'
                ? 'bg-[#211509]/92 border-amber-400/55 text-amber-300'
                : 'bg-[#0b131d]/92 border-sky-400/45 text-sky-200'
            }`}
          >
            {flirImpactNotice ?? telemetry?.notice?.text}
          </div>
        </div>
      )}

      {/* External Camera Compact Readout */}
      {telemetry && telemetry.cameraMode !== 'cockpit' && (
        <div
          className={`fixed left-2 sm:left-1/2 sm:-translate-x-1/2 z-20 pointer-events-none flex items-center gap-2 px-2.5 py-1 rounded bg-[#080d13]/88 border border-slate-700/75 font-mono text-[10.5px] sm:text-xs tabular-nums ${
            telemetry.notice ? 'top-11' : 'top-2.5'
          }`}
        >
          <span className="text-emerald-300">{Math.round(telemetry.airspeedKts)} KT</span>
          <span className="text-slate-600">·</span>
          <span className="text-slate-200">{Math.round(telemetry.altitudeFt)} FT</span>
          <span className="hidden sm:inline text-slate-600">·</span>
          <span className="hidden sm:inline text-amber-300">NOZ {Math.round(telemetry.nozzleDeg)}°</span>
          <span className="text-slate-600">·</span>
          <span className="text-sky-300">{telemetry.flightMode}</span>
        </div>
      )}

      {/* Dedicated Touch-Interactive MFD 3 Weapons Panel (synced live with MFD 4 FLIR) */}
      {telemetry && mfd3Open && (
        <Mfd3WeaponsPanel
          data={telemetry}
          selectedIds={selectedWeaponIds}
          onToggleSelectedId={toggleSelectedWeaponId}
          onClearSelectedIds={() => setSelectedWeaponIds([])}
          onOpenMfd4={() => {
            setMfd3Open(false);
            setMfd4Open(true);
          }}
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
          onClose={() => setMfd3Open(false)}
          onSelectWeapon={(id) => engineRef.current?.setSelectedWeapon(id)}
          onFireStation={(id, keepLoaded) => engineRef.current?.fireWeaponStation(id, keepLoaded)}
          onBombLaunchedForFlir={handleBombLaunchedForFlir}
          onFireGun={() => engineRef.current?.fireGunBurst()}
          onToggleMasterArm={() => engineRef.current?.toggleMasterArm()}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onCycleDeliveryMode={() => engineRef.current?.cycleDeliveryMode()}
          onToggleBay={() => engineRef.current?.toggleBay()}
          onDispenseChaff={() => engineRef.current?.dispenseChaff()}
          onDispenseFlare={() => engineRef.current?.dispenseFlare()}
          onRearm={() => engineRef.current?.rearmWeapons()}
          splitView={mfdSplitView}
          onToggleSplitView={toggleMfdSplitView}
        />
      )}

      {/* Dedicated Separate Full-Screen MFD 4 FLIR / TGP Display (target lock only — bomb selection & firing are in MFD 3) */}
      {telemetry && mfd4Open && (
        <Mfd4FlirPanel
          data={telemetry}
          flirStoreRef={flirStoreRef}
          onOpenMfd3={() => {
            setMfd4Open(false);
            setMfd3Open(true);
          }}
          onClose={() => setMfd4Open(false)}
          onToggleMasterArm={() => engineRef.current?.toggleMasterArm()}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onPlaySound={(type) => {
            engineRef.current?.playSound(type);
            if (type === 'explosion') {
              engineRef.current?.triggerCameraShake(0.65);
            }
          }}
          onLockChange={handleFlirLockChange}
          splitView={mfdSplitView}
          onToggleSplitView={toggleMfdSplitView}
        />
      )}

      {/* Dedicated Separate Full-Screen MFD 5 Fuel Panel (hold DUMP to drain -> Bingo Fuel alert) */}
      {telemetry && mfd5Open && (
        <Mfd5FuelPanel
          data={telemetry}
          onClose={() => setMfd5Open(false)}
          onOpenMfd3={() => {
            setMfd5Open(false);
            setMfd3Open(true);
          }}
          onOpenMfd6={() => {
            setMfd5Open(false);
            setMfd6Open(true);
          }}
          onDumpFuelStep={(amountLbs) => engineRef.current?.dumpFuelStep(amountLbs)}
          onRefuelFull={() => engineRef.current?.refuelFull()}
          onTriggerBingoAlert={() => engineRef.current?.triggerBingoAlert()}
          onPlayDumpSound={() => engineRef.current?.playSound('dump')}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onSetFuelDumping={handleSetFuelDumping}
          splitView={mfdSplitView}
          onToggleSplitView={toggleMfdSplitView}
        />
      )}

      {/* Dedicated Separate Full-Screen MFD 6 STOVL Panel */}
      {telemetry && mfd6Open && (
        <Mfd6StovlPanel
          data={telemetry}
          onClose={() => setMfd6Open(false)}
          onOpenMfd3={() => {
            setMfd6Open(false);
            setMfd3Open(true);
          }}
          onOpenMfd5={() => {
            setMfd6Open(false);
            setMfd5Open(true);
          }}
          onSetFlightMode={(mode) => engineRef.current?.setFlightMode(mode)}
          onSetNozzle={(deg) => engineRef.current?.setTargetNozzle(deg)}
          onSetThrottle={(val) => engineRef.current?.setThrottle(val)}
          onToggleLiftFan={() => engineRef.current?.toggleLiftFanDoor()}
          onToggleBay={() => engineRef.current?.toggleBay()}
          onSetRadarMode={(mode) => engineRef.current?.setRadarMode(mode)}
          onSetRadarRange={(nm) => engineRef.current?.setRadarRangeNm(nm)}
          onToggleSp={() => engineRef.current?.toggleSpEnabled()}
          onSetFuelCenterOnly={() => engineRef.current?.setFuelLbs(CENTER_TANKS_FULL_LBS)}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onPlayClick={() => engineRef.current?.playSound('click')}
          splitView={mfdSplitView}
          onToggleSplitView={toggleMfdSplitView}
        />
      )}

      {/* Dedicated Separate Full-Screen MFD 7 EICAS Engine Panel */}
      {telemetry && mfd7Open && (
        <Mfd7EicasPanel
          data={telemetry}
          onClose={() => setMfd7Open(false)}
          onOpenMfd5={() => {
            setMfd7Open(false);
            setMfd5Open(true);
          }}
          onOpenMfd6={() => {
            setMfd7Open(false);
            setMfd6Open(true);
          }}
          onSetThrottle={(val) => engineRef.current?.setThrottle(val)}
          onSetNozzle={(deg) => engineRef.current?.setTargetNozzle(deg)}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onPlayClick={() => engineRef.current?.playSound('click')}
          onRefuelFull={() => engineRef.current?.refuelFull()}
          splitView={mfdSplitView}
          onToggleSplitView={toggleMfdSplitView}
        />
      )}

      {/* Keyboard Controls Quick Reference (on-demand popover) */}
      {showHelp && (
        <div className="fixed top-12 left-1/2 -translate-x-1/2 sm:left-auto sm:translate-x-0 sm:right-3 z-40 w-[300px] max-w-[calc(100vw-16px)] rounded-md bg-[#0b1118]/96 border border-slate-700 p-4 shadow-2xl">
          <div className="flex items-center justify-between pb-2 mb-2.5 border-b border-slate-800">
            <h2 className="font-display text-sm font-semibold text-white">
              Flight Controls
            </h2>
            <button
              type="button"
              onClick={() => setShowHelp(false)}
              className="text-slate-400 hover:text-white cursor-pointer"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="space-y-1.5 text-xs max-h-[60vh] overflow-y-auto pr-1">
            {[
              ['W / S · ↑ / ↓', 'Pitch / forward'],
              ['A / D · ← / →', 'Roll / lateral'],
              ['Z / X', 'Yaw (rudder)'],
              ['Shift / Ctrl', 'Throttle up / down'],
              ['Q / E', 'Nozzle angle (0°–95°)'],
              ['V / H', 'STOVL / Hover'],
              ['G / B / O', 'Gear / Airbrake / Bay'],
              ['C', 'Cycle camera'],
              ['1 – 6', 'Views: Front, Sides, Top, STOVL'],
              ['T / Space', '360° orbit spin (3D View)'],
              ['K', 'Test nozzle & surfaces'],
              ['L', 'Open / close LiftFan door'],
              ['J / Enter', 'Fire selected weapon'],
              ['N / M / P', 'Night vision / Audio / Pause'],
              ['+ / - / 0', 'Zoom in / out / 1.0×'],
              ['Drag / Pinch', 'Orbit view & zoom'],
            ].map(([key, desc]) => (
              <div key={key} className="flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] text-emerald-300 whitespace-nowrap">
                  {key}
                </span>
                <span className="text-slate-400 text-right">{desc}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Unified Bottom Dock: 3D View Bar -> PCD Panel -> Vertical Ordered Controls Bar */}
      {telemetry && (
        <div className="fixed bottom-0 left-1/2 -translate-x-1/2 z-20 flex flex-col items-stretch w-full max-w-[667px] px-1 sm:px-0">
          {/* Rotating 3D View & Side-View Preset Bar (shown in 3D View / orbit mode) */}
          {telemetry.cameraMode === 'orbit' && (
            <div className="mb-1 flex items-center gap-1 px-2 py-1 rounded-md bg-[#080d13]/94 border border-slate-700/85 shadow-xl w-full overflow-x-auto">
              <button
                type="button"
                onClick={() => engineRef.current?.toggleAutoRotate()}
                title="Toggle 360° auto-rotate (T / Space)"
                className={`flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  telemetry.autoRotate
                    ? 'bg-emerald-500/22 border-emerald-400/55 text-emerald-300'
                    : 'bg-[#0d141c] border-slate-700/70 text-slate-300 hover:text-white'
                }`}
              >
                <RotateCw
                  className={`w-3.5 h-3.5 ${telemetry.autoRotate ? 'animate-spin' : ''}`}
                  style={telemetry.autoRotate ? { animationDuration: '6s' } : undefined}
                />
                <span>{telemetry.autoRotate ? 'Spinning 360°' : 'Spin 360°'}</span>
              </button>

              <button
                type="button"
                onClick={() => engineRef.current?.toggleSurfaceTest()}
                title="Animate 3BSM nozzle, LiftFan, flaperons, stabilators, rudders, airbrakes and canopy (K)"
                className={`flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  telemetry.surfaceTest
                    ? 'bg-amber-500/25 border-amber-400/60 text-amber-200'
                    : 'bg-[#0d141c] border-slate-700/70 text-slate-300 hover:text-white'
                }`}
              >
                <Activity className="w-3.5 h-3.5" />
                <span>{telemetry.surfaceTest ? 'Stop test' : 'Test surfaces'}</span>
              </button>

              <button
                type="button"
                onClick={() => engineRef.current?.toggleLiftFanDoor()}
                title="Open or close dorsal LiftFan hatch and doors (L)"
                className={`flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  telemetry.liftFanOpen
                    ? 'bg-sky-500/25 border-sky-400/60 text-sky-200'
                    : 'bg-[#0d141c] border-slate-700/70 text-slate-300 hover:text-white'
                }`}
              >
                <Fan className="w-3.5 h-3.5" />
                <span>{telemetry.liftFanOpen ? 'Close LiftFan' : 'Open LiftFan'}</span>
              </button>

              <div className="w-px h-5 bg-slate-700/80 mx-0.5 shrink-0" aria-hidden="true" />

              {VIEW_PRESETS.map((p) => {
                const active = !telemetry.autoRotate && telemetry.cameraPreset === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => engineRef.current?.setCameraPreset(p.id)}
                    title={`${p.label} (${p.keyHint})`}
                    className={`px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-sky-500/25 border-sky-400/55 text-sky-200'
                        : 'bg-transparent border-transparent text-slate-300 hover:bg-slate-800/80 hover:text-white'
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}

              <div className="w-px h-5 bg-slate-700/80 mx-0.5 shrink-0" aria-hidden="true" />

              <div className="flex items-center gap-1.5 shrink-0 px-0.5">
                <button
                  type="button"
                  aria-label="Zoom out"
                  title="Zoom out (-)"
                  onClick={() => engineRef.current?.zoomOrbit(telemetry.orbitDist * 0.28)}
                  className="p-1 rounded text-slate-300 hover:text-white hover:bg-slate-800/80 transition-colors shrink-0 cursor-pointer"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <input
                  type="range"
                  aria-label="Zoom level"
                  min={0}
                  max={100}
                  step={1}
                  value={Math.round(
                    ((Math.log(ORBIT_MAX_DIST) -
                      Math.log(Math.max(ORBIT_MIN_DIST, Math.min(ORBIT_MAX_DIST, telemetry.orbitDist)))) /
                      (Math.log(ORBIT_MAX_DIST) - Math.log(ORBIT_MIN_DIST))) *
                      100
                  )}
                  onChange={(e) => {
                    const t = Number(e.target.value) / 100;
                    const dist = Math.exp(
                      Math.log(ORBIT_MAX_DIST) - t * (Math.log(ORBIT_MAX_DIST) - Math.log(ORBIT_MIN_DIST))
                    );
                    engineRef.current?.setOrbitDist(dist);
                  }}
                  className="cockpit-slider w-20 sm:w-24 cursor-pointer"
                />
                <button
                  type="button"
                  aria-label="Zoom in"
                  title="Zoom in (+)"
                  onClick={() => engineRef.current?.zoomOrbit(-telemetry.orbitDist * 0.22)}
                  className="p-1 rounded text-slate-300 hover:text-white hover:bg-slate-800/80 transition-colors shrink-0 cursor-pointer"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => engineRef.current?.setOrbitDist(ORBIT_DEFAULT_DIST)}
                  title="Reset zoom (0)"
                  className="font-mono text-[10.5px] tabular-nums text-emerald-300 hover:text-emerald-200 min-w-[34px] text-right cursor-pointer"
                >
                  {(ORBIT_DEFAULT_DIST / Math.max(ORBIT_MIN_DIST, telemetry.orbitDist)).toFixed(1)}×
                </button>
              </div>
            </div>
          )}

          {/* Touch-Friendly Flight Control Buttons */}
          {flightControlsOpen && (
            <FlightControlsBar
              data={telemetry}
              onClose={() => setFlightControlsOpen(false)}
              onVirtualControl={(key, val) => engineRef.current?.setVirtualInput(key, val)}
              onSetFlightMode={(mode) => engineRef.current?.setFlightMode(mode)}
              onToggleGear={() => engineRef.current?.toggleGear()}
              onToggleAirbrake={() => engineRef.current?.toggleAirbrake()}
              onToggleBay={() => engineRef.current?.toggleBay()}
              onToggleLiftFan={() => engineRef.current?.toggleLiftFanDoor()}
            />
          )}

          {/* Panoramic Cockpit Display (PCD) Panel */}
          <PcdPanel
            data={telemetry}
            collapsed={pcdCollapsed}
            onToggleCollapse={() => setPcdCollapsed((prev) => !prev)}
            onSetFlightMode={(mode) => engineRef.current?.setFlightMode(mode)}
            onSetThrottle={(val) => engineRef.current?.setThrottle(val)}
            onSetNozzle={(deg) => engineRef.current?.setTargetNozzle(deg)}
            onToggleGear={() => engineRef.current?.toggleGear()}
            onToggleAirbrake={() => engineRef.current?.toggleAirbrake()}
            onToggleBay={() => engineRef.current?.toggleBay()}
            onToggleDas={() => engineRef.current?.toggleDasNightMode()}
            onToggleMute={() => engineRef.current?.toggleMute()}
            onTogglePause={() => engineRef.current?.togglePause()}
            onSetRadarMode={(mode) => engineRef.current?.setRadarMode(mode)}
            onSetRadarRange={(nm) => engineRef.current?.setRadarRangeNm(nm)}
            onSetSelectedWeapon={(id) => engineRef.current?.setSelectedWeapon(id)}
            onToggleMasterArm={() => engineRef.current?.toggleMasterArm()}
            onCycleDeliveryMode={() => engineRef.current?.cycleDeliveryMode()}
            onDispenseChaff={() => engineRef.current?.dispenseChaff()}
            onDispenseFlare={() => engineRef.current?.dispenseFlare()}
            onSetSelectedTrack={(id) => engineRef.current?.setSelectedTrack(id)}
            onAckAnnunciators={() => engineRef.current?.acknowledgeAnnunciators()}
            onVirtualControl={(key, val) => engineRef.current?.setVirtualInput(key, val)}
            selectedWeaponIds={selectedWeaponIds}
            onToggleSelectedWeaponId={toggleSelectedWeaponId}
            onClearSelectedWeaponIds={() => setSelectedWeaponIds([])}
            onFireStation={(id, keepLoaded) => engineRef.current?.fireWeaponStation(id, keepLoaded)}
            onBombLaunchedForFlir={handleBombLaunchedForFlir}
            onFireGun={() => engineRef.current?.fireGunBurst()}
            onRearm={() => engineRef.current?.rearmWeapons()}
            flirStoreRef={flirStoreRef}
            flirImpactNotice={flirImpactNotice}
            onLockChange={handleFlirLockChange}
            onPlaySound={(type) => {
              engineRef.current?.playSound(type);
              if (type === 'explosion') {
                engineRef.current?.triggerCameraShake(0.65);
              }
            }}
            onDumpFuelStep={(amountLbs) => engineRef.current?.dumpFuelStep(amountLbs)}
            onRefuelFull={() => engineRef.current?.refuelFull()}
            onTriggerBingoAlert={() => engineRef.current?.triggerBingoAlert()}
            onSetFuelDumping={handleSetFuelDumping}
            onToggleLiftFan={() => engineRef.current?.toggleLiftFanDoor()}
            onToggleSp={() => engineRef.current?.toggleSpEnabled()}
            onSetFuelCenterOnly={() => engineRef.current?.setFuelLbs(CENTER_TANKS_FULL_LBS)}
            onOpenFullMfd={(tab) => {
              setMfd3Open(tab === 'mfd3');
              setMfd4Open(tab === 'mfd4');
              setMfd5Open(tab === 'mfd5');
              setMfd6Open(tab === 'mfd6');
              setMfd7Open(tab === 'mfd7');
            }}
          />

          {/* Ordered Vertical Control Panel Directly Below PCD (fits cleanly on mobile screens) */}
          <nav
            aria-label="Main controls"
            className="w-full bg-[#080d13]/96 border-2 border-t border-[#1b3a44] border-b-0 shadow-2xl overflow-hidden"
          >
            {/* Compact Header / Toggle */}
            <div className="flex items-center justify-between px-3 py-1.5 bg-[#0a121b] border-b border-slate-800/80">
              <span className="font-display text-xs sm:text-sm font-bold tracking-wide text-slate-100 whitespace-nowrap">
                F-35B Lightning II
              </span>
              <button
                type="button"
                onClick={() => setControlsCollapsed((prev) => !prev)}
                className="flex items-center gap-1 text-[10.5px] font-mono text-cyan-300 hover:text-emerald-300 cursor-pointer"
                aria-label={controlsCollapsed ? 'Show controls' : 'Hide controls'}
              >
                {controlsCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                <span>{controlsCollapsed ? 'Show menu' : 'Hide menu'}</span>
              </button>
            </div>

            {!controlsCollapsed && (
              <div className="flex flex-col gap-1.5 p-2 max-h-[42vh] overflow-y-auto">
                {/* Row 1: Scenarios */}
                <div className="flex flex-col gap-1">
                  <span className="font-mono text-[9.5px] uppercase tracking-wider text-slate-400 px-0.5">
                    Scenario
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1">
                    {SCENARIO_ORDER.map((id) => {
                      const active = activeScenario === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => handleScenario(id)}
                          className={`px-2 py-1.5 text-[11px] font-medium rounded border transition-colors text-center truncate cursor-pointer ${
                            active
                              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/50'
                              : 'bg-[#0d141c] text-slate-300 hover:text-white border-slate-700/75 hover:bg-slate-800/70'
                          }`}
                        >
                          {SCENARIO_LABELS[id].title}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Row 2: Camera Modes */}
                <div className="flex flex-col gap-1">
                  <span className="font-mono text-[9.5px] uppercase tracking-wider text-slate-400 px-0.5">
                    Camera
                  </span>
                  <div
                    role="group"
                    aria-label="Camera mode"
                    className="grid grid-cols-3 gap-1"
                  >
                    {CAMERA_MODES.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => engineRef.current?.setCameraMode(m.id)}
                        className={`px-2 py-1.5 text-[11px] font-medium rounded border transition-colors text-center cursor-pointer ${
                          telemetry.cameraMode === m.id
                            ? 'bg-sky-500/25 text-sky-200 border-sky-400/55'
                            : 'bg-[#0d141c] text-slate-300 hover:text-white border-slate-700/75'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Row 3: Time of Day */}
                <div className="flex flex-col gap-1">
                  <span className="font-mono text-[9.5px] uppercase tracking-wider text-slate-400 px-0.5">
                    Lighting
                  </span>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { id: 'day', icon: <Sun className="w-3.5 h-3.5" />, label: 'Day' },
                        { id: 'sunset', icon: <Sunset className="w-3.5 h-3.5" />, label: 'Sunset' },
                        { id: 'night', icon: <Moon className="w-3.5 h-3.5" />, label: 'Night' },
                      ] as const
                    ).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleTimeOfDay(item.id)}
                        className={`flex items-center justify-center gap-1.5 px-2 py-1.5 rounded border text-[11px] font-medium transition-colors cursor-pointer ${
                          telemetry.timeOfDay === item.id
                            ? 'bg-amber-500/25 text-amber-300 border-amber-400/55'
                            : 'bg-[#0d141c] text-slate-300 hover:text-white border-slate-700/75'
                        }`}
                      >
                        {item.icon}
                        <span>{item.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Row 4: Systems (Flight, MFD 3, MFD 4, MFD 5, MFD 6, Pause, Help, Download .GLB) */}
                <div className="flex flex-col gap-1">
                  <span className="font-mono text-[9.5px] uppercase tracking-wider text-slate-400 px-0.5">
                    Systems
                  </span>
                  <div className="grid grid-cols-3 sm:grid-cols-9 gap-1">
                    <button
                      type="button"
                      onClick={() => setFlightControlsOpen((prev) => !prev)}
                      aria-label="Show or hide flight controls"
                      className={`flex items-center justify-center gap-1 px-2 py-1.5 rounded border text-[11px] font-medium transition-colors cursor-pointer ${
                        flightControlsOpen
                          ? 'border-emerald-400/55 bg-emerald-500/20 text-emerald-300'
                          : 'border-slate-700/75 bg-[#0d141c] text-slate-300 hover:text-white'
                      }`}
                    >
                      <Gamepad2 className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">Flight</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setMfd3Open((prev) => !prev)}
                      aria-label="Show or hide MFD 3 Weapons touch panel"
                      className={`flex items-center justify-center gap-1 px-2 py-1.5 rounded border text-[11px] font-medium transition-colors cursor-pointer ${
                        mfd3Open
                          ? 'border-emerald-400/55 bg-emerald-500/20 text-emerald-300'
                          : 'border-slate-700/75 bg-[#0d141c] text-slate-300 hover:text-white'
                      }`}
                    >
                      <Shield className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">MFD 3</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setMfd4Open((prev) => !prev)}
                      aria-label="Open MFD 4 FLIR display"
                      className={`flex items-center justify-center gap-1 px-2 py-1.5 rounded border text-[11px] font-medium transition-colors cursor-pointer ${
                        mfd4Open
                          ? 'border-emerald-400/55 bg-emerald-500/20 text-emerald-300'
                          : 'border-slate-700/75 bg-[#0d141c] text-slate-300 hover:text-white'
                      }`}
                    >
                      <Eye className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">MFD 4</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setMfd5Open((prev) => !prev)}
                      aria-label="Open MFD 5 Fuel display"
                      className={`flex items-center justify-center gap-1 px-2 py-1.5 rounded border text-[11px] font-medium transition-colors cursor-pointer ${
                        mfd5Open
                          ? 'border-emerald-400/55 bg-emerald-500/20 text-emerald-300'
                          : telemetry.fuelLbs <= 3000
                          ? 'border-red-400/75 bg-red-950/60 text-red-300 animate-pulse'
                          : 'border-slate-700/75 bg-[#0d141c] text-slate-300 hover:text-white'
                      }`}
                    >
                      <Fuel className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">MFD 5</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setMfd6Open((prev) => !prev)}
                      aria-label="Open MFD 6 STOVL display"
                      className={`flex items-center justify-center gap-1 px-2 py-1.5 rounded border text-[11px] font-medium transition-colors cursor-pointer ${
                        mfd6Open || isCenterTanksOnlyFull(telemetry.fuelLbs)
                          ? 'border-emerald-400/65 bg-emerald-500/20 text-emerald-300'
                          : 'border-slate-700/75 bg-[#0d141c] text-slate-300 hover:text-white'
                      }`}
                    >
                      <Crosshair className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">MFD 6</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setMfd7Open((prev) => !prev)}
                      aria-label="Open MFD 7 EICAS Engine display"
                      className={`flex items-center justify-center gap-1 px-2 py-1.5 rounded border text-[11px] font-medium transition-colors cursor-pointer ${
                        mfd7Open
                          ? 'border-emerald-400/65 bg-emerald-500/20 text-emerald-300'
                          : telemetry.fuelFlameout || telemetry.fuelLbs <= 1
                          ? 'border-red-400/75 bg-red-950/60 text-red-300 animate-pulse'
                          : 'border-slate-700/75 bg-[#0d141c] text-slate-300 hover:text-white'
                      }`}
                    >
                      <Gauge className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">MFD 7</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => engineRef.current?.togglePause()}
                      aria-label={telemetry.paused ? 'Resume' : 'Pause'}
                      className={`flex items-center justify-center gap-1 px-2 py-1.5 rounded border text-[11px] font-medium transition-colors cursor-pointer ${
                        telemetry.paused
                          ? 'border-amber-400/55 bg-amber-500/20 text-amber-300'
                          : 'border-slate-700/75 bg-[#0d141c] text-slate-300 hover:text-white'
                      }`}
                    >
                      {telemetry.paused ? (
                        <Play className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <Pause className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>{telemetry.paused ? 'Resume' : 'Pause'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowHelp((prev) => !prev)}
                      aria-label="Keyboard controls"
                      className={`flex items-center justify-center gap-1 px-2 py-1.5 rounded border text-[11px] font-medium transition-colors cursor-pointer ${
                        showHelp
                          ? 'border-emerald-400/55 bg-emerald-500/20 text-emerald-300'
                          : 'border-slate-700/75 bg-[#0d141c] text-slate-300 hover:text-white'
                      }`}
                    >
                      <HelpCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>Help</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleDownloadGlb}
                      disabled={downloadState === 'loading'}
                      aria-label="Download F-35B 3D model (.glb)"
                      title="Download f35b-vtol.glb to device (3.1 MB)"
                      className={`flex items-center justify-center gap-1 px-2 py-1.5 rounded border text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-70 ${
                        downloadState === 'done'
                          ? 'border-emerald-400/55 bg-emerald-500/20 text-emerald-300'
                          : downloadState === 'error'
                          ? 'border-rose-400/55 bg-rose-500/20 text-rose-300'
                          : 'border-sky-500/45 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25 hover:text-white'
                      }`}
                    >
                      {downloadState === 'loading' ? (
                        <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
                      ) : downloadState === 'done' ? (
                        <Check className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <Download className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span className="truncate">
                        {downloadState === 'loading'
                          ? 'Saving…'
                          : downloadState === 'done'
                          ? 'Saved'
                          : downloadState === 'error'
                          ? 'Retry'
                          : 'Download .GLB'}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </nav>
        </div>
      )}
    </div>
  );
}
