# Meraki Launcher

A launcher for Meraki and other community VIctory-based runtime builds, for **Windows and Linux**.
It finds the build that suits your PC, downloads and updates it, launches it against **your own game files**, and tracks playtime and frame rate.

> **Bring your own files.** No download from this launcher, or from any build it lists, contains game data. You point it at your own copy.

![Library](docs/images/library.png)

## Download

Get the latest release from the [Releases page](https://github.com/Burger-tech/meraki-launcher/releases/latest):

| System | File | How |
|---|---|---|
| Windows 10/11 | `Meraki-Launcher-Setup-<version>.exe` | Run it. Windows may warn about an unknown publisher (the installer isn't code-signed yet): **More info → Run anyway**. |
| Arch Linux / CachyOS | `meraki-launcher-<version>.pacman` | `sudo pacman -U ./meraki-launcher-<version>.pacman` |
| Other Linux | `Meraki-Launcher-<version>.AppImage` | `chmod +x Meraki-Launcher-*.AppImage`, then run it |

The launcher updates itself: when a new version is out, an **Update** button appears in the title bar.

## Getting started

1. **Choose your game files.** Click **Change** at the bottom left and pick the folder with your copy of the game (the one with `MicrosoftGame.Config`).
2. **Download a build.** The library is ranked for your hardware; the top card is the best match. Click **Download**.
3. **Play.** Press **▶ Play**. Your playtime and frame rate are recorded.

## Features

- **Ranked for your PC.** The launcher scans your GPU, VRAM, RAM, CPU, page file and disk, then rates each build *Best fit*, *Should run*, *Marginal* or *Not recommended*, with the reasons.
- **Frame rates.** Each card shows what the build's authors report (with their hardware), and once you've played it, what it measured **on your PC**. *Measure performance* runs a build for 90 seconds and records its frame rate.
- **Download manager.** Two downloads at a time, pause and resume (it continues where it stopped), cancel, and a history with retry.
- **Updates.** Installed builds are checked at startup and every 30 minutes, including source-only forks (new commits). Update one, or all at once, or turn on automatic updates.
- **Game settings.** Console profile (Series X / Series S), renderer, resolution, full screen, ray tracing, FPS overlay, cache and save folders, extra arguments. Change them for every build or just one. The per-build dialog shows the exact command the build will run with.
- **My system.** A readiness check with plain fixes (page file too small, not enough VRAM, missing mesh shaders) and recommended settings you can apply in one click.
- **Helpful errors.** When a build crashes, the launcher reads its log and names the likely cause (for example error 1455, a GPU driver reset, or missing DLSS/FSR files). Before you play it warns about low memory or disk space.
- **Playtime.** Totals per build, a 14-day chart and every session with its frame rate.
- **Community.** Submit a build for review, or report a problem; both open a prefilled GitHub issue.

| Downloads and updates | My system |
|---|---|
| ![Downloads](docs/images/downloads.png) | ![My system](docs/images/system.png) |
| **Per-build game settings** | **Report a problem** |
| ![Game settings](docs/images/build-settings.png) | ![Report a problem](docs/images/report.png) |

*Screenshots use sample data.*

## Privacy

- **Anonymous performance data is off unless you agree.** On first start the launcher asks. If you say yes, after each session it records the build and version, frame rate, session length, the game settings used, your hardware models (GPU, CPU, RAM, OS) and a random install ID. It never records your name, account, file paths, game files or saves. Change it any time in **Game settings → Privacy**; turning it off deletes anything not yet sent.
- **Problem reports** are only sent when you open them on GitHub yourself. Your user name, computer name, home folder, email addresses and tokens are removed from attached logs first.

## Keyboard shortcuts

| Keys | Action |
|---|---|
| Ctrl+F or / | Search the library |
| Ctrl+1 … Ctrl+6 | Library, Downloads, Playtime, My system, Game settings, Submit |
| Ctrl+R | Refresh the library |
| Ctrl+Shift+R | Report a problem (prefilled after a crash) |
| Enter | Play the featured build |

## For maintainers

### Develop
```
npm install
npm start          # run from source
npm test           # offline unit tests
npm run check      # syntax + catalog validation
npm run e2e        # real download/install check for a few builds (network)
npx electron scripts/ui-snapshot.js out   # render every screen offscreen with sample data
node scripts/verify-cli.js                # check VIctory-command builds accept run/--execute/--console (runs their binaries)
```

### Catalog
Builds live in [`catalog.json`](catalog.json). Installed launchers read it from `main` at startup, so catalog edits reach users without a new release (once this repo is public). Each entry has the repo, a release-asset pattern, the launch file per OS, requirements used for ranking, and optionally the frame rate its authors report.

To review a submission: test it with your own files, copy its JSON from the issue into `catalog.json`, then record the result:
```
node scripts/mark-tested.js <id> pass --tag v1.2 --hardware "RX 7800 XT" --fps 30 --notes "reached the open world"
```

### Releases
Every push to `main` runs the tests and a hidden boot test on Windows and Linux, builds the Windows installer, AppImage and pacman package, and publishes `v1.0.<run>` with notes from the commit log once all files have uploaded.

### Launch contract
Builds start with `MERAKI_GAME_DIR` (the chosen folder) and `MERAKI_FPS_OVERLAY` in the environment, plus any settings the build supports (`VICTORY_GAME_DIR`, `--console series-x|series-s`, `VICTORY_OUTPUT`, `VICTORY_FULLSCREEN`, `VICTORY_BVH_BUILDER`, `VICTORY_D3D12_WARP`).

### Performance data server
Reports queue in `<userData>/telemetry-queue.jsonl` until an endpoint is set: `TELEMETRY_URL` in [`src/telemetry.js`](src/telemetry.js) (https only), or `MERAKI_TELEMETRY_URL` for testing. Queued reports are POSTed as `{"reports": [...]}` and cleared on a 2xx response.

```json
{ "v": 1, "installId": "uuid", "appVersion": "1.0.x", "at": "ISO time",
  "build": { "id": "victory", "repo": "owner/repo", "tag": "build-6" },
  "session": { "kind": "play|benchmark", "secs": 1800, "exitCode": 0 },
  "perf": { "medianFps": 30, "lowFps": 24, "maxFps": 33, "medianMs": 33.3, "samples": 1500 },
  "settings": { "console": "series-x", "renderer": "hardware", "resolution": null, "rayTracing": true, "fullscreen": false },
  "hardware": { "os": "win32", "osVersion": "...", "cpu": "...", "cpuCores": 8, "ramGB": 32, "gpu": "...", "gpuVendor": "amd", "vramGB": 16, "meshShaders": true } }
```

## License

[MIT](LICENSE). Builds listed in the catalog are separate projects under their own licenses.
