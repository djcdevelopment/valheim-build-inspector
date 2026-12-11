# Agent Entry Contract — `valheim-build-inspector`

Zero-backend static Three.js 3D inspector for Valheim `.blueprint` and `.rewind` files (`index.html`, `app.js`, `build_engine.js`, `build_3d.js`, `prefabs.json`, `catalog.json`, `builds/`).

## 1. Key Contracts
- **Zero Backend Calls:** Must run purely as static files (GitHub Pages / local HTTP server) with `0` API calls and `0` console/page/network errors.
- **Anti-Widget UI Discipline:** Keep `.viewer-bar` capped at `4` primary controls; follow `/home/derek/.gemini/config/skills/design-methodology/SKILL.md`.
- **Live `1.0.32` Prefab Hash Map:** `prefabs.json` holds `4,645` hashes dumped from live Valheim `l-1.0.32` via `BuildInspectorBridge`.
- **Survival `.rewind` Export:** Exported `.rewind` files MUST encode `m_noSupportWear` (bucket `p=3`, key `-1943636578`) as `0` so spawned builds experience real survival `WearNTear` physics.

## 2. Deterministic Oracles & Zero-KVM Proof
- **JS Engine Oracle (`8/8`):** `python3 /home/derek/work/comfy-hub/oracles/verify_p0_build_engine_js.py --candidate build_engine.js`
- **Catalog & UI Ownership Oracle (`6/6`):** `python3 /home/derek/work/comfy-hub/oracles/verify_p1_viewer_catalog.py --candidate app.js`
- **Full Playwright E2E:** `python3 /home/derek/work/comfy-hub/oracles/verify_habs_viewer_e2e.py`
- **Live In-World `1.0.32` Round-Trip:** Use the `valheim-autonomous-harness` skill (`/home/derek/.gemini/config/skills/valheim-autonomous-harness/SKILL.md`) and `/home/derek/work/deepnorthtesting/docs/AUTONOMOUS_INWORLD_HARNESS.md` to verify exported `.rewind` files directly inside live Valheim `1.0.32` with `WearNTear` physics + screenshot inspection. Never ask Derek to manually launch or test in-game.
