/**
 * Studio-grade client audio engine for the Relaytone interactive homepage demo.
 * Uses server-synthesized Deepgram Aura-2 voices (/api/public/demo-voice)
 * with in-memory audio caching and lookahead prefetching so speaker turns flow
 * naturally like a real phone call — never robotic browser SpeechSynthesis.
 */

export interface DemoSpeechLine {
  lineId: string;
  text: string;
  role: 'caller' | 'agent';
}

let activeAudioCtx: AudioContext | null = null;
let activeAudioElement: HTMLAudioElement | null = null;
const cachedAudioUrlByLineId = new Map<string, string>();
const inFlightFetchByLineId = new Map<string, Promise<string | null>>();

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

function base64ToBlobUrl(base64: string, mimeType: string): string {
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType || 'audio/mpeg' });
  return URL.createObjectURL(blob);
}

/**
 * Fetches and caches a Deepgram Aura-2 audio clip for a given allowlisted homepage lineId.
 */
export function prefetchDemoVoiceLine(lineId: string): Promise<string | null> {
  if (typeof window === 'undefined' || !lineId) return Promise.resolve(null);
  const existing = cachedAudioUrlByLineId.get(lineId);
  if (existing) return Promise.resolve(existing);

  const pending = inFlightFetchByLineId.get(lineId);
  if (pending) return pending;

  const task = fetch('/api/public/demo-voice', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lineId }),
  })
    .then(async (resp) => {
      if (!resp.ok) return null;
      const data = (await resp.json()) as {
        ok?: boolean;
        audioBase64?: string;
        mimeType?: string;
      };
      if (!data.ok || !data.audioBase64) return null;
      const blobUrl = base64ToBlobUrl(data.audioBase64, data.mimeType || 'audio/mpeg');
      cachedAudioUrlByLineId.set(lineId, blobUrl);
      return blobUrl;
    })
    .catch(() => null)
    .finally(() => {
      inFlightFetchByLineId.delete(lineId);
    });

  inFlightFetchByLineId.set(lineId, task);
  return task;
}

export function stopDemoSpeech(): void {
  if (activeAudioElement) {
    try {
      activeAudioElement.pause();
      activeAudioElement.currentTime = 0;
      activeAudioElement.onended = null;
      activeAudioElement.onerror = null;
    } catch {
      // Ignore cleanup errors
    }
    activeAudioElement = null;
  }
}

function waitWithCancel(ms: number, signal: { cancelled: boolean }): Promise<void> {
  return new Promise((resolve) => {
    if (signal.cancelled) {
      resolve();
      return;
    }
    const timer = window.setTimeout(() => {
      window.clearInterval(poll);
      resolve();
    }, ms);
    const poll = window.setInterval(() => {
      if (signal.cancelled) {
        window.clearTimeout(timer);
        window.clearInterval(poll);
        resolve();
      }
    }, 60);
  });
}

/**
 * Plays a single demo line using mature Deepgram Aura-2 audio fetched from the server.
 * Falls back cleanly to timed visual pacing only if muted or if the server voice is unavailable.
 */
export async function speakDemoLine(
  line: DemoSpeechLine,
  soundEnabled: boolean,
  signal: { cancelled: boolean },
): Promise<void> {
  if (signal.cancelled) return;

  const fallbackDelayMs = Math.max(1250, Math.min(2800, line.text.length * 44));
  if (!soundEnabled || typeof window === 'undefined') {
    await waitWithCancel(fallbackDelayMs, signal);
    return;
  }

  const audioUrl = await prefetchDemoVoiceLine(line.lineId);
  if (signal.cancelled) return;

  if (!audioUrl) {
    await waitWithCancel(fallbackDelayMs, signal);
    return;
  }

  await new Promise<void>((resolve) => {
    if (signal.cancelled) {
      resolve();
      return;
    }

    stopDemoSpeech();
    const audio = new Audio(audioUrl);
    audio.volume = 0.96;
    activeAudioElement = audio;

    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(safetyTimer);
      window.clearInterval(cancelPoll);
      if (activeAudioElement === audio) {
        activeAudioElement = null;
      }
      resolve();
    };

    const safetyTimer = window.setTimeout(finish, Math.max(9000, fallbackDelayMs * 3));
    const cancelPoll = window.setInterval(() => {
      if (signal.cancelled) {
        stopDemoSpeech();
        finish();
      }
    }, 60);

    audio.onended = () => {
      window.setTimeout(finish, 260);
    };
    audio.onerror = () => {
      finish();
    };

    audio.play().catch(() => {
      // Browser autoplay block or transient decode issue — pace gracefully
      window.setTimeout(finish, fallbackDelayMs);
    });
  });
}
