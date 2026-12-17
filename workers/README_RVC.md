# RelayTone Direct RVC Stream Worker (RunPod / Modal Setup)

This worker runs real-time **Retrieval-based Voice Conversion (RVC)** over WebSockets so your live microphone audio streams straight into your cloned voice without converting speech to text first.

## 1. Prepare Your RVC Voice Model
Train or export a `.pth` voice model (and optional `.index` file) from ~5-10 minutes of clean audio using RVC WebUI / Mangio-RVC, then upload it to your GPU pod:
- Default single voice: set `RVC_MODEL_PATH=/workspace/models/my_voice.pth` (and optional `RVC_INDEX_PATH=/workspace/models/my_voice.index`).
- Multiple voices matched to RelayTone `voiceId`: place `<voiceId>.pth` (and `<voiceId>.index`) inside `./models/`.

## 2. Run on a RunPod GPU Pod (Recommended: RTX 3060 / 4090 / A10G)
1. Spin up a PyTorch CUDA RunPod Pod with HTTP port **8010** exposed.
2. Copy `workers/rvc_ws_server.py` and `workers/requirements-rvc.txt` into `/workspace/rvc-worker/`.
3. Install & start:
   ```bash
   pip install -r requirements-rvc.txt
   export RVC_MODEL_PATH=/workspace/models/my_voice.pth
   export RVC_API_KEY="pick-a-strong-secret"
   python rvc_ws_server.py
   ```
4. In RelayTone **Settings -> Secrets**, add:
   - `RVC_WS_URL`: `wss://<your-pod-id>-8010.proxy.runpod.net/ws/rvc`
   - `RVC_API_KEY`: `pick-a-strong-secret`
5. Open **Stack & Cost Guide** and click **Test RVC WebSocket** to verify the connection, then select **Direct RVC Stream** in the Dialer.

## 3. Tuning Latency
- `RVC_BLOCK_SAMPLES=1280` (80ms hops) for lower latency on fast GPUs like RTX 4090; `1600` (100ms) is stable on RTX 3060/A10G.
- `RVC_F0_METHOD=rmvpe` gives cleanest pitch; switch to `pm` if you need maximum speed on slower GPUs.
