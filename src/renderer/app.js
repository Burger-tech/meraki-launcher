const M = window.meraki;
const $ = (s) => document.querySelector(s);
let state, catalog, running = {};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtTime = (s) => { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? `${h}h ${m}m` : `${m}m ${s % 60}s`; };
function toast(msg, ms = 4500) { const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.add('hidden'), ms); }
const fmtSize = (n) => n > 2 ** 30 ? `${(n / 2 ** 30).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 2 ** 20))} MB`;

function showView(view) {
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('hidden', v.id !== 'view-' + view));
  if (view === 'playtime') renderPlaytime();
}
// Sidebar highlight follows the view and, for the library, the active filter.
function syncNav(view) {
  document.querySelectorAll('.nav').forEach((n) => {
    const on = n.dataset.view === view && (view !== 'library' || (n.dataset.filter === 'installed') === (filter === 'installed'));
    n.classList.toggle('active', on);
  });
}
document.querySelectorAll('.nav').forEach((b) => b.onclick = () => {
  if (b.dataset.view === 'library') setFilter(b.dataset.filter || 'all');
  showView(b.dataset.view); syncNav(b.dataset.view);
});
document.querySelectorAll('[data-w]').forEach((b) => b.onclick = () => M.winCtl(b.dataset.w));

$('#pickGame').onclick = async () => {
  const r = await M.pickGameDir(); if (!r) return;
  state = await M.getState(); renderGameDir();
  const missing = Object.entries(r.check).filter(([, v]) => !v).map(([k]) => k);
  toast(missing.length ? `Folder set. Missing: ${missing.join(', ')}` : 'Game files look complete');
};
function renderGameDir() {
  const dir = state.gameDir;
  $('#gameDir').textContent = dir ? dir.split(/[\\/]/).filter(Boolean).pop() : 'Not selected — choose a folder';
  $('#pickGame').title = dir || 'Choose your game files folder';
  const ok = dir && (!state.gameCheck || Object.values(state.gameCheck).every(Boolean));
  $('#filesDot').classList.toggle('ok', !!ok);
}

function renderSidebar() {
  const ids = Object.keys(state.installed);
  $('#countAll').textContent = catalog.builds.length;
  $('#countInstalled').textContent = ids.length || '';
  const total = Object.values(state.playtime).reduce((a, b) => a + b, 0);
  $('#countTime').textContent = total ? fmtTime(total).split(' ')[0] : '';
  const last = (state.sessions || []).find((x) => state.installed[x.id]) || (ids.length ? { id: ids[0] } : null);
  const b = last && catalog.builds.find((x) => x.id === last.id);
  const c = $('#continue');
  if (!b) { c.classList.add('hidden'); return; }
  c.classList.remove('hidden');
  c.innerHTML = `<div class="label">${last.start ? 'Continue playing' : 'Ready to play'}</div>
    <div><div class="cname">${esc(b.name)}</div>
    <div class="cmeta">${last.start ? `Last played ${new Date(last.start).toLocaleDateString()} · ` : ''}${fmtTime(state.playtime[b.id] || 0)} total</div></div>
    <div class="actions" data-id="${esc(b.id)}"><button class="primary play" data-a="launch" ${running[b.id] ? 'disabled' : ''}>${running[b.id] ? 'Running…' : '▶ Play'}</button></div>`;
}
$('#continue').onclick = (e) => onAction(e);
$('#checkUpdate').onclick = async () => {
  const u = await M.checkUpdate().catch((e) => ({ error: e.message }));
  if (u.error) toast('Update check failed');
  else if (u.dev) toast('Running from source; updates apply to installed builds only');
  else if (u.available) { const b = $('#updateBtn'); b.textContent = `Update to v${u.latest}`; b.classList.remove('hidden'); toast(`v${u.latest} is available`); }
  else toast(`You're on the latest version (v${u.current})`);
};

function fitClass(s) { return s >= 85 ? 'fit-hi' : s >= 60 ? 'fit-mid' : 'fit-lo'; }

let filter = 'all', query = '';
function setFilter(f) {
  filter = f;
  document.querySelectorAll('.filter').forEach((x) => x.classList.toggle('active', x.dataset.f === f));
  if (catalog) renderBuilds();
}
document.querySelectorAll('.filter').forEach((f) => f.onclick = () => { setFilter(f.dataset.f); syncNav('library'); });
$('#search').oninput = (e) => { query = e.target.value.trim().toLowerCase(); renderBuilds(); };

function testedBadge(t) {
  if (t && t.status === 'pass') return `<span class="badge tested" title="Tested ${esc(t.date)} on ${esc(t.hardware)}${t.fps ? ' · ' + esc(t.fps) + ' fps measured' : ''}">✓ Tested${t.tag ? ' ' + esc(t.tag) : ''}</span>`;
  if (t && t.status === 'fail') return `<span class="badge fit-lo" title="${esc(t.notes)}">Test failed</span>`;
  return '<span class="badge">Untested</span>';
}

const downloading = {};
function actions(b, compact) {
  const inst = state.installed[b.id];
  const unsupported = b.fit.verdict === 'Unsupported OS';
  const upd = (state.updates || {})[b.id];
  if (downloading[b.id] != null) {
    return `<div class="actions" data-id="${esc(b.id)}"><div class="dl"><i style="width:${Math.max(3, downloading[b.id] * 100)}%"></i><span>${downloading[b.id] < 0 ? 'Downloading…' : `Downloading ${Math.round(downloading[b.id] * 100)}%`}</span></div></div>`;
  }
  if (!inst) {
    return `<div class="actions" data-id="${esc(b.id)}"><button class="primary" data-a="install" ${unsupported ? 'disabled' : ''}>Download</button>
      ${compact ? '' : '<button class="ghost" data-a="repo">Repo</button>'}</div>`;
  }
  const play = running[b.id]
    ? `<button class="primary stop" data-a="stop">■ Stop</button>`
    : `<button class="primary play" data-a="launch">▶ Play</button>`;
  return `<div class="actions" data-id="${esc(b.id)}">${play}
    ${upd ? `<button class="ghost hot" data-a="install" title="Update to ${esc(upd)}">Update</button>` : ''}
    ${compact ? '' : `<div class="more"><button class="ghost icon" data-a="menu" aria-label="More actions">⋯</button>
      <div class="menu hidden">
        <button data-a="settings">Game settings…</button>
        <button data-a="folder">Open folder</button>
        <button data-a="log" ${(state.lastLog || {})[b.id] ? '' : 'disabled'}>View last log</button>
        ${upd ? '' : '<button data-a="install">Reinstall</button>'}
        <button data-a="repo">Repo page</button>
        <button data-a="uninstall" class="danger">Remove</button>
      </div></div>`}</div>`;
}

function renderFeatured(best) {
  const el = $('#featured');
  if (!best) { el.innerHTML = ''; return; }
  el.innerHTML = `<span class="tag">Best for your PC</span><h2>${esc(best.name)}</h2>
    <div class="row">${testedBadge(best.tested)}<span class="badge fit-hi">${esc(best.fit.verdict)}</span></div>
    ${actions(best, true)}`;
}

function renderBuilds() {
  const best = catalog.builds.find((b) => b.fit.verdict !== 'Unsupported OS');
  renderFeatured(best);
  renderSidebar();
  const list = catalog.builds.filter((b) => {
    if (filter === 'fit' && !['Best fit', 'Should run'].includes(b.fit.verdict)) return false;
    if (filter === 'installed' && !state.installed[b.id]) return false;
    if (filter === 'tested' && !(b.tested && b.tested.status === 'pass')) return false;
    return !query || `${b.name} ${b.repo} ${b.description}`.toLowerCase().includes(query);
  });
  $('#builds').innerHTML = list.map((b) => {
    const inst = state.installed[b.id];
    const off = b.fit.verdict === 'Unsupported OS';
    const os = b.platforms.length > 1 ? 'Windows + Linux' : b.platforms[0] === 'linux' ? 'Linux only' : 'Windows only';
    return `<article class="card ${b === best ? 'best' : ''} ${off ? 'off' : ''}"><span class="stripe"></span>
      <div class="card-head"><div><h3>${esc(b.name)}</h3><div class="repo">${esc(b.sourceRepo || b.repo)}</div></div>
        <span class="badge ${fitClass(b.fit.score)}">${esc(b.fit.verdict)}</span></div>
      <div class="row">${b === best ? '<span class="badge fit-hi">★ Recommended</span>' : ''}${testedBadge(b.tested)}${b.pending ? '<span class="badge pending">Pending review</span>' : ''}${b.source ? '<span class="badge">Source build</span>' : ''}${((state.buildSettings || {})[b.id] || {}).enabled ? '<span class="badge custom">Custom settings</span>' : ''}<span class="badge">${os}</span></div>
      <p class="desc">${esc(b.description)}</p>
      ${b.fit.reasons.length ? `<ul class="reasons">${b.fit.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}
      ${b.notes ? `<div class="note">${esc(b.notes)}</div>` : ''}
      <div class="meta">${inst ? `<span>Installed ${esc(inst.tag)}${inst.size ? ' · ' + fmtSize(inst.size) : ''}</span>` : ''}${(state.updates || {})[b.id] ? `<span class="upd">${esc(state.updates[b.id])} available</span>` : ''}<span>Played ${fmtTime(state.playtime[b.id] || 0)}</span></div>
      ${actions(b)}</article>`;
  }).join('') || '<div class="empty">No builds match.</div>';
}

const errText = (err) => err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const closeMenus = () => document.querySelectorAll('.menu').forEach((m) => m.classList.add('hidden'));
document.addEventListener('click', (e) => { if (!e.target.closest('.more')) closeMenus(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenus(); });

async function onAction(e) {
  const btn = e.target.closest('[data-a]'); if (!btn || btn.disabled) return;
  const id = btn.closest('[data-id]').dataset.id;
  const b = catalog.builds.find((x) => x.id === id);
  const a = btn.dataset.a;
  if (a === 'menu') { const m = btn.nextElementSibling; const open = m.classList.contains('hidden'); closeMenus(); m.classList.toggle('hidden', !open); return; }
  closeMenus();
  try {
    if (a === 'repo') return M.openExternal(`https://github.com/${b.sourceRepo || b.repo}`);
    if (a === 'settings') return openBuildSettings(b);
    if (a === 'folder') return M.openPath(state.installed[id].dir);
    if (a === 'log') return M.openPath(state.lastLog[id]);
    if (a === 'stop') { await M.stop(id); return; }
    if (a === 'uninstall' && !confirm(`Remove ${b.name}? Your playtime is kept.`)) return;
    if (a === 'install') {
      downloading[id] = -1; renderBuilds();
      try { await M.install(b); toast(`${b.name} is ready to play`); } finally { delete downloading[id]; }
    }
    if (a === 'uninstall') { await M.uninstall(id); toast(`${b.name} removed`); }
    if (a === 'launch') {
      if (!state.gameDir) { toast('Choose your game files folder first'); $('#pickGame').focus(); return; }
      await M.launch(b); running[id] = true; toast(`Starting ${b.name}…`);
    }
  } catch (err) { toast(errText(err), 7000); }
  state = await M.getState(); renderBuilds();
}
$('#builds').onclick = onAction;
$('#featured').onclick = onAction;

let lastPaint = 0;
M.onProgress(({ id, p }) => {
  if (id === '__update') { if (p >= 0) $('#updateBtn').textContent = `Updating ${Math.round(p * 100)}%`; return; }
  downloading[id] = p;
  const now = Date.now();
  if (now - lastPaint < 120) return; // repaint at most ~8x/second
  lastPaint = now;
  document.querySelectorAll(`[data-id="${CSS.escape(id)}"] .dl`).forEach((el) => {
    el.querySelector('i').style.width = `${Math.max(3, p * 100)}%`;
    el.querySelector('span').textContent = p < 0 ? 'Downloading…' : `Downloading ${Math.round(p * 100)}%`;
  });
});
M.onRunning(async ({ id, running: r, secs, error, phase, tail }) => {
  running[id] = r;
  const name = (catalog.builds.find((b) => b.id === id) || {}).name || id;
  if (phase === 'setup') toast(`Running ${name}'s first-time setup. This can take a while…`, 8000);
  else if (error) toast(`${name} stopped: ${error}${tail ? '\n\n' + tail : ''}\n\nOpen ⋯ → View last log for details.`, 12000);
  else if (!r && secs != null) toast(`${name} session ended · ${fmtTime(secs)}`);
  state = await M.getState(); renderBuilds();
});

function renderSystem(hw) {
  $('#hwChip').textContent = `${hw.gpu} · ${hw.ramGB} GB RAM`;
  const stats = [['OS', hw.os], ['CPU', `${hw.cpu} (${hw.cpuCores} cores)`], ['GPU', hw.gpu], ['VRAM', `${hw.vramGB} GB`],
    ['RAM', `${hw.ramGB} GB`], ['Mesh shaders', hw.likelyMeshShaders ? 'Likely supported' : 'Unlikely'], ['Free disk', `${hw.freeDiskGB} GB`]];
  $('#sys').innerHTML = stats.map(([k, v]) => `<div class="stat"><span class="label">${k}</span><b>${esc(v)}</b></div>`).join('');
}

function renderPlaytime() {
  const name = (id) => (catalog.builds.find((b) => b.id === id) || {}).name || id;
  const total = Object.values(state.playtime).reduce((a, b) => a + b, 0);
  $('#pt').innerHTML = `<div class="stats"><div class="stat hl"><span class="label">Total</span><b>${fmtTime(total)}</b></div>
    ${Object.entries(state.playtime).map(([id, s]) => `<div class="stat"><span class="label">${esc(name(id))}</span><b>${fmtTime(s)}</b></div>`).join('')}</div>
    <table><tr><th>Build</th><th>Version</th><th>Started</th><th>Length</th></tr>
    ${state.sessions.slice(0, 50).map((s) => `<tr><td>${esc(name(s.id))}</td><td>${esc(s.tag)}</td><td>${new Date(s.start).toLocaleString()}</td><td>${fmtTime(s.secs)}</td></tr>`).join('') || '<tr><td colspan="4" class="dim">No sessions yet</td></tr>'}</table>`;
}

$('#submitForm').onsubmit = async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  const launch = {}; const platforms = [];
  if (f.get('win32')) { launch.win32 = f.get('win32'); platforms.push('win32'); }
  if (f.get('linux')) { launch.linux = f.get('linux'); platforms.push('linux'); }
  if (!platforms.length) return ($('#submitMsg').textContent = 'Add at least one launch file.');
  try {
    await M.submit({ name: f.get('name'), repo: f.get('repo').trim(), description: f.get('description'), assetPattern: f.get('assetPattern'), launch, platforms });
    $('#submitMsg').textContent = 'Opened a review request on GitHub. It shows locally as pending.';
    e.target.reset(); catalog = await M.getCatalog(); renderBuilds();
  } catch (err) { $('#submitMsg').textContent = err.message; }
};

$('#updateBtn').onclick = async () => { $('#updateBtn').textContent = 'Downloading…'; await M.applyUpdate(); };

(async () => {
  state = await M.getState(); renderGameDir();
  M.scanHardware().then(renderSystem);
  catalog = await M.getCatalog(); renderBuilds();
  const prefs = await M.getSettings();
  if (prefs.global.checkUpdates) M.checkBuildUpdates(catalog.builds).then(async (u) => {
    state = await M.getState(); renderBuilds();
    const n = Object.keys(u).length; if (n) toast(`${n} installed build${n > 1 ? 's have' : ' has'} an update`);
  }).catch(() => {});
  const u = await M.checkUpdate().catch(() => null);
  if (u) $('#version').textContent = `v${u.current}${u.dev ? ' (dev)' : ''}`;
  if (u && u.available) { const b = $('#updateBtn'); b.textContent = `Update to v${u.latest}`; b.classList.remove('hidden'); }
})();
