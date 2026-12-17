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
SEED_VC_CHECKPOINT = os.getenv("SEED_VC_CHECKPOINT", "").strip()
SEED_VC_CONFIG = os.getenv("SEED_VC_CONFIG", "").strip()
SEED_VC_DEVICE = os.getenv("SEED_VC_DEVICE", "cuda:0" if torch.cuda.is_available() else "cpu")
SEED_VC_STEPS = int(os.getenv("SEED_VC_STEPS", "10"))
SEED_VC_CFG_RATE = float(os.getenv("SEED_VC_CFG_RATE", "0.7"))
SEED_VC_PITCH_SHIFT = int(os.getenv("SEED_VC_PITCH_SHIFT", "0"))
SEED_VC_F0_CONDITION = os.getenv("SEED_VC_F0_CONDITION", "false").lower() in ("1", "true", "yes")
SEED_VC_FP16 = os.getenv("SEED_VC_FP16", "true").lower() in ("1", "true", "yes") and torch.cuda.is_available()
SEED_VC_CACHE_DIR = Path(os.getenv("SEED_VC_CACHE_DIR", "/tmp/seedvc_ref_cache"))
SEED_VC_CACHE_DIR.mkdir(parents=True, exist_ok=True)

# Sliding window parameters @ 16kHz mono PCM16 input
INPUT_SR = 16000
BLOCK_SAMPLES = int(os.getenv("SEED_VC_BLOCK_SAMPLES", "3200"))       # 200ms new speech per inference hop
CONTEXT_SAMPLES = int(os.getenv("SEED_VC_CONTEXT_SAMPLES", "8000"))   # 500ms left context
CROSSFADE_SAMPLES = int(os.getenv("SEED_VC_CROSSFADE_SAMPLES", "320"))  # 20ms @ 16kHz (160 samples @ 8kHz)
SPEAKER_SIM_THRESHOLD = float(os.getenv("SPEAKER_SIM_THRESHOLD", "0.72"))

_model_lock = asyncio.Lock()
_seedvc_wrapper: Optional[Any] = None
_seedvc_load_error: Optional[str] = None
_speaker_encoder: Optional[Any] = None
_ref_cache: dict[str, Path] = {}


def verify_bearer_token(auth_header: Optional[str]) -> bool:
    if not SEED_VC_API_KEY:
        return True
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
        # Plachtaa/seed-vc exposes SeedVCWrapper in inference / real-time wrapper
        wrapper = None
        try:
            from modules.seed_vc_wrapper import SeedVCWrapper  # type: ignore

            kwargs: dict[str, Any] = {"device": torch.device(SEED_VC_DEVICE)}
            if SEED_VC_CHECKPOINT:
                kwargs["checkpoint_path"] = SEED_VC_CHECKPOINT
            if SEED_VC_CONFIG:
                kwargs["config_path"] = SEED_VC_CONFIG
            wrapper = SeedVCWrapper(**kwargs)
        except ImportError:
            # Alternative layout in upstream Plachtaa/seed-vc versions
            from seed_vc_wrapper import SeedVCWrapper  # type: ignore

            kwargs = {"device": torch.device(SEED_VC_DEVICE)}
            if SEED_VC_CHECKPOINT:
                kwargs["checkpoint_path"] = SEED_VC_CHECKPOINT
            if SEED_VC_CONFIG:
                kwargs["config_path"] = SEED_VC_CONFIG
            wrapper = SeedVCWrapper(**kwargs)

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
    cache_key = hashlib.sha256(f"{voice_id}|{reference_audio_url}".encode("utf-8")).hexdigest()[:24]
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
    # Trim silence / limit to 15s of clean reference speech for fast Seed-VC prompt encoding
    max_ref_samples = INPUT_SR * 15
    if float_16k.size > max_ref_samples:
        float_16k = float_16k[:max_ref_samples]
    if float_16k.size < INPUT_SR // 2:
        raise RuntimeError("Reference voice sample is too short after decoding.")

    await asyncio.to_thread(save_pcm16_wav, target_wav, float_16k, INPUT_SR)
    _ref_cache[cache_key] = target_wav
    logger.info("Cached Seed-VC reference WAV for voiceId=%s (%0.2fs)", voice_id, float_16k.size / INPUT_SR)
    return target_wav


def apply_crossfade(prev_tail: Optional[np.ndarray], new_audio_8k: np.ndarray, fade_samples: int) -> tuple[np.ndarray, Optional[np.ndarray]]:
    """
    Smooth chunk boundary clicks using raised-cosine / Hann crossfade at 8kHz.
    Returns (chunk_to_emit, new_prev_tail).
    """
    if new_audio_8k.size == 0:
        return new_audio_8k, prev_tail
    fade = min(fade_samples, new_audio_8k.size // 2)
    if prev_tail is not None and fade > 8 and prev_tail.size >= fade:
        t = np.linspace(0.0, np.pi, fade, dtype=np.float32)
        fade_in = 0.5 * (1.0 - np.cos(t))
        fade_out = 1.0 - fade_in
        blended_head = prev_tail[-fade:] * fade_out + new_audio_8k[:fade] * fade_in
        body = new_audio_8k[fade:-fade] if new_audio_8k.size > 2 * fade else np.zeros(0, dtype=np.float32)
        emitted = np.concatenate([blended_head, body]) if body.size > 0 else blended_head
        next_tail = new_audio_8k[-fade:].copy()
        return emitted, next_tail

    if fade > 8 and new_audio_8k.size > fade:
        emitted = new_audio_8k[:-fade]
        next_tail = new_audio_8k[-fade:].copy()
        return emitted, next_tail

    return new_audio_8k, None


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

        # SeedVCWrapper.convert_voice returns either (sr, audio_array) or yields tuples when streaming
        if hasattr(result, "__iter__") and not isinstance(result, tuple):
            last_sr = 22050
            chunks = []
            for item in result:
                if isinstance(item, tuple) and len(item) == 2:
                    last_sr, arr = item
                    if isinstance(arr, (bytes, bytearray)):
                        continue
                    chunks.append(np.asarray(arr, dtype=np.float32))
            if not chunks:
                return b"", prev_tail_8k, round((time.perf_counter() - t0) * 1000.0, 1)
            out_sr = int(last_sr)
            out_float = np.concatenate(chunks)
        elif isinstance(result, tuple) and len(result) == 2:
            out_sr, arr = int(result[0]), result[1]
            out_float = np.asarray(arr, dtype=np.float32)
        else:
            raise RuntimeError("Unexpected return format from SeedVCWrapper.convert_voice")

    if out_float.ndim > 1:
        out_float = out_float.mean(axis=-1)
    if out_float.dtype == np.int16 or np.max(np.abs(out_float)) > 2.0:
        out_float = out_float.astype(np.float32) / 32768.0

    # Keep only the newly arrived block portion + tail needed for next crossfade
    crossfade_8k = max(64, CROSSFADE_SAMPLES // 2)
    extra_16k = crossfade_8k * 2
    expected_tail_out_sr = max(1, int(round((keep_tail_samples_16k + extra_16k) * (out_sr / INPUT_SR))))
    if out_float.size > expected_tail_out_sr:
        out_float = out_float[-expected_tail_out_sr:]

    out_8k = resample_audio(out_float, out_sr, 8000)
    emitted_8k, next_tail_8k = apply_crossfade(prev_tail_8k, out_8k, crossfade_8k)

    out_int16 = np.clip(np.round(emitted_8k * 32767.0), -32768, 32767).astype(np.int16)
    mulaw = pcm16_to_mulaw(out_int16)
    delay_ms = round((time.perf_counter() - t0) * 1000.0, 1)
    return mulaw, next_tail_8k, delay_ms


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
        "ok": True,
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

                msg_type = ctrl.get("type")
                if msg_type == "ping":
                    await ws.send_text(json.dumps({"type": "pong", "model": "seed-vc"}))
                    continue

                if msg_type == "config":
                    voice_id = str(ctrl.get("voiceId") or "default")
                    ref_url = str(ctrl.get("referenceAudioUrl") or "").strip()
                    prev_tail_8k = None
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
                    if pending_new.size >= 320 and wrapper is not None and ref_wav_path is not None:
                        try:
                            full_win = (
                                np.concatenate([context_buf, pending_new])
                                if context_buf.size > 0
                                else pending_new
                            )
                            mulaw, prev_tail_8k, delay_ms = await asyncio.to_thread(
                                run_seedvc_window_sync,
                                wrapper,
                                full_win,
                                ref_wav_path,
                                int(pending_new.size),
                                prev_tail_8k,
                            )
                            logger.info(
                                "[seed-vc] flush voiceId=%s samples=%d delayMs=%.1f",
                                voice_id,
                                int(pending_new.size),
                                delay_ms,
                            )
                            if mulaw:
                                await ws.send_text(
                                    json.dumps(
                                        {
                                            "type": "audio_mulaw",
                                            "mulawBase64": base64.b64encode(mulaw).decode("ascii"),
                                            "delayMs": delay_ms,
                                        }
                                    )
                                )
                        except Exception as exc:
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

                chunk = np.frombuffer(raw_bytes, dtype=np.int16)
                pending_new = np.concatenate([pending_new, chunk])

                while pending_new.size >= BLOCK_SAMPLES:
                    hop = pending_new[:BLOCK_SAMPLES]
                    pending_new = pending_new[BLOCK_SAMPLES:]
                    window = np.concatenate([context_buf, hop]) if context_buf.size > 0 else hop

                    try:
                        mulaw, prev_tail_8k, delay_ms = await asyncio.to_thread(
                            run_seedvc_window_sync,
                            wrapper,
                            window,
                            ref_wav_path,
                            BLOCK_SAMPLES,
                            prev_tail_8k,
                        )
                        logger.info(
                            "[seed-vc] chunk voiceId=%s hopSamples=%d delayMs=%.1f mulawBytes=%d",
                            voice_id,
                            BLOCK_SAMPLES,
                            delay_ms,
                            len(mulaw),
                        )
                        if mulaw:
                            await ws.send_text(
                                json.dumps(
                                    {
                                        "type": "audio_mulaw",
                                        "mulawBase64": base64.b64encode(mulaw).decode("ascii"),
                                        "delayMs": delay_ms,
                                    }
                                )
                            )
                    except Exception as exc:
                        logger.error("[seed-vc] chunk error: %s", exc)
                        await ws.send_text(json.dumps({"type": "error", "message": str(exc)}))
                        break

                    context_buf = np.concatenate([context_buf, hop])
                    if context_buf.size > CONTEXT_SAMPLES:
                        context_buf = context_buf[-CONTEXT_SAMPLES:]

    except WebSocketDisconnect:
        pass


@app.websocket("/ws/seedvc")
async def seedvc_ws_route(ws: WebSocket):
    await handle_seedvc_websocket(ws)


@app.websocket("/ws/rvc")
async def rvc_alias_ws_route(ws: WebSocket):
    await handle_seedvc_websocket(ws)


if __name__ == "__main__":
    port = int(os.getenv("PORT", "8010"))
    uvicorn.run(app, host="0.0.0.0", port=port, ws_ping_interval=15, ws_ping_timeout=15)
