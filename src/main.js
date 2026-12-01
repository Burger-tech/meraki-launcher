const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const si = require('systeminformation');
const { autoUpdater } = require('electron-updater');
const { loadCatalog, scoreBuild, latestAsset } = require('./catalog');
const B = require('./builds');
const S = require('./settings');
const P = require('./perf');
const T = require('./telemetry');
const D = require('./diagnose');

function readLogTail(file, bytes = 256 * 1024) {
  try { const st = fs.statSync(file); const fd = fs.openSync(file, 'r'); const len = Math.min(bytes, st.size); const buf = Buffer.alloc(len); fs.readSync(fd, buf, 0, len, st.size - len); fs.closeSync(fd); return buf.toString('utf8'); } catch { return ''; }
}
const stopRequested = new Set();

function killTree(ch) {
  if (process.platform === 'win32') require('child_process').spawn('taskkill', ['/pid', String(ch.pid), '/T', '/F'], { windowsHide: true });
  else ch.kill('SIGTERM');
}

if (process.env.MERAKI_SMOKE) app.setPath('userData', require('path').join(require('os').tmpdir(), 'meraki-smoke-' + process.pid));
const USER = app.getPath('userData');
const BUILDS_DIR = path.join(USER, 'builds');
const STATE_FILE = path.join(USER, 'state.json');
const LOGS_DIR = path.join(USER, 'logs');
const children = new Map(); // build id -> running child process
let win;
const send = (ch, d) => { if (win && !win.isDestroyed()) win.webContents.send(ch, d); };

const EMPTY_STATE = () => ({ gameDir: null, installed: {}, playtime: {}, sessions: [] });
function readState() {
  let raw;
  try { raw = fs.readFileSync(STATE_FILE, 'utf8'); } catch { return EMPTY_STATE(); } // first run
  try { return { ...EMPTY_STATE(), ...JSON.parse(raw) }; }
  catch {
    // Keep the unreadable file for recovery instead of silently losing playtime and installs.
    try { fs.copyFileSync(STATE_FILE, `${STATE_FILE}.corrupt-${Date.now()}`); } catch {}
    return EMPTY_STATE();
  }
}
// Write to a temp file and rename over the old one, so a crash mid-write can't truncate state.
function writeState(s) {
  fs.mkdirSync(USER, { recursive: true });
  const tmp = `${STATE_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(s, null, 2));
  fs.renameSync(tmp, STATE_FILE);
}

function createWindow() {
  const b = readState().window || {};
  win = new BrowserWindow({
    width: b.width || 1240, height: b.height || 780, x: b.x, y: b.y, minWidth: 960, minHeight: 620,
    show: !process.env.MERAKI_SMOKE,
    backgroundColor: '#0d0618', icon: path.join(__dirname, '..', 'build', 'icon.png'), frame: false, titleBarStyle: 'hidden',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false, spellcheck: false },
  });
  if (b.maximized && !process.env.MERAKI_SMOKE) win.maximize();
  // The window only ever shows the bundled page: links open in the browser, everything else is refused.
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.session.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  // MERAKI_SMOKE=1: load hidden, report renderer errors, write state once, then quit (used by CI and local checks).
  if (process.env.MERAKI_SMOKE) {
    const errs = [];
    win.webContents.on('console-message', (_e, level, msg) => { if (level >= 2) errs.push(msg); });
    win.webContents.on('did-finish-load', () => setTimeout(() => {
      try { writeState(readState()); } catch (e) { errs.push('state: ' + e.message); }
      console.log(errs.length ? 'SMOKE FAIL ' + errs.join(' | ') : 'SMOKE OK'); app.exit(errs.length ? 1 : 0);
    }, 4000));
  }
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  // Remember size, position and maximized state for next time.
  win.on('close', () => {
    try { const s = readState(); s.window = { ...win.getNormalBounds(), maximized: win.isMaximized() }; writeState(s); } catch {}
  });
}

// ---------- hardware ----------
let hwCache;
async function scanHardware() {
  if (hwCache) return hwCache;
  const [cpu, mem, gfx, os, disks] = await Promise.all([si.cpu(), si.mem(), si.graphics(), si.osInfo(), si.fsSize()]);
  const disp = (gfx.displays || []).find((d) => d.main) || (gfx.displays || [])[0] || {};
  const gpus = (gfx.controllers || []).filter((g) => !/basic render|microsoft remote/i.test(g.model || ''));
  const gpu = gpus.sort((a, b) => (b.vram || 0) - (a.vram || 0))[0] || {};
  const vendor = (gpu.vendor || '').replace(/advanced micro devices,? inc\.?/i, 'AMD').replace(/ corporation/i, '');
  const model = (gpu.model || '').toLowerCase().includes(vendor.toLowerCase()) ? gpu.model : `${vendor} ${gpu.model || ''}`.trim();
  // Mesh shaders: NVIDIA Turing+ (RTX/GTX 16), AMD RDNA2+ (RX 6000+), Intel Arc.
  const likelyMeshShaders = /RTX|GTX 16|RX [6-9]\d{3}|Radeon 7\d\d|Radeon 8\d\d|Arc/i.test(model);
  hwCache = {
    os: `${os.distro} ${os.release}`, platform: process.platform,
    cpu: `${cpu.manufacturer} ${cpu.brand}`, cpuCores: cpu.physicalCores,
    ramGB: Math.round(mem.total / 2 ** 30),
    gpu: model || 'Unknown GPU', vramGB: Math.round((gpu.vram || 0) / 1024),
    likelyMeshShaders,
    gpuVendor: /nvidia|geforce|rtx/i.test(model) ? 'nvidia' : /\bamd\b|radeon|\bati\b/i.test(model) ? 'amd' : /intel|\barc\b/i.test(model) ? 'intel' : 'other',
    freeDiskGB: Math.round(Math.max(0, ...disks.map((d) => d.available || 0)) / 2 ** 30),
    swapGB: Math.round((mem.swaptotal || 0) / 2 ** 30), osBuild: Number(os.build) || null,
    display: disp.currentResX ? { width: disp.currentResX, height: disp.currentResY, hz: disp.currentRefreshRate } : null,
  };
  return hwCache;
}

// ---------- IPC ----------
ipcMain.handle('hw:scan', scanHardware);
ipcMain.handle('hw:readiness', async () => { const hw = await scanHardware(); const R = require('./readiness'); return { hw, checks: R.checks(hw), recommend: R.recommend(hw) }; });
ipcMain.handle('state:get', () => readState());
ipcMain.handle('logs:dir', () => LOGS_DIR);
ipcMain.handle('build:preflight', async () => {
  const s = readState();
  const [mem, disks] = await Promise.all([si.mem(), si.fsSize()]);
  const target = path.resolve((s.settings && s.settings.cacheDir) || s.gameDir || USER).toLowerCase();
  const disk = disks.filter((d) => d.mount && target.startsWith(d.mount.toLowerCase())).sort((a, b) => b.mount.length - a.mount.length)[0];
  return D.preflight({ mem, freeDiskBytes: disk ? disk.available : null, gameCheck: s.gameDir ? B.checkGameDir(s.gameDir) : null });
});
// Anonymous performance sharing (opt-in). `asked` drives the first-run prompt.
ipcMain.handle('telemetry:get', async () => {
  const s = readState(); const t = s.telemetry || { asked: false, enabled: false };
  const hw = await scanHardware();
  const sample = T.sessionReport({ installId: t.installId || '(random id created when you opt in)', appVersion: app.getVersion(),
    build: { id: 'example-build', repo: 'owner/repo' }, tag: 'v1.0', secs: 1800, kind: 'play',
    perf: { medianFps: 30, lowFps: 24, maxFps: 33, medianMs: 33.3, samples: 1500 }, settings: S.effective(s.settings), exitCode: 0, hw });
  return { ...t, queued: T.readQueue(USER).length, configured: !!T.endpoint(), sample };
});
ipcMain.handle('telemetry:set', (_e, enabled) => {
  const s = readState();
  s.telemetry = { ...(s.telemetry || {}), asked: true, enabled: !!enabled };
  if (enabled && !s.telemetry.installId) s.telemetry.installId = T.newInstallId();
  if (!enabled) { T.clearQueue(USER); delete s.telemetry.installId; } // opting out forgets the id and anything unsent
  writeState(s); return s.telemetry;
});
ipcMain.handle('settings:get', () => { const s = readState(); return { defaults: S.DEFAULTS, global: S.effective(s.settings), builds: s.buildSettings || {} }; });
ipcMain.handle('settings:set', (_e, patch) => {
  const s = readState(); s.settings = { ...S.effective(s.settings) };
  for (const k of Object.keys(S.DEFAULTS)) if (patch[k] !== undefined) s.settings[k] = patch[k];
  writeState(s); return s.settings;
});
ipcMain.handle('settings:reset', () => { const s = readState(); s.settings = { ...S.DEFAULTS }; writeState(s); return s.settings; });
ipcMain.handle('settings:build', (_e, id, override) => {
  const s = readState(); s.buildSettings = s.buildSettings || {};
  if (override) s.buildSettings[id] = override; else delete s.buildSettings[id];
  writeState(s); return s.buildSettings[id] || null;
});
// Preview of the exact command a build will run with the current settings.
ipcMain.handle('settings:preview', async (_e, b) => {
  const build = await trusted(b);
  const s = readState();
  const eff = S.effective(s.settings, (s.buildSettings || {})[build.id]);
  const adapter = require('./adapters').describe(build.id);
  // With the build installed and a game folder chosen, show the exact launch (dry run: no files written).
  const inst = s.installed[build.id];
  if (inst && s.gameDir) {
    try {
      const L = B.prepareLaunch(build, inst, s.gameDir, eff, { dryRun: true });
      const short = (x) => String(x).replace(inst.dir, '<build>').replace(s.gameDir, '<game>');
      const env = {}; for (const k of Object.keys(L.env)) if (/^(VICTORY_|MERAKI_|SCARLETT_)/.test(k) && process.env[k] !== L.env[k]) env[k] = short(L.env[k]);
      return { cli: S.usesVictoryCli(build), adapter, command: [path.basename(L.cmd), ...L.args.map(short)].join(' '), env, notes: L.passthrough || [] };
    } catch {}
  }
  const args = S.apply(build, (build.launch.args || []).map((a) => a.replace('${titleExe}', '<game exe>')), {}, eff);
  const env = {}; S.apply(build, [], env, eff);
  return { cli: S.usesVictoryCli(build), adapter, command: [(build.launch || {})[process.platform], ...args].join(' '), env, notes: [] };
});
ipcMain.handle('dialog:folder', async (_e, title) => {
  const r = await dialog.showOpenDialog(win, { title, properties: ['openDirectory', 'createDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});
// The renderer only names builds by id; launch commands, repos and patterns always come from the
// catalog loaded here, so a compromised page can't make the launcher run something else.
let catalogById = new Map();
async function loadTrustedCatalog() {
  const cat = await loadCatalog(path.join(__dirname, '..', 'catalog.json'), USER);
  catalogById = new Map(cat.builds.map((b) => [b.id, b]));
  return cat;
}
async function trusted(b) {
  const id = typeof b === 'string' ? b : b && b.id;
  if (!catalogById.size) await loadTrustedCatalog();
  const build = catalogById.get(id);
  if (!build) throw new Error('Unknown build');
  return build;
}
ipcMain.handle('catalog:get', async () => {
  const [cat, hw] = await Promise.all([loadTrustedCatalog(), scanHardware()]);
  cat.builds = cat.builds.map((b) => ({ ...b, fit: scoreBuild(b, hw) })).sort((a, b) => b.fit.rank - a.fit.rank);
  return cat;
});

ipcMain.handle('game:pick', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Select your game files folder', properties: ['openDirectory'] });
  if (r.canceled) return null;
  const dir = r.filePaths[0];
  const check = B.checkGameDir(dir);
  const s = readState(); s.gameDir = dir; s.gameCheck = check; writeState(s);
  return { dir, check };
});

// ---------- download manager ----------
const { DownloadManager } = require('./downloads');
const dm = new DownloadManager({ buildsDir: BUILDS_DIR, concurrency: 2, history: readState().downloads || [] });
dm.on('change', (list) => send('downloads', list));
dm.on('installed', (build, inst) => {
  const s = readState(); s.installed[build.id] = inst; if (s.updates) delete s.updates[build.id]; writeState(s);
  send('installed', { id: build.id, inst });
});
let saveHist;
dm.on('change', () => { clearTimeout(saveHist); saveHist = setTimeout(() => { const s = readState(); s.downloads = dm.history; writeState(s); }, 500); });

ipcMain.handle('build:install', async (_e, b) => {
  const build = await trusted(b);
  if (children.has(build.id)) throw new Error('Close the game before updating');
  return dm.enqueue(build, readState().installed[build.id] ? 'update' : 'install');
});
ipcMain.handle('build:cancel', (_e, id) => { dm.cancel(id); return true; });
ipcMain.handle('dl:list', () => dm.list());
ipcMain.handle('dl:pause', (_e, id) => dm.pause(id));
ipcMain.handle('dl:resume', (_e, id) => dm.resume(id));
ipcMain.handle('dl:retry', (_e, id) => { const p = dm.retry(id); if (p) p.catch(() => {}); return !!p; });
ipcMain.handle('dl:clear', () => dm.clearHistory());

ipcMain.handle('build:uninstall', (_e, id) => {
  if (children.has(id)) throw new Error('Close the game first');
  const s = readState();
  fs.rmSync(path.join(BUILDS_DIR, id), { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  delete s.installed[id]; writeState(s); return true;
});

// Compare installed versions with the newest release (or newest commit, for source builds).
// Runs at startup and every 30 minutes; with auto-update on, idle builds update themselves.
let lastCatalog = [];
async function checkUpdates(builds) {
  if (builds && builds.length) lastCatalog = builds;
  const s = readState(); const updates = {};
  await Promise.all(lastCatalog.filter((b) => s.installed[b.id]).map(async (b) => {
    try {
      const a = await latestAsset(b);
      if (a.tag !== s.installed[b.id].tag) updates[b.id] = { tag: a.tag, from: s.installed[b.id].tag, page: a.page, date: a.date, size: a.size || null, source: !!b.source };
    } catch {}
  }));
  const st = readState(); st.updates = updates; st.updatesCheckedAt = Date.now(); writeState(st);
  send('updates', updates);
  if (S.effective(st.settings).autoUpdate) {
    for (const id of Object.keys(updates)) {
      const b = lastCatalog.find((x) => x.id === id);
      if (b && !b.source && !children.has(id) && !dm.isBusy(id)) dm.enqueue(b, 'update').catch(() => {});
    }
  }
  return updates;
}
ipcMain.handle('build:checkUpdates', async (_e, builds) => {
  if (!catalogById.size) await loadTrustedCatalog();
  return checkUpdates((builds || []).map((x) => catalogById.get(x && x.id)).filter(Boolean));
});
setInterval(() => { if (lastCatalog.length && S.effective(readState().settings).checkUpdates) checkUpdates().catch(() => {}); }, 30 * 60 * 1000);

ipcMain.handle('build:launch', async (_e, b, opts = {}) => {
  const build = await trusted(b);
  const bench = Math.max(0, Math.min(600, Number(opts.benchmarkSecs) || 0));
  if (children.has(build.id)) throw new Error('Already running');
  const s = readState();
  const inst = s.installed[build.id];
  const L = B.prepareLaunch(build, inst, s.gameDir, S.effective(s.settings, (s.buildSettings || {})[build.id]));
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const logFile = path.join(LOGS_DIR, `${build.id}-${stamp}.log`);
  const st0 = readState(); st0.lastLog = { ...(st0.lastLog || {}), [build.id]: logFile }; writeState(st0);
  if (L.setup) {
    send('running', { id: build.id, running: true, phase: 'setup' });
    const [c, a, o] = B.scriptCommand(L.setup, [], null);
    const code = await new Promise((res) => {
      const ch = B.runLogged(c, a, { cwd: path.dirname(L.setup), env: L.env, opts: o, logFile });
      ch.on('exit', res); ch.on('error', () => res(-1));
    });
    if (code !== 0) {
      send('running', { id: build.id, running: false });
      throw new Error(`First-time setup failed (code ${code}). Open the log from the build's card.`);
    }
    const st = readState(); st.installed[build.id].setupDone = true; writeState(st);
  }
  const started = Date.now();
  const child = B.runLogged(L.cmd, L.args, { cwd: L.cwd, env: L.env, opts: L.opts, logFile });
  children.set(build.id, child);
  const eff = S.effective(s.settings, (s.buildSettings || {})[build.id]);
  send('running', { id: build.id, running: true, bench });
  if (eff.minimizeOnPlay && win) win.minimize();
  const benchTimer = bench ? setTimeout(() => { if (children.get(build.id) === child) { stopRequested.add(build.id); killTree(child); } }, bench * 1000) : null;
  const finish = (code, err) => {
    if (!children.has(build.id)) return;
    children.delete(build.id);
    clearTimeout(benchTimer);
    const stopped = stopRequested.delete(build.id);
    const secs = Math.round((Date.now() - started) / 1000);
    let perf = null;
    try { perf = P.summarize(fs.readFileSync(logFile, 'utf8')); } catch {}
    const st = readState();
    if (!bench) st.playtime[build.id] = (st.playtime[build.id] || 0) + secs;
    st.sessions.unshift({ id: build.id, tag: inst.tag, start: started, secs, code, log: logFile, perf, kind: bench ? 'benchmark' : 'play',
      settings: { console: eff.console, renderer: eff.renderer, resolution: eff.resolution, rayTracing: eff.rayTracing } });
    st.sessions = st.sessions.slice(0, 200);
    if (st.telemetry && st.telemetry.enabled && perf) {
      scanHardware().then((hw) => {
        try {
          T.enqueue(USER, T.sessionReport({ installId: st.telemetry.installId, appVersion: app.getVersion(), build, tag: inst.tag, secs,
            kind: bench ? 'benchmark' : 'play', perf, settings: eff, exitCode: code, hw }));
          T.flush(USER).catch(() => {});
        } catch {}
      });
    }
    if (perf) { st.perf = st.perf || {}; st.perf[build.id] = { ...perf, at: Date.now(), tag: inst.tag, console: eff.console, renderer: eff.renderer, secs }; }
    writeState(st);
    // Launcher-style builds may hand off to another process and exit 0 quickly; only flag real failures.
    const crashed = !stopped && (!!err || (code !== 0 && code !== null && secs < 30));
    if (win && win.isMinimized()) win.restore();
    send('running', { id: build.id, running: false, secs, code, log: logFile, perf, bench,
      error: crashed ? (err ? err.message : `Exited after ${secs}s with code ${code}`) : undefined,
      tail: crashed ? B.tailFile(logFile) : undefined, hints: crashed ? D.hints(readLogTail(logFile)) : undefined });
  };
  child.on('exit', (code) => finish(code));
  child.on('error', (err) => finish(-1, err));
  return true;
});

ipcMain.handle('build:stop', (_e, id) => {
  const ch = children.get(id); if (!ch) return false;
  stopRequested.add(id); killTree(ch);
  return true;
});

// Only paths the launcher owns can be opened.
ipcMain.handle('open:path', (_e, p) => {
  const full = path.resolve(String(p));
  if (!full.startsWith(path.resolve(USER) + path.sep)) return false;
  if (fs.existsSync(full) && fs.statSync(full).isFile()) shell.showItemInFolder(full); else shell.openPath(full);
  return true;
});

// Submissions go to a reviewed GitHub issue; the local copy shows as "pending review".
// Look up a repo's newest releases for the submit form (public GitHub API, no auth).
ipcMain.handle('repo:lookup', async (_e, repo) => {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return { error: 'Use the form owner/name' };
  const { getJSON } = require('./catalog');
  try {
    const meta = await getJSON(`https://api.github.com/repos/${repo}`);
    const rels = await getJSON(`https://api.github.com/repos/${repo}/releases?per_page=5`);
    const rel = rels.find((r) => !r.draft) || null;
    return { name: meta.name, description: meta.description, stars: meta.stargazers_count, archived: meta.archived,
      release: rel && { tag: rel.tag_name, prerelease: rel.prerelease, assets: rel.assets.map((a) => ({ name: a.name, size: a.size })) } };
  } catch (e) { return { error: /404/.test(e.message) ? 'Repo not found, or it is private' : 'Could not reach GitHub' }; }
});

ipcMain.handle('build:submit', (_e, sub) => {
  if (!/^[\w.-]+\/[\w.-]+$/.test(sub.repo)) throw new Error('Repo must look like owner/name');
  const entry = {
    id: sub.repo.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name: sub.name, repo: sub.repo,
    description: sub.description, platforms: sub.platforms, assetPattern: sub.assetPattern || '\\.zip$',
    launch: sub.launch, requirements: {}, tested: null,
  };
  const file = path.join(USER, 'local-builds.json');
  const list = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
  list.push(entry); fs.writeFileSync(file, JSON.stringify(list, null, 2));
  const body = `### Build submission\n\nI confirm this package contains **no game data**.\n\n\`\`\`json\n${JSON.stringify(entry, null, 2)}\n\`\`\``;
  const url = `https://github.com/Burger-tech/meraki-launcher/issues/new?labels=submission&title=${encodeURIComponent('Submit: ' + sub.name)}&body=${encodeURIComponent(body)}`;
  shell.openExternal(url);
  return entry;
});

// Bug reports: compose (redacted) and open a prefilled GitHub issue; long reports go via the clipboard.
function reportFrom(r) {
  const s = readState();
  const rep = { ...r, appVersion: app.getVersion() };
  if (r.buildId) {
    const inst = s.installed[r.buildId]; rep.buildTag = inst && inst.tag;
    rep.settings = S.effective(s.settings, (s.buildSettings || {})[r.buildId]);
    if (r.includeLog && s.lastLog && s.lastLog[r.buildId]) rep.logTail = B.tailFile(s.lastLog[r.buildId], 120);
  }
  return rep;
}
ipcMain.handle('report:preview', async (_e, r) => {
  const rep = reportFrom(r); if (r.includeSystem) rep.hardware = await scanHardware();
  const out = require('./report').compose(rep);
  return { title: out.title, body: out.full, viaClipboard: out.viaClipboard, logTrimmed: out.logTrimmed };
});
ipcMain.handle('report:send', async (_e, r) => {
  const rep = reportFrom(r); if (r.includeSystem) rep.hardware = await scanHardware();
  const out = require('./report').compose(rep);
  if (out.viaClipboard || out.logTrimmed) require('electron').clipboard.writeText(out.full);
  shell.openExternal(out.url);
  return { viaClipboard: out.viaClipboard, logTrimmed: out.logTrimmed };
});

ipcMain.handle('open:external', (_e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });
ipcMain.handle('win:ctl', (_e, a) => { if (a === 'min') win.minimize(); else if (a === 'max') win.isMaximized() ? win.unmaximize() : win.maximize(); else win.close(); });

// ---------- self update ----------
ipcMain.handle('update:check', async () => {
  if (!app.isPackaged) return { available: false, dev: true, current: app.getVersion() };
  const r = await autoUpdater.checkForUpdates();
  const latest = r && r.updateInfo.version;
  return { available: !!latest && latest !== app.getVersion(), latest, current: app.getVersion() };
});
ipcMain.handle('update:apply', async () => {
  autoUpdater.on('download-progress', (p) => send('progress', { id: '__update', p: p.percent / 100 }));
  await autoUpdater.downloadUpdate();
  autoUpdater.quitAndInstall(true, true);
});
autoUpdater.autoDownload = false;

// One launcher at a time: a second start focuses the running window instead.
if (!app.requestSingleInstanceLock()) { app.quit(); }
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });

app.whenReady().then(() => {
  if (!app.hasSingleInstanceLock()) return;
  // Saved bounds may be on a monitor that's gone; fall back to the default placement.
  const sb = readState().window;
  if (sb && sb.x != null) {
    const { screen } = require('electron');
    const onScreen = screen.getAllDisplays().some((d) => { const a = d.workArea; return sb.x < a.x + a.width - 100 && sb.x + 200 > a.x && sb.y >= a.y - 20 && sb.y < a.y + a.height - 100; });
    if (!onScreen) { const s = readState(); delete s.window.x; delete s.window.y; writeState(s); }
  }
  createWindow();
  const t = readState().telemetry;
  if (t && t.enabled) T.flush(USER).catch(() => {}); // retry anything queued while offline
});
app.on('window-all-closed', () => app.quit());
