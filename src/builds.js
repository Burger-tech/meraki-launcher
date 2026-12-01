// Install / launch core with no Electron dependency, so it can be tested headless (scripts/e2e.js).
const path = require('path');
const fs = require('fs');
const https = require('https');
const { spawn } = require('child_process');
const extract = require('extract-zip');
const { latestAsset } = require('./catalog');

const abortError = () => Object.assign(new Error('Download cancelled'), { name: 'AbortError' });

// Download url to dest. Resumes from dest's current size when `resume` is set and the server
// supports ranges (206); otherwise starts over. onProgress(fraction, gotBytes, totalBytes).
function download(url, dest, onProgress = () => {}, hops = 0, signal, resume = false) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) return reject(abortError());
    const offset = resume && fs.existsSync(dest) ? fs.statSync(dest).size : 0;
    const headers = { 'User-Agent': 'meraki-launcher' };
    if (offset) headers.Range = `bytes=${offset}-`;
    const req = https.get(url, { headers, signal }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops < 5) {
        res.resume(); return resolve(download(res.headers.location, dest, onProgress, hops + 1, signal, resume));
      }
      if (res.statusCode === 416 && offset) { res.resume(); fs.rmSync(dest, { force: true }); return resolve(download(url, dest, onProgress, hops, signal, false)); }
      if (res.statusCode !== 200 && res.statusCode !== 206) { res.resume(); return reject(new Error(`Download failed (HTTP ${res.statusCode})`)); }
      const partial = res.statusCode === 206;
      const start = partial ? offset : 0;
      const total = (+res.headers['content-length'] || 0) + start; let got = start;
      const out = fs.createWriteStream(dest, { flags: partial ? 'a' : 'w' });
      res.on('data', (c) => { got += c.length; onProgress(total ? got / total : -1, got, total); });
      res.on('error', reject);
      res.pipe(out);
      out.on('finish', () => out.close(() => (total && got !== total ? reject(new Error('Download was cut short')) : resolve(got))));
      out.on('error', reject);
      res.on('aborted', () => reject(abortError()));
    });
    req.on('error', (e) => reject(e.name === 'AbortError' ? abortError() : e));
  });
}

function findLaunchTarget(dir, pattern) {
  const re = new RegExp('^' + pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$', 'i');
  // Breadth-first so a top-level launcher wins over a same-named file deeper in.
  const queue = [dir];
  while (queue.length) {
    const d = queue.shift();
    const entries = fs.readdirSync(d, { withFileTypes: true });
    const hit = entries.find((e) => e.isFile() && re.test(e.name));
    if (hit) return path.join(d, hit.name);
    for (const e of entries) if (e.isDirectory()) queue.push(path.join(d, e.name));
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

function checkGameDir(dir) {
  const has = (f) => fs.existsSync(path.join(dir, f));
  return { config: has('MicrosoftGame.Config'), title: !!titleExe(dir), common: has('common.rpf'), levels: has('levels.rpf'), audio: has('audio.rpf') };
}

// How to start a file: interpreters for scripts, a shell for .cmd/.bat.
function scriptCommand(target, args, interpreter) {
  if (interpreter) return [interpreter, [target, ...args], {}];
  if (/[.]sh$/i.test(target)) return ['bash', [target, ...args], {}];
  if (/[.](cmd|bat)$/i.test(target)) return ['cmd.exe', ['/d', '/c', 'call', target, ...args], {}];
  return [target, args, {}];
}

// Install the newest release of a build. opts:
//   signal      AbortSignal to cancel/pause
//   asset       a pre-resolved asset (from latestAsset) so a resumed download fetches the same file
//   keepPartial keep the .part file when aborted, so a later call with the same asset resumes
//   onPhase     called with 'downloading' | 'extracting' | 'checking'
async function installBuild(build, buildsDir, onProgress, signalOrOpts) {
  const opts = signalOrOpts && typeof signalOrOpts.aborted === 'boolean' ? { signal: signalOrOpts } : (signalOrOpts || {});
  const phase = opts.onPhase || (() => {});
  const asset = opts.asset || await latestAsset(build);
  const root = path.join(buildsDir, build.id);
  const dir = path.join(root, asset.tag);
  const staging = dir + '.partial';
  fs.mkdirSync(root, { recursive: true });
  const file = path.join(root, asset.name + '.part');
  // Drop partial downloads of other versions.
  for (const f of fs.readdirSync(root)) if (f.endsWith('.part') && path.join(root, f) !== file) fs.rmSync(path.join(root, f), { force: true });
  let keep = false;
  try {
    phase('downloading');
    await download(asset.url, file, onProgress, 0, opts.signal, true);
    phase('extracting');
    fs.rmSync(staging, { recursive: true, force: true });
    fs.mkdirSync(staging, { recursive: true });
    if (/[.]zip$/i.test(asset.name)) {
      await extract(file, { dir: staging });
      // Zips that wrap everything in one folder (source zips, some releases): flatten it.
      const top = fs.readdirSync(staging);
      if (top.length === 1 && fs.statSync(path.join(staging, top[0])).isDirectory()) {
        const inner = path.join(staging, top[0]);
        for (const f of fs.readdirSync(inner)) fs.renameSync(path.join(inner, f), path.join(staging, f));
        fs.rmdirSync(inner);
      }
    } else {
      fs.copyFileSync(file, path.join(staging, asset.name)); // raw binary asset, e.g. victory.exe
    }
    if (process.platform !== 'win32') {
      for (const f of fs.readdirSync(staging)) if (/[.](sh|AppImage)$|^[^.]+$/.test(f)) try { fs.chmodSync(path.join(staging, f), 0o755); } catch {}
    }
    phase('checking');
    const target = findLaunchTarget(staging, (build.launch || {})[process.platform] || '');
    if (!target) throw new Error(`Downloaded package has no ${(build.launch || {})[process.platform]}`);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.renameSync(staging, dir);
    // Keep only the version just installed.
    for (const f of fs.readdirSync(root)) if (f !== asset.tag) fs.rmSync(path.join(root, f), { recursive: true, force: true });
    return { tag: asset.tag, dir, at: Date.now(), setupDone: !build.setup, size: dirSize(dir) };
  } catch (e) {
    keep = opts.keepPartial && e.name === 'AbortError';
    fs.rmSync(staging, { recursive: true, force: true });
    throw e;
  } finally {
    if (!keep) fs.rmSync(file, { force: true });
  }
}

function dirSize(d) {
  let n = 0;
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    n += e.isDirectory() ? dirSize(p) : fs.statSync(p).size;
  }
  return n;
}

// Resolve command, args and env for a build. Throws a user-facing message when something is missing.
function prepareLaunch(build, inst, gameDir, settings = require('./settings').DEFAULTS, { dryRun = false } = {}) {
  if (!inst) throw new Error('Build is not installed');
  if (!gameDir) throw new Error('Choose your game files folder first');
  const pattern = (build.launch || {})[process.platform];
  const target = pattern && findLaunchTarget(inst.dir, pattern);
  if (!target) throw new Error(`Can't find ${pattern} in this build. Try Update or reinstall.`);
  const vars = { gameDir, titleExe: titleExe(gameDir) || '' };
  const sub = (v) => String(v).replace(/\$\{(\w+)\}/g, (_, k) => vars[k] ?? '');
  if ((build.launch.args || []).some((a) => a.includes('${titleExe}')) && !vars.titleExe) {
    throw new Error('No game executable found via MicrosoftGame.Config in your game folder');
  }
  const env = { ...process.env, MERAKI_GAME_DIR: gameDir, MERAKI_FPS_OVERLAY: '1' };
  for (const [k, v] of Object.entries(build.env || {})) env[k] = sub(v);
  const baseArgs = require('./settings').apply(build, (build.launch.args || []).map(sub), env, settings);
  // Forks with their own launcher: hand the same settings to it (config file, env or arguments).
  const ctx = { build, dir: inst.dir, target, args: baseArgs, env, gameDir, titleExe: vars.titleExe, s: settings, ownLauncher: !!settings.ownLauncher, dryRun };
  const ad = require('./adapters').apply(ctx);
  const [cmd, args, opts] = ad.cmd ? [ad.cmd, ad.args, {}] : scriptCommand(target, ctx.args, build.launch.interpreter);
  const passthrough = ad.notes || [];
  const cwdOverride = ad.cwd;
  const setupFile = build.setup && build.setup[process.platform];
  const setup = setupFile && !inst.setupDone ? findLaunchTarget(inst.dir, setupFile) : null;
  if (setupFile && !inst.setupDone && !setup) throw new Error(`Setup script ${setupFile} not found`);
  return { target, cmd, args, opts, env, cwd: cwdOverride || path.dirname(target), setup, passthrough };
}

// Run a command with stdout/stderr going to a log file (an unread pipe would eventually block the game).
function runLogged(cmd, args, { cwd, env, opts = {}, logFile }) {
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  const fd = fs.openSync(logFile, 'a');
  fs.writeSync(fd, `# ${new Date().toISOString()} ${cmd} ${args.join(' ')}\n# cwd ${cwd}\n`);
  const child = spawn(cmd, args, { cwd, env, stdio: ['ignore', fd, fd], windowsHide: false, ...opts });
  child.on('exit', () => { try { fs.closeSync(fd); } catch {} });
  child.on('error', () => { try { fs.closeSync(fd); } catch {} });
  return child;
}

function tailFile(file, lines = 8) {
  try { return fs.readFileSync(file, 'utf8').trimEnd().split(/\r?\n/).slice(-lines).join('\n'); } catch { return ''; }
}

module.exports = { download, findLaunchTarget, titleExe, checkGameDir, scriptCommand, installBuild, prepareLaunch, runLogged, tailFile, dirSize };
