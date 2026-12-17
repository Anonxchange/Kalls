"""
Kall Real-Time Seed-VC WebSocket & Speaker Verification Worker (FastAPI + PyTorch CUDA)
- Authenticates HTTP & WebSocket callers via Bearer API key (SEED_VC_API_KEY / RVC_API_KEY)
- Streams 16kHz PCM16 mic chunks -> Seed-VC zero-shot conversion -> crossfaded 8kHz G.711 mu-law
- Logs conversion delay per chunk and returns { type: "audio_mulaw", mulawBase64, delayMs }
- Exposes POST /verify-speaker using speaker embeddings for voice-ownership verification

LICENSE NOTICE:
Seed-VC (https://github.com/Plachtaa/seed-vc) is licensed under GNU GPL-3.0.
If you distribute or deploy modified versions of Seed-VC or coupled code importing it,
comply with the GPL-3.0 license terms (source availability & license notices).
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import io
import json
import logging
import os
import subprocess
import sys
import tempfile
import time
import wave
from math import gcd
from pathlib import Path
from typing import Any, Optional

import httpx
import numpy as np
import torch
import uvicorn
from fastapi import FastAPI, Header, HTTPException, WebSocket, WebSocketDisconnect
from pydantic import BaseModel
from scipy.signal import resample_poly

logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO"),
    format="%(asctime)s [%(levelname)s] %(message)s",
)
logger = logging.getLogger("seed-vc-worker")

app = FastAPI(title="Kall Seed-VC Real-Time Worker")

SEED_VC_API_KEY = (os.getenv("SEED_VC_API_KEY") or os.getenv("RVC_API_KEY") or "").strip()
SEED_VC_REPO_DIR = Path(os.getenv("SEED_VC_REPO_DIR", "/workspace/seed-vc")).resolve()
SEED_VC_DEVICE = os.getenv("SEED_VC_DEVICE", "cuda:0" if torch.cuda.is_available() else "cpu")
SEED_VC_STEPS = int(os.getenv("SEED_VC_STEPS", "4"))
SEED_VC_REF_SECONDS = float(os.getenv("SEED_VC_REF_SECONDS", "6"))  # shorter reference = faster
SEED_VC_CFG_RATE = float(os.getenv("SEED_VC_CFG_RATE", "0.7"))
SEED_VC_PITCH_SHIFT = int(os.getenv("SEED_VC_PITCH_SHIFT", "0"))
SEED_VC_F0_CONDITION = os.getenv("SEED_VC_F0_CONDITION", "false").lower() in ("1", "true", "yes")
SEED_VC_CACHE_DIR = Path(os.getenv("SEED_VC_CACHE_DIR", "/tmp/seedvc_ref_cache"))
SEED_VC_CACHE_DIR.mkdir(parents=True, exist_ok=True)

# Sliding window parameters @ 16kHz mono PCM16 input
INPUT_SR = 16000
BLOCK_SAMPLES = int(os.getenv("SEED_VC_BLOCK_SAMPLES", "3200"))       # 200ms new speech per inference hop
CONTEXT_SAMPLES = int(os.getenv("SEED_VC_CONTEXT_SAMPLES", "8000"))   # 500ms left context
CROSSFADE_SAMPLES = int(os.getenv("SEED_VC_CROSSFADE_SAMPLES", "320"))  # 20ms @ 16kHz (160 samples @ 8kHz)
SPEAKER_SIM_THRESHOLD = float(os.getenv("SPEAKER_SIM_THRESHOLD", "0.72"))

_model_lock = asyncio.Lock()
_infer_lock = asyncio.Lock()  # model caches are shared: one inference at a time
_seedvc_wrapper: Optional[Any] = None
_seedvc_load_error: Optional[str] = None
_speaker_encoder: Optional[Any] = None
_ref_cache: dict[str, Path] = {}


def verify_bearer_token(auth_header: Optional[str]) -> bool:
    if not SEED_VC_API_KEY:
        return False
    if not auth_header or not auth_header.startswith("Bearer "):
        return False
    provided = auth_header[7:].strip()
    return hmac.compare_digest(provided, SEED_VC_API_KEY)


def pcm16_to_mulaw(pcm: np.ndarray) -> bytes:
    """Pure-NumPy ITU-T G.711 mu-law encoder (Python 3.10+ compatible)."""
    if pcm.size == 0:
        return b""
    samples = pcm.astype(np.int32)
    sign = np.where(samples < 0, 0x80, 0)
    magnitude = np.clip(np.abs(samples), 0, 32767) + 0x84

    exponent = np.zeros_like(magnitude, dtype=np.int32)
    for exp in range(7, 0, -1):
        mask = (magnitude >= (1 << (exp + 7))) & (exponent == 0)
        exponent = np.where(mask, exp, exponent)

    mantissa = (magnitude >> (exponent + 3)) & 0x0F
    mulaw = (~(sign | (exponent << 4) | mantissa)) & 0xFF
    return mulaw.astype(np.uint8).tobytes()


def resample_audio(samples: np.ndarray, src_sr: int, dst_sr: int) -> np.ndarray:
    if src_sr == dst_sr or samples.size == 0:
        return samples
    g = gcd(int(src_sr), int(dst_sr))
    return resample_poly(samples.astype(np.float32), int(dst_sr) // g, int(src_sr) // g).astype(np.float32)


def decode_audio_bytes_to_16k_mono(raw_bytes: bytes, mime_hint: str = "audio/wav") -> np.ndarray:
    """Decode WAV/WebM/MP3/OGG/M4A bytes to float32 [-1, 1] mono 16kHz numpy array."""
    # Fast path: RIFF/WAV via soundfile or wave
    try:
        import soundfile as sf  # type: ignore

        data, sr = sf.read(io.BytesIO(raw_bytes), dtype="float32", always_2d=True)
        mono = data.mean(axis=1)
        return resample_audio(mono, int(sr), INPUT_SR)
    except Exception:
        pass

    ext = "webm"
    clean_mime = mime_hint.split(";")[0].strip().lower()
    if "wav" in clean_mime:
        ext = "wav"
    elif "mp3" in clean_mime or "mpeg" in clean_mime:
        ext = "mp3"
    elif "ogg" in clean_mime:
        ext = "ogg"
    elif "mp4" in clean_mime or "m4a" in clean_mime or "aac" in clean_mime:
        ext = "m4a"

    with tempfile.NamedTemporaryFile(suffix=f".{ext}", delete=True) as src_tmp, tempfile.NamedTemporaryFile(
        suffix=".wav", delete=True
    ) as wav_tmp:
        src_tmp.write(raw_bytes)
        src_tmp.flush()
        proc = subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-i",
                src_tmp.name,
                "-ac",
                "1",
                "-ar",
                str(INPUT_SR),
                "-f",
                "wav",
                wav_tmp.name,
            ],
            capture_output=True,
            check=False,
        )
        if proc.returncode != 0:
            raise RuntimeError(f"ffmpeg decode failed: {proc.stderr.decode('utf-8', errors='ignore')[:300]}")
        with wave.open(wav_tmp.name, "rb") as wf:
            frames = wf.readframes(wf.getnframes())
        pcm = np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0
        return pcm


def save_pcm16_wav(path: Path, float_mono: np.ndarray, sample_rate: int = INPUT_SR) -> None:
    int16 = np.clip(np.round(float_mono * 32767.0), -32768, 32767).astype(np.int16)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(int16.tobytes())


def get_seedvc_engine():
    """
    Load Seed-VC model from SEED_VC_REPO_DIR (Plachtaa/seed-vc).
    Supports standard SeedVCWrapper (v1 real-time zero-shot model).
    """
    global _seedvc_wrapper, _seedvc_load_error
    if _seedvc_wrapper is not None:
        return _seedvc_wrapper
    if _seedvc_load_error is not None:
        raise RuntimeError(_seedvc_load_error)

    if not SEED_VC_REPO_DIR.is_dir():
        _seedvc_load_error = (
            f"SEED_VC_REPO_DIR ({SEED_VC_REPO_DIR}) not found. Clone https://github.com/Plachtaa/seed-vc "
            "and set SEED_VC_REPO_DIR."
        )
        raise RuntimeError(_seedvc_load_error)

    if str(SEED_VC_REPO_DIR) not in sys.path:
        sys.path.insert(0, str(SEED_VC_REPO_DIR))

    try:
        # SeedVCWrapper lives in seed_vc_wrapper.py and only accepts `device`
        from seed_vc_wrapper import SeedVCWrapper  # type: ignore

        wrapper = SeedVCWrapper(device=torch.device(SEED_VC_DEVICE))

        _seedvc_wrapper = wrapper
        logger.info("Loaded Seed-VC model on device=%s steps=%d", SEED_VC_DEVICE, SEED_VC_STEPS)
        return _seedvc_wrapper
    except Exception as exc:
        _seedvc_load_error = f"Failed to initialize Seed-VC model: {exc}"
        raise RuntimeError(_seedvc_load_error) from exc


def get_speaker_encoder():
    global _speaker_encoder
    if _speaker_encoder is not None:
        return _speaker_encoder
    from resemblyzer import VoiceEncoder  # type: ignore

    _speaker_encoder = VoiceEncoder(device=SEED_VC_DEVICE if torch.cuda.is_available() else "cpu")
    logger.info("Loaded Resemblyzer speaker encoder for /verify-speaker")
    return _speaker_encoder


async def fetch_reference_wav(voice_id: str, reference_audio_url: str) -> Path:
    if not reference_audio_url:
        raise RuntimeError("Missing referenceAudioUrl for Seed-VC zero-shot conversion.")
    cache_key = hashlib.sha256(f"{voice_id}|{reference_audio_url}|{SEED_VC_REF_SECONDS}".encode("utf-8")).hexdigest()[:24]
    target_wav = SEED_VC_CACHE_DIR / f"{cache_key}.wav"
    if target_wav.is_file() and target_wav.stat().st_size > 1000:
        _ref_cache[cache_key] = target_wav
        return target_wav

    async with httpx.AsyncClient(timeout=20.0, follow_redirects=True) as client:
        resp = await client.get(reference_audio_url)
        resp.raise_for_status()
        raw = resp.content
        content_type = resp.headers.get("content-type", "audio/wav")

    float_16k = await asyncio.to_thread(decode_audio_bytes_to_16k_mono, raw, content_type)
    # The reference is re-encoded on every chunk, so keep it short
    max_ref_samples = int(INPUT_SR * SEED_VC_REF_SECONDS)
    if float_16k.size > max_ref_samples:
        float_16k = float_16k[:max_ref_samples]
    if float_16k.size < INPUT_SR // 2:
        raise RuntimeError("Reference voice sample is too short after decoding.")

    await asyncio.to_thread(save_pcm16_wav, target_wav, float_16k, INPUT_SR)
    _ref_cache[cache_key] = target_wav
    logger.info("Cached Seed-VC reference WAV for voiceId=%s (%0.2fs)", voice_id, float_16k.size / INPUT_SR)
    return target_wav


def stitch(segment: np.ndarray, held: Optional[np.ndarray], fade: int) -> tuple[np.ndarray, Optional[np.ndarray]]:
    """
    segment = new audio, preceded (when `held` exists) by the same `fade` samples as `held`.
    Crossfade that overlap, emit everything except the last `fade` samples, hold those back.
    """
    if segment.size <= fade:
        return segment, held
    segment = segment.astype(np.float32).copy()
    if held is not None and held.size == fade:
        ramp = 0.5 * (1.0 - np.cos(np.linspace(0.0, np.pi, fade, dtype=np.float32)))
        segment[:fade] = held * (1.0 - ramp) + segment[:fade] * ramp
    return segment[:-fade], segment[-fade:].copy()


def run_seedvc_window_sync(
    wrapper: Any,
    window_pcm16: np.ndarray,
    ref_wav_path: Path,
    keep_tail_samples_16k: int,
    prev_tail_8k: Optional[np.ndarray],
) -> tuple[bytes, Optional[np.ndarray], float]:
    """
    Run Seed-VC zero-shot conversion on context+hop window, take the hop tail,
    resample to 8kHz, crossfade with previous chunk tail, and encode G.711 mu-law.
    """
    t0 = time.perf_counter()
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=True) as src_wav:
        save_pcm16_wav(Path(src_wav.name), window_pcm16.astype(np.float32) / 32768.0, INPUT_SR)

        result = wrapper.convert_voice(
            source=src_wav.name,
            target=str(ref_wav_path),
            diffusion_steps=SEED_VC_STEPS,
            length_adjust=1.0,
            inference_cfg_rate=SEED_VC_CFG_RATE,
            f0_condition=SEED_VC_F0_CONDITION,
            auto_f0_adjust=True,
            pitch_shift=SEED_VC_PITCH_SHIFT,
            stream_output=False,
        )

        # convert_voice is a generator. With stream_output=False the audio arrives
        # as the generator's return value (StopIteration.value), not as a yielded item.
        try:
            while True:
                next(result)
        except StopIteration as done:
            audio = done.value
        if audio is None:
            raise RuntimeError("Seed-VC returned no audio.")
        out_sr = 44100 if SEED_VC_F0_CONDITION else 22050
        out_float = np.asarray(audio, dtype=np.float32)

    if out_float.ndim > 1:
        out_float = out_float.mean(axis=-1)
    if out_float.dtype == np.int16 or np.max(np.abs(out_float)) > 2.0:
        out_float = out_float.astype(np.float32) / 32768.0

    # Take the new audio, plus the overlap that matches the held-back tail
    fade = CROSSFADE_SAMPLES // 2  # at 8kHz
    out_8k = resample_audio(out_float, out_sr, 8000)
    want = keep_tail_samples_16k // 2 + (fade if prev_tail_8k is not None else 0)
    emitted_8k, next_tail_8k = stitch(out_8k[-want:], prev_tail_8k, fade)

    mulaw = float_to_mulaw(emitted_8k)
    delay_ms = round((time.perf_counter() - t0) * 1000.0, 1)
    return mulaw, next_tail_8k, delay_ms


def float_to_mulaw(samples: np.ndarray) -> bytes:
    return pcm16_to_mulaw(np.clip(np.round(samples * 32767.0), -32768, 32767).astype(np.int16))


async def convert(*args: Any) -> tuple[bytes, Optional[np.ndarray], float]:
    async with _infer_lock:
        return await asyncio.to_thread(run_seedvc_window_sync, *args)


def audio_message(mulaw: bytes, delay_ms: float) -> str:
    return json.dumps(
        {"type": "audio_mulaw", "mulawBase64": base64.b64encode(mulaw).decode("ascii"), "delayMs": delay_ms}
    )


class VerifySpeakerRequest(BaseModel):
    sampleBase64: str
    sampleMime: str = "audio/wav"
    liveBase64: str
    liveMime: str = "audio/webm"


@app.get("/health")
async def health():
    repo_exists = SEED_VC_REPO_DIR.is_dir()
    encoder_ok = False
    try:
        import resemblyzer  # noqa: F401
        encoder_ok = True
    except ImportError:
        encoder_ok = False

    return {
        "ok": _seedvc_wrapper is not None,
        "modelReady": _seedvc_wrapper is not None,
        "loadError": _seedvc_load_error,
        "engine": "seed-vc",
        "license": "GPL-3.0",
        "cuda": torch.cuda.is_available(),
        "device": SEED_VC_DEVICE,
        "seedVcRepoFound": repo_exists,
        "speakerVerifyReady": encoder_ok,
        "authRequired": bool(SEED_VC_API_KEY),
    }


@app.post("/verify-speaker")
async def verify_speaker(
    body: VerifySpeakerRequest,
    authorization: Optional[str] = Header(default=None),
):
    if not verify_bearer_token(authorization):
        raise HTTPException(status_code=401, detail="Unauthorized worker API key")

    try:
        sample_bytes = base64.b64decode(body.sampleBase64)
        live_bytes = base64.b64decode(body.liveBase64)
        sample_16k = await asyncio.to_thread(decode_audio_bytes_to_16k_mono, sample_bytes, body.sampleMime)
        live_16k = await asyncio.to_thread(decode_audio_bytes_to_16k_mono, live_bytes, body.liveMime)

        if sample_16k.size < INPUT_SR or live_16k.size < INPUT_SR:
            return {
                "matched": False,
                "score": 0.0,
                "reason": "Both voice clips must contain at least 1 second of audible speech.",
            }

        encoder = await asyncio.to_thread(get_speaker_encoder)

        def compute_sim() -> float:
            from resemblyzer import preprocess_wav  # type: ignore

            wav_a = preprocess_wav(sample_16k, source_sr=INPUT_SR)
            wav_b = preprocess_wav(live_16k, source_sr=INPUT_SR)
            emb_a = encoder.embed_utterance(wav_a)
            emb_b = encoder.embed_utterance(wav_b)
            denom = float(np.linalg.norm(emb_a) * np.linalg.norm(emb_b))
            return float(np.dot(emb_a, emb_b) / denom) if denom > 0 else 0.0

        sim = await asyncio.to_thread(compute_sim)
        matched = bool(sim >= SPEAKER_SIM_THRESHOLD)
        logger.info("Speaker similarity score=%.3f matched=%s", sim, matched)
        return {
            "matched": matched,
            "score": round(sim, 3),
            "reason": (
                "Live verification speech matched your reference sample."
                if matched
                else f"Speaker similarity ({sim:.2f}) was below required threshold ({SPEAKER_SIM_THRESHOLD:.2f})."
            ),
        }
    except Exception as exc:
        logger.warning("verify-speaker error: %s", exc)
        raise HTTPException(status_code=500, detail=str(exc))


async def handle_seedvc_websocket(ws: WebSocket):
    auth = ws.headers.get("authorization", "")
    if not verify_bearer_token(auth):
        await ws.close(code=1008, reason="Unauthorized")
        return

    await ws.accept()
    voice_id = "default"
    ref_wav_path: Optional[Path] = None
    wrapper: Optional[Any] = None

    context_buf = np.zeros(0, dtype=np.int16)
    pending_new = np.zeros(0, dtype=np.int16)
    prev_tail_8k: Optional[np.ndarray] = None
    odd_byte = b""

    try:
        while True:
            message = await ws.receive()
            if message["type"] == "websocket.disconnect":
                break

            if message.get("text") is not None:
                try:
                    ctrl = json.loads(message["text"])
                except json.JSONDecodeError:
                    continue
                if not isinstance(ctrl, dict):
                    continue

                msg_type = ctrl.get("type")
                if msg_type == "ping":
                    await ws.send_text(json.dumps({"type": "pong", "model": "seed-vc"}))
                    continue

                if msg_type == "config":
                    voice_id = str(ctrl.get("voiceId") or "default")
                    ref_url = str(ctrl.get("referenceAudioUrl") or "").strip()
                    prev_tail_8k = None
                    ref_wav_path = None  # never keep the previous voice if this config fails
                    try:
                        async with _model_lock:
                            wrapper = await asyncio.to_thread(get_seedvc_engine)
                        ref_wav_path = await fetch_reference_wav(voice_id, ref_url)
                        await ws.send_text(
                            json.dumps(
                                {
                                    "type": "ready",
                                    "model": "seed-vc",
                                    "voiceId": voice_id,
                                    "sampleRate": 8000,
                                    "format": "mulaw_8000",
                                }
                            )
                        )
                    except Exception as exc:
                        logger.error("Seed-VC config failed for voiceId=%s: %s", voice_id, exc)
                        await ws.send_text(json.dumps({"type": "error", "message": str(exc)}))
                    continue

                if msg_type == "barge_in":
                    context_buf = np.zeros(0, dtype=np.int16)
                    pending_new = np.zeros(0, dtype=np.int16)
                    prev_tail_8k = None
                    continue

                if msg_type == "flush":
                    try:
                        if pending_new.size >= 320 and wrapper is not None and ref_wav_path is not None:
                            window = np.concatenate([context_buf, pending_new])
                            mulaw, prev_tail_8k, delay_ms = await convert(
                                wrapper, window, ref_wav_path, int(pending_new.size), prev_tail_8k
                            )
                            if mulaw:
                                await ws.send_text(audio_message(mulaw, delay_ms))
                        if prev_tail_8k is not None:  # release the held-back last 20ms
                            await ws.send_text(audio_message(float_to_mulaw(prev_tail_8k), 0.0))
                    except Exception as exc:
                        logger.exception("[seed-vc] flush error")
                        await ws.send_text(json.dumps({"type": "error", "message": str(exc)}))
                    context_buf = np.zeros(0, dtype=np.int16)
                    pending_new = np.zeros(0, dtype=np.int16)
                    prev_tail_8k = None
                    await ws.send_text(json.dumps({"type": "flushed"}))
                    continue

            elif message.get("bytes") is not None:
                raw_bytes = message["bytes"]
                if not raw_bytes:
                    continue
                if wrapper is None or ref_wav_path is None:
                    await ws.send_text(
                        json.dumps(
                            {
                                "type": "error",
                                "message": "Seed-VC session not configured with reference audio yet.",
                            }
                        )
                    )
                    continue

                raw_bytes = odd_byte + raw_bytes
                usable = len(raw_bytes) - len(raw_bytes) % 2
                odd_byte = raw_bytes[usable:]
                pending_new = np.concatenate([pending_new, np.frombuffer(raw_bytes[:usable], dtype=np.int16)])

                while pending_new.size >= BLOCK_SAMPLES:
                    hop = pending_new[:BLOCK_SAMPLES]
                    pending_new = pending_new[BLOCK_SAMPLES:]
                    window = np.concatenate([context_buf, hop])

                    try:
                        mulaw, prev_tail_8k, delay_ms = await convert(
                            wrapper, window, ref_wav_path, BLOCK_SAMPLES, prev_tail_8k
                        )
                        hop_ms = BLOCK_SAMPLES * 1000 / INPUT_SR
                        log = logger.warning if delay_ms > hop_ms else logger.info
                        log("[seed-vc] voiceId=%s delayMs=%.1f budgetMs=%.0f", voice_id, delay_ms, hop_ms)
                        if mulaw:
                            await ws.send_text(audio_message(mulaw, delay_ms))
                    except WebSocketDisconnect:
                        raise
                    except Exception as exc:
                        logger.exception("[seed-vc] chunk error")
                        prev_tail_8k = None
                        await ws.send_text(json.dumps({"type": "error", "message": str(exc)}))

                    context_buf = np.concatenate([context_buf, hop])[-CONTEXT_SAMPLES:]

    except WebSocketDisconnect:
        pass


@app.websocket("/ws/seedvc")
async def seedvc_ws_route(ws: WebSocket):
    await handle_seedvc_websocket(ws)


@app.websocket("/ws/rvc")
async def rvc_alias_ws_route(ws: WebSocket):
    await handle_seedvc_websocket(ws)


if __name__ == "__main__":
    if not SEED_VC_API_KEY:
        sys.exit("Set SEED_VC_API_KEY before starting the worker.")
    try:
        get_seedvc_engine()  # download and load now, so failures show in the Pod logs
    except Exception:
        logger.exception("Seed-VC failed to load")
        sys.exit(1)
    port = int(os.getenv("PORT", "8010"))
    uvicorn.run(app, host="0.0.0.0", port=port, ws_ping_interval=15, ws_ping_timeout=15)
