import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Crosshair, Eye, Lock, RotateCcw, Shield, Unlock, Volume2, VolumeX } from 'lucide-react';
import { TelemetrySnapshot } from '../sim/types';
import {
  BOMB_FLIGHT_MS,
  CENTER_STATION_ID,
  FlirPolarity,
  FlirSharedState,
  GroundTarget,
  ExplosionState,
  createInitialFlirTargets,
  makeFlirExplosion,
} from '../sim/flirStore';

interface Mfd4FlirPanelProps {
  data: TelemetrySnapshot;
  flirStoreRef: React.MutableRefObject<FlirSharedState>;
  onOpenMfd3: () => void;
  onClose: () => void;
  onToggleMasterArm: () => void;
  onToggleMute?: () => void;
  onPlaySound: (type: 'click' | 'lock' | 'explosion' | 'warning' | 'bomb') => void;
  onLockChange?: (id: string | null) => void;
  splitView?: boolean;
  onToggleSplitView?: () => void;
  embedded?: boolean;
}

const POLARITY_ORDER: FlirPolarity[] = ['WHOT', 'BHOT', 'NVG'];
const ZOOM_LEVELS = [1, 2, 4] as const;

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

export const Mfd4FlirPanel: React.FC<Mfd4FlirPanelProps> = ({
  data,
  flirStoreRef,
  onOpenMfd3,
  onClose,
  onToggleMasterArm,
  onToggleMute,
  onPlaySound,
  onLockChange,
  splitView = false,
  onToggleSplitView,
  embedded = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const shakeRef = useRef(0);
  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    camStartX: number;
    camStartY: number;
  }>({
    active: false,
    moved: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    camStartX: 0,
    camStartY: 0,
  });

  const [polarity, setPolarity] = useState<FlirPolarity>(flirStoreRef.current.polarity);
  const [zoomIdx, setZoomIdx] = useState<number>(flirStoreRef.current.zoomIdx);
  const [selectedId, setSelectedId] = useState<string | null>(flirStoreRef.current.selectedId);
  const [lockedId, setLockedId] = useState<string | null>(flirStoreRef.current.lockedId);
  const [localNotice, setLocalNotice] = useState<{ text: string; tone: 'info' | 'good' | 'warn' } | null>(null);
  const [uiTick, setUiTick] = useState(0); // gentle ~100ms clock for countdown text

  // Keep refs & shared store synced for 60fps canvas loop and across MFD switches
  const headingRef = useRef<number>(data.headingDeg);
  const altRef = useRef<number>(data.altitudeFt);
  const onPlaySoundRef = useRef(onPlaySound);

  flirStoreRef.current.polarity = polarity;
  flirStoreRef.current.zoomIdx = zoomIdx;
  flirStoreRef.current.selectedId = selectedId;
  flirStoreRef.current.lockedId = lockedId;
  headingRef.current = data.headingDeg;

  const onLockChangeRef = useRef(onLockChange);
  onLockChangeRef.current = onLockChange;

  useEffect(() => {
    onLockChangeRef.current?.(lockedId);
  }, [lockedId]);
  altRef.current = data.altitudeFt;
  onPlaySoundRef.current = onPlaySound;

  const showNotice = useCallback((text: string, tone: 'info' | 'good' | 'warn') => {
    setLocalNotice({ text, tone });
  }, []);

  // Auto-clear local notice after 3.2s
  useEffect(() => {
    if (!localNotice) return;
    const t = window.setTimeout(() => setLocalNotice(null), 3200);
    return () => window.clearTimeout(t);
  }, [localNotice]);

  // Escape key closes MFD 4 back to cockpit
  useEffect(() => {
    if (embedded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, embedded]);

  // Coordinate transform helpers matching canvas rendering
  const getViewTransform = (w: number, h: number) => {
    const zoom = ZOOM_LEVELS[flirStoreRef.current.zoomIdx];
    const scale = Math.min(w, h) * 0.48 * zoom;
    return { scale, cx: w * 0.5, cy: h * 0.5 };
  };

  const worldToScreen = (wx: number, wy: number, w: number, h: number) => {
    const { scale, cx, cy } = getViewTransform(w, h);
    const cam = flirStoreRef.current.cam;
    return {
      sx: cx + (wx - cam.x) * scale,
      sy: cy + (wy - cam.y) * scale,
      scale,
    };
  };

  const screenToWorld = (sx: number, sy: number, w: number, h: number) => {
    const { scale, cx, cy } = getViewTransform(w, h);
    const cam = flirStoreRef.current.cam;
    return {
      wx: cam.x + (sx - cx) / scale,
      wy: cam.y + (sy - cy) / scale,
    };
  };

  // Main 60fps FLIR canvas simulation + rendering loop
  useEffect(() => {
    let rafId = 0;
    let lastMs = performance.now();
    let lastUiSyncMs = 0;

    const terrainBlobs = Array.from({ length: 28 }, (_, i) => {
      const seed = (i + 1) * 1.6180339;
      return {
        x: Math.sin(seed * 7.3) * 0.95,
        y: Math.cos(seed * 5.1) * 0.95,
        rx: 0.14 + (i % 5) * 0.045,
        ry: 0.1 + ((i * 3) % 4) * 0.04,
        rot: seed * 2.1,
        shade: (i % 2 === 0 ? 1 : -1) * (0.04 + (i % 3) * 0.025),
      };
    });

    const getPalette = (pol: FlirPolarity) => {
      if (pol === 'BHOT') {
        return {
          bg: '#d7dfe3',
          terrainLo: '#bec8cd',
          terrainHi: '#e6edf0',
          road: '#8f9ba2',
          roadMark: '#cbd5da',
          compound: '#b7c2c8',
          contour: 'rgba(65, 78, 86, 0.22)',
          grid: 'rgba(30, 44, 52, 0.14)',
          hot: '#05080a',
          warm: '#1e272d',
          mid: '#4a5760',
          edge: 'rgba(255, 255, 255, 0.85)',
          hud: '#071117',
          hudStroke: 'rgba(255, 255, 255, 0.82)',
          hudAccent: '#005b3e',
          lock: '#b30c0c',
          crater: '#1b2126',
          scanAlpha: 0.018,
        };
      }
      if (pol === 'NVG') {
        return {
          bg: '#041209',
          terrainLo: '#071c10',
          terrainHi: '#0e321d',
          road: '#1a492b',
          roadMark: '#2f7a4a',
          compound: '#0b2917',
          contour: 'rgba(72, 224, 128, 0.18)',
          grid: 'rgba(92, 255, 150, 0.11)',
          hot: '#eafff0',
          warm: '#6dff9f',
          mid: '#28a956',
          edge: 'rgba(0, 12, 5, 0.92)',
          hud: '#78ffaa',
          hudStroke: 'rgba(0, 10, 4, 0.92)',
          hudAccent: '#e2ffeb',
          lock: '#ffe04d',
          crater: '#020704',
          scanAlpha: 0.032,
        };
      }
      return {
        bg: '#0e1419',
        terrainLo: '#0a0f14',
        terrainHi: '#1d2730',
        road: '#2f3d48',
        roadMark: '#4b5e6d',
        compound: '#161f27',
        contour: 'rgba(130, 162, 186, 0.16)',
        grid: 'rgba(155, 195, 220, 0.09)',
        hot: '#ffffff',
        warm: '#c2d4e2',
        mid: '#647989',
        edge: 'rgba(0, 0, 0, 0.92)',
        hud: '#ecfff4',
        hudStroke: 'rgba(0, 0, 0, 0.92)',
        hudAccent: '#39ff14',
        lock: '#ff3333',
        crater: '#05080b',
        scanAlpha: 0.028,
      };
    };

    const drawTargetShape = (
      ctx: CanvasRenderingContext2D,
      t: GroundTarget,
      sx: number,
      sy: number,
      scale: number,
      nowMs: number,
      pal: ReturnType<typeof getPalette>
    ) => {
      const s = Math.max(9.5, scale * 0.038);

      ctx.save();
      ctx.translate(sx, sy);

      if (t.destroyed) {
        ctx.fillStyle = pal.crater;
        ctx.strokeStyle = pal.mid;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.ellipse(0, 0, s * 1.12, s * 0.86, 0.25, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(-s * 0.52, -s * 0.24);
        ctx.lineTo(s * 0.44, s * 0.34);
        ctx.moveTo(-s * 0.34, s * 0.42);
        ctx.lineTo(s * 0.52, -s * 0.38);
        ctx.stroke();
        ctx.restore();
        return;
      }

      // Crisp micro-contrast outline halo (replaces soft muddy circular haze)
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      if (t.kind === 'convoy') {
        for (const off of [-s * 1.18, 0, s * 1.18]) {
          ctx.fillStyle = pal.edge;
          ctx.fillRect(off - s * 0.44, -s * 0.32, s * 0.88, s * 0.64);
          ctx.fillStyle = pal.hot;
          ctx.fillRect(off - s * 0.38, -s * 0.26, s * 0.76, s * 0.52);
          ctx.fillStyle = pal.warm;
          ctx.fillRect(off - s * 0.22, -s * 0.16, s * 0.36, s * 0.32);
          // Hot engine cab core
          ctx.fillStyle = pal.bg;
          ctx.fillRect(off + s * 0.16, -s * 0.12, s * 0.12, s * 0.24);
        }
      } else if (t.kind === 'sam') {
        ctx.fillStyle = pal.edge;
        ctx.beginPath();
        ctx.moveTo(0, -s * 1.02);
        ctx.lineTo(s * 1.02, 0);
        ctx.lineTo(0, s * 1.02);
        ctx.lineTo(-s * 1.02, 0);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = pal.hot;
        ctx.beginPath();
        ctx.moveTo(0, -s * 0.88);
        ctx.lineTo(s * 0.88, 0);
        ctx.lineTo(0, s * 0.88);
        ctx.lineTo(-s * 0.88, 0);
        ctx.closePath();
        ctx.fill();

        // Twin missile launch rails
        ctx.strokeStyle = pal.edge;
        ctx.lineWidth = Math.max(1.8, s * 0.16);
        ctx.beginPath();
        ctx.moveTo(-s * 0.48, -s * 0.28);
        ctx.lineTo(s * 0.48, s * 0.28);
        ctx.moveTo(-s * 0.24, -s * 0.52);
        ctx.lineTo(s * 0.24, -s * 0.04);
        ctx.stroke();
      } else if (t.kind === 'fuel') {
        for (const ox of [-s * 0.48, s * 0.48]) {
          ctx.fillStyle = pal.edge;
          ctx.beginPath();
          ctx.arc(ox, 0, s * 0.52, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = pal.hot;
          ctx.beginPath();
          ctx.arc(ox, 0, s * 0.45, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = pal.mid;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(ox, 0, s * 0.26, 0, Math.PI * 2);
          ctx.stroke();
        }
        // Linking manifold pipe
        ctx.strokeStyle = pal.warm;
        ctx.lineWidth = Math.max(1.6, s * 0.16);
        ctx.beginPath();
        ctx.moveTo(-s * 0.48, 0);
        ctx.lineTo(s * 0.48, 0);
        ctx.stroke();
      } else if (t.kind === 'radar') {
        ctx.fillStyle = pal.edge;
        ctx.beginPath();
        ctx.arc(0, 0, s * 0.54, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = pal.hot;
        ctx.beginPath();
        ctx.arc(0, 0, s * 0.44, 0, Math.PI * 2);
        ctx.fill();
        ctx.rotate(nowMs * 0.0022);
        ctx.strokeStyle = pal.edge;
        ctx.lineWidth = Math.max(3.6, s * 0.34);
        ctx.beginPath();
        ctx.moveTo(-s * 1.12, 0);
        ctx.lineTo(s * 1.12, 0);
        ctx.stroke();
        ctx.strokeStyle = pal.hot;
        ctx.lineWidth = Math.max(2, s * 0.2);
        ctx.beginPath();
        ctx.moveTo(-s * 1.06, 0);
        ctx.lineTo(s * 1.06, 0);
        ctx.stroke();
      } else if (t.kind === 'hangar') {
        ctx.fillStyle = pal.edge;
        ctx.fillRect(-s * 1.04, -s * 0.66, s * 2.08, s * 1.32);
        ctx.fillStyle = pal.hot;
        ctx.fillRect(-s * 0.96, -s * 0.58, s * 1.92, s * 1.16);
        // Sharp structural roof ridge & cross ribs
        ctx.strokeStyle = pal.edge;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(-s * 0.96, 0);
        ctx.lineTo(s * 0.96, 0);
        for (const rx of [-s * 0.48, 0, s * 0.48]) {
          ctx.moveTo(rx, -s * 0.58);
          ctx.lineTo(rx, s * 0.58);
        }
        ctx.stroke();
      } else {
        // Armored vehicle / turret silhouette with sharp barrel
        ctx.fillStyle = pal.edge;
        ctx.fillRect(-s * 0.64, -s * 0.64, s * 1.28, s * 1.28);
        ctx.fillStyle = pal.hot;
        ctx.fillRect(-s * 0.56, -s * 0.56, s * 1.12, s * 1.12);
        ctx.strokeStyle = pal.edge;
        ctx.lineWidth = 1.3;
        ctx.strokeRect(-s * 0.34, -s * 0.34, s * 0.68, s * 0.68);
        ctx.strokeStyle = pal.edge;
        ctx.lineWidth = Math.max(3.6, s * 0.32);
        ctx.beginPath();
        ctx.moveTo(0, -s * 0.32);
        ctx.lineTo(0, -s * 1.26);
        ctx.stroke();
        ctx.strokeStyle = pal.hot;
        ctx.lineWidth = Math.max(2, s * 0.2);
        ctx.beginPath();
        ctx.moveTo(0, -s * 0.32);
        ctx.lineTo(0, -s * 1.2);
        ctx.stroke();
      }

      ctx.restore();
    };

    const drawExplosion = (
      ctx: CanvasRenderingContext2D,
      exp: ExplosionState,
      sx: number,
      sy: number,
      scale: number,
      ageSec: number,
      pal: ReturnType<typeof getPalette>
    ) => {
      const blastScale = Math.max(48, scale * 0.2);

      if (ageSec < 0.55) {
        const f = 1 - ageSec / 0.55;
        const grad = ctx.createRadialGradient(sx, sy, 0, sx, sy, blastScale * (1.2 + (1 - f) * 1.4));
        grad.addColorStop(0, `rgba(255, 255, 255, ${0.95 * f})`);
        grad.addColorStop(0.35, `rgba(255, 240, 195, ${0.75 * f})`);
        grad.addColorStop(0.7, `rgba(255, 130, 35, ${0.38 * f})`);
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(sx, sy, blastScale * (1.2 + (1 - f) * 1.4), 0, Math.PI * 2);
        ctx.fill();
      }

      if (ageSec < 2.1) {
        const t = ageSec / 2.1;
        const ringR = blastScale * (0.2 + Math.pow(t, 0.58) * 2.2);
        ctx.save();
        ctx.strokeStyle = pal.hot;
        ctx.globalAlpha = (1 - t) * 0.9;
        ctx.lineWidth = Math.max(1.5, (1 - t) * 6);
        ctx.beginPath();
        ctx.arc(sx, sy, ringR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      if (ageSec < 6.5) {
        const fade = ageSec < 2.0 ? 1 : Math.max(0, 1 - (ageSec - 2.0) / 4.5);
        for (const puff of exp.puffs) {
          const px = sx + (puff.ox + puff.vx * ageSec) * scale;
          const py = sy + (puff.oy + puff.vy * ageSec) * scale;
          const pr = (puff.r + ageSec * 0.014) * scale;
          const heat = Math.max(0, 1 - ageSec / 3.4);
          const g = ctx.createRadialGradient(px, py, pr * 0.08, px, py, pr);
          if (heat > 0.25) {
            g.addColorStop(0, `rgba(255, 248, 220, ${0.88 * fade})`);
            g.addColorStop(0.45, `rgba(255, 138, 38, ${0.65 * heat * fade})`);
            g.addColorStop(1, 'rgba(60, 60, 60, 0)');
          } else {
            const c = flirStoreRef.current.polarity === 'BHOT' ? '35, 42, 48' : '205, 215, 222';
            g.addColorStop(0, `rgba(${c}, ${0.55 * fade})`);
            g.addColorStop(1, `rgba(${c}, 0)`);
          }
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(px, py, pr, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      for (const sp of exp.sparks) {
        if (ageSec > sp.life) continue;
        const sf = 1 - ageSec / sp.life;
        const px = sx + sp.vx * ageSec * scale;
        const py = sy + (sp.vy * ageSec + 0.055 * ageSec * ageSec) * scale;
        ctx.save();
        ctx.globalAlpha = sf;
        ctx.fillStyle = flirStoreRef.current.polarity === 'NVG' ? '#f1ffcf' : '#fff3b8';
        ctx.beginPath();
        ctx.arc(px, py, Math.max(1, sp.size * sf), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    };

    const tick = (nowMs: number) => {
      rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastMs) / 1000));
      lastMs = nowMs;

      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;

      // High-definition supersampled canvas scaling for razor-sharp FLIR lines & typography
      const dpr = Math.min(3, Math.max(2, window.devicePixelRatio || 1));
      const targetW = Math.round(rect.width * dpr);
      const targetH = Math.round(rect.height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      const store = flirStoreRef.current;
      const w = rect.width;
      const h = rect.height;
      const pal = getPalette(store.polarity);

      for (const t of store.targets) {
        if (!t.destroyed && t.speed !== 0) {
          t.x = t.baseX + Math.sin(nowMs * 0.00022) * 0.28;
          t.y = t.baseY + Math.sin(nowMs * 0.00022) * 0.03;
        }
      }

      let changed = false;
      for (let i = store.bombs.length - 1; i >= 0; i--) {
        const b = store.bombs[i];
        const target = store.targets.find((t) => t.id === b.targetId);
        if (target && !target.destroyed) {
          b.targetX = target.x;
          b.targetY = target.y;
        }
        if (nowMs >= b.impactMs) {
          store.bombs.splice(i, 1);
          store.explosions.push(makeFlirExplosion(++store.seq, b.targetX, b.targetY, nowMs));
          store.craters.push({ x: b.targetX, y: b.targetY, r: 0.048 });
          if (target) target.destroyed = true;
          shakeRef.current = 1.0;
          onPlaySoundRef.current('explosion');
          setLocalNotice({
            text: `DIRECT HIT! · ${b.targetId}${target ? ` (${target.name})` : ''} DESTROYED`,
            tone: 'good',
          });
          changed = true;
        }
      }

      store.explosions = store.explosions.filter((e) => nowMs - e.startMs < 7000);

      if (store.lockedId) {
        const lockedTarget = store.targets.find((t) => t.id === store.lockedId);
        if (lockedTarget) {
          store.cam.x += (lockedTarget.x - store.cam.x) * Math.min(1, dt * 6);
          store.cam.y += (lockedTarget.y - store.cam.y) * Math.min(1, dt * 6);
        }
      }

      shakeRef.current = Math.max(0, shakeRef.current - dt * 1.6);
      const sxShake = (Math.random() - 0.5) * 14 * shakeRef.current;
      const syShake = (Math.random() - 0.5) * 14 * shakeRef.current;
      ctx.translate(sxShake, syShake);

      ctx.fillStyle = pal.bg;
      ctx.fillRect(-16, -16, w + 32, h + 32);

      // Terrain thermal variation with sharp topographic contour rings
      for (const b of terrainBlobs) {
        const p = worldToScreen(b.x, b.y, w, h);
        ctx.save();
        ctx.translate(p.sx, p.sy);
        ctx.rotate(b.rot);
        ctx.globalAlpha = Math.abs(b.shade) * 5.2;
        ctx.fillStyle = b.shade > 0 ? pal.terrainHi : pal.terrainLo;
        ctx.beginPath();
        ctx.ellipse(0, 0, b.rx * p.scale, b.ry * p.scale, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = pal.contour;
        ctx.lineWidth = 0.9;
        ctx.stroke();
        ctx.restore();
      }

      // Crisp tactical coordinate reference grid (world-locked)
      ctx.strokeStyle = pal.grid;
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      for (let gx = -1.2; gx <= 1.21; gx += 0.2) {
        const g0 = worldToScreen(gx, -1.0, w, h);
        const g1 = worldToScreen(gx, 1.0, w, h);
        ctx.moveTo(Math.round(g0.sx) + 0.5, g0.sy);
        ctx.lineTo(Math.round(g1.sx) + 0.5, g1.sy);
      }
      for (let gy = -1.0; gy <= 1.01; gy += 0.2) {
        const g0 = worldToScreen(-1.2, gy, w, h);
        const g1 = worldToScreen(1.2, gy, w, h);
        ctx.moveTo(g0.sx, Math.round(g0.sy) + 0.5);
        ctx.lineTo(g1.sx, Math.round(g1.sy) + 0.5);
      }
      ctx.stroke();

      // Compound perimeter wall + corner guard posts
      const baseTopLeft = worldToScreen(-0.56, -0.44, w, h);
      const baseBotRight = worldToScreen(0.56, 0.44, w, h);
      const bw = baseBotRight.sx - baseTopLeft.sx;
      const bh = baseBotRight.sy - baseTopLeft.sy;
      ctx.strokeStyle = pal.edge;
      ctx.lineWidth = Math.max(2.6, baseTopLeft.scale * 0.015);
      ctx.strokeRect(baseTopLeft.sx, baseTopLeft.sy, bw, bh);
      ctx.strokeStyle = pal.roadMark;
      ctx.lineWidth = Math.max(1.2, baseTopLeft.scale * 0.008);
      ctx.strokeRect(baseTopLeft.sx, baseTopLeft.sy, bw, bh);
      ctx.fillStyle = pal.warm;
      for (const [px, py] of [
        [baseTopLeft.sx, baseTopLeft.sy],
        [baseBotRight.sx, baseTopLeft.sy],
        [baseTopLeft.sx, baseBotRight.sy],
        [baseBotRight.sx, baseBotRight.sy],
      ]) {
        ctx.fillRect(px - 2.5, py - 2.5, 5, 5);
      }

      // Main supply road with crisp shoulders & center dashed stripe
      const roadL = worldToScreen(-1.15, 0.19, w, h);
      const roadR = worldToScreen(1.15, 0.3, w, h);
      ctx.strokeStyle = pal.edge;
      ctx.lineWidth = Math.max(7.5, roadL.scale * 0.056);
      ctx.beginPath();
      ctx.moveTo(roadL.sx, roadL.sy);
      ctx.lineTo(roadR.sx, roadR.sy);
      ctx.stroke();

      ctx.strokeStyle = pal.road;
      ctx.lineWidth = Math.max(5.5, roadL.scale * 0.044);
      ctx.beginPath();
      ctx.moveTo(roadL.sx, roadL.sy);
      ctx.lineTo(roadR.sx, roadR.sy);
      ctx.stroke();

      ctx.save();
      ctx.strokeStyle = pal.roadMark;
      ctx.lineWidth = 1.1;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.moveTo(roadL.sx, roadL.sy);
      ctx.lineTo(roadR.sx, roadR.sy);
      ctx.stroke();
      ctx.restore();

      // Airfield apron & runway threshold markings
      const rwyA = worldToScreen(-0.62, -0.35, w, h);
      const rwyB = worldToScreen(-0.22, -0.05, w, h);
      const rw = rwyB.sx - rwyA.sx;
      const rh = rwyB.sy - rwyA.sy;
      ctx.fillStyle = pal.compound;
      ctx.fillRect(rwyA.sx, rwyA.sy, rw, rh);
      ctx.strokeStyle = pal.roadMark;
      ctx.lineWidth = 1.1;
      ctx.strokeRect(rwyA.sx, rwyA.sy, rw, rh);
      ctx.save();
      ctx.strokeStyle = pal.roadMark;
      ctx.lineWidth = 1;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.moveTo(rwyA.sx + 6, rwyA.sy + rh * 0.5);
      ctx.lineTo(rwyB.sx - 6, rwyA.sy + rh * 0.5);
      ctx.stroke();
      ctx.restore();

      for (const c of store.craters) {
        const p = worldToScreen(c.x, c.y, w, h);
        const r = c.r * p.scale;
        ctx.fillStyle = pal.crater;
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = store.polarity === 'BHOT' ? 'rgba(40,40,40,0.45)' : 'rgba(255,120,40,0.32)';
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, r * 0.42, 0, Math.PI * 2);
        ctx.fill();
      }

      for (const t of store.targets) {
        const { sx, sy, scale } = worldToScreen(t.x, t.y, w, h);
        drawTargetShape(ctx, t, sx, sy, scale, nowMs, pal);

        const isSel = store.selectedId === t.id;
        const isLock = store.lockedId === t.id;
        const box = Math.max(18, scale * 0.072);

        if (isLock) {
          const triR = box * 0.68;
          const topX = sx;
          const topY = sy - triR;
          const rightX = sx + triR * 0.866;
          const rightY = sy + triR * 0.5;
          const leftX = sx - triR * 0.866;
          const leftY = sy + triR * 0.5;

          ctx.save();
          // Soft translucent red fill inside triangle
          ctx.fillStyle = 'rgba(255, 42, 42, 0.14)';
          ctx.beginPath();
          ctx.moveTo(topX, topY);
          ctx.lineTo(rightX, rightY);
          ctx.lineTo(leftX, leftY);
          ctx.closePath();
          ctx.fill();

          // Contrast outline so the red triangle stays sharp on BHOT/WHOT/NVG
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
          ctx.lineWidth = 4.2;
          ctx.lineJoin = 'round';
          ctx.stroke();

          ctx.strokeStyle = '#ff2a2a';
          ctx.lineWidth = 2.4;
          ctx.lineJoin = 'round';
          ctx.stroke();
          ctx.restore();
        } else if (isSel) {
          // Crisp corner-bracket selection reticle
          const hs = box * 0.5;
          const tk = Math.max(5, box * 0.28);
          ctx.save();
          ctx.strokeStyle = pal.hudStroke;
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.moveTo(sx - hs, sy - hs + tk); ctx.lineTo(sx - hs, sy - hs); ctx.lineTo(sx - hs + tk, sy - hs);
          ctx.moveTo(sx + hs - tk, sy - hs); ctx.lineTo(sx + hs, sy - hs); ctx.lineTo(sx + hs, sy - hs + tk);
          ctx.moveTo(sx - hs, sy + hs - tk); ctx.lineTo(sx - hs, sy + hs); ctx.lineTo(sx - hs + tk, sy + hs);
          ctx.moveTo(sx + hs - tk, sy + hs); ctx.lineTo(sx + hs, sy + hs); ctx.lineTo(sx + hs, sy + hs - tk);
          ctx.stroke();
          ctx.strokeStyle = pal.hudAccent;
          ctx.lineWidth = 1.8;
          ctx.stroke();
          ctx.restore();
        }

        const labelText = t.destroyed ? `${t.id} KIA` : t.id;
        ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'left';
        ctx.lineWidth = 3.2;
        ctx.lineJoin = 'round';
        ctx.strokeStyle = pal.hudStroke;
        ctx.strokeText(labelText, sx + box * 0.68, sy + 4);
        ctx.fillStyle = isLock ? '#ff2a2a' : t.destroyed ? pal.mid : pal.hud;
        ctx.fillText(labelText, sx + box * 0.68, sy + 4);
      }

      for (const b of store.bombs) {
        const remMs = Math.max(0, b.impactMs - nowMs);
        const progress = 1 - remMs / BOMB_FLIGHT_MS;
        const { sx, sy } = worldToScreen(b.targetX, b.targetY, w, h);

        const rMax = 68;
        const rCur = Math.max(8, rMax * (1 - progress));
        ctx.save();
        ctx.strokeStyle = remMs < 3500 ? '#ff4b4b' : '#ffb838';
        ctx.lineWidth = remMs < 3500 ? 2.4 : 1.6;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.arc(sx, sy, rCur, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        if (remMs < 3000) {
          const dropFrac = 1 - remMs / 3000;
          const bx = sx - (1 - dropFrac) * 90;
          const by = sy - (1 - dropFrac) * 180;
          ctx.save();
          ctx.strokeStyle = 'rgba(255, 240, 180, 0.9)';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(bx - 16, by - 32);
          ctx.lineTo(bx, by);
          ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(bx, by, 3.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        const ttiText = `${b.stationLabel} · ${(remMs / 1000).toFixed(1)}s`;
        ctx.font = 'bold 11.5px ui-monospace, SFMono-Regular, monospace';
        const tw = ctx.measureText(ttiText).width + 12;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.84)';
        ctx.fillRect(sx - tw / 2, sy - 42, tw, 18);
        ctx.strokeStyle = remMs < 3500 ? '#ff4b4b' : '#ffb838';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(sx - tw / 2, sy - 42, tw, 18);
        ctx.fillStyle = remMs < 3500 ? '#ff7b7b' : '#ffd26b';
        ctx.textAlign = 'center';
        ctx.fillText(ttiText, sx, sy - 29);
      }

      for (const exp of store.explosions) {
        const ageSec = (nowMs - exp.startMs) / 1000;
        const { sx, sy, scale } = worldToScreen(exp.x, exp.y, w, h);
        drawExplosion(ctx, exp, sx, sy, scale, ageSec, pal);
      }

      // Precision dual-tier optical boresight reticle (pixel-snapped)
      const cx = Math.round(w * 0.5) + 0.5;
      const cy = Math.round(h * 0.5) + 0.5;
      ctx.save();
      ctx.strokeStyle = pal.hudStroke;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx - 58, cy); ctx.lineTo(cx - 12, cy);
      ctx.moveTo(cx + 12, cy); ctx.lineTo(cx + 58, cy);
      ctx.moveTo(cx, cy - 58); ctx.lineTo(cx, cy - 12);
      ctx.moveTo(cx, cy + 12); ctx.lineTo(cx, cy + 58);
      ctx.stroke();

      ctx.strokeStyle = pal.hud;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(cx - 58, cy); ctx.lineTo(cx - 12, cy);
      ctx.moveTo(cx + 12, cy); ctx.lineTo(cx + 58, cy);
      ctx.moveTo(cx, cy - 58); ctx.lineTo(cx, cy - 12);
      ctx.moveTo(cx, cy + 12); ctx.lineTo(cx, cy + 58);
      // Stadia range ticks
      for (const tk of [-40, -26, 26, 40]) {
        ctx.moveTo(cx + tk, cy - 4); ctx.lineTo(cx + tk, cy + 4);
        ctx.moveTo(cx - 4, cy + tk); ctx.lineTo(cx + 4, cy + tk);
      }
      ctx.stroke();

      // Corner optical field-of-view frame brackets
      const pad = 18;
      const brk = 16;
      ctx.strokeStyle = pal.hud;
      ctx.globalAlpha = 0.6;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(pad, pad + brk); ctx.lineTo(pad, pad); ctx.lineTo(pad + brk, pad);
      ctx.moveTo(w - pad - brk, pad); ctx.lineTo(w - pad, pad); ctx.lineTo(w - pad, pad + brk);
      ctx.moveTo(pad, h - pad - brk); ctx.lineTo(pad, h - pad); ctx.lineTo(pad + brk, h - pad);
      ctx.moveTo(w - pad - brk, h - pad); ctx.lineTo(w - pad, h - pad); ctx.lineTo(w - pad, h - pad - brk);
      ctx.stroke();
      ctx.restore();

      // Ultra-light micro-scanline texture (keeps optical feed crisp, zero muddiness)
      ctx.fillStyle = `rgba(0,0,0,${pal.scanAlpha})`;
      for (let y = 0; y < h; y += 3) {
        ctx.fillRect(0, y, w, 1);
      }

      // High-contrast crisp outlined HUD telemetry readouts
      const drawHudText = (text: string, x: number, y: number, align: CanvasTextAlign, color = pal.hud) => {
        ctx.textAlign = align;
        ctx.lineWidth = 3.2;
        ctx.lineJoin = 'round';
        ctx.strokeStyle = pal.hudStroke;
        ctx.strokeText(text, x, y);
        ctx.fillStyle = color;
        ctx.fillText(text, x, y);
      };

      ctx.font = '700 11.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      drawHudText(`EOTS FLIR ${store.polarity} · ${ZOOM_LEVELS[store.zoomIdx]}X`, 10, 17, 'left');
      drawHudText(`HDG ${String(Math.round(headingRef.current) % 360).padStart(3, '0')}°`, cx, 17, 'center');
      drawHudText(`ALT ${Math.round(altRef.current)} FT`, w - 10, 17, 'right');

      const laserOn = store.bombs.length > 0;
      const laserText = laserOn
        ? `LASER ON · ${store.bombs.length} IN FLIGHT`
        : store.lockedId
        ? 'POINT TRACK · LOCK'
        : 'AREA TRACK · FREE';
      const laserColor = laserOn && Math.floor(nowMs / 250) % 2 === 0 ? '#ffb838' : pal.hud;
      drawHudText(laserText, 10, h - 9, 'left', laserColor);

      const activeTgt = store.targets.find((t) => t.id === (store.lockedId ?? store.selectedId));
      drawHudText(activeTgt ? activeTgt.mgrs : 'NO TARGET', w - 10, h - 9, 'right');

      ctx.restore();

      if (changed || (store.bombs.length > 0 && nowMs - lastUiSyncMs >= 100)) {
        lastUiSyncMs = nowMs;
        setUiTick((v) => v + 1);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [flirStoreRef]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events
    }
    dragRef.current = {
      active: true,
      moved: false,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      camStartX: flirStoreRef.current.cam.x,
      camStartY: flirStoreRef.current.cam.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = dragRef.current;
    if (!d.active || d.pointerId !== e.pointerId) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (Math.hypot(dx, dy) > 8) {
      d.moved = true;
      if (!flirStoreRef.current.lockedId && canvasRef.current) {
        const rect = canvasRef.current.getBoundingClientRect();
        const { scale } = getViewTransform(rect.width, rect.height);
        flirStoreRef.current.cam.x = clamp(d.camStartX - dx / scale, -0.85, 0.85);
        flirStoreRef.current.cam.y = clamp(d.camStartY - dy / scale, -0.75, 0.75);
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = dragRef.current;
    if (!d.active || d.pointerId !== e.pointerId) return;
    d.active = false;
    if (d.moved || !canvasRef.current) return;

    const rect = canvasRef.current.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const { wx, wy } = screenToWorld(sx, sy, rect.width, rect.height);

    let hit: GroundTarget | null = null;
    let bestDist = Infinity;
    const hitRadius = 0.14 / Math.sqrt(ZOOM_LEVELS[zoomIdx]);
    for (const t of flirStoreRef.current.targets) {
      const dist = Math.hypot(t.x - wx, t.y - wy);
      if (dist < hitRadius && dist < bestDist) {
        bestDist = dist;
        hit = t;
      }
    }

    if (hit) {
      if (selectedId === hit.id && lockedId !== hit.id && !hit.destroyed) {
        setLockedId(hit.id);
        onPlaySound('lock');
        showNotice(`Target ${hit.id} (${hit.name}) LOCKED · Open MFD 3 to select bomb and fire`, 'good');
      } else {
        setSelectedId(hit.id);
        setLockedId(null);
        flirStoreRef.current.cam.x = hit.x;
        flirStoreRef.current.cam.y = hit.y;
        onPlaySound('click');
        showNotice(
          hit.destroyed
            ? `${hit.id} · ${hit.name} (already destroyed)`
            : `${hit.id} · ${hit.name} selected — Press LOCK`,
          'info'
        );
      }
    } else if (lockedId) {
      setLockedId(null);
      onPlaySound('click');
      showNotice('Target unlocked · Free to slew sensor', 'info');
    }
  };

  const handleToggleLock = () => {
    if (lockedId) {
      setLockedId(null);
      onPlaySound('click');
      showNotice('Track unlocked', 'info');
      return;
    }
    const target = flirStoreRef.current.targets.find((t) => t.id === selectedId);
    if (!target) {
      showNotice('Tap a ground target on the FLIR screen first', 'warn');
      return;
    }
    if (target.destroyed) {
      showNotice(`${target.id} is already destroyed`, 'warn');
      return;
    }
    setLockedId(target.id);
    onPlaySound('lock');
    showNotice(`Target ${target.id} (${target.name}) LOCKED · Open MFD 3 to select bomb and fire`, 'good');
  };

  const handleResetTargets = () => {
    flirStoreRef.current.targets = createInitialFlirTargets();
    flirStoreRef.current.bombs = [];
    flirStoreRef.current.explosions = [];
    flirStoreRef.current.craters = [];
    flirStoreRef.current.cam = { x: 0.02, y: -0.02 };
    setSelectedId('T-04');
    setLockedId(null);
    setUiTick((v) => v + 1);
    onPlaySound('click');
    showNotice('Ground targets reset', 'info');
  };

  void uiTick;
  const nowUi = performance.now();
  const store = flirStoreRef.current;
  const activeBombs = store.bombs;
  const nextBomb =
    activeBombs.length > 0
      ? activeBombs.reduce((a, b) => (a.impactMs < b.impactMs ? a : b))
      : null;
  const nextTtiSec = nextBomb ? Math.max(0, (nextBomb.impactMs - nowUi) / 1000) : null;

  const targets = store.targets;
  const aliveCount = targets.filter((t) => !t.destroyed).length;
  const bombCount = data.weaponStations.filter(
    (s) => s.code === 'BOMB-C' && (s.id === CENTER_STATION_ID || !s.fired)
  ).length;
  const focusedTarget = targets.find((t) => t.id === (lockedId ?? selectedId)) ?? null;

  return (
    <div
      role={embedded ? 'region' : 'dialog'}
      aria-modal={embedded ? undefined : true}
      aria-label={embedded ? 'Embedded MFD 4 FLIR display' : 'Separate MFD 4 FLIR display'}
      className={
        embedded
          ? 'w-full h-full flex flex-col bg-[#04080c] text-[#e6edf3] select-none overflow-hidden'
          : splitView
          ? 'fixed inset-x-0 bottom-0 h-[55dvh] z-40 flex flex-col bg-[#04080c]/96 border-t-2 border-emerald-500/70 shadow-2xl text-[#e6edf3] select-none overflow-hidden'
          : 'fixed inset-0 z-40 flex flex-col bg-[#04080c] text-[#e6edf3] select-none overflow-hidden'
      }
    >
      {/* Top Bar */}
      {!embedded && (
      <header className="shrink-0 flex items-center justify-between gap-2 px-3 py-2 bg-[#081219] border-b border-[#1b3a44]">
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
          <Eye className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="font-mono text-xs sm:text-sm font-bold tracking-wider text-cyan-200 truncate">
            MFD 4 · FLIR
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
            onClick={onOpenMfd3}
            aria-label="Open MFD 3 Weapons display"
            className="flex items-center gap-1 px-2.5 py-1.5 rounded border border-emerald-500/50 bg-[#0a1b16] text-emerald-200 hover:text-white font-mono text-[11px] font-bold cursor-pointer touch-manipulation"
          >
            <Shield className="w-3.5 h-3.5 shrink-0" />
            <span>MFD 3</span>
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
            {data.masterArm ? 'ARM' : 'SAFE'}
          </button>
        </div>
      </header>
      )}

      {/* Main Content */}
      <main
        className={
          embedded
            ? 'flex-1 min-h-0 flex flex-row items-stretch w-full h-full px-2 py-1.5 gap-2 overflow-hidden'
            : 'flex-1 min-h-0 flex flex-col w-full max-w-[780px] mx-auto px-2.5 py-2 gap-1.5'
        }
      >
        <div className={embedded ? 'order-2 w-[156px] sm:w-[186px] shrink-0 h-full flex flex-col justify-between gap-1.5 overflow-hidden' : 'contents'}>
        {/* Compact Sensor Control Strip */}
        <div className={embedded ? 'shrink-0 order-1 grid grid-cols-2 gap-1 font-mono text-[10.5px]' : 'shrink-0 order-1 grid grid-cols-4 gap-1 font-mono text-[11px]'}>
          <button
            type="button"
            onClick={() => {
              const next = POLARITY_ORDER[(POLARITY_ORDER.indexOf(polarity) + 1) % POLARITY_ORDER.length];
              setPolarity(next);
              onPlaySound('click');
            }}
            className="py-1.5 px-1 rounded border border-cyan-500/45 bg-[#0a1720] text-cyan-200 font-bold cursor-pointer touch-manipulation"
          >
            {polarity}
          </button>

          <button
            type="button"
            onClick={() => {
              setZoomIdx((i) => (i + 1) % ZOOM_LEVELS.length);
              onPlaySound('click');
            }}
            className="py-1.5 px-1 rounded border border-slate-700/80 bg-[#0d141c] text-emerald-300 font-bold cursor-pointer touch-manipulation"
          >
            ZOOM {ZOOM_LEVELS[zoomIdx]}X
          </button>

          <div className="py-1.5 px-1 rounded border border-slate-800 bg-black flex items-center justify-center gap-1 tabular-nums">
            <span className="text-slate-400 text-[10px]">TGT</span>
            <span className="text-[#39ff14] font-bold">
              {aliveCount}/{targets.length}
            </span>
          </div>

          <div className="py-1.5 px-1 rounded border border-slate-800 bg-black flex items-center justify-center gap-1 tabular-nums">
            <span className="text-slate-400 text-[10px]">BOMB</span>
            <span className="text-amber-300 font-bold">{bombCount}</span>
          </div>
        </div>

        {/* Transient Notice / Countdown Banner */}
        {(nextTtiSec !== null || localNotice) && (
          <div
            className={`shrink-0 order-2 w-full px-2 py-1 rounded border font-mono text-[10px] sm:text-[11px] font-bold text-center truncate tabular-nums ${
              nextTtiSec !== null
                ? 'bg-[#211509] border-amber-400/65 text-amber-300'
                : localNotice?.tone === 'good'
                ? 'bg-[#091c13] border-emerald-400/55 text-emerald-300'
                : localNotice?.tone === 'warn'
                ? 'bg-[#211509] border-amber-400/55 text-amber-300'
                : 'bg-[#0b131d] border-sky-400/45 text-sky-200'
            }`}
          >
            {nextTtiSec !== null
              ? `${nextBomb?.stationLabel} (${nextBomb?.targetId}) · ${nextTtiSec.toFixed(1)}s`
              : localNotice?.text}
          </div>
        )}

        {/* Selected Target Telemetry Bar */}
        {!embedded && (
        <div className="shrink-0 order-4 flex items-center justify-between gap-2 px-2.5 py-1 rounded bg-[#081219] border border-slate-800 font-mono text-[10.5px] sm:text-xs">
          <div className="flex items-center gap-1.5 min-w-0">
            <Crosshair
              className={`w-3.5 h-3.5 shrink-0 ${
                lockedId ? 'text-red-400' : selectedId ? 'text-emerald-400' : 'text-slate-500'
              }`}
            />
            <span className="truncate text-slate-200">
              {focusedTarget
                ? `${focusedTarget.id} · ${focusedTarget.name}${
                    focusedTarget.destroyed ? ' (DESTROYED)' : ''
                  }`
                : 'Tap a ground target on screen'}
            </span>
          </div>
          {focusedTarget && (
            <span className="shrink-0 text-slate-400 tabular-nums">
              {focusedTarget.distKm.toFixed(1)} km · {focusedTarget.elevM}m
            </span>
          )}
        </div>
        )}

        {embedded && (
          <div className="shrink-0 order-3 px-2 py-1 rounded bg-[#081219] border border-slate-800 font-mono text-[10px] leading-tight">
            <div className="flex items-center gap-1 min-w-0">
              <Crosshair className={`w-3 h-3 shrink-0 ${lockedId ? 'text-red-400' : 'text-emerald-400'}`} />
              <span className="truncate text-slate-100 font-bold">
                {focusedTarget ? focusedTarget.id : 'NO TGT'}
              </span>
            </div>
            <div className="truncate text-slate-400">
              {focusedTarget ? focusedTarget.name : 'Tap target on screen'}
            </div>
          </div>
        )}

        {/* Bottom Touch Actions (Lock & Reset only — Bomb selection & firing are exclusively in MFD 3) */}
        <div className={embedded ? 'shrink-0 order-4 grid grid-cols-[1fr_auto] gap-1.5' : 'shrink-0 order-5 grid grid-cols-[1fr_auto] gap-2 pb-1'}>
          <button
            type="button"
            onClick={handleToggleLock}
            disabled={!selectedId && !lockedId}
            className={`py-2 px-2 rounded-md font-mono text-xs font-bold border flex items-center justify-center gap-1 touch-manipulation transition-colors ${
              lockedId
                ? 'bg-emerald-600/30 border-emerald-400 text-emerald-200 cursor-pointer'
                : selectedId
                ? 'bg-sky-600/30 border-sky-400 text-sky-100 cursor-pointer hover:bg-sky-600/45'
                : 'bg-slate-900 border-slate-700 text-slate-500 cursor-not-allowed'
            }`}
          >
            {lockedId ? <Unlock className="w-3.5 h-3.5 shrink-0" /> : <Lock className="w-3.5 h-3.5 shrink-0" />}
            <span>{lockedId ? 'UNLOCK' : 'LOCK'}</span>
          </button>

          <button
            type="button"
            onClick={handleResetTargets}
            title="Reset ground targets"
            aria-label="Reset ground targets"
            className="py-2 px-2.5 rounded-md bg-[#0c1a24] hover:bg-[#132938] text-emerald-300 border border-emerald-500/45 cursor-pointer flex items-center justify-center touch-manipulation"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
        </div>

        {/* Interactive Thermal FLIR Viewport */}
        <div className={embedded ? 'order-1 flex-1 min-w-0 h-full relative rounded-md overflow-hidden border-2 border-[#1b3a44] bg-black shadow-2xl' : 'order-3 flex-1 min-h-0 relative rounded-md overflow-hidden border-2 border-[#1b3a44] bg-black shadow-2xl'}>
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onContextMenu={(e) => e.preventDefault()}
            className="w-full h-full block touch-none cursor-crosshair"
            aria-label="Interactive thermal FLIR display with ground targets"
          />
        </div>

      </main>
    </div>
  );
};
