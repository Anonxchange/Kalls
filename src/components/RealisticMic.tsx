import { useState } from 'react';
import studioMicImg from '../assets/images/studio_condenser_mic_1797632930742.jpg';

interface StudioMicHardwareProps {
  active?: boolean;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

/**
 * Photorealistic broadcast condenser microphone framed inside a machined
 * metallic bezel with glass lens specular rim and SVG fallback.
 */
export function StudioMicHardware({
  active = false,
  size = 'lg',
  className = '',
}: StudioMicHardwareProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const dims =
    size === 'sm'
      ? { outer: 'w-14 h-14 p-[2px]', inner: 'rounded-xl', radius: 'rounded-xl' }
      : size === 'md'
        ? { outer: 'w-20 h-20 p-[2.5px]', inner: 'rounded-full', radius: 'rounded-full' }
        : { outer: 'w-24 h-24 p-[3px]', inner: 'rounded-full', radius: 'rounded-full' };

  return (
    <span className={`relative inline-flex items-center justify-center shrink-0 ${className}`}>
      {active && (
        <>
          <span
            aria-hidden="true"
            className={`mic-acoustic-wave absolute inset-0 ${dims.radius} border border-emerald-300/75 pointer-events-none`}
          />
          <span
            aria-hidden="true"
            className={`mic-acoustic-wave absolute inset-0 ${dims.radius} border border-emerald-200/50 pointer-events-none [animation-delay:0.8s]`}
          />
        </>
      )}
      <span
        className={`relative ${dims.outer} ${dims.radius} transition-all duration-200 ${
          active ? 'mic-hardware-bezel-active scale-[1.03]' : 'mic-hardware-bezel'
        }`}
      >
        <span
          className={`relative w-full h-full ${dims.inner} overflow-hidden bg-[#0e141b] flex items-center justify-center`}
        >
          {!imgFailed ? (
            <img
              src={studioMicImg}
              alt="Studio condenser microphone"
              referrerPolicy="no-referrer"
              draggable={false}
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover object-center scale-[1.08] pointer-events-none select-none"
            />
          ) : (
            <StudioMicFallbackSvg active={active} />
          )}
          {/* Subtle curved glass lens highlight */}
          <span
            aria-hidden="true"
            className="absolute inset-0 pointer-events-none bg-gradient-to-br from-white/22 via-transparent to-black/28"
          />
          {/* Subtle emerald acoustic glow tint when live */}
          {active && (
            <span
              aria-hidden="true"
              className="absolute inset-0 pointer-events-none bg-emerald-400/18 mix-blend-screen"
            />
          )}
        </span>
      </span>
    </span>
  );
}

function StudioMicFallbackSvg({ active }: { active: boolean }) {
  return (
    <svg
      viewBox="0 0 64 64"
      className="w-full h-full p-2.5"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="micMeshGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#f1f5f9" />
          <stop offset="48%" stopColor="#94a3b8" />
          <stop offset="100%" stopColor="#334155" />
        </linearGradient>
        <linearGradient id="micBodyGrad" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#0f172a" />
          <stop offset="32%" stopColor="#475569" />
          <stop offset="56%" stopColor="#1e293b" />
          <stop offset="100%" stopColor="#020617" />
        </linearGradient>
        <linearGradient id="micCollarGrad" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#475569" />
          <stop offset="40%" stopColor="#e2e8f0" />
          <stop offset="75%" stopColor="#64748b" />
          <stop offset="100%" stopColor="#1e293b" />
        </linearGradient>
        <pattern id="micGrillePattern" width="4" height="4" patternUnits="userSpaceOnUse">
          <path d="M 0 2 L 4 2 M 2 0 L 2 4" stroke="rgba(15,23,42,0.52)" strokeWidth="0.7" />
        </pattern>
      </defs>
      {/* Mesh Capsule */}
      <rect x="21" y="9" width="22" height="25" rx="11" fill="url(#micMeshGrad)" />
      <rect x="21" y="9" width="22" height="25" rx="11" fill="url(#micGrillePattern)" />
      {/* Specular capsule highlight */}
      <rect x="24" y="12" width="5" height="17" rx="2.5" fill="rgba(255,255,255,0.28)" />
      {/* Machined collar */}
      <rect x="19" y="31.5" width="26" height="4.5" rx="1.6" fill="url(#micCollarGrad)" />
      {/* Anodized barrel */}
      <rect x="20.5" y="36" width="23" height="20" rx="2.2" fill="url(#micBodyGrad)" />
      {/* Subtle ring indicator */}
      <rect
        x="27"
        y="40.5"
        width="10"
        height="1.6"
        rx="0.8"
        fill={active ? '#34d399' : '#94a3b8'}
      />
    </svg>
  );
}

/**
 * Compact metallic 3D condenser microphone glyph for buttons and inline controls.
 */
export function StudioMicGlyph({
  active = false,
  className = 'w-4 h-4',
}: {
  active?: boolean;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={`${className} shrink-0`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="smgCapsule" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#f8fafc" />
          <stop offset="45%" stopColor="#cbd5e1" />
          <stop offset="100%" stopColor="#475569" />
        </linearGradient>
        <linearGradient id="smgBody" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#334155" />
          <stop offset="35%" stopColor="#e2e8f0" />
          <stop offset="70%" stopColor="#64748b" />
          <stop offset="100%" stopColor="#1e293b" />
        </linearGradient>
      </defs>
      <rect x="8.2" y="2.2" width="7.6" height="10.2" rx="3.8" fill="url(#smgCapsule)" />
      <path
        d="M8.6 5.2h6.8M8.4 7.5h7.2M8.6 9.8h6.8M10.7 2.6v9.4M13.3 2.6v9.4"
        stroke="rgba(15,23,42,0.42)"
        strokeWidth="0.65"
      />
      <rect x="7.4" y="11.2" width="9.2" height="1.9" rx="0.9" fill="url(#smgBody)" />
      <rect x="8.6" y="13.1" width="6.8" height="5.4" rx="1.2" fill="url(#smgBody)" />
      <rect
        x="10.4"
        y="14.7"
        width="3.2"
        height="1.1"
        rx="0.55"
        fill={active ? '#34d399' : '#0f172a'}
        fillOpacity={active ? '1' : '0.45'}
      />
      <path
        d="M9.5 18.5h5v2a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1v-2Z"
        fill="url(#smgBody)"
      />
    </svg>
  );
}
