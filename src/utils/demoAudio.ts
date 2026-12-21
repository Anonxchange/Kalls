/**
 * Clean client-side audio engine for the Relaytone interactive homepage demo.
 * Uses subtle Web Audio chimes paired with SpeechSynthesis when available,
 * with deterministic fallback timing so the demo always completes cleanly.
 */

export interface DemoSpeechLine {
  text: string;
  role: 'caller' | 'agent';
}

let activeAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!activeAudioCtx || activeAudioCtx.state === 'closed') {
    activeAudioCtx = new Ctx();
  }
  if (activeAudioCtx.state === 'suspended') {
    activeAudioCtx.resume().catch(() => {});
  }
  return activeAudioCtx;
}

/** Plays a refined, understated harmonic connect chime */
export function playDemoChime(kind: 'connect' | 'message' = 'connect'): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    const gain = ctx.createGain();
    gain.connect(ctx.destination);

    const freqs = kind === 'connect' ? [523.25, 659.25] : [587.33];
    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const noteGain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.085);

      noteGain.gain.setValueAtTime(0.0001, now + idx * 0.085);
      noteGain.gain.exponentialRampToValueAtTime(0.045, now + idx * 0.085 + 0.02);
      noteGain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.085 + 0.24);

      osc.connect(noteGain);
      noteGain.connect(gain);
      osc.start(now + idx * 0.085);
      osc.stop(now + idx * 0.085 + 0.26);
    });
  } catch {
    // Ignore audio context autoplay restrictions silently.
  }
}

export function stopDemoSpeech(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore browser quirks
    }
  }
}

function pickVoice(role: 'caller' | 'agent'): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  const english = voices.filter((v) => /^en/i.test(v.lang));
  const pool = english.length > 0 ? english : voices;
  if (pool.length === 1) return pool[0];

  if (role === 'agent') {
    return (
      pool.find((v) => /natural|neural|google|samantha|serena|aria/i.test(v.name)) ?? pool[0]
    );
  }
  return (
    pool.find(
      (v) =>
        v !== pool[0] && /daniel|alex|google uk english male|guy|oliver|en-gb|en-us/i.test(v.name)
    ) ?? pool[1]
  );
}

/**
 * Speaks a single demo line with Web Speech API if unmuted & supported,
 * resolving when speech finishes (or after a clean fallback duration).
 */
export function speakDemoLine(
  line: DemoSpeechLine,
  soundEnabled: boolean,
  signal: { cancelled: boolean }
): Promise<void> {
  return new Promise((resolve) => {
    if (signal.cancelled) {
      resolve();
      return;
    }

    const fallbackDelayMs = Math.max(1150, Math.min(2600, line.text.length * 42));

    if (!soundEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      const timer = window.setTimeout(() => resolve(), fallbackDelayMs);
      const checkCancel = window.setInterval(() => {
        if (signal.cancelled) {
          window.clearTimeout(timer);
          window.clearInterval(checkCancel);
          resolve();
        }
      }, 80);
      return;
    }

    try {
      const utterance = new SpeechSynthesisUtterance(line.text);
      const voice = pickVoice(line.role);
      if (voice) utterance.voice = voice;
      utterance.rate = line.role === 'agent' ? 1.02 : 0.98;
      utterance.pitch = line.role === 'agent' ? 1.04 : 0.94;
      utterance.volume = 0.92;

      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(safetyTimer);
        window.clearInterval(cancelPoll);
        resolve();
      };

      const safetyTimer = window.setTimeout(done, Math.max(4500, fallbackDelayMs * 2));
      const cancelPoll = window.setInterval(() => {
        if (signal.cancelled) {
          stopDemoSpeech();
          done();
        }
      }, 80);

      utterance.onend = () => {
        window.setTimeout(done, 240);
      };
      utterance.onerror = () => {
        done();
      };

      window.speechSynthesis.speak(utterance);
    } catch {
      window.setTimeout(resolve, fallbackDelayMs);
    }
  });
}
