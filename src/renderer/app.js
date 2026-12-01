const M = window.meraki;
const $ = (s) => document.querySelector(s);
let state, catalog, running = {};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtTime = (s) => { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? `${h}h ${m}m` : `${m}m ${s % 60}s`; };
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.add('hidden'), 4500); }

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

function actions(b) {
  const inst = state.installed[b.id];
  const unsupported = b.fit.verdict === 'Unsupported OS';
  return `<div class="actions" data-id="${esc(b.id)}">
    ${inst ? `<button class="primary play" data-a="launch" ${running[b.id] ? 'disabled' : ''}>${running[b.id] ? 'Running…' : '▶ Play'}</button>
              <button class="ghost" data-a="install">Update</button><button class="ghost" data-a="uninstall">Remove</button>`
           : `<button class="primary" data-a="install" ${unsupported ? 'disabled' : ''}>Download</button>`}
    <button class="ghost" data-a="repo">Repo</button></div>`;
}

function renderFeatured(best) {
  const el = $('#featured');
  if (!best) { el.innerHTML = ''; return; }
  el.innerHTML = `<span class="tag">Best for your PC</span><h2>${esc(best.name)}</h2>
    <div class="row">${testedBadge(best.tested)}<span class="badge fit-hi">${esc(best.fit.verdict)}</span></div>
    ${actions(best)}`;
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
      <div class="row">${b === best ? '<span class="badge fit-hi">★ Recommended</span>' : ''}${testedBadge(b.tested)}${b.pending ? '<span class="badge pending">Pending review</span>' : ''}${b.source ? '<span class="badge">Source build</span>' : ''}<span class="badge">${os}</span></div>
      <p class="desc">${esc(b.description)}</p>
      ${b.fit.reasons.length ? `<ul class="reasons">${b.fit.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}
      ${b.notes ? `<div class="note">${esc(b.notes)}</div>` : ''}
      <div class="meta">${inst ? `<span>Installed ${esc(inst.tag)}</span>` : ''}<span>Played ${fmtTime(state.playtime[b.id] || 0)}</span></div>
      ${actions(b)}</article>`;
  }).join('') || '<div class="empty">No builds match.</div>';
}

async function onAction(e) {
  const btn = e.target.closest('[data-a]'); if (!btn) return;
  const b = catalog.builds.find((x) => x.id === btn.parentElement.dataset.id);
  try {
    if (btn.dataset.a === 'repo') return M.openExternal(`https://github.com/${b.sourceRepo || b.repo}`);
    if (btn.dataset.a === 'install') { btn.disabled = true; btn.textContent = 'Downloading…'; await M.install(b); toast(`${b.name} installed`); }
    if (btn.dataset.a === 'uninstall') await M.uninstall(b.id);
    if (btn.dataset.a === 'launch') { await M.launch(b); running[b.id] = true; }
  } catch (err) { toast(err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); }
  state = await M.getState(); renderBuilds();
}
$('#builds').onclick = onAction;
$('#featured').onclick = onAction;

M.onProgress(({ id, p }) => {
  const els = id === '__update' ? [$('#updateBtn')] : document.querySelectorAll(`[data-id="${CSS.escape(id)}"] [data-a="install"]`);
  if (p >= 0) els.forEach((el) => (el.textContent = `${Math.round(p * 100)}%`));
});
M.onRunning(async ({ id, running: r, secs, error, phase }) => {
  running[id] = r;
  if (phase === 'setup') toast('Running first-time setup (this builds from source and can take a while)…');
  else if (error) toast(error); else if (!r && secs != null) toast(`Session ended · ${fmtTime(secs)}`);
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
  const u = await M.checkUpdate().catch(() => null);
  if (u) $('#version').textContent = `v${u.current}${u.dev ? ' (dev)' : ''}`;
  if (u && u.available) { const b = $('#updateBtn'); b.textContent = `Update to v${u.latest}`; b.classList.remove('hidden'); }
})();
