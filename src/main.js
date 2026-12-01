const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const https = require('https');
const { spawn } = require('child_process');
const si = require('systeminformation');
const extract = require('extract-zip');
const { autoUpdater } = require('electron-updater');
const { loadCatalog, scoreBuild, latestAsset } = require('./catalog');

const USER = app.getPath('userData');
const BUILDS_DIR = path.join(USER, 'builds');
const STATE_FILE = path.join(USER, 'state.json');
let win;

function readState() {
  try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); }
  catch { return { gameDir: null, installed: {}, playtime: {}, sessions: [] }; }
}
function writeState(s) { fs.mkdirSync(USER, { recursive: true }); fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 2)); }

function createWindow() {
  win = new BrowserWindow({
    width: 1240, height: 780, minWidth: 960, minHeight: 620,
    backgroundColor: '#0d0618', icon: path.join(__dirname, '..', 'build', 'icon.png'), frame: false, titleBarStyle: 'hidden',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

// ---------- hardware ----------
let hwCache;
async function scanHardware() {
  if (hwCache) return hwCache;
  const [cpu, mem, gfx, os, disks] = await Promise.all([si.cpu(), si.mem(), si.graphics(), si.osInfo(), si.fsSize()]);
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
  };
  return hwCache;
}

// ---------- downloads ----------
function download(url, dest, onProgress, hops = 0) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'meraki-launcher' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops < 5) {
        res.resume(); return resolve(download(res.headers.location, dest, onProgress, hops + 1));
      }
      if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode}`));
      const total = +res.headers['content-length'] || 0; let got = 0;
      const out = fs.createWriteStream(dest);
      res.on('data', (c) => { got += c.length; onProgress(total ? got / total : -1, got); });
      res.pipe(out);
      out.on('finish', () => out.close(resolve));
      out.on('error', reject);
    }).on('error', reject);
  });
}

function findLaunchTarget(dir, pattern) {
  const re = new RegExp('^' + pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$', 'i');
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop();
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) stack.push(p); else if (re.test(e.name)) return p;
    }
  }
  return null;
}

// Title executable named in MicrosoftGame.Config (<Executable Name="...">).
function titleExe(dir) {
  try {
    const xml = fs.readFileSync(path.join(dir, 'MicrosoftGame.Config'), 'utf8');
    const m = /<Executable\b[^>]*\bName="([^"]+)"/i.exec(xml);
    const exe = m && path.resolve(dir, m[1]);
    return exe && exe.startsWith(path.resolve(dir)) && fs.existsSync(exe) ? exe : null;
  } catch { return null; }
}

// How to start a file: interpreters for scripts, a shell for .cmd/.bat.
function scriptCommand(target, args, interpreter) {
  if (interpreter) return [interpreter, [target, ...args], {}];
  if (/[.]sh$/i.test(target)) return ['bash', [target, ...args], {}];
  if (/[.](cmd|bat)$/i.test(target)) return ['cmd.exe', ['/d', '/c', 'call', target, ...args], { windowsVerbatimArguments: false }];
  return [target, args, {}];
}

// ---------- IPC ----------
ipcMain.handle('hw:scan', scanHardware);
ipcMain.handle('state:get', () => readState());
ipcMain.handle('catalog:get', async () => {
  const [cat, hw] = await Promise.all([loadCatalog(path.join(__dirname, '..', 'catalog.json'), USER), scanHardware()]);
  cat.builds = cat.builds.map((b) => ({ ...b, fit: scoreBuild(b, hw) })).sort((a, b) => b.fit.score - a.fit.score);
  return cat;
});

ipcMain.handle('game:pick', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Select your game files folder', properties: ['openDirectory'] });
  if (r.canceled) return null;
  const dir = r.filePaths[0];
  const has = (f) => fs.existsSync(path.join(dir, f));
  const check = { config: has('MicrosoftGame.Config'), title: !!titleExe(dir), common: has('common.rpf'), levels: has('levels.rpf'), audio: has('audio.rpf') };
  const s = readState(); s.gameDir = dir; s.gameCheck = check; writeState(s);
  return { dir, check };
});

ipcMain.handle('build:install', async (_e, build) => {
  const asset = await latestAsset(build);
  const dir = path.join(BUILDS_DIR, build.id, asset.tag);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, '..', asset.name);
  await download(asset.url, file, (p) => win.webContents.send('progress', { id: build.id, p }));
  if (/[.]zip$/i.test(asset.name)) {
    await extract(file, { dir });
    fs.rmSync(file, { force: true });
    // Source zips wrap everything in one <repo>-<sha>/ folder; flatten it.
    const top = fs.readdirSync(dir);
    if (top.length === 1 && fs.statSync(path.join(dir, top[0])).isDirectory()) {
      const inner = path.join(dir, top[0]);
      for (const f of fs.readdirSync(inner)) fs.renameSync(path.join(inner, f), path.join(dir, f));
      fs.rmdirSync(inner);
    }
  } else {
    fs.renameSync(file, path.join(dir, asset.name)); // raw binary asset, e.g. victory.exe
  }
  if (process.platform !== 'win32') {
    for (const f of fs.readdirSync(dir)) if (/[.](sh|AppImage)$|^[^.]+$/.test(f)) try { fs.chmodSync(path.join(dir, f), 0o755); } catch {}
  }
  const s = readState(); s.installed[build.id] = { tag: asset.tag, dir, at: Date.now(), setupDone: !build.setup }; writeState(s);
  return s.installed[build.id];
});

ipcMain.handle('build:uninstall', (_e, id) => {
  const s = readState();
  if (s.installed[id]) fs.rmSync(path.join(BUILDS_DIR, id), { recursive: true, force: true });
  delete s.installed[id]; writeState(s); return true;
});

ipcMain.handle('build:launch', async (_e, build) => {
  const s = readState();
  const inst = s.installed[build.id];
  if (!inst) throw new Error('Build is not installed');
  if (!s.gameDir) throw new Error('Select your game files folder first');
  const pattern = (build.launch || {})[process.platform];
  const target = pattern && findLaunchTarget(inst.dir, pattern);
  if (!target) throw new Error(`No launch target matching ${pattern} for ${process.platform}`);
  const vars = { gameDir: s.gameDir, titleExe: titleExe(s.gameDir) || '' };
  const sub = (v) => String(v).replace(/\$\{(\w+)\}/g, (_, k) => vars[k] ?? '');
  if ((build.launch.args || []).some((a) => a.includes('${titleExe}')) && !vars.titleExe) {
    throw new Error('No title executable found via MicrosoftGame.Config in your game folder');
  }
  const extra = (build.launch.args || []).map(sub);
  const env = { ...process.env, MERAKI_GAME_DIR: s.gameDir, MERAKI_FPS_OVERLAY: '1' };
  for (const [k, v] of Object.entries(build.env || {})) env[k] = sub(v);
  if (build.setup && !inst.setupDone) {
    const setupFile = build.setup[process.platform];
    const setupTarget = setupFile && findLaunchTarget(inst.dir, setupFile);
    if (!setupTarget) throw new Error(`Setup script ${setupFile} not found`);
    win.webContents.send('running', { id: build.id, running: true, phase: 'setup' });
    const code = await new Promise((res) => {
      const [c, a, o] = scriptCommand(setupTarget, [], null);
      spawn(c, a, { cwd: path.dirname(setupTarget), env, stdio: 'ignore', ...o }).on('exit', res).on('error', () => res(-1));
    });
    if (code !== 0) { win.webContents.send('running', { id: build.id, running: false }); throw new Error(`Setup exited with code ${code}`); }
    const st = readState(); st.installed[build.id].setupDone = true; writeState(st);
  }
  const [cmd, args, opts] = scriptCommand(target, extra, build.launch.interpreter);
  const started = Date.now();
  const child = spawn(cmd, args, { cwd: path.dirname(target), env, detached: false, ...opts });
  win.webContents.send('running', { id: build.id, running: true });
  child.on('exit', (code) => {
    const secs = Math.round((Date.now() - started) / 1000);
    const st = readState();
    st.playtime[build.id] = (st.playtime[build.id] || 0) + secs;
    st.sessions.unshift({ id: build.id, tag: inst.tag, start: started, secs, code });
    st.sessions = st.sessions.slice(0, 200);
    writeState(st);
    win.webContents.send('running', { id: build.id, running: false, secs });
  });
  child.on('error', (err) => win.webContents.send('running', { id: build.id, running: false, error: err.message }));
  return true;
});

// Submissions go to a reviewed GitHub issue; the local copy shows as "pending review".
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
  autoUpdater.on('download-progress', (p) => win.webContents.send('progress', { id: '__update', p: p.percent / 100 }));
  await autoUpdater.downloadUpdate();
  autoUpdater.quitAndInstall(true, true);
});
autoUpdater.autoDownload = false;

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
