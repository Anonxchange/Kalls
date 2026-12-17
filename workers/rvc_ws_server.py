"""
RelayTone Self-Hosted Real-Time RVC WebSocket Worker (FastAPI + PyTorch CUDA)
Streams 16kHz PCM16 mic chunks -> real-time RVC voice conversion -> 8kHz G.711 mu-law.
Zero speech-to-text, zero text-to-speech, Latency depends on the GPU: check delayMs in the logs.
"""

from __future__ import annotations

import asyncio
import hmac
import json
import logging
import os
import re
import sys
import tempfile
import time
from pathlib import Path
from typing import Optional

import numpy as np
import torch
import uvicorn
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from scipy.signal import resample_poly

app = FastAPI(title="RelayTone Real-Time RVC Worker")
logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO"), format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("rvc-worker")

RVC_MODELS_DIR = Path(os.getenv("RVC_MODELS_DIR", "./models"))
RVC_DEFAULT_MODEL = os.getenv("RVC_MODEL_PATH", "")
RVC_DEFAULT_INDEX = os.getenv("RVC_INDEX_PATH", "")
RVC_API_KEY = os.getenv("RVC_API_KEY", "").strip()
RVC_DEVICE = os.getenv("RVC_DEVICE", "cuda:0" if torch.cuda.is_available() else "cpu")
RVC_F0_METHOD = os.getenv("RVC_F0_METHOD", "rmvpe")
RVC_F0_UP_KEY = int(os.getenv("RVC_F0_UP_KEY", "0"))
RVC_INDEX_RATE = float(os.getenv("RVC_INDEX_RATE", "0.5"))
RVC_PROTECT = float(os.getenv("RVC_PROTECT", "0.33"))
# Sliding window parameters @ 16kHz input (1 sample = 2 bytes)
INPUT_SR = 16000
BLOCK_SAMPLES = int(os.getenv("RVC_BLOCK_SAMPLES", "1600"))     # 100ms new audio per inference hop
CONTEXT_SAMPLES = int(os.getenv("RVC_CONTEXT_SAMPLES", "4800")) # 300ms left context for smooth pitch/formants
CROSSFADE_SAMPLES = int(os.getenv("RVC_CROSSFADE_SAMPLES", "320")) # 20ms crossfade @ 16kHz

_rvc_engine = None
_loaded_model_key: Optional[str] = None
_model_lock = asyncio.Lock()
_infer_lock = asyncio.Lock()  # one GPU inference at a time


def pcm16_to_mulaw(pcm: np.ndarray) -> bytes:
    """Pure-NumPy ITU-T G.711 mu-law encoder (works on Python 3.10 through 3.13+)."""
    if pcm.size == 0:
        return b""
    samples = pcm.astype(np.int32)
    sign = np.where(samples < 0, 0x80, 0)
    magnitude = np.abs(samples)
    magnitude = np.clip(magnitude, 0, 32767) + 0x84

    exponent = np.zeros_like(magnitude, dtype=np.int32)
    for exp in range(7, 0, -1):
        mask = (magnitude >= (1 << (exp + 7))) & (exponent == 0)
        exponent = np.where(mask, exp, exponent)

    mantissa = (magnitude >> (exponent + 3)) & 0x0F
    mulaw = (~(sign | (exponent << 4) | mantissa)) & 0xFF
    return mulaw.astype(np.uint8).tobytes()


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


def resolve_model_paths(voice_id: str) -> tuple[str, str]:
    if voice_id and voice_id != "default":
        if not re.fullmatch(r"[A-Za-z0-9_-]+", voice_id):
            return "", ""
        candidate_dir = RVC_MODELS_DIR / voice_id
        if candidate_dir.is_dir():
            pths = sorted(candidate_dir.glob("*.pth"))
            idxs = sorted(candidate_dir.glob("*.index"))
            if pths:
                return str(pths[0]), (str(idxs[0]) if idxs else "")
        direct_pth = RVC_MODELS_DIR / f"{voice_id}.pth"
        direct_idx = RVC_MODELS_DIR / f"{voice_id}.index"
        if direct_pth.is_file():
            return str(direct_pth), (str(direct_idx) if direct_idx.is_file() else "")
        return "", ""  # never substitute a different voice

    if RVC_DEFAULT_MODEL and Path(RVC_DEFAULT_MODEL).is_file():
        return RVC_DEFAULT_MODEL, RVC_DEFAULT_INDEX

    any_pths = sorted(RVC_MODELS_DIR.glob("*.pth")) if RVC_MODELS_DIR.is_dir() else []
    any_idxs = sorted(RVC_MODELS_DIR.glob("*.index")) if RVC_MODELS_DIR.is_dir() else []
    if any_pths:
        return str(any_pths[0]), (str(any_idxs[0]) if any_idxs else "")

    return "", ""


def get_or_load_rvc(voice_id: str):
    global _rvc_engine, _loaded_model_key
    pth_path, idx_path = resolve_model_paths(voice_id)
    if not pth_path:
        raise RuntimeError(
            f"No RVC .pth model found for voiceId={voice_id!r} in {RVC_MODELS_DIR}"
        )

    model_key = f"{pth_path}|{idx_path}"
    if _rvc_engine is not None and _loaded_model_key == model_key:
        return _rvc_engine, Path(pth_path).name

    from rvc_python.infer import RVCInference

    engine = RVCInference(device=RVC_DEVICE)
    engine.load_model(
        pth_path,
        version="v2",
        index_path=idx_path if idx_path and Path(idx_path).is_file() else "",
    )
    engine.set_params(
        f0method=RVC_F0_METHOD,
        f0up_key=RVC_F0_UP_KEY,
        index_rate=RVC_INDEX_RATE,
        filter_radius=3,
        resample_sr=0,  # keep the model rate; we resample ourselves
        rms_mix_rate=0.25,
        protect=RVC_PROTECT,
    )
    _rvc_engine = engine
    _loaded_model_key = model_key
    return _rvc_engine, Path(pth_path).name


def convert_window_sync(
    engine, window_pcm16: np.ndarray, keep_tail_samples: int, held: Optional[np.ndarray]
) -> tuple[bytes, Optional[np.ndarray]]:
    """Run RVC conversion on context+new_block, keep converted tail, resample 16k -> 8k mu-law."""
    # Write temporary 16kHz WAV or call infer_array if supported by installed rvc-python
    import wave
    from math import gcd

    with tempfile.NamedTemporaryFile(suffix=".wav", delete=True) as tmp_in, tempfile.NamedTemporaryFile(
        suffix=".wav", delete=True
    ) as tmp_out:
        with wave.open(tmp_in.name, "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(INPUT_SR)
            wf.writeframes(window_pcm16.tobytes())

        engine.infer_file(tmp_in.name, tmp_out.name)
        with wave.open(tmp_out.name, "rb") as wf_out:
            out_sr = wf_out.getframerate()
            out_frames = wf_out.readframes(wf_out.getnframes())

    out_pcm = np.frombuffer(out_frames, dtype=np.int16).astype(np.float32)
    if out_pcm.size == 0:
        raise RuntimeError("RVC returned no audio.")

    if out_sr != 8000:
        g = gcd(out_sr, 8000)
        out_pcm = resample_poly(out_pcm, 8000 // g, out_sr // g)

    # Take the new audio, plus the overlap that matches the held-back tail
    fade = CROSSFADE_SAMPLES // 2  # at 8kHz
    want = keep_tail_samples // 2 + (fade if held is not None else 0)
    segment = out_pcm[-want:]
    if segment.size < want:
        segment = np.pad(segment, (want - segment.size, 0))
    emitted, held = stitch(segment, held, fade)
    return to_mulaw(emitted), held


def to_mulaw(samples: np.ndarray) -> bytes:
    return pcm16_to_mulaw(np.clip(np.round(samples), -32768, 32767).astype(np.int16))


async def convert(*args) -> tuple[bytes, Optional[np.ndarray]]:
    async with _infer_lock:
        t0 = time.perf_counter()
        result = await asyncio.to_thread(convert_window_sync, *args)
    delay_ms = (time.perf_counter() - t0) * 1000
    hop_ms = BLOCK_SAMPLES * 1000 / INPUT_SR
    log = logger.warning if delay_ms > hop_ms else logger.info
    log("[rvc] delayMs=%.1f budgetMs=%.0f", delay_ms, hop_ms)
    return result


@app.get("/health")
async def health():
    pth, _ = resolve_model_paths("default")
    return {
        "ok": _rvc_engine is not None,
        "cuda": torch.cuda.is_available(),
        "device": RVC_DEVICE,
        "modelReady": bool(pth),
        "modelName": Path(pth).name if pth else None,
    }


@app.websocket("/ws/rvc")
async def rvc_websocket(ws: WebSocket):
    auth = ws.headers.get("authorization", "")
    if not RVC_API_KEY or not hmac.compare_digest(auth.encode(), f"Bearer {RVC_API_KEY}".encode()):
        await ws.close(code=1008, reason="Unauthorized")
        return

    await ws.accept()
    voice_id = "default"
    engine = None
    model_name = "unloaded"

    # Sliding PCM16 buffers @ 16kHz
    context_buf = np.zeros(0, dtype=np.int16)
    pending_new = np.zeros(0, dtype=np.int16)
    held: Optional[np.ndarray] = None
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
                    await ws.send_text(json.dumps({"type": "pong", "model": model_name}))
                    continue

                if msg_type == "config":
                    voice_id = str(ctrl.get("voiceId") or "default")
                    engine, held = None, None
                    try:
                        async with _model_lock:
                            engine, model_name = await asyncio.to_thread(get_or_load_rvc, voice_id)
                        await ws.send_text(
                            json.dumps(
                                {
                                    "type": "ready",
                                    "model": model_name,
                                    "sampleRate": 8000,
                                    "format": "mulaw_8000",
                                }
                            )
                        )
                    except Exception as exc:
                        await ws.send_text(json.dumps({"type": "error", "message": str(exc)}))
                    continue

                if msg_type == "barge_in":
                    context_buf = np.zeros(0, dtype=np.int16)
                    pending_new = np.zeros(0, dtype=np.int16)
                    held = None
                    continue

                if msg_type == "flush":
                    try:
                        if pending_new.size >= 320 and engine is not None:
                            window = np.concatenate([context_buf, pending_new])
                            mulaw, held = await convert(engine, window, pending_new.size, held)
                            if mulaw:
                                await ws.send_bytes(mulaw)
                        if held is not None:  # release the held-back last 20ms
                            await ws.send_bytes(to_mulaw(held))
                    except Exception as exc:
                        logger.exception("[rvc] flush error")
                        await ws.send_text(json.dumps({"type": "error", "message": str(exc)}))
                    context_buf = np.zeros(0, dtype=np.int16)
                    pending_new = np.zeros(0, dtype=np.int16)
                    held = None
                    await ws.send_text(json.dumps({"type": "flushed"}))
                    continue

            elif message.get("bytes") is not None:
                raw_bytes = message["bytes"]
                if not raw_bytes:
                    continue
                if engine is None:
                    try:
                        async with _model_lock:
                            engine, model_name = await asyncio.to_thread(get_or_load_rvc, voice_id)
                    except Exception as exc:
                        await ws.send_text(json.dumps({"type": "error", "message": str(exc)}))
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
                        mulaw, held = await convert(engine, window, BLOCK_SAMPLES, held)
                        if mulaw:
                            await ws.send_bytes(mulaw)
                    except WebSocketDisconnect:
                        raise
                    except Exception as exc:
                        logger.exception("[rvc] chunk error")
                        held = None
                        await ws.send_text(json.dumps({"type": "error", "message": str(exc)}))

                    context_buf = np.concatenate([context_buf, hop])[-CONTEXT_SAMPLES:]

    except WebSocketDisconnect:
        pass


if __name__ == "__main__":
    if not RVC_API_KEY:
        sys.exit("Set RVC_API_KEY before starting the worker.")
    try:
        get_or_load_rvc("default")  # fail at startup, not on the first call
    except Exception:
        logger.exception("RVC failed to load")
        sys.exit(1)
    port = int(os.getenv("PORT", "8010"))
    uvicorn.run(app, host="0.0.0.0", port=port, ws_ping_interval=15, ws_ping_timeout=15)
