// Mock of the preload API with sample data, for scripts/ui-snapshot.js. No real installs or launches.
const { contextBridge } = require('electron');
const catalog = require('../catalog.json');
const S = require('../src/settings');
const now = Date.now(), day = 86400e3;
const hw = { os: 'Windows 11 Pro', platform: 'win32', cpu: 'AMD Ryzen 7 7800X3D', cpuCores: 8, ramGB: 32, gpu: 'AMD Radeon RX 7800 XT', vramGB: 16, likelyMeshShaders: true, gpuVendor: 'amd', freeDiskGB: 812 };
const { scoreBuild } = require('../src/catalog');
const sessions = [];
[[0, 5400, 'victory', 28.4], [1, 3600, 'victory-amd', 31.2], [2, 2400, 'victory', 26.0], [4, 7200, 'victory-amd', 33.1], [6, 1800, 'meraki', 0], [9, 4200, 'victory-amd', 30.4], [12, 3000, 'victory', 24.9]]
  .forEach(([d, secs, id, fps]) => sessions.push({ id, tag: 'v1', start: now - d * day - 3600e3, secs, kind: 'play', perf: fps ? { medianFps: fps, lowFps: +(fps * 0.8).toFixed(1), medianMs: +(1000 / fps).toFixed(1) } : null }));
sessions.push({ id: 'victory-hydra', tag: 'stage16', start: now - 2 * 3600e3, secs: 90, kind: 'benchmark', perf: { medianFps: 18.2, lowFps: 14.0, medianMs: 54.9 } });
const state = {
  gameDir: 'C:\\Games\\Title', gameCheck: { config: true, title: true, common: true, levels: true, audio: true },
  installed: { victory: { tag: 'build-6', dir: 'x', size: 6.4e6 }, 'victory-amd': { tag: 'v2026.11.30.8', dir: 'x', size: 1.05e8 }, 'victory-hydra': { tag: 'stage15', dir: 'x', size: 1.3e7 } },
  updates: { 'victory-hydra': { tag: 'stage16', from: 'stage15', page: 'https://github.com/ToLIManl/VIctory-Hydra/releases/tag/stage16', date: new Date(Date.now() - 5 * 3600e3).toISOString(), size: 13.5e6 }, victory: { tag: 'build-7', from: 'build-6', page: 'https://github.com/Burger-tech/Meraki/releases', date: new Date(Date.now() - 26 * 3600e3).toISOString(), size: 6.4e6 } }, updatesCheckedAt: Date.now() - 4 * 60e3,
  playtime: { victory: 13200, 'victory-amd': 15000, meraki: 1800 }, sessions,
  perf: { victory: { medianFps: 28.4, lowFps: 22.7, medianMs: 35.2, at: now, tag: 'build-6', console: 'series-x', renderer: 'hardware' },
    'victory-amd': { medianFps: 31.2, lowFps: 25.0, medianMs: 32.1, at: now, tag: 'v2026.11.30.8', console: 'series-x', renderer: 'hardware' },
    'victory-hydra': { medianFps: 18.2, lowFps: 14.0, medianMs: 54.9, at: now, tag: 'stage15', console: 'series-s', renderer: 'hardware' } },
  buildSettings: { 'victory-hydra': { enabled: true, console: 'series-s' } }, lastLog: { victory: 'x' },
};
if (process.env.MOCK_FRESH === '1') Object.assign(state, { gameDir: null, gameCheck: null, installed: {}, playtime: {}, sessions: [], perf: {}, updates: {}, buildSettings: {}, lastLog: {} });
const ok = async (v) => v;
contextBridge.exposeInMainWorld('meraki', {
  scanHardware: () => ok(hw),
  readiness: () => { const R = require('../src/readiness'); const h = { ...hw, swapGB: 27, osBuild: 26200, display: { width: 2560, height: 1440, hz: 180 } }; return ok({ hw: h, checks: R.checks(h), recommend: R.recommend(h) }); }, getState: () => ok(state),
  getCatalog: () => ok({ ...catalog, builds: catalog.builds.map((b) => ({ ...b, fit: scoreBuild(b, hw) })).sort((a, b) => b.fit.rank - a.fit.rank) }),
  pickGameDir: ok, install: ok, uninstall: ok, launch: ok, submit: ok, stop: ok, openPath: ok, logsDir: ok, openExternal: ok, winCtl: ok,
  checkBuildUpdates: () => ok(state.updates), platform: 'win32',
  getSettings: () => ok({ defaults: S.DEFAULTS, global: S.DEFAULTS, builds: state.buildSettings }),
  setSettings: ok, resetSettings: ok, setBuildSettings: ok, pickFolder: ok,
  previewLaunch: (b) => { const env = {}; const args = S.apply(b, (b.launch.args || []).map((a) => a.replace('${titleExe}', '<game exe>')), env, S.effective(S.DEFAULTS, state.buildSettings[b.id])); return ok({ cli: S.usesVictoryCli(b), adapter: require('../src/adapters').describe(b.id), command: b.id === 'victory-amd' ? 'powershell.exe -NoProfile -ExecutionPolicy Bypass -File <build>\VIctory.ps1 -NoGui' : [b.launch.win32, ...args].join(' '), env, notes: b.id === 'victory-amd' ? ['game folder, console, resolution, overlay → victory.ini', 'started directly (-NoGui)'] : [] }); },
  getTelemetry: () => ok({ asked: process.env.MOCK_ASKED === '1', enabled: false, queued: 0, configured: false, sample: { v: 1, build: { id: 'example-build' }, perf: { medianFps: 30 } } }),
  setTelemetry: ok,
  downloads: () => ok({ active: [{ id: 'victory-unified', name: 'VIctory Unified', kind: 'install', status: 'downloading', p: 0.57, got: 14e6, total: 24.5e6, rate: 6.2e6, tag: '5.0.2' }, { id: 'victory-rx580', name: 'VIctory RX 580 (Old Wolf)', kind: 'install', status: 'paused', p: 0.31, got: 38e6, total: 124e6, tag: 'v0.2.4' }],
    history: [{ id: 'victory-amd', name: 'VIctory AMD', kind: 'install', status: 'done', tag: 'v2026.11.30.8', total: 105e6, secs: 4, endedAt: Date.now() - 3600e3 }, { id: 'el1xr', name: 'El1xr', kind: 'install', status: 'failed', tag: 'v0.1.2', error: 'Download failed (HTTP 502)', total: 0, secs: 2, endedAt: Date.now() - 7200e3 }] }),
  pauseDownload: ok, resumeDownload: ok, retryDownload: ok, clearDownloads: ok, onDownloads: () => {}, onUpdates: () => {}, onInstalled: () => {},
  previewReport: (r) => ok({ title: 'Bug: ' + (r.title || ''), body: '### What happened\n\n' + (r.description || ''), viaClipboard: false }), sendReport: () => ok({}),
  lookupRepo: () => ok({ name: 'ScarlettPort', description: 'Native PC port layer for an Xbox Series X|S title.', stars: 1896, release: { tag: 'v0.6.0', prerelease: false, assets: [{ name: 'ScarlettPort-v0.6.0-win64.zip', size: 16e6 }, { name: 'SHA256SUMS.txt', size: 300 }] } }), preflight: () => ok([]),
  checkUpdate: () => ok({ available: false, dev: true, current: '0.1.0' }), applyUpdate: ok,
  onProgress: () => {}, onRunning: () => {},
});
