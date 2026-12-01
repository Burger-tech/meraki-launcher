# Meraki Launcher

A cross-platform (Windows / Linux) launcher for Meraki-compatible runtime builds. **Bring your own game files** — no listing ships game data.

## Features
- **Library** ranked for your hardware: scans CPU, GPU, VRAM, RAM, disk and mesh-shader support, then scores every build (Best fit / Should run / Marginal / Not recommended).
- **Tested badge**: builds a reviewer has verified with their own game files show `✓ Tested` with the date, hardware and measured FPS.
- **Download, update, remove and play** builds from GitHub Releases.
- **Playtime** per build plus a session history.
- **Submit a build**: opens a review issue on this repo; the entry shows locally as *Pending review* until merged into `catalog.json`.
- **One-click self-update** from this repo's GitHub Releases.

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
