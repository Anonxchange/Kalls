import React, { useEffect, useId, useRef, useState } from 'react';
import type { AgentOrbColor } from '../types';

export type AgentOrbState = 'idle' | 'listening' | 'thinking' | 'speaking';

export interface AgentOrbPalette {
  id: AgentOrbColor;
  label: string;
  highlight: string;
  mid: string;
  deep: string;
  accent: string;
  glow: string;
  swatch: string;
}

export const AGENT_ORB_PALETTES: AgentOrbPalette[] = [
  {
    id: 'rose',
    label: 'Blush Rose',
    highlight: '#fae2e8',
    mid: '#e6a5b8',
    deep: '#be7691',
    accent: '#f7c6b8',
    glow: 'rgba(218, 134, 162, 0.42)',
    swatch: 'linear-gradient(135deg, #f9d5df 0%, #d98aa5 100%)',
  },
  {
    id: 'cobalt',
    label: 'Cobalt Teal',
    highlight: '#b5f4f6',
    mid: '#3b82f6',
    deep: '#1d358c',
    accent: '#2dd4bf',
    glow: 'rgba(59, 130, 246, 0.42)',
    swatch: 'linear-gradient(135deg, #67e8f9 0%, #2563eb 100%)',
  },
  {
    id: 'coral',
    label: 'Sunset Coral',
    highlight: '#fde6d0',
    mid: '#f48668',
    deep: '#c24656',
    accent: '#fbbf24',
    glow: 'rgba(244, 134, 104, 0.42)',
    swatch: 'linear-gradient(135deg, #fdba74 0%, #e14d63 100%)',
  },
  {
    id: 'violet',
    label: 'Iris Mint',
    highlight: '#d6f8ec',
    mid: '#9b87f5',
    deep: '#5b3df5',
    accent: '#5eead4',
    glow: 'rgba(139, 92, 246, 0.42)',
    swatch: 'linear-gradient(135deg, #99f6e4 0%, #6d4aff 100%)',
  },
  {
    id: 'amber',
    label: 'Warm Ochre',
    highlight: '#fef1c7',
    mid: '#e6a23c',
    deep: '#b4532a',
    accent: '#f59e0b',
    glow: 'rgba(230, 162, 60, 0.42)',
    swatch: 'linear-gradient(135deg, #fde68a 0%, #c25e28 100%)',
  },
  {
    id: 'berry',
    label: 'Midnight Berry',
    highlight: '#f5b8df',
    mid: '#8b46d9',
    deep: '#241b5c',
    accent: '#38bdf8',
    glow: 'rgba(139, 70, 217, 0.44)',
    swatch: 'linear-gradient(135deg, #f472b6 0%, #31247c 100%)',
  },
];

export function getAgentOrbPalette(color?: AgentOrbColor): AgentOrbPalette {
  return AGENT_ORB_PALETTES.find((p) => p.id === color) ?? AGENT_ORB_PALETTES[0];
}

interface AgentVoiceOrbProps {
  state: AgentOrbState;
  color?: AgentOrbColor;
  onColorChange?: (color: AgentOrbColor) => void;
  /** Optional 0..1 live audio level (ref or number) to drive organic speech motion */
  audioLevelRef?: React.MutableRefObject<number>;
  audioLevel?: number;
  size?: number;
  agentName?: string;
  subtitle?: string;
  showColorPicker?: boolean;
  onClick?: () => void;
  ariaLabel?: string;
  className?: string;
}

/**
 * Fish Audio-inspired organic speech-bubble character with tactile rough-grain multi-color
 * gradient, expressive blinking capsule eyes, and live audio-reactive motion.
 */
export const AgentVoiceOrb: React.FC<AgentVoiceOrbProps> = ({
  state,
  color = 'rose',
  onColorChange,
  audioLevelRef,
  audioLevel = 0,
  size = 152,
  agentName,
  subtitle,
  showColorPicker = true,
  onClick,
  ariaLabel,
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');
  const palette = getAgentOrbPalette(color);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const bodyGroupRef = useRef<SVGGElement | null>(null);
  const eyesGroupRef = useRef<SVGGElement | null>(null);
  const haloRef = useRef<HTMLDivElement | null>(null);
  const accentBlobRef = useRef<SVGCircleElement | null>(null);

  const [blinking, setBlinking] = useState(false);

  // Natural occasional blink loop
  useEffect(() => {
    let blinkTimeout: ReturnType<typeof setTimeout> | null = null;
    let closeTimeout: ReturnType<typeof setTimeout> | null = null;
    let active = true;

    const scheduleBlink = () => {
      if (!active) return;
      const delay = 2600 + Math.random() * 2600;
      blinkTimeout = setTimeout(() => {
        if (!active) return;
        setBlinking(true);
        closeTimeout = setTimeout(() => {
          if (!active) return;
          setBlinking(false);
          scheduleBlink();
        }, 125);
      }, delay);
    };

    scheduleBlink();
    return () => {
      active = false;
      if (blinkTimeout) clearTimeout(blinkTimeout);
      if (closeTimeout) clearTimeout(closeTimeout);
    };
  }, []);

  // Smooth 60fps organic animation loop driven by state + live audio amplitude
  useEffect(() => {
    let rafId = 0;
    let smoothLevel = 0;
    const startTime = performance.now();

    const tick = (now: number) => {
      const t = (now - startTime) / 1000;
      const rawLevel = audioLevelRef ? audioLevelRef.current : audioLevel;
      const clampedTarget = Math.max(0, Math.min(1, Number.isFinite(rawLevel) ? rawLevel : 0));

      // Decay ref gently if caller only pushes peaks
      if (audioLevelRef && audioLevelRef.current > 0.002) {
        audioLevelRef.current *= 0.89;
      }

      // Synthetic vocal cadence floor while speaking so orb stays lively even between PCM frames
      const syntheticSpeak =
        state === 'speaking'
          ? 0.22 +
            0.18 * Math.abs(Math.sin(t * 7.4)) +
            0.12 * Math.abs(Math.sin(t * 13.1 + 1.2))
          : state === 'listening'
            ? 0.06 + 0.04 * Math.sin(t * 3.8)
            : 0;

      const target = Math.max(clampedTarget, syntheticSpeak);
      smoothLevel += (target - smoothLevel) * 0.22;

      let scaleX = 1;
      let scaleY = 1;
      let translateY = 0;
      let rotateDeg = 0;
      let eyeX = 0;
      let eyeY = 0;
      let eyeScaleY = 1;
      let haloScale = 1;
      let haloOpacity = 0.28;

      if (state === 'speaking') {
        const bounce = Math.sin(t * 9.5) * (0.025 + smoothLevel * 0.065);
        scaleX = 1 + smoothLevel * 0.075 - bounce * 0.65;
        scaleY = 1 + smoothLevel * 0.04 + bounce;
        translateY = -Math.abs(Math.sin(t * 5.2)) * (3 + smoothLevel * 5.5);
        rotateDeg = Math.sin(t * 4.1) * (2.6 + smoothLevel * 3.8);
        eyeX = Math.sin(t * 2.4) * 3.2;
        eyeY = -2.2 - smoothLevel * 3.2;
        eyeScaleY = 1 + smoothLevel * 0.14;
        haloScale = 1.05 + smoothLevel * 0.24;
        haloOpacity = 0.36 + smoothLevel * 0.38;
      } else if (state === 'thinking') {
        scaleX = 1 + Math.sin(t * 4.4) * 0.032;
        scaleY = 1 - Math.sin(t * 4.4) * 0.032;
        translateY = Math.sin(t * 3.2) * 3.5;
        rotateDeg = Math.sin(t * 2.6) * 5.2;
        eyeX = Math.sin(t * 3.4) * 7.2;
        eyeY = -2.8 + Math.cos(t * 3.4) * 1.8;
        eyeScaleY = 0.88 + Math.abs(Math.sin(t * 4.4)) * 0.14;
        haloScale = 1.02 + Math.abs(Math.sin(t * 3.2)) * 0.12;
        haloOpacity = 0.32 + Math.abs(Math.sin(t * 3.2)) * 0.22;
      } else if (state === 'listening') {
        scaleX = 1.02 + smoothLevel * 0.055 + Math.sin(t * 3.2) * 0.015;
        scaleY = 1.02 + smoothLevel * 0.055 - Math.sin(t * 3.2) * 0.015;
        translateY = Math.sin(t * 2.5) * 2.4 - smoothLevel * 2.5;
        rotateDeg = Math.sin(t * 1.9) * 1.8;
        eyeX = Math.sin(t * 1.3) * 2.6;
        eyeY = -0.8 + Math.cos(t * 1.7) * 1.2;
        eyeScaleY = 1.07 + smoothLevel * 0.12;
        haloScale = 1.06 + smoothLevel * 0.22;
        haloOpacity = 0.3 + smoothLevel * 0.36;
      } else {
        // Idle gentle organic breathing
        scaleX = 1 + Math.sin(t * 1.8) * 0.016;
        scaleY = 1 - Math.sin(t * 1.8) * 0.016;
        translateY = Math.sin(t * 1.6) * 2.6;
        rotateDeg = Math.sin(t * 1.1) * 1.4;
        eyeX = Math.sin(t * 0.75) * 2.4;
        eyeY = Math.cos(t * 0.9) * 1.1;
        eyeScaleY = 1;
        haloScale = 0.98 + Math.sin(t * 1.8) * 0.04;
        haloOpacity = 0.22;
      }

      if (bodyGroupRef.current) {
        bodyGroupRef.current.style.transform = `translate3d(0px, ${translateY.toFixed(2)}px, 0px) rotate(${rotateDeg.toFixed(2)}deg) scale(${scaleX.toFixed(3)}, ${scaleY.toFixed(3)})`;
      }
      if (eyesGroupRef.current) {
        const finalEyeY = blinking ? 0.12 : eyeScaleY;
        eyesGroupRef.current.style.transform = `translate3d(${eyeX.toFixed(2)}px, ${eyeY.toFixed(2)}px, 0px) scale(1, ${finalEyeY.toFixed(3)})`;
      }
      if (haloRef.current) {
        haloRef.current.style.transform = `scale(${haloScale.toFixed(3)})`;
        haloRef.current.style.opacity = haloOpacity.toFixed(2);
      }
      if (accentBlobRef.current) {
        const cx = 148 + Math.sin(t * (state === 'speaking' ? 2.6 : 1.1)) * 22;
        const cy = 68 + Math.cos(t * (state === 'speaking' ? 2.1 : 0.9)) * 20;
        accentBlobRef.current.setAttribute('cx', cx.toFixed(1));
        accentBlobRef.current.setAttribute('cy', cy.toFixed(1));
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [state, audioLevel, audioLevelRef, blinking]);

  const statusText =
    subtitle ||
    (state === 'speaking'
      ? 'Speaking…'
      : state === 'thinking'
        ? 'Thinking…'
        : state === 'listening'
          ? 'Listening…'
          : 'Ready to talk');

  const interactiveProps = onClick
    ? {
        role: 'button' as const,
        tabIndex: 0,
        onClick,
        onKeyDown: (e: React.KeyboardEvent) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onClick();
          }
        },
        'aria-label': ariaLabel || `${agentName || 'AI Agent'} — ${statusText}`,
      }
    : {};

  return (
    <div className={`rt-voice-orb-wrap ${className}`}>
      <div
        ref={stageRef}
        className={`rt-voice-orb-stage ${onClick ? 'cursor-pointer' : ''}`}
        style={{ width: size, height: size }}
        {...interactiveProps}
      >
        <div
          ref={haloRef}
          className="rt-voice-orb-halo"
          aria-hidden="true"
          style={{
            background: `radial-gradient(circle, ${palette.glow} 0%, transparent 70%)`,
          }}
        />

        {state === 'listening' && (
          <span
            className="rt-voice-orb-ring"
            aria-hidden="true"
            style={{ borderColor: palette.mid }}
          />
        )}

        <svg
          viewBox="0 0 220 220"
          width={size}
          height={size}
          className="rt-voice-orb-svg"
          aria-hidden="true"
        >
          <defs>
            {/* Iconic Fish Audio organic speech-bubble silhouette */}
            <clipPath id={`orbClip-${uid}`}>
              <path d="M112 24 C162 24 198 60 198 109 C198 158 161 196 111 196 C94 196 77 192 64 188 C51 186 41 190 36 184 C32 178 38 166 36 152 C27 139 24 124 24 109 C24 60 62 24 112 24 Z" />
            </clipPath>

            {/* Primary 3D pillowy multi-stop gradient */}
            <radialGradient id={`orbGrad-${uid}`} cx="58%" cy="28%" r="74%" fx="60%" fy="24%">
              <stop offset="0%" stopColor={palette.highlight} />
              <stop offset="44%" stopColor={palette.mid} />
              <stop offset="86%" stopColor={palette.deep} />
              <stop offset="100%" stopColor={palette.deep} />
            </radialGradient>

            {/* Moving secondary rough-color wash */}
            <radialGradient id={`orbAccent-${uid}`} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor={palette.accent} stopOpacity="0.62" />
              <stop offset="100%" stopColor={palette.accent} stopOpacity="0" />
            </radialGradient>

            {/* Soft top specular highlight & subtle inner rim depth */}
            <radialGradient id={`orbSpec-${uid}`} cx="52%" cy="18%" r="48%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.52" />
              <stop offset="60%" stopColor="#ffffff" stopOpacity="0.08" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
            </radialGradient>

            <radialGradient id={`orbInnerShade-${uid}`} cx="50%" cy="46%" r="55%">
              <stop offset="70%" stopColor="rgba(18, 12, 34, 0)" />
              <stop offset="100%" stopColor="rgba(18, 12, 34, 0.24)" />
            </radialGradient>

            {/* Tactile rough stippled analog grain (fine grit + coarse tooth) */}
            <filter id={`orbGrainFine-${uid}`} x="0%" y="0%" width="100%" height="100%" colorInterpolationFilters="sRGB">
              <feTurbulence
                type="fractalNoise"
                baseFrequency="1.22"
                numOctaves="4"
                seed="11"
                stitchTiles="stitch"
                result="noise"
              />
              <feColorMatrix type="saturate" values="0" in="noise" result="grayNoise" />
              <feComponentTransfer in="grayNoise" result="crispNoise">
                <feFuncR type="linear" slope="2.2" intercept="-0.58" />
                <feFuncG type="linear" slope="2.2" intercept="-0.58" />
                <feFuncB type="linear" slope="2.2" intercept="-0.58" />
                <feFuncA type="linear" slope="0.68" />
              </feComponentTransfer>
            </filter>

            <filter id={`orbGrainCoarse-${uid}`} x="0%" y="0%" width="100%" height="100%" colorInterpolationFilters="sRGB">
              <feTurbulence
                type="turbulence"
                baseFrequency="0.58"
                numOctaves="3"
                seed="23"
                stitchTiles="stitch"
                result="coarse"
              />
              <feColorMatrix type="saturate" values="0" in="coarse" result="grayCoarse" />
              <feComponentTransfer in="grayCoarse" result="tooth">
                <feFuncR type="linear" slope="1.75" intercept="-0.36" />
                <feFuncG type="linear" slope="1.75" intercept="-0.36" />
                <feFuncB type="linear" slope="1.75" intercept="-0.36" />
                <feFuncA type="linear" slope="0.34" />
              </feComponentTransfer>
            </filter>

            <filter id={`orbShadow-${uid}`} x="-18%" y="-18%" width="136%" height="140%">
              <feDropShadow dx="0" dy="10" stdDeviation="10" floodColor={palette.deep} floodOpacity="0.24" />
            </filter>
          </defs>

          <g
            ref={bodyGroupRef}
            style={{ transformOrigin: '110px 110px', willChange: 'transform' }}
            filter={`url(#orbShadow-${uid})`}
          >
            <g clipPath={`url(#orbClip-${uid})`}>
              {/* Base multi-stop gradient */}
              <rect x="0" y="0" width="220" height="220" fill={`url(#orbGrad-${uid})`} />

              {/* Drifting secondary color cloud */}
              <circle
                ref={accentBlobRef}
                cx="148"
                cy="68"
                r="76"
                fill={`url(#orbAccent-${uid})`}
              />

              {/* Soft specular dome */}
              <ellipse cx="116" cy="64" rx="76" ry="52" fill={`url(#orbSpec-${uid})`} />

              {/* Subtle 3D rim depth */}
              <rect x="0" y="0" width="220" height="220" fill={`url(#orbInnerShade-${uid})`} />

              {/* Tactile rough grainy surface texture: fine stipple + coarse analog tooth */}
              <rect
                x="0"
                y="0"
                width="220"
                height="220"
                filter={`url(#orbGrainFine-${uid})`}
                opacity="0.92"
                style={{ mixBlendMode: 'overlay' }}
              />
              <rect
                x="0"
                y="0"
                width="220"
                height="220"
                filter={`url(#orbGrainCoarse-${uid})`}
                opacity="0.48"
                style={{ mixBlendMode: 'multiply' }}
              />
              <rect
                x="0"
                y="0"
                width="220"
                height="220"
                filter={`url(#orbGrainFine-${uid})`}
                opacity="0.52"
                style={{ mixBlendMode: 'soft-light' }}
              />
            </g>

            {/* Expressive animated white pill eyes */}
            <g
              ref={eyesGroupRef}
              style={{ transformOrigin: '110px 104px', willChange: 'transform' }}
            >
              <rect
                x="82"
                y="84"
                width="17"
                height="41"
                rx="8.5"
                fill="#ffffff"
                opacity="0.97"
              />
              <rect
                x="123"
                y="84"
                width="17"
                height="41"
                rx="8.5"
                fill="#ffffff"
                opacity="0.97"
              />
            </g>
          </g>
        </svg>
      </div>

      {(agentName || statusText) && (
        <div className="rt-voice-orb-meta">
          {agentName && <strong className="rt-voice-orb-name">{agentName}</strong>}
          <span className={`rt-voice-orb-status is-${state}`}>{statusText}</span>
        </div>
      )}

      {showColorPicker && onColorChange && (
        <div className="rt-voice-orb-swatches" role="group" aria-label="Agent orb color theme">
          {AGENT_ORB_PALETTES.map((p) => {
            const active = p.id === palette.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onColorChange(p.id)}
                title={p.label}
                aria-label={`${p.label} rough gradient`}
                aria-pressed={active}
                className={`rt-voice-orb-swatch ${active ? 'active' : ''}`}
                style={{ background: p.swatch }}
              />
            );
          })}
        </div>
      )}
    </div>
  );
};
