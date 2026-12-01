# Meraki Launcher

A cross-platform (Windows / Linux) launcher for Meraki-compatible runtime builds. **Bring your own game files** — no listing ships game data.

## Features
- **Library** ranked for your hardware: scans CPU, GPU, VRAM, RAM, disk and mesh-shader support, then scores every build (Best fit / Should run / Marginal / Not recommended).
- **Tested badge**: builds a reviewer has verified with their own game files show `✓ Tested` with the date, hardware and measured FPS.
- **Download, update, remove and play** builds from GitHub Releases.
- **Playtime** per build plus a session history.
- **Submit a build**: opens a review issue on this repo; the entry shows locally as *Pending review* until merged into `catalog.json`.
- **One-click self-update** from this repo's GitHub Releases.

## Install
- **Windows:** `Meraki-Launcher-Setup-<version>.exe` from the latest release.
- **Arch Linux / CachyOS:** download `meraki-launcher-<version>.pacman`, then `sudo pacman -U ./meraki-launcher-<version>.pacman`.
- **Other Linux:** the `.AppImage` (`chmod +x` it and run).

## Develop
```
npm install
npm start
npm run check
```

## Reviewing
1. Test the build against your own files.
2. `node scripts/mark-tested.js <id> pass --tag v1.2 --hardware "RX 7800 XT" --fps 30 --notes "reached menu"`
3. To accept a submission, copy its JSON from the issue into `catalog.json` and push. Launchers fetch the catalog from `main` at startup.

## Releases
Every push to `main` builds Windows (NSIS) and Linux (AppImage) packages and publishes release `v0.1.<run>`, which installed launchers offer as an update.

## Launch contract
Builds are started with `MERAKI_GAME_DIR` (your selected folder) and `MERAKI_FPS_OVERLAY=1` in the environment.

## Anonymous performance data (opt-in)
On first start the launcher asks whether to share anonymous performance data. It is off unless the user agrees, and it can be changed in **Game settings → Privacy**. Turning it off deletes unsent reports and the install ID.

When a session ends with frame-rate readings, one report is appended to `<userData>/telemetry-queue.jsonl` (max 500). If an endpoint is configured, the queue is POSTed as `{"reports": [...]}` and cleared on a 2xx response. Unsent reports are retried at startup.

**Connecting the database:** set `TELEMETRY_URL` in `src/telemetry.js` (must be `https://`), or `MERAKI_TELEMETRY_URL` in the environment for testing.

Report shape (`v: 1`):
```json
{ "v": 1, "installId": "uuid", "appVersion": "0.1.x", "at": "ISO time",
  "build": { "id": "victory", "repo": "owner/repo", "tag": "build-6" },
  "session": { "kind": "play|benchmark", "secs": 1800, "exitCode": 0 },
  "perf": { "medianFps": 30, "lowFps": 24, "maxFps": 33, "medianMs": 33.3, "samples": 1500 },
  "settings": { "console": "series-x", "renderer": "hardware", "resolution": null, "rayTracing": true, "fullscreen": false },
  "hardware": { "os": "win32", "osVersion": "...", "cpu": "...", "cpuCores": 8, "ramGB": 32, "gpu": "...", "gpuVendor": "amd", "vramGB": 16, "meshShaders": true } }
```

## UI snapshots
`npx electron scripts/ui-snapshot.js <outDir>` renders every screen offscreen with mock data (no window, no installs) and reports console errors.
