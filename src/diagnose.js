// Plain-language hints for common failures, matched against a session log, plus pre-launch checks.
const RULES = [
  { re: /\b1455\b|paging file is too small|ERROR_COMMITMENT_LIMIT/i,
    hint: 'Windows ran out of memory to commit (error 1455). Close other apps or make the page file bigger (System → About → Advanced system settings → Performance → Virtual memory).' },
  { re: /DEVICE_REMOVED|DEVICE_HUNG|0x887A0005|0x887A0006|device removal|TDR/i,
    hint: 'The graphics driver reset (device removed). Update your GPU driver, lower the resolution, use the Series S profile, or turn ray tracing off.' },
  { re: /0x887A0004|DXGI_ERROR_UNSUPPORTED/i,
    hint: 'Your GPU or driver does not support a feature this build needs (DXGI unsupported). Update the GPU driver; if it persists, try another build.' },
  { re: /shader model 6\.6|SM ?6\.6|mesh shader/i,
    hint: 'Your GPU or driver lacks Shader Model 6.6 / mesh shaders. Update the driver, or try a build made for older GPUs (VIctory RX 580).' },
  { re: /out of (video )?memory|E_OUTOFMEMORY|0x8007000E|VRAM/i,
    hint: 'Ran out of video memory. Use the Series S profile, a lower resolution, or a build tuned for smaller cards.' },
  { re: /Streamline|sl\.interposer|nvngx|DLSS/i, also: /not found|missing|failed|cannot|could not/i,
    hint: 'DLSS / Streamline files are missing. This build asks you to download them from NVIDIA yourself; see its README.' },
  { re: /FidelityFX|amd_fidelityfx|ffx/i, also: /not found|missing|failed|cannot|could not/i,
    hint: 'AMD FidelityFX (FSR) files are missing. Reinstall the build, or let it download them on first start.' },
  { re: /MicrosoftGame\.Config|title not found|no such file|cannot find the (file|path)|os error (2|3)\b/i,
    hint: 'A game file could not be found. Check the game files folder in the sidebar points at your full copy of the game.' },
  { re: /D3D12Core|Agility SDK|D3D12SDKVersion/i, also: /not found|missing|failed|cannot|could not/i,
    hint: 'The DirectX 12 Agility SDK files are missing next to the build. Reinstall the build.' },
  { re: /python(w)? (is not recognized|was not found)|No module named ['"]?tkinter/i,
    hint: 'This build needs Python 3 with Tk. Install Python from python.org (tick "tcl/tk") and try again.' },
  { re: /cargo|rustc|link\.exe|MSVC/i, also: /not (found|recognized)|error/i,
    hint: 'Building from source failed. Install Rust (rustup.rs) and Visual Studio C++ Build Tools, then press Play again.' },
  { re: /Access is denied|EPERM|EACCES|os error 5\b/i,
    hint: 'Access was denied. Antivirus may have blocked or quarantined a file; allow the build\'s folder and reinstall it.' },
];

function hints(text) {
  const out = [];
  for (const r of RULES) {
    if (!r.re.test(text)) continue;
    if (r.also && !text.split(/\r?\n/).some((l) => r.re.test(l) && r.also.test(l))) continue;
    out.push(r.hint);
  }
  return out.slice(0, 3);
}

// Pre-launch warnings. mem: systeminformation mem(); disk: free bytes where the game/cache lives.
function preflight({ mem, freeDiskBytes, gameCheck }) {
  const warn = [];
  const availGB = mem ? mem.available / 2 ** 30 : null;
  if (availGB !== null && availGB < 8) warn.push(`Only ${availGB.toFixed(1)} GB of memory is free. Close other apps first; these builds need a lot.`);
  if (mem && mem.swaptotal && mem.swaptotal / 2 ** 30 < 16 && mem.total / 2 ** 30 < 48) warn.push(`Your page file is ${(mem.swaptotal / 2 ** 30).toFixed(0)} GB. If the game fails with error 1455, make it bigger.`);
  if (freeDiskBytes != null && freeDiskBytes / 2 ** 30 < 10) warn.push(`Only ${(freeDiskBytes / 2 ** 30).toFixed(1)} GB free on disk. Shader caches need several GB.`);
  if (gameCheck) {
    const missing = Object.entries(gameCheck).filter(([, v]) => !v).map(([k]) => k);
    if (missing.length) warn.push(`Your game folder looks incomplete (missing: ${missing.join(', ')}).`);
  }
  return warn;
}

module.exports = { hints, preflight };
