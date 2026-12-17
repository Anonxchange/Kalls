// Blob-URL AudioWorkletProcessor with 85Hz high-pass rumble filter, DC removal,
// and zero-churn 40ms (640-sample) 16kHz PCM16 frame emission off the UI thread.

export const MIC_WORKLET_PROCESSOR_NAME = 'relaytone-mic-processor';

const MIC_WORKLET_SOURCE = `
class RelayToneMicProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._inBuf = new Float32Array(8192);
    this._inLen = 0;
    this._readPos = 0;
    this._ratio = sampleRate / 16000;
    // 640 samples @ 16kHz = 40ms (halves WebSocket churn while staying optimal for Deepgram Flux/Nova-3)
    this._frameSamples = 640;
    this._outPcm = new Int16Array(this._frameSamples);
    this._outIdx = 0;
    this._sumSq = 0;

    // 1st-order 85Hz high-pass + DC-block filter coefficients
    const rc = 1 / (2 * Math.PI * 85);
    const dt = 1 / Math.max(8000, sampleRate);
    this._hpAlpha = rc / (rc + dt);
    this._prevX = 0;
    this._prevY = 0;
  }

  process(inputs) {
    const channel = inputs && inputs[0] && inputs[0][0];
    if (!channel || channel.length === 0) return true;

    const needed = this._inLen + channel.length;
    if (needed > this._inBuf.length) {
      const next = new Float32Array(Math.max(needed * 2, 8192));
      next.set(this._inBuf.subarray(0, this._inLen));
      this._inBuf = next;
    }

    // Apply 85Hz high-pass filter inline so rumble, AC hum, and handling thuds do not bias VAD or STT
    const alpha = this._hpAlpha;
    let prevX = this._prevX;
    let prevY = this._prevY;
    let writePos = this._inLen;
    for (let i = 0; i < channel.length; i++) {
      const x = channel[i];
      const y = alpha * (prevY + x - prevX);
      prevX = x;
      prevY = y;
      this._inBuf[writePos++] = y;
    }
    this._prevX = prevX;
    this._prevY = prevY;
    this._inLen = writePos;

    const ratio = this._ratio;
    while (this._readPos + ratio <= this._inLen) {
      let sample = 0;
      if (ratio === 1) {
        sample = this._inBuf[Math.floor(this._readPos)] || 0;
      } else if (ratio > 1) {
        const start = Math.floor(this._readPos);
        const end = Math.min(this._inLen, Math.max(start + 1, Math.floor(this._readPos + ratio)));
        let sum = 0;
        for (let j = start; j < end; j++) {
          sum += this._inBuf[j];
        }
        sample = sum / (end - start);
      } else {
        const idx = Math.floor(this._readPos);
        const frac = this._readPos - idx;
        const s0 = this._inBuf[idx] || 0;
        const s1 = this._inBuf[Math.min(this._inLen - 1, idx + 1)] || s0;
        sample = s0 + (s1 - s0) * frac;
      }

      const clamped = sample < -1 ? -1 : sample > 1 ? 1 : sample;
      this._sumSq += clamped * clamped;
      this._outPcm[this._outIdx++] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
      this._readPos += ratio;

      if (this._outIdx === this._frameSamples) {
        const rms = Math.sqrt(this._sumSq / this._frameSamples);
        const transferBuf = this._outPcm.buffer;
        this.port.postMessage({ pcm16Buffer: transferBuf, rms, frameMs: 40 }, [transferBuf]);
        this._outPcm = new Int16Array(this._frameSamples);
        this._outIdx = 0;
        this._sumSq = 0;
      }
    }

    const drop = Math.floor(this._readPos);
    if (drop > 0) {
      this._inBuf.copyWithin(0, drop, this._inLen);
      this._inLen -= drop;
      this._readPos -= drop;
    }

    return true;
  }
}

registerProcessor('${MIC_WORKLET_PROCESSOR_NAME}', RelayToneMicProcessor);
`;

export function createMicWorkletBlobUrl(): string {
  const blob = new Blob([MIC_WORKLET_SOURCE], { type: 'application/javascript' });
  return URL.createObjectURL(blob);
}
