// Pass Meraki Launcher settings through to forks that ship their own launcher.
// Each adapter knows how one fork reads its settings (its config file, env vars or command line),
// as found in that fork's release package. Adapters merge into existing config files, so options
// the user set in the fork's own launcher that Meraki has no equivalent for are kept.
//
// prepare(ctx) gets { build, dir, target, args, env, gameDir, titleExe, s (effective settings), ownLauncher }
// and may change ctx.args / ctx.env, or return { cmd, args, cwd } to launch differently.
// It returns a list of human-readable notes about what was passed.
const fs = require('fs');
const path = require('path');

const RES_P = { '1920x1080': '1080p', '2560x1440': '1440p', '3840x2160': '4K' };

// key=value files (VIctory AMD victory.ini, BigCheese settings.txt, VIctory Lite victory-settings.txt)
function mergeKeyValue(file, values, { eol = '\r\n', encoding = 'utf8', dryRun = false } = {}) {
  if (dryRun) return; // previews must never touch a fork's files
  const lines = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split(/\r?\n/) : [];
  const seen = new Set();
  const out = lines.map((l) => {
    const m = /^(\w+)=/.exec(l);
    if (m && m[1] in values) { seen.add(m[1]); return `${m[1]}=${values[m[1]]}`; }
    return l;
  }).filter((l, i, a) => !(i === a.length - 1 && l === ''));
  for (const [k, v] of Object.entries(values)) if (!seen.has(k)) out.push(`${k}=${v}`);
  fs.writeFileSync(file, out.join(eol) + eol, encoding);
}

const ADAPTERS = {
  // VIctory.ps1 reads victory.ini and has -NoGui to start straight from it; it sets its own env vars,
  // so writing the ini is the only way in.
  'victory-amd': {
    direct: true,
    prepare(ctx) {
      const { s } = ctx; const root = path.dirname(ctx.target);
      const v = { GameDir: ctx.gameDir, Console: s.console === 'series-s' ? 'Series S' : 'Series X (heavier)',
        Resolution: RES_P[s.resolution] || 'Auto', Overlay: s.fpsOverlay ? 'On' : 'Off' };
      if (!s.rayTracing) v.RayTracing = 'Off';
      if (s.fullscreen) v.Window = 'Borderless';
      mergeKeyValue(path.join(root, 'victory.ini'), v, { dryRun: ctx.dryRun });
      const notes = ['game folder, console, resolution, overlay' + (s.fullscreen ? ', full screen' : '') + (!s.rayTracing ? ', ray tracing off' : '') + ' → victory.ini'];
      if (ctx.ownLauncher) return { notes };
      return { notes: [...notes, 'started directly (-NoGui)'], cmd: 'powershell.exe',
        args: ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'VIctory.ps1'), '-NoGui'], cwd: root };
    },
  },
  // Vertex-Launcher.exe takes --game/--console/--cache-dir/--data-dir/--env and --start.
  vertex: {
    direct: true,
    prepare(ctx) {
      const { s } = ctx;
      const a = ['--game', ctx.gameDir, '--console', s.console === 'series-s' ? 'series-s' : 'series-x'];
      if (s.cacheDir) a.push('--cache-dir', s.cacheDir);
      if (s.dataDir) a.push('--data-dir', s.dataDir);
      for (const k of ['VICTORY_OUTPUT', 'VICTORY_FULLSCREEN', 'VICTORY_BVH_BUILDER', 'VICTORY_D3D12_WARP']) if (ctx.env[k]) a.push('--env', `${k}=${ctx.env[k]}`);
      if (!ctx.ownLauncher) a.push('--start');
      ctx.args.unshift(...a);
      return { notes: ['game folder, console, folders and display options → command line' + (ctx.ownLauncher ? '' : ', starts directly')] };
    },
  },
  // Play-VIctory.cmd honours VICTORY_GAME_DIR / VICTORY_CONSOLE (only sets them if undefined) and forwards extra args.
  'victory-hydra': {
    prepare(ctx) { ctx.env.VICTORY_CONSOLE = ctx.s.console === 'series-s' ? 'series-s' : 'series-x'; return { notes: ['game folder and console → environment'] }; },
  },
  // Play-Lite.cmd loads victory-settings.txt over the environment, so the console goes in that file.
  'victory-lite': {
    prepare(ctx) {
      mergeKeyValue(path.join(path.dirname(ctx.target), 'victory-settings.txt'), { VICTORY_MENU_CONSOLE: ctx.s.console === 'series-s' ? 'series-s' : 'series-x' }, { encoding: 'ascii', dryRun: ctx.dryRun });
      return { notes: ['game folder → environment, console → victory-settings.txt'] };
    },
  },
  // play.cmd takes the game folder as its first argument.
  el1xr: { prepare(ctx) { ctx.args.unshift(ctx.gameDir); return { notes: ['game folder → play.cmd'] }; } },
  // run-nvidia-fast.bat takes the game executable as its first argument.
  'nvidia-hybrid': { prepare(ctx) { if (ctx.titleExe) ctx.args.unshift(ctx.titleExe); return { notes: ['game executable → run-nvidia-fast.bat'] }; } },
  // The BigCheese launcher keeps the folder in game-folder.txt and options in settings.txt.
  bigcheese: {
    prepare(ctx) {
      const root = path.dirname(ctx.target);
      const launcherDir = fs.existsSync(path.join(root, 'launcher')) ? path.join(root, 'launcher') : root;
      fs.writeFileSync(path.join(launcherDir, 'game-folder.txt'), ctx.gameDir + '\r\n', 'ascii');
      const v = { console: ctx.s.console === 'series-s' ? 'series-s' : 'series-x' };
      if (!ctx.s.rayTracing) v.rt = '0';
      mergeKeyValue(path.join(launcherDir, 'settings.txt'), v, { encoding: 'ascii', dryRun: ctx.dryRun });
      return { notes: ['game folder → game-folder.txt, console' + (!ctx.s.rayTracing ? ', ray tracing off' : '') + ' → settings.txt (press Play in its window)'] };
    },
  },
  // ScarlettPort uses its own variable names.
  scarlettport: {
    prepare(ctx) {
      ctx.env.SCARLETT_GAME_DIR = ctx.gameDir;
      if (ctx.s.dataDir) ctx.env.SCARLETT_DATA_DIR = ctx.s.dataDir;
      return { notes: ['game folder' + (ctx.s.dataDir ? ', save folder' : '') + ' → environment (SCARLETT_*)'] };
    },
  },
};

// Builds whose own launcher keeps settings internally; they get the standard environment only.
const ENV_ONLY = new Set(['foxhound-rtx', 'victory-rdna4', 'victory-rx580', 'victory-unified', 'vi-br-port', 'dexnom-raytime']);

function describe(id) {
  if (ADAPTERS[id]) return { kind: ADAPTERS[id].direct ? 'direct' : 'passthrough' };
  if (ENV_ONLY.has(id)) return { kind: 'own-settings' };
  return { kind: 'standard' };
}

function apply(ctx) {
  const a = ADAPTERS[ctx.build.id];
  if (!a) return { notes: ENV_ONLY.has(ctx.build.id) ? ['uses its own settings window; game folder passed via environment where supported'] : [] };
  return a.prepare(ctx) || { notes: [] };
}

module.exports = { apply, describe, mergeKeyValue, ADAPTERS };
