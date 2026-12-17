# Kall RunPod Seed-VC Worker (Zero-Shot Live Voice Conversion)

This worker runs **Seed-VC** on a RunPod GPU Pod and exposes:
- `WS /ws/seedvc` (and `/ws/rvc` compatibility route): authenticated streaming conversion (`16 kHz PCM16` -> crossfaded `8 kHz G.711 mu-law`) with per-chunk conversion timing (`delayMs`) logged and sent to Kall's server.
- `POST /verify-speaker`: authenticated speaker-embedding check comparing a user's uploaded voice sample against their live verification sentence recording.
- `GET /health`: GPU and dependency status.

---

## Seed-VC License Notice (GPL-3.0)

Upstream **Seed-VC** (`Plachtaa/seed-vc`) is licensed under the **GNU General Public License v3.0 (GPL-3.0)**, a strong copyleft license.

What GPL-3.0 requires in practice:
1. **Attribution & License Notice**: Keep Seed-VC's copyright notices and include the full GPL-3.0 `LICENSE` text wherever Seed-VC or worker code derived from it is distributed or deployed.
2. **Source Code Disclosure for Derivatives**: Any modifications to Seed-VC—or Python modules/binaries/container images that directly import or link Seed-VC—must be released under GPL-3.0 with complete corresponding source code to anyone who receives those distributed artifacts.
3. **Microservice Separation**: Because Kall's Node/Express backend and React frontend communicate with this worker strictly as a standalone network service over HTTP/WebSocket (using no Seed-VC source imports), keep `seed_vc_ws_server.py` and your RunPod worker image decoupled in its own repository/container with GPL-3.0 source available, and have legal counsel verify your commercial deployment structure against upstream `Plachtaa/seed-vc/LICENSE`.
4. **Speaker Consent**: Only convert voices with verified speaker ownership and recorded consent (enforced by Kall Phase 4 & Phase 6).

---

## Deploying on RunPod GPU

1. Launch a **RunPod GPU Pod** (PyTorch CUDA 12.1+ template, e.g. RTX 4090 / A40 / L4) and expose HTTP port `8010`.
2. Ensure `ffmpeg` is installed:
   ```bash
   apt-get update && apt-get install -y ffmpeg git
   ```
3. Clone Seed-VC and install worker packages:
   ```bash
   cd /workspace
   git clone https://github.com/Plachtaa/seed-vc.git
   pip install -r /workspace/seed-vc/requirements.txt
   pip install -r requirements-seedvc.txt
   ```
4. Set environment variables on the Pod:
   ```bash
   export SEED_VC_API_KEY="replace-with-strong-random-secret"
   export SEED_VC_REPO_DIR="/workspace/seed-vc"
   export SEED_VC_STEPS="10"
   export SEED_VC_BLOCK_SAMPLES="3200"
   export SEED_VC_CONTEXT_SAMPLES="8000"
   export SEED_VC_CROSSFADE_SAMPLES="320"
   export PORT="8010"
   ```
5. Start the worker:
   ```bash
   python seed_vc_ws_server.py
   ```
6. Copy your RunPod HTTPS proxy URL (e.g. `https://<pod-id>-8010.proxy.runpod.net`) and set it on Render as:
   - `SEED_VC_WS_URL=wss://<pod-id>-8010.proxy.runpod.net/ws/seedvc`
   - `SEED_VC_API_KEY=<same secret>`
