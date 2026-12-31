import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Fan,
  Gamepad2,
  Minus,
  Plus,
  RotateCcw,
  RotateCw,
  X,
} from 'lucide-react';
import { ControlInputs, FlightMode, TelemetrySnapshot } from '../sim/types';

interface FlightControlsBarProps {
  data: TelemetrySnapshot;
  onClose: () => void;
  onVirtualControl: (key: keyof ControlInputs, value: number) => void;
  onSetFlightMode: (mode: FlightMode) => void;
  onToggleGear: () => void;
  onToggleAirbrake: () => void;
  onToggleBay: () => void;
  onToggleLiftFan: () => void;
}

interface HoldButtonProps {
  controlKey: keyof ControlInputs;
  value: number;
  label: string;
  title?: string;
  className?: string;
  disabled?: boolean;
  onHold: (key: keyof ControlInputs, val: number) => void;
  onRelease: (key: keyof ControlInputs) => void;
  children: React.ReactNode;
}

const HoldButton: React.FC<HoldButtonProps> = ({
  controlKey,
  value,
  label,
  title,
  className = '',
  disabled = false,
  onHold,
  onRelease,
  children,
}) => {
  const [pressed, setPressed] = useState(false);
  const pressedRef = useRef(false);

  const start = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (disabled) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if synthetic event lacks pointer capture support
    }
    if (!pressedRef.current) {
      pressedRef.current = true;
      setPressed(true);
      onHold(controlKey, value);
    }
  };

  const end = () => {
    if (!pressedRef.current) return;
    pressedRef.current = false;
    setPressed(false);
    onRelease(controlKey);
  };

  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={label}
      title={title ?? label}
      aria-pressed={pressed && !disabled}
      onPointerDown={start}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onContextMenu={(e) => e.preventDefault()}
      className={`select-none touch-none flex items-center justify-center rounded border transition-colors ${
        disabled
          ? 'bg-[#090e14] border-slate-800/80 text-slate-600 opacity-50 cursor-not-allowed'
          : pressed
          ? 'bg-emerald-500/35 border-emerald-300 text-white cursor-pointer'
          : 'bg-[#0d141c] border-slate-700/80 text-slate-200 hover:bg-slate-800/80 hover:text-white cursor-pointer'
      } ${className}`}
    >
      {children}
    </button>
  );
};

export const FlightControlsBar: React.FC<FlightControlsBarProps> = ({
  data,
  onClose,
  onVirtualControl,
  onSetFlightMode,
  onToggleGear,
  onToggleAirbrake,
  onToggleBay,
  onToggleLiftFan,
}) => {
  const [minimized, setMinimized] = useState(false);
  const activeKeysRef = useRef<Set<keyof ControlInputs>>(new Set());

  const handleHold = (key: keyof ControlInputs, val: number) => {
    activeKeysRef.current.add(key);
    onVirtualControl(key, val);
  };

  const handleRelease = (key: keyof ControlInputs) => {
    activeKeysRef.current.delete(key);
    onVirtualControl(key, 0);
  };

  // Safety cleanup: release all held flight inputs when unmounted or minimized
  const releaseAll = () => {
    for (const key of activeKeysRef.current) {
      onVirtualControl(key, 0);
    }
    activeKeysRef.current.clear();
  };

  useEffect(() => {
    return () => releaseAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const modes: Array<{ id: FlightMode; label: string }> = [
    { id: 'CTOL', label: 'CTOL' },
    { id: 'STOVL', label: 'STOVL' },
    { id: 'HOVER', label: 'HOVER' },
  ];

  const isHover = data.flightMode === 'HOVER';

  // Ensure any held manual throttle input is released immediately upon entering HOVER
  useEffect(() => {
    if (isHover && activeKeysRef.current.has('throttleDelta')) {
      activeKeysRef.current.delete('throttleDelta');
      onVirtualControl('throttleDelta', 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHover]);

  const throttlePct = Math.round(data.throttle * 100);
  const nozzleDeg = Math.round(data.nozzleDeg);

  return (
    <section
      aria-label="Flight control buttons"
      className="mb-1 w-full rounded-md bg-[#080d13]/95 border border-[#1b3a44] shadow-xl overflow-hidden select-none"
    >
      {/* Compact Header */}
      <div className="flex items-center justify-between px-2.5 py-1 bg-[#0a121b] border-b border-slate-800/80">
        <div className="flex items-center gap-1.5 min-w-0">
          <Gamepad2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className="font-mono text-[10.5px] font-bold tracking-wider text-cyan-200 uppercase truncate">
            Flight Controls
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (!minimized) releaseAll();
              setMinimized((prev) => !prev);
            }}
            aria-label={minimized ? 'Expand flight controls' : 'Minimize flight controls'}
            className="flex items-center gap-0.5 text-[10px] font-mono text-cyan-300 hover:text-emerald-300 cursor-pointer"
          >
            {minimized ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            <span>{minimized ? 'Open' : 'Min'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              releaseAll();
              onClose();
            }}
            aria-label="Hide flight controls"
            className="text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {!minimized && (
        <div className="flex flex-col gap-1.5 p-1.5 sm:p-2">
          {/* Row 1: Pitch / Roll / Yaw Hold-to-Steer Buttons */}
          <div className="grid grid-cols-6 gap-1">
            <HoldButton
              controlKey="pitch"
              value={-1}
              label={isHover ? 'Climb up' : 'Pitch down / forward'}
              title={isHover ? 'Climb up (↑ / W)' : 'Nose down / Forward (W / ↑)'}
              onHold={handleHold}
              onRelease={handleRelease}
              className="h-8 gap-0.5 text-[10px] font-mono font-bold"
            >
              <ArrowUp className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">{isHover ? 'UP' : 'FWD'}</span>
            </HoldButton>

            <HoldButton
              controlKey="pitch"
              value={1}
              label={isHover ? 'Descend down' : 'Pitch up / back'}
              title={isHover ? 'Descend down (↓ / S)' : 'Nose up / Back (S / ↓)'}
              onHold={handleHold}
              onRelease={handleRelease}
              className="h-8 gap-0.5 text-[10px] font-mono font-bold"
            >
              <ArrowDown className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">{isHover ? 'DN' : 'AFT'}</span>
            </HoldButton>

            <HoldButton
              controlKey="roll"
              value={-1}
              label="Roll left"
              title="Roll left (A / ←)"
              onHold={handleHold}
              onRelease={handleRelease}
              className="h-8 gap-0.5 text-[10px] font-mono font-bold"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">L</span>
            </HoldButton>

            <HoldButton
              controlKey="roll"
              value={1}
              label="Roll right"
              title="Roll right (D / →)"
              onHold={handleHold}
              onRelease={handleRelease}
              className="h-8 gap-0.5 text-[10px] font-mono font-bold"
            >
              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">R</span>
            </HoldButton>

            <HoldButton
              controlKey="yaw"
              value={-1}
              label="Yaw left"
              title="Rudder left (Z)"
              onHold={handleHold}
              onRelease={handleRelease}
              className="h-8 gap-0.5 text-[10px] font-mono font-bold"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Y.L</span>
            </HoldButton>

            <HoldButton
              controlKey="yaw"
              value={1}
              label="Yaw right"
              title="Rudder right (X)"
              onHold={handleHold}
              onRelease={handleRelease}
              className="h-8 gap-0.5 text-[10px] font-mono font-bold"
            >
              <RotateCw className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Y.R</span>
            </HoldButton>
          </div>

          {/* Row 2: Throttle & Nozzle Vectoring Controls */}
          <div className="grid grid-cols-2 gap-1.5">
            <div className="grid grid-cols-[32px_1fr_32px] gap-1 items-center">
              <HoldButton
                controlKey="throttleDelta"
                value={-1}
                disabled={isHover}
                label={isHover ? 'Throttle locked in hover' : 'Decrease throttle'}
                title={isHover ? 'Throttle inactive in HOVER · Use ↓ to descend' : 'Decrease throttle (Ctrl / F)'}
                onHold={handleHold}
                onRelease={handleRelease}
                className="h-7"
              >
                <Minus className="w-3.5 h-3.5" />
              </HoldButton>
              <div
                className={`h-7 rounded border flex items-center justify-center gap-1 font-mono text-[10.5px] tabular-nums ${
                  isHover
                    ? 'border-amber-500/40 bg-[#120e07]/85'
                    : 'border-slate-800 bg-black/75'
                }`}
              >
                <span className="text-slate-400 text-[9px]">{isHover ? 'THR·LOCK' : 'THR'}</span>
                <span
                  className={
                    isHover
                      ? 'text-amber-300/80 font-bold'
                      : data.afterburner
                      ? 'text-amber-300 font-bold'
                      : 'text-emerald-300 font-bold'
                  }
                >
                  {throttlePct}%
                </span>
              </div>
              <HoldButton
                controlKey="throttleDelta"
                value={1}
                disabled={isHover}
                label={isHover ? 'Throttle locked in hover' : 'Increase throttle'}
                title={isHover ? 'Throttle inactive in HOVER · Use ↑ to climb' : 'Increase throttle (Shift / R)'}
                onHold={handleHold}
                onRelease={handleRelease}
                className="h-7"
              >
                <Plus className="w-3.5 h-3.5" />
              </HoldButton>
            </div>

            <div className="grid grid-cols-[32px_1fr_32px] gap-1 items-center">
              <HoldButton
                controlKey="nozzleDelta"
                value={-1}
                label="Tilt nozzle toward 0 degrees"
                title="Nozzle aft (Q)"
                onHold={handleHold}
                onRelease={handleRelease}
                className="h-7"
              >
                <Minus className="w-3.5 h-3.5" />
              </HoldButton>
              <div className="h-7 rounded border border-slate-800 bg-black/75 flex items-center justify-center gap-1 font-mono text-[10.5px] tabular-nums">
                <span className="text-slate-400 text-[9px]">NOZ</span>
                <span className="text-sky-300 font-bold">{nozzleDeg}°</span>
              </div>
              <HoldButton
                controlKey="nozzleDelta"
                value={1}
                label="Tilt nozzle toward 95 degrees"
                title="Nozzle down / VTOL (E)"
                onHold={handleHold}
                onRelease={handleRelease}
                className="h-7"
              >
                <Plus className="w-3.5 h-3.5" />
              </HoldButton>
            </div>
          </div>

          {/* Row 3: Flight Modes & Quick Aircraft Surfaces */}
          <div className="grid grid-cols-7 gap-1">
            {modes.map((m) => {
              const active = data.flightMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onSetFlightMode(m.id)}
                  className={`h-7 px-0.5 rounded border font-mono text-[9.5px] sm:text-[10px] font-bold transition-colors cursor-pointer touch-manipulation truncate ${
                    active
                      ? 'bg-emerald-500/25 border-emerald-400/60 text-emerald-300'
                      : 'bg-[#0d141c] border-slate-700/75 text-slate-300 hover:text-white'
                  }`}
                >
                  {m.label}
                </button>
              );
            })}

            <button
              type="button"
              onClick={onToggleGear}
              title="Toggle landing gear (G)"
              className={`h-7 px-0.5 rounded border font-mono text-[9.5px] sm:text-[10px] font-bold transition-colors cursor-pointer touch-manipulation truncate ${
                data.gearDown
                  ? 'bg-amber-500/22 border-amber-400/60 text-amber-200'
                  : 'bg-[#0d141c] border-slate-700/75 text-slate-400 hover:text-white'
              }`}
            >
              GEAR
            </button>

            <button
              type="button"
              onClick={onToggleAirbrake}
              title="Toggle airbrake (B)"
              className={`h-7 px-0.5 rounded border font-mono text-[9.5px] sm:text-[10px] font-bold transition-colors cursor-pointer touch-manipulation truncate ${
                data.airbrake
                  ? 'bg-amber-500/25 border-amber-400/60 text-amber-200'
                  : 'bg-[#0d141c] border-slate-700/75 text-slate-400 hover:text-white'
              }`}
            >
              BRK
            </button>

            <button
              type="button"
              onClick={onToggleBay}
              title="Toggle weapons bay (O)"
              className={`h-7 px-0.5 rounded border font-mono text-[9.5px] sm:text-[10px] font-bold transition-colors cursor-pointer touch-manipulation truncate ${
                data.bayOpen
                  ? 'bg-red-500/25 border-red-400/60 text-red-200'
                  : 'bg-[#0d141c] border-slate-700/75 text-slate-400 hover:text-white'
              }`}
            >
              BAY
            </button>

            <button
              type="button"
              onClick={onToggleLiftFan}
              title="Open / close LiftFan door (L)"
              aria-label="Open or close LiftFan"
              className={`h-7 px-0.5 rounded border font-mono text-[9.5px] sm:text-[10px] font-bold transition-colors cursor-pointer touch-manipulation flex items-center justify-center gap-0.5 truncate ${
                data.liftFanOpen
                  ? 'bg-sky-500/25 border-sky-400/60 text-sky-200'
                  : 'bg-[#0d141c] border-slate-700/75 text-slate-400 hover:text-white'
              }`}
            >
              <Fan className="w-3 h-3 shrink-0" />
              <span className="hidden sm:inline">FAN</span>
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
