// Client-side Web Audio utilities for real-time 16kHz PCM16 mic capture & 8kHz mu-law playback

const MULAW_TO_FLOAT32 = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const mu = ~i & 0xff;
  const sign = mu & 0x80;
  const exponent = (mu >> 4) & 0x07;
  const mantissa = mu & 0x0f;
  let sample = ((mantissa << 3) + 0x84) << exponent;
  sample -= 0x84;
  const signed = sign ? -sample : sample;
  MULAW_TO_FLOAT32[i] = signed / 32768;
}

export function decodeMulawBytesToFloat32(bytes: Uint8Array): Float32Array {
  const out = new Float32Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    out[i] = MULAW_TO_FLOAT32[bytes[i]];
  }
  return out;
}

export interface MicHighPassState {
  prevX: number;
  prevY: number;
}

export function applyVoiceHighPassInPlace(
  samples: Float32Array,
  sampleRate: number,
  state: MicHighPassState,
): number {
  if (samples.length === 0) return 0;
  const rc = 1 / (2 * Math.PI * 85);
  const dt = 1 / Math.max(8000, sampleRate);
  const alpha = rc / (rc + dt);
  let prevX = state.prevX;
  let prevY = state.prevY;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    const x = samples[i];
    const y = alpha * (prevY + x - prevX);
    prevX = x;
    prevY = y;
    samples[i] = y;
    sumSq += y * y;
  }
  state.prevX = prevX;
  state.prevY = prevY;
  return Math.sqrt(sumSq / samples.length);
}

export function downsampleFloat32ToPcm16Bytes(input: Float32Array, fromRate: number, toRate = 16000): Uint8Array {
  if (input.length === 0) return new Uint8Array(0);
  if (fromRate === toRate) {
    const buf = new ArrayBuffer(input.length * 2);
    const view = new DataView(buf);
    for (let i = 0; i < input.length; i++) {
      const clamped = Math.max(-1, Math.min(1, input[i]));
      view.setInt16(i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    }
    return new Uint8Array(buf);
  }
  const ratio = fromRate / toRate;
  const outLen = Math.max(1, Math.floor(input.length / ratio));
  const buf = new ArrayBuffer(outLen * 2);
  const view = new DataView(buf);
  if (ratio > 1) {
    // Anti-aliased box-averaging across each target sample window preserves crisp consonants (s, t, k, f)
    for (let i = 0; i < outLen; i++) {
      const start = Math.floor(i * ratio);
      const end = Math.min(input.length, Math.max(start + 1, Math.floor((i + 1) * ratio)));
      let sum = 0;
      for (let j = start; j < end; j++) {
        sum += input[j];
      }
      const sample = Math.max(-1, Math.min(1, sum / (end - start)));
      view.setInt16(i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
    }
  } else {
    for (let i = 0; i < outLen; i++) {
      const pos = i * ratio;
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const s0 = input[idx] ?? 0;
      const s1 = input[Math.min(input.length - 1, idx + 1)] ?? s0;
      const sample = Math.max(-1, Math.min(1, s0 + (s1 - s0) * frac));
      view.setInt16(i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
    }
  }
  return new Uint8Array(buf);
}

export function encodePcm16BytesAsWav(pcmChunks: Uint8Array[], sampleRate = 16000): Uint8Array {
  const totalBytes = pcmChunks.reduce((acc, c) => acc + c.byteLength, 0);
  const wav = new Uint8Array(44 + totalBytes);
  const view = new DataView(wav.buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      wav[offset + i] = str.charCodeAt(i);
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + totalBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, totalBytes, true);

  let offset = 44;
  for (const chunk of pcmChunks) {
    wav.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return wav;
}

export function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}
