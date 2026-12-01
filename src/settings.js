// Game settings: defaults, merging global + per-build overrides, and mapping them onto a launch.
const DEFAULTS = {
  console: 'series-x',     // --console for builds started with the standard `victory run` command
  renderer: 'hardware',    // 'hardware' | 'warp' (software D3D12, for diagnostics)
  resolution: '',          // '' = build default, else WxH (VICTORY_OUTPUT, fork-dependent)
  fullscreen: false,       // VICTORY_FULLSCREEN (fork-dependent)
  rayTracing: true,        // false -> VICTORY_BVH_BUILDER=0 (fork-dependent)
  fpsOverlay: true,        // MERAKI_FPS_OVERLAY
  cacheDir: '',            // VICTORY_CACHE_DIR ('' = build default)
  dataDir: '',             // VICTORY_DATA_DIR, where saves go ('' = build default)
  extraArgs: '',           // appended to the build's command line
  extraEnv: '',            // KEY=VALUE per line
  minimizeOnPlay: true,    // launcher behaviour
  checkUpdates: true,
  autoUpdate: false,
  ownLauncher: false,      // per build: open the fork's own launcher instead of starting it directly       // install updates for idle, release-based builds automatically
};
const GAME_KEYS = ['console', 'renderer', 'resolution', 'fullscreen', 'rayTracing', 'fpsOverlay', 'extraArgs', 'extraEnv', 'ownLauncher'];

function effective(global, override) {
  const g = { ...DEFAULTS, ...(global || {}) };
  if (!override || !override.enabled) return g;
  const o = {};
  for (const k of GAME_KEYS) if (override[k] !== undefined) o[k] = override[k];
  return { ...g, ...o };
}

// Split a command line, honouring "double quotes".
function splitArgs(s) {
  const out = []; const re = /"([^"]*)"|(\S+)/g; let m;
  while ((m = re.exec(s || ''))) out.push(m[1] !== undefined ? m[1] : m[2]);
  return out;
}

function parseEnv(text) {
  const env = {};
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/.exec(line);
    if (m) env[m[1]] = m[2].trim();
  }
  return env;
}

// Does this build start through the standard `victory run <title> --execute` command?
const usesVictoryCli = (build) => (build.launch && build.launch.args || [])[0] === 'run';
// extraArgs/console for builds with their own launcher are handled in adapters.js

function apply(build, args, env, s) {
  args = [...args];
  if (usesVictoryCli(build)) args.splice(1, 0, '--console', s.console === 'series-s' ? 'series-s' : 'series-x');
  if (s.renderer === 'warp') { env.VICTORY_D3D12_WARP = '1'; env.VICTORY_WARP = '1'; }
  if (s.resolution) { env.VICTORY_OUTPUT = s.resolution; env.VICTORY_FULLSCREEN_RES = s.resolution; }
  if (s.fullscreen) env.VICTORY_FULLSCREEN = '1';
  if (!s.rayTracing) env.VICTORY_BVH_BUILDER = '0';
  env.MERAKI_FPS_OVERLAY = s.fpsOverlay ? '1' : '0';
  if (s.cacheDir) env.VICTORY_CACHE_DIR = s.cacheDir;
  if (s.dataDir) env.VICTORY_DATA_DIR = s.dataDir;
  Object.assign(env, parseEnv(s.extraEnv));
  args.push(...splitArgs(s.extraArgs));
  return args;
}

module.exports = { DEFAULTS, GAME_KEYS, effective, apply, splitArgs, parseEnv, usesVictoryCli };
