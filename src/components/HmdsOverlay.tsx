import React from 'react';
import { TelemetrySnapshot } from '../sim/types';

interface HmdsOverlayProps {
  data: TelemetrySnapshot;
}

/**
 * Helmet-Mounted Display System (HMDS) symbology projected directly on the pilot visor.
 * Replaces a fixed glass HUD with dynamic pitch ladder, velocity vector (FPV),
 * airspeed/altitude/heading tapes, carrier bearing cue, and STOVL hover guidance.
 */
export const HmdsOverlay: React.FC<HmdsOverlayProps> = ({ data }) => {
  if (data.cameraMode !== 'cockpit') {
    return null;
  }

  const hmdsColor = data.dasNightMode ? '#7dffb2' : '#42ff96';
  const isStovl = data.flightMode !== 'CTOL';
  const isHover = data.flightMode === 'HOVER';

  // Pitch ladder translation (pixels per degree)
  const pxPerDeg = 5.4;
  const pitchOffset = Math.max(-220, Math.min(220, data.pitchDeg * pxPerDeg));

  // Velocity vector (FPV) shift based on AoA and lateral drift
  const fpvY = Math.max(-110, Math.min(110, data.aoaDeg * 3.8));
  const fpvX = isHover
    ? Math.max(-90, Math.min(90, data.vxLocal * 4.5))
    : Math.max(-60, Math.min(60, data.rudderInput * 18));

  // Heading tape ticks around current heading
  const hdgRounded = Math.round(data.headingDeg);
  const hdgTicks: number[] = [];
  const startHdg = Math.floor((data.headingDeg - 32) / 5) * 5;
  for (let h = startHdg; h <= data.headingDeg + 32; h += 5) {
    hdgTicks.push(h);
  }

  // Airspeed tape ticks
  const spdRounded = Math.round(data.airspeedKts);
  const spdTicks: number[] = [];
  const startSpd = Math.max(0, Math.floor((spdRounded - 60) / 10) * 10);
  for (let s = startSpd; s <= spdRounded + 60; s += 10) {
    spdTicks.push(s);
  }

  // Altitude tape ticks (feet)
  const altFt = Math.round(data.altitudeFt);
  const altTicks: number[] = [];
  const startAlt = Math.max(0, Math.floor((altFt - 400) / 100) * 100);
  for (let a = startAlt; a <= altFt + 400; a += 100) {
    altTicks.push(a);
  }

  const formatCardinal = (deg: number): string => {
    const n = ((deg % 360) + 360) % 360;
    if (n === 0) return 'N';
    if (n === 90) return 'E';
    if (n === 180) return 'S';
    if (n === 270) return 'W';
    return String(Math.round(n)).padStart(3, '0');
  };

  // Carrier bearing diamond offset along heading tape
  const carrierTapeX = Math.max(-150, Math.min(150, data.carrierRelAngleDeg * 4.6));

  return (
    <div
      className="pointer-events-none absolute inset-0 overflow-hidden z-10"
      aria-hidden="true"
    >
      {/* Optional DAS Night / Thermal green tint */}
      {data.dasNightMode && (
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at center, rgba(24, 96, 54, 0.12) 0%, rgba(4, 24, 12, 0.42) 100%)',
            mixBlendMode: 'screen',
          }}
        />
      )}

      <svg
        viewBox="0 0 1200 720"
        preserveAspectRatio="xMidYMid slice"
        className="w-full h-full hmds-shadow"
      >
        <g transform="translate(600, 275)" fill="none" stroke={hmdsColor} strokeWidth="1.6">
          {/* ---- CENTRAL PITCH LADDER & ARTIFICIAL HORIZON (rotates with bank) ---- */}
          <g transform={`rotate(${-data.rollDeg})`}>
            <g transform={`translate(0, ${pitchOffset})`}>
              {/* Horizon line */}
              <line x1="-175" y1="0" x2="-46" y2="0" strokeOpacity="0.88" />
              <line x1="46" y1="0" x2="175" y2="0" strokeOpacity="0.88" />
              <line x1="-175" y1="0" x2="-175" y2="9" strokeOpacity="0.88" />
              <line x1="175" y1="0" x2="175" y2="9" strokeOpacity="0.88" />

              {/* Pitch rungs */}
              {[-30, -20, -10, -5, 5, 10, 20, 30, 40].map((deg) => {
                const y = -deg * pxPerDeg;
                const isNeg = deg < 0;
                const w = Math.abs(deg) % 10 === 0 ? 78 : 52;
                return (
                  <g key={deg} transform={`translate(0, ${y})`} strokeOpacity="0.72">
                    <line
                      x1={-w}
                      y1="0"
                      x2="-28"
                      y2="0"
                      strokeDasharray={isNeg ? '6 4' : undefined}
                    />
                    <line
                      x1="28"
                      y1="0"
                      x2={w}
                      y2="0"
                      strokeDasharray={isNeg ? '6 4' : undefined}
                    />
                    <line x1={-w} y1="0" x2={-w} y2={isNeg ? -7 : 7} />
                    <line x1={w} y1="0" x2={w} y2={isNeg ? -7 : 7} />
                    <text
                      x={w + 8}
                      y="4"
                      fill={hmdsColor}
                      stroke="none"
                      fontSize="11"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {Math.abs(deg)}
                    </text>
                  </g>
                );
              })}
            </g>
          </g>

          {/* Bank angle top arc reference */}
          <g strokeOpacity="0.65">
            {[-30, -15, 0, 15, 30].map((ang) => {
              const rad = ((ang - 90) * Math.PI) / 180;
              const x1 = Math.cos(rad) * 145;
              const y1 = Math.sin(rad) * 145;
              const x2 = Math.cos(rad) * 155;
              const y2 = Math.sin(rad) * 155;
              return <line key={ang} x1={x1} y1={y1} x2={x2} y2={y2} />;
            })}
            <g transform={`rotate(${-data.rollDeg})`}>
              <polygon points="0,-143 -5,-133 5,-133" fill={hmdsColor} stroke="none" />
            </g>
          </g>

          {/* Fixed aircraft boresight cross (tiny subtle reference) */}
          <g strokeOpacity="0.5">
            <line x1="-10" y1="0" x2="-4" y2="0" />
            <line x1="4" y1="0" x2="10" y2="0" />
            <line x1="0" y1="-4" x2="0" y2="4" />
          </g>

          {/* Flight Path Vector (FPV) / Velocity Vector */}
          <g transform={`translate(${fpvX}, ${fpvY})`}>
            <circle cx="0" cy="0" r="6" strokeWidth="1.9" />
            <line x1="-16" y1="0" x2="-6" y2="0" strokeWidth="1.9" />
            <line x1="6" y1="0" x2="16" y2="0" strokeWidth="1.9" />
            <line x1="0" y1="-12" x2="0" y2="-6" strokeWidth="1.9" />
          </g>

          {/* STOVL Hover Vertical Guidance Box */}
          {isHover && (
            <g transform="translate(0, 0)" stroke="#f59e0b" strokeOpacity="0.88">
              <rect x="-26" y="-26" width="52" height="52" strokeDasharray="8 6" strokeWidth="1.4" />
              <line
                x1="0"
                y1="0"
                x2={Math.max(-44, Math.min(44, data.vxLocal * 4))}
                y2={Math.max(-44, Math.min(44, -data.vzLocal * 4))}
                strokeWidth="2"
              />
              <text
                x="0"
                y="-34"
                textAnchor="middle"
                fill="#f59e0b"
                stroke="none"
                fontSize="11"
                fontFamily="JetBrains Mono, monospace"
                fontWeight="600"
              >
                HOVER
              </text>
            </g>
          )}
        </g>

        {/* ---- TOP HEADING TAPE ---- */}
        <g transform="translate(600, 48)" fontFamily="JetBrains Mono, monospace">
          <line x1="-160" y1="20" x2="160" y2="20" stroke={hmdsColor} strokeWidth="1.4" strokeOpacity="0.7" />
          <polygon points="0,24 -5,32 5,32" fill={hmdsColor} />

          {/* Current Heading Box */}
          <rect x="-26" y="-6" width="52" height="20" fill="rgba(7,10,14,0.65)" stroke={hmdsColor} strokeWidth="1.4" />
          <text
            x="0"
            y="8"
            textAnchor="middle"
            fill={hmdsColor}
            fontSize="13"
            fontWeight="600"
          >
            {String(hdgRounded % 360).padStart(3, '0')}
          </text>

          {/* Ticks */}
          {hdgTicks.map((deg) => {
            const x = (deg - data.headingDeg) * 4.6;
            if (Math.abs(x) > 158) return null;
            const major = ((deg % 10) + 10) % 10 === 0;
            return (
              <g key={deg} transform={`translate(${x}, 20)`}>
                <line x1="0" y1="0" x2="0" y2={major ? -7 : -4} stroke={hmdsColor} strokeWidth="1.2" strokeOpacity="0.8" />
                {major && (
                  <text
                    x="0"
                    y="-12"
                    textAnchor="middle"
                    fill={hmdsColor}
                    fontSize="10"
                    opacity="0.85"
                  >
                    {formatCardinal(deg)}
                  </text>
                )}
              </g>
            );
          })}

          {/* Carrier bearing diamond cue */}
          <g transform={`translate(${carrierTapeX}, 20)`}>
            <polygon points="0,12 -5,17 0,22 5,17" fill="#38bdf8" stroke="#070a0e" strokeWidth="0.6" />
          </g>
        </g>

        {/* ---- LEFT AIRSPEED TAPE (KTS) ---- */}
        <g transform="translate(260, 275)" fontFamily="JetBrains Mono, monospace">
          <line x1="36" y1="-125" x2="36" y2="125" stroke={hmdsColor} strokeWidth="1.4" strokeOpacity="0.7" />
          {spdTicks.map((s) => {
            const y = (data.airspeedKts - s) * 1.9;
            if (Math.abs(y) > 118) return null;
            const major = s % 20 === 0;
            return (
              <g key={s} transform={`translate(36, ${y})`}>
                <line x1={major ? -9 : -5} y1="0" x2="0" y2="0" stroke={hmdsColor} strokeOpacity="0.8" />
                {major && (
                  <text x="-14" y="4" textAnchor="end" fill={hmdsColor} fontSize="11" opacity="0.85">
                    {s}
                  </text>
                )}
              </g>
            );
          })}

          {/* Current Speed Readout Box */}
          <rect x="-34" y="-13" width="66" height="26" fill="rgba(7,10,14,0.72)" stroke={hmdsColor} strokeWidth="1.6" />
          <text x="26" y="5" textAnchor="end" fill={hmdsColor} fontSize="16" fontWeight="600">
            {spdRounded}
          </text>
          <text x="-28" y="34" fill={hmdsColor} fontSize="11" opacity="0.9">
            M {data.mach.toFixed(2)}
          </text>
          <text x="-28" y="52" fill={data.gLoad > 6 ? '#f59e0b' : hmdsColor} fontSize="11" opacity="0.9">
            G {data.gLoad.toFixed(1)}
          </text>
          <text x="-28" y="70" fill={data.aoaDeg > 18 ? '#f59e0b' : hmdsColor} fontSize="11" opacity="0.9">
            AOA {data.aoaDeg.toFixed(1)}°
          </text>

          {/* STOVL Nozzle Angle cue */}
          <text
            x="-28"
            y="102"
            fill={isStovl ? '#f59e0b' : hmdsColor}
            fontSize="12"
            fontWeight="600"
          >
            NOZ {Math.round(data.nozzleDeg)}°
          </text>
        </g>

        {/* ---- RIGHT ALTITUDE TAPE (FT + RAD) ---- */}
        <g transform="translate(940, 275)" fontFamily="JetBrains Mono, monospace">
          <line x1="-36" y1="-125" x2="-36" y2="125" stroke={hmdsColor} strokeWidth="1.4" strokeOpacity="0.7" />
          {altTicks.map((a) => {
            const y = (data.altitudeFt - a) * 0.3;
            if (Math.abs(y) > 118) return null;
            const major = a % 200 === 0;
            return (
              <g key={a} transform={`translate(-36, ${y})`}>
                <line x1="0" y1="0" x2={major ? 9 : 5} y2="0" stroke={hmdsColor} strokeOpacity="0.8" />
                {major && (
                  <text x="14" y="4" textAnchor="start" fill={hmdsColor} fontSize="11" opacity="0.85">
                    {a}
                  </text>
                )}
              </g>
            );
          })}

          {/* Current Altitude Box */}
          <rect x="-32" y="-13" width="76" height="26" fill="rgba(7,10,14,0.72)" stroke={hmdsColor} strokeWidth="1.6" />
          <text x="38" y="5" textAnchor="end" fill={hmdsColor} fontSize="16" fontWeight="600">
            {altFt}
          </text>

          {/* Radio Altimeter & VSI */}
          <text x="-26" y="34" fill={data.radarAltFt < 120 && !data.onGround ? '#f59e0b' : hmdsColor} fontSize="11">
            R {Math.round(data.radarAltFt)} FT
          </text>
          <text x="-26" y="52" fill={hmdsColor} fontSize="11" opacity="0.9">
            VV {data.verticalSpeedFpm >= 0 ? '+' : ''}{Math.round(data.verticalSpeedFpm)}
          </text>

          {/* Carrier Distance & Bearing */}
          <text x="-26" y="84" fill="#38bdf8" fontSize="11" fontWeight="600">
            LHD {data.carrierDistNm.toFixed(2)} NM
          </text>
          <text x="-26" y="102" fill="#38bdf8" fontSize="11">
            BRG {String(Math.round(data.carrierBearingDeg) % 360).padStart(3, '0')}°
          </text>
        </g>

        {/* ---- STALL / LOW ALTITUDE WARNING ---- */}
        {data.stalled && (
          <g transform="translate(600, 145)">
            <text
              x="0"
              y="0"
              textAnchor="middle"
              fill="#ef4444"
              fontSize="22"
              fontWeight="700"
              fontFamily="Chakra Petch, sans-serif"
              letterSpacing="3"
            >
              STALL · POWER
            </text>
          </g>
        )}
      </svg>
    </div>
  );
};
