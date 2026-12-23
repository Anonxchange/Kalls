import type { AgentAmbience } from '../types';

export interface AgentAmbienceController {
  stop: () => void;
}

/**
 * Generates an ultra-subtle procedural background room tone via Web Audio API
 * (no external audio assets required) for AI Voice Agent previews and calls.
 */
export function startAgentAmbience(mode?: AgentAmbience): AgentAmbienceController {
  if (!mode || mode === 'none' || typeof window === 'undefined') {
    return { stop: () => {} };
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    return { stop: () => {} };
  }

  let ctx: AudioContext | null = null;
  let stopped = false;
  let modulationTimer: ReturnType<typeof setInterval> | null = null;

  try {
    ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const sampleRate = ctx.sampleRate;
    const durationSec = 4;
    const bufferSize = sampleRate * durationSec;
    const noiseBuffer = ctx.createBuffer(1, bufferSize, sampleRate);
    const data = noiseBuffer.getChannelData(0);

    // Filtered pink/brown noise for warm, non-hissy room tone
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < bufferSize; i += 1) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.04;
      b6 = white * 0.115926;
      data[i] = Math.max(-1, Math.min(1, pink));
    }

    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    source.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = mode === 'quiet_cafe' ? 520 : 340;
    filter.Q.value = mode === 'quiet_cafe' ? 0.55 : 0.75;

    const masterGain = ctx.createGain();
    const targetGain = mode === 'quiet_cafe' ? 0.036 : 0.022;
    masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    masterGain.gain.exponentialRampToValueAtTime(targetGain, ctx.currentTime + 0.45);

    source.connect(filter);
    filter.connect(masterGain);
    masterGain.connect(ctx.destination);
    source.start();

    // Gentle organic movement for cafe murmur feel
    if (mode === 'quiet_cafe') {
      modulationTimer = setInterval(() => {
        if (stopped || !ctx) return;
        const drift = targetGain * (0.82 + Math.random() * 0.36);
        try {
          masterGain.gain.setTargetAtTime(drift, ctx.currentTime, 0.7);
        } catch {
          // ignore
        }
      }, 1400);
    }

    return {
      stop: () => {
        if (stopped) return;
        stopped = true;
        if (modulationTimer) {
          clearInterval(modulationTimer);
          modulationTimer = null;
        }
        const activeCtx = ctx;
        ctx = null;
        if (!activeCtx) return;
        try {
          masterGain.gain.cancelScheduledValues(activeCtx.currentTime);
          masterGain.gain.setTargetAtTime(0.0001, activeCtx.currentTime, 0.08);
          setTimeout(() => {
            try {
              source.stop();
            } catch {
              // ignore
            }
            void activeCtx.close().catch(() => {});
          }, 220);
        } catch {
          void activeCtx.close().catch(() => {});
        }
      },
    };
  } catch {
    if (ctx) {
      void ctx.close().catch(() => {});
    }
    return { stop: () => {} };
  }
}

export function getAgentPlaybackRate(speed?: 'calm' | 'normal' | 'brisk'): number {
  if (speed === 'calm') return 0.93;
  if (speed === 'brisk') return 1.08;
  return 1.0;
}
