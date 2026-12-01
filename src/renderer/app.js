const M = window.meraki;
const $ = (s) => document.querySelector(s);
let state, catalog, running = {};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtTime = (s) => { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? `${h}h ${m}m` : `${m}m ${s % 60}s`; };
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.add('hidden'), 4500); }

document.querySelectorAll('.nav').forEach((b) => b.onclick = () => {
  document.querySelectorAll('.nav').forEach((n) => n.classList.toggle('active', n === b));
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('hidden', v.id !== 'view-' + b.dataset.view));
  if (b.dataset.view === 'playtime') renderPlaytime();
});
document.querySelectorAll('[data-w]').forEach((b) => b.onclick = () => M.winCtl(b.dataset.w));

$('#pickGame').onclick = async () => {
  const r = await M.pickGameDir(); if (!r) return;
  state = await M.getState(); renderGameDir();
  const missing = Object.entries(r.check).filter(([, v]) => !v).map(([k]) => k);
  toast(missing.length ? `Folder set. Missing: ${missing.join(', ')}` : 'Game files look complete');
};
function renderGameDir() { $('#gameDir').textContent = state.gameDir || 'Not selected'; }

function fitClass(s) { return s >= 85 ? 'fit-hi' : s >= 60 ? 'fit-mid' : 'fit-lo'; }

function renderBuilds() {
  const best = catalog.builds.find((b) => b.fit.score > 0);
  $('#builds').innerHTML = catalog.builds.map((b) => {
    const inst = state.installed[b.id];
    const t = b.tested;
    const testedBadge = t && t.status === 'pass'
      ? `<span class="badge tested" title="Tested ${esc(t.date)} on ${esc(t.hardware)}${t.fps ? ' · ' + esc(t.fps) + ' fps measured' : ''}">✓ Tested ${esc(t.tag || '')}</span>`
      : t && t.status === 'fail' ? `<span class="badge fit-lo" title="${esc(t.notes)}">Test failed</span>` : '<span class="badge">Untested</span>';
    return `<article class="card ${b === best ? 'best' : ''}">
      <div class="row">${b === best ? '<span class="badge fit-hi">★ Recommended</span>' : ''}${testedBadge}${b.pending ? '<span class="badge pending">Pending review</span>' : ''}${b.source ? '<span class="badge">Source build</span>' : ''}${b.platforms.length === 1 ? `<span class="badge">${b.platforms[0] === 'linux' ? 'Linux' : 'Windows'} only</span>` : ''}</div>
      <h3>${esc(b.name)}</h3>
      <div class="dim small">${esc(b.repo)} · ${b.platforms.map(esc).join(', ')}</div>
      <p class="dim" style="margin:0">${esc(b.description)}</p>
      <div class="row"><span class="badge ${fitClass(b.fit.score)}">${esc(b.fit.verdict)}</span><span class="dim small">${b.fit.score}/100 fit</span></div>
      ${b.notes ? `<div class="dim small">${esc(b.notes)}</div>` : ''}
      <div class="meter"><i style="width:${b.fit.score}%"></i></div>
      ${b.fit.reasons.length ? `<ul class="reasons">${b.fit.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}
      <div class="dim small">${inst ? `Installed ${esc(inst.tag)} · ` : ''}Played ${fmtTime(state.playtime[b.id] || 0)}</div>
      <div class="actions" data-id="${esc(b.id)}">
        ${inst ? `<button class="primary" data-a="launch" ${running[b.id] ? 'disabled' : ''}>${running[b.id] ? 'Running…' : 'Play'}</button>
                  <button class="ghost" data-a="install">Update</button><button class="ghost" data-a="uninstall">Remove</button>`
               : `<button class="primary" data-a="install" ${b.fit.score === 0 ? 'disabled' : ''}>Download</button>`}
        <button class="ghost" data-a="repo">Repo</button>
      </div></article>`;
  }).join('');
}

$('#builds').onclick = async (e) => {
  const btn = e.target.closest('[data-a]'); if (!btn) return;
  const b = catalog.builds.find((x) => x.id === btn.parentElement.dataset.id);
  try {
    if (btn.dataset.a === 'repo') return M.openExternal(`https://github.com/${b.sourceRepo || b.repo}`);
    if (btn.dataset.a === 'install') { btn.disabled = true; btn.textContent = 'Downloading…'; await M.install(b); toast(`${b.name} installed`); }
    if (btn.dataset.a === 'uninstall') await M.uninstall(b.id);
    if (btn.dataset.a === 'launch') { await M.launch(b); running[b.id] = true; }
  } catch (err) { toast(err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); }
  state = await M.getState(); renderBuilds();
};

M.onProgress(({ id, p }) => {
  const el = id === '__update' ? $('#updateBtn') : document.querySelector(`[data-id="${CSS.escape(id)}"] [data-a="install"]`);
  if (el && p >= 0) el.textContent = `${Math.round(p * 100)}%`;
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
  $('#pt').innerHTML = `<div class="stats"><div class="stat"><span class="label">Total</span><b>${fmtTime(total)}</b></div>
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
