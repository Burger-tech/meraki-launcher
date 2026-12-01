// Game settings page and per-build settings dialog. Shares M, $, esc, toast, catalog, state with app.js.
const RES = [['', 'Build default'], ['1280x720', '1280 × 720'], ['1600x900', '1600 × 900'], ['1920x1080', '1920 × 1080'],
  ['2560x1440', '2560 × 1440'], ['3440x1440', '3440 × 1440 (ultrawide)'], ['3840x2160', '3840 × 2160']];

// scope: which builds honour the setting. 'cli' = builds started with the standard VIctory command.
const FIELDS = [
  { section: 'Display & performance' },
  { key: 'console', type: 'seg', label: 'Console profile', scope: 'cli',
    options: [['series-x', 'Series X', 'Full quality, needs more VRAM'], ['series-s', 'Series S', 'Lighter, for 8 GB cards and laptops']] },
  { key: 'renderer', type: 'seg', label: 'Renderer',
    options: [['hardware', 'Hardware', 'Your graphics card (recommended)'], ['warp', 'Software (WARP)', 'Very slow; for diagnosing GPU problems']] },
  { key: 'resolution', type: 'select', label: 'Output resolution', options: RES, scope: 'fork' },
  { key: 'fullscreen', type: 'toggle', label: 'Borderless full screen', scope: 'fork' },
  { key: 'rayTracing', type: 'toggle', label: 'Ray tracing', hint: 'Turning it off can raise frame rate a lot.', scope: 'fork' },
  { key: 'fpsOverlay', type: 'toggle', label: 'FPS and frame-time overlay', hint: 'Shown by builds that support it.' },
  { section: 'Storage', global: true },
  { key: 'cacheDir', type: 'folder', label: 'Shader cache folder', hint: 'Several GB. Put it on a fast SSD. Empty = each build\'s default.', global: true },
  { key: 'dataDir', type: 'folder', label: 'Save data folder', hint: 'Empty = each build\'s default.', global: true },
  { key: 'ownLauncher', type: 'toggle', label: "Open this build's own launcher instead", hint: "Off: Meraki writes your settings into the build's launcher and starts the game directly. On: its own window opens with your settings already filled in.", perBuildOnly: 'direct' },
  { section: 'Advanced' },
  { key: 'extraArgs', type: 'text', label: 'Extra launch arguments', placeholder: 'e.g. --strict' },
  { key: 'extraEnv', type: 'area', label: 'Environment variables', placeholder: 'One per line, e.g.\nVICTORY_LOG=debug' },
  { section: 'Launcher', global: true },
  { key: 'minimizeOnPlay', type: 'toggle', label: 'Minimize the launcher while playing', global: true },
  { key: 'checkUpdates', type: 'toggle', label: 'Check installed builds for updates', hint: 'At startup and every 30 minutes.', global: true },
  { key: 'autoUpdate', type: 'toggle', label: 'Install updates automatically', hint: 'Only for builds that aren\'t running. Source builds always ask first.', global: true },
];
const SCOPE = { cli: 'Builds using the standard VIctory command', fork: 'Builds that support it (varies by fork)' };

function fieldHtml(f, v, prefix, adapter) {
  const id = `${prefix}-${f.key}`;
  // For forks whose own launcher gets the settings, label the passed ones accordingly.
  const passed = adapter && ['direct', 'passthrough'].includes(adapter.kind) && ['console', 'resolution', 'fullscreen', 'rayTracing', 'fpsOverlay'].includes(f.key);
  const scope = passed ? '<span class="scope pass" title="Written into this build&#39;s own launcher settings where it has an equivalent">Sent to its launcher</span>' : f.scope ? `<span class="scope" title="${SCOPE[f.scope]}">${f.scope === 'cli' ? 'VIctory command' : 'Fork-dependent'}</span>` : '';
  const head = `<div class="f-label"><label for="${id}">${f.label}</label>${scope}</div>${f.hint ? `<div class="f-hint">${f.hint}</div>` : ''}`;
  switch (f.type) {
    case 'seg': return `<div class="field">${head}<div class="seg" role="radiogroup">${f.options.map(([val, lab, sub]) =>
      `<label class="seg-opt"><input type="radio" name="${id}" data-k="${f.key}" value="${val}" ${v === val ? 'checked' : ''}/><span><b>${lab}</b><small>${sub}</small></span></label>`).join('')}</div></div>`;
    case 'select': return `<div class="field">${head}<select id="${id}" data-k="${f.key}">${f.options.map(([val, lab]) =>
      `<option value="${val}" ${v === val ? 'selected' : ''}>${lab}</option>`).join('')}</select></div>`;
    case 'toggle': return `<label class="field switch-row" for="${id}"><span>${head}</span><input type="checkbox" class="switch" id="${id}" data-k="${f.key}" ${v ? 'checked' : ''}/></label>`;
    case 'folder': return `<div class="field">${head}<div class="folder"><input id="${id}" data-k="${f.key}" value="${esc(v)}" placeholder="Build default" /><button type="button" class="ghost" data-browse="${id}">Browse…</button></div></div>`;
    case 'text': return `<div class="field">${head}<input id="${id}" data-k="${f.key}" value="${esc(v)}" placeholder="${esc(f.placeholder || '')}" spellcheck="false" /></div>`;
    case 'area': return `<div class="field">${head}<textarea id="${id}" data-k="${f.key}" rows="3" placeholder="${esc(f.placeholder || '')}" spellcheck="false">${esc(v)}</textarea></div>`;
  }
  return '';
}

function renderForm(form, values, { prefix, perBuild, adapter }) {
  let html = '', open = false;
  for (const f of FIELDS) {
    if (perBuild && f.global) continue;
    if (f.perBuildOnly && (!perBuild || !adapter || adapter.kind !== f.perBuildOnly)) continue;
    if (f.section) { if (open) html += '</fieldset>'; html += `<fieldset><legend>${f.section}</legend>`; open = true; continue; }
    html += fieldHtml(f, values[f.key], prefix, adapter);
  }
  form.innerHTML = html + (open ? '</fieldset>' : '');
}

function readForm(form) {
  const out = {};
  form.querySelectorAll('[data-k]').forEach((el) => {
    const k = el.dataset.k;
    if (el.type === 'radio') { if (el.checked) out[k] = el.value; }
    else if (el.type === 'checkbox') out[k] = el.checked;
    else out[k] = el.value.trim();
  });
  return out;
}

async function browse(form, e) {
  const b = e.target.closest('[data-browse]'); if (!b) return false;
  const input = form.querySelector('#' + b.dataset.browse);
  const dir = await M.pickFolder(input.closest('.field').querySelector('label').textContent);
  if (dir) { input.value = dir; input.dispatchEvent(new Event('change', { bubbles: true })); }
  return true;
}

// ----- global page -----
let settingsCache;
async function renderSettings() {
  settingsCache = await M.getSettings();
  renderForm($('#settingsForm'), settingsCache.global, { prefix: 'g', perBuild: false });
}
let saveTimer;
$('#settingsForm').addEventListener('change', () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => { await M.setSettings(readForm($('#settingsForm'))); toast('Settings saved', 1500); }, 250);
});
$('#settingsForm').addEventListener('click', (e) => browse($('#settingsForm'), e));
$('#resetSettings').onclick = async () => {
  if (!confirm('Reset all global game settings to their defaults?')) return;
  await M.resetSettings(); await renderSettings(); toast('Settings reset');
};
document.querySelector('.nav[data-view="settings"]').addEventListener('click', renderSettings);

// ----- per-build dialog -----
let modalBuild;
async function openBuildSettings(build) {
  modalBuild = build;
  const all = await M.getSettings();
  const ov = all.builds[build.id];
  const values = { ...all.global, ...(ov || {}) };
  $('#modalTitle').textContent = build.name;
  $('#ovEnabled').checked = !!(ov && ov.enabled);
  const pv0 = await M.previewLaunch(build);
  renderForm($('#buildForm'), values, { prefix: 'b', perBuild: true, adapter: pv0.adapter });
  syncModal();
  $('#modal').classList.remove('hidden');
  $('#ovEnabled').focus();
}
async function syncModal() {
  const on = $('#ovEnabled').checked;
  $('#buildForm').classList.toggle('disabled', !on);
  $('#buildForm').querySelectorAll('input,select,textarea,button').forEach((el) => (el.disabled = !on));
  // Show the command the build would run with what's in the dialog right now.
  await M.setBuildSettings(modalBuild.id, { ...readForm($('#buildForm')), enabled: on, draft: true });
  const p = await M.previewLaunch(modalBuild);
  const env = Object.entries(p.env).filter(([k]) => k !== 'MERAKI_FPS_OVERLAY' || p.env[k] === '0').map(([k, v]) => `${k}=${v}`);
  const kind = p.adapter && p.adapter.kind;
  const note = p.notes && p.notes.length ? '\n\nPassed to its launcher: ' + p.notes.join('; ')
    : kind === 'own-settings' ? '\n\nThis build keeps its own settings in its window; only the game folder is passed where it supports it.'
    : p.cli ? '' : '\n\nInstall the build and choose your game folder to see exactly what gets passed.';
  $('#preview').textContent = p.command + (env.length ? '\n' + env.join('\n') : '') + note;
}
let modalSnapshot;
$('#ovEnabled').onchange = syncModal;
$('#buildForm').addEventListener('change', syncModal);
$('#buildForm').addEventListener('input', (e) => { if (e.target.matches('input[type=text],input:not([type]),textarea')) syncModal(); });
$('#buildForm').addEventListener('click', (e) => browse($('#buildForm'), e));
async function closeModal(save) {
  if (save) {
    const on = $('#ovEnabled').checked;
    await M.setBuildSettings(modalBuild.id, on ? { ...readForm($('#buildForm')), enabled: true } : null);
    toast(on ? `Custom settings saved for ${modalBuild.name}` : `${modalBuild.name} now uses global settings`);
  } else {
    await M.setBuildSettings(modalBuild.id, modalSnapshot || null);
  }
  $('#modal').classList.add('hidden');
  if (typeof renderBuilds === 'function') { state = await M.getState(); renderBuilds(); }
}
const _open = openBuildSettings;
openBuildSettings = async (b) => { modalSnapshot = (await M.getSettings()).builds[b.id] || null; return _open(b); };
$('#modalSave').onclick = () => closeModal(true);
$('#modalCancel').onclick = () => closeModal(false);
$('#modalClose').onclick = () => closeModal(false);
$('#modal').addEventListener('mousedown', (e) => { if (e.target.id === 'modal') closeModal(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#modal').classList.contains('hidden')) closeModal(false); });
