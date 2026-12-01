// "Is this PC ready?" checks and recommended game settings, from the hardware scan.
// Each check: { id, label, status: 'pass'|'warn'|'fail', value, fix }.
function checks(hw) {
  const out = [];
  const add = (id, label, status, value, fix) => out.push({ id, label, status, value, fix: status === 'pass' ? '' : fix });

  add('mesh', 'Mesh shaders (Shader Model 6.6)', hw.likelyMeshShaders ? 'pass' : 'fail',
    hw.likelyMeshShaders ? 'Supported' : 'Probably not supported',
    'Most builds need an RTX / GTX 16, RX 6000 or newer, or Intel Arc. Try VIctory RX 580 (Old Wolf), made for older cards.');
  add('vram', 'Video memory', hw.vramGB >= 12 ? 'pass' : hw.vramGB >= 8 ? 'warn' : 'fail', `${hw.vramGB} GB`,
    hw.vramGB >= 8 ? 'Use the Series S profile or a build tuned for 8 GB cards.' : 'Use the Series S profile, 720p, and a build tuned for small cards (RTX 3050 4 GB, Hydra 4 GB mode).');
  add('ram', 'System memory', hw.ramGB >= 32 ? 'pass' : hw.ramGB >= 16 ? 'warn' : 'fail', `${hw.ramGB} GB`,
    hw.ramGB >= 16 ? 'Close browsers and other apps before playing; try VIctory Lite or BigCheese.' : 'At least 16 GB is needed.');
  if (hw.swapGB != null && hw.platform === 'win32') {
    const commit = hw.ramGB + hw.swapGB;
    add('pagefile', 'Page file', commit >= 48 ? 'pass' : commit >= 32 ? 'warn' : 'fail', `${hw.swapGB} GB (${commit} GB total with RAM)`,
      'Raise the page file so RAM + page file is at least 48 GB, or the game may stop with error 1455.');
  }
  if (hw.platform === 'win32' && hw.osBuild) {
    add('os', 'Windows version', hw.osBuild >= 22000 ? 'pass' : 'warn', `Build ${hw.osBuild}`,
      'Windows 10\'s DirectX 12 lacks Shader Model 6.6 on many drivers. Windows 11 is recommended.');
  }
  add('cpu', 'Processor', hw.cpuCores >= 8 ? 'pass' : hw.cpuCores >= 6 ? 'warn' : 'fail', `${hw.cpuCores} cores`,
    'Fewer than 8 cores can limit frame rate; close background apps.');
  add('disk', 'Free disk space', hw.freeDiskGB >= 30 ? 'pass' : hw.freeDiskGB >= 10 ? 'warn' : 'fail', `${hw.freeDiskGB} GB`,
    'Shader caches take several GB per build. Free up space or point the cache folder at another drive.');
  return out;
}

// Pick a console profile, resolution and ray tracing setting this PC can likely hold.
function recommend(hw) {
  const disp = hw.display || {};
  const cap = (w, h) => (disp.width && disp.width < w ? `${disp.width}x${disp.height}` : `${w}x${h}`);
  if (hw.vramGB >= 16 && hw.ramGB >= 32) return { console: 'series-x', resolution: cap(2560, 1440), rayTracing: true, why: 'Plenty of video memory and RAM for the full Series X profile.' };
  if (hw.vramGB >= 12) return { console: 'series-x', resolution: cap(1920, 1080), rayTracing: false, why: 'Series X profile fits; 1080p with ray tracing off keeps frame rate steadier.' };
  if (hw.vramGB >= 8) return { console: 'series-s', resolution: cap(1920, 1080), rayTracing: false, why: '8–11 GB cards run best on the lighter Series S profile.' };
  return { console: 'series-s', resolution: cap(1280, 720), rayTracing: false, why: 'Small video memory: Series S at 720p gives the best chance of a playable frame rate.' };
}

module.exports = { checks, recommend };
