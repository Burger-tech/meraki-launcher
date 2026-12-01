const M = window.meraki;
const $ = (s) => document.querySelector(s);
let state, catalog, running = {};
let lastCrash = null; // prefill for the report form after a crash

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
let sortBy = (() => { try { return localStorage.getItem('sort') || 'fit'; } catch { return 'fit'; } })();
$('#sort').value = sortBy;
$('#sort').onchange = (e) => { sortBy = e.target.value; try { localStorage.setItem('sort', sortBy); } catch {} renderBuilds(); };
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

// Live download state from the main-process download manager (id -> item).
let dlActive = {};
const mb = (n) => (n / 2 ** 20).toFixed(n > 100 * 2 ** 20 ? 0 : 1);
function dlLabel(it) {
  if (!it) return '';
  if (it.status === 'queued') return 'Queued';
  if (it.status === 'resolving') return 'Starting…';
  if (it.status === 'extracting' || it.status === 'checking') return 'Installing…';
  const pct = it.p > 0 ? `${Math.round(it.p * 100)}%` : '';
  if (it.status === 'paused') return `Paused${pct ? ' · ' + pct : ''}`;
  if (!it.total) return 'Downloading…';
  const left = it.rate > 0 ? Math.max(0, (it.total - it.got) / it.rate) : null;
  const eta = left == null ? '' : left < 60 ? ` · ${Math.ceil(left)}s left` : ` · ${Math.ceil(left / 60)} min left`;
  return `${pct} · ${mb(it.got)}/${mb(it.total)} MB${it.rate ? ` · ${(it.rate / 2 ** 20).toFixed(1)} MB/s` : ''}${eta}`;
}
function dlControls(it) {
  const bar = `<div class="dl ${it.status}"><i style="width:${Math.max(3, (it.p > 0 ? it.p : 0) * 100)}%"></i><span>${dlLabel(it)}</span></div>`;
  const pr = it.status === 'downloading' ? `<button class="ghost icon" data-a="pause" title="Pause" aria-label="Pause download">❚❚</button>`
    : it.status === 'paused' ? `<button class="ghost icon" data-a="resume" title="Resume" aria-label="Resume download">▶</button>` : '';
  const x = ['extracting', 'checking'].includes(it.status) ? '' : `<button class="ghost icon" data-a="cancel" title="Cancel" aria-label="Cancel download">✕</button>`;
  return bar + pr + x;
}
const updOf = (id) => { const u = (state.updates || {})[id]; return u && typeof u === 'object' ? u : u ? { tag: u } : null; };
function actions(b, compact) {
  const inst = state.installed[b.id];
  const unsupported = b.fit.verdict === 'Unsupported OS';
  const upd = updOf(b.id);
  if (dlActive[b.id]) return `<div class="actions" data-id="${esc(b.id)}">${dlControls(dlActive[b.id])}</div>`;
  if (!inst) {
    return `<div class="actions" data-id="${esc(b.id)}"><button class="primary" data-a="install" ${unsupported ? 'disabled' : ''}>Download</button>
      ${compact ? '' : '<button class="ghost" data-a="repo">Repo</button>'}</div>`;
  }
  const play = running[b.id]
    ? `<button class="primary stop" data-a="stop">■ Stop</button>`
    : `<button class="primary play" data-a="launch">▶ Play</button>`;
  return `<div class="actions" data-id="${esc(b.id)}">${play}
    ${upd ? `<button class="ghost hot" data-a="install" title="Update ${esc(upd.from || '')} → ${esc(upd.tag)}">Update</button>` : ''}
    ${compact ? '' : `<div class="more"><button class="ghost icon" data-a="menu" aria-label="More actions">⋯</button>
      <div class="menu hidden">
        <button data-a="settings">Game settings…</button>
        <button data-a="bench" title="Runs the build for 90 seconds, then closes it and records the frame rate">Measure performance (90 s)</button>
        <button data-a="folder">Open folder</button>
        <button data-a="log" ${(state.lastLog || {})[b.id] ? '' : 'disabled'}>View last log</button>
        ${upd ? '' : '<button data-a="install">Reinstall</button>'}
        <button data-a="repo">Repo page</button>
        <button data-a="report">Report a problem…</button>
        <button data-a="uninstall" class="danger">Remove</button>
      </div></div>`}</div>`;
}

// Frame rate the build's own repo reports (author's hardware, not verified by us).
function reportedLine(b) {
  const r = b.reported; if (!r) return '';
  const [lo, hi] = r.fps;
  const fps = lo === hi ? `~${lo}` : `${lo}–${hi}`;
  const tier = hi >= 30 ? 'good' : hi >= 20 ? 'ok' : 'low';
  return `<div class="reported ${tier}" title="Reported in the repo's ${esc(r.source)} (checked ${esc(r.checked)}): ${esc(r.scene)}. Author's own hardware and settings; not verified by Meraki.">
    <span class="rep-fps"><b>${fps}</b> fps</span><span class="rep-sub">reported · ${esc(r.hardware)} · ${esc(r.setting)}</span></div>`;
}

function perfLine(id) {
  const p = (state.perf || {})[id];
  if (!p) return '';
  const tier = p.medianFps >= 30 ? 'good' : p.medianFps >= 20 ? 'ok' : 'low';
  const prof = p.console === 'series-s' ? 'Series S' : 'Series X';
  return `<div class="perf ${tier}" title="Measured from the game's log on ${new Date(p.at).toLocaleString()} (${esc(p.tag)}, ${prof}, ${p.renderer === 'warp' ? 'WARP' : 'hardware'}). Low = 5th percentile of per-second readings.">
    <span class="perf-fps"><b>${p.medianFps}</b> fps</span><span class="perf-sub">${p.medianMs} ms · low ${p.lowFps} fps · on your PC</span></div>`;
}

// Featured pick: the fastest build actually measured on this PC; otherwise the top hardware fit.
function pickFeatured() {
  const ok = catalog.builds.filter((b) => b.fit.verdict !== 'Unsupported OS');
  const measured = ok.filter((b) => (state.perf || {})[b.id]).sort((a, b) => state.perf[b.id].medianFps - state.perf[a.id].medianFps);
  return measured.length ? { build: measured[0], why: 'Fastest on your PC' } : ok.length ? { build: ok[0], why: 'Best match for your PC' } : null;
}

function renderFeatured(pick) {
  const el = $('#featured');
  if (!pick) { el.innerHTML = ''; return; }
  const b = pick.build;
  el.innerHTML = `<span class="tag">${pick.why}</span><h2>${esc(b.name)}</h2>
    <p class="feat-desc">${esc(b.description)}</p>
    ${perfLine(b.id)}
    ${actions(b, true)}`;
}

function renderBuilds() {
  const pick = pickFeatured();
  const best = pick && pick.build;
  renderFeatured(pick);
  renderSidebar();
  renderOnboarding(pick && pick.build);
  const list = catalog.builds.filter((b) => {
    if (filter === 'fit' && !['Best fit', 'Should run'].includes(b.fit.verdict)) return false;
    if (filter === 'installed' && !state.installed[b.id]) return false;
    if (filter === 'tested' && !(b.tested && b.tested.status === 'pass')) return false;
    return !query || `${b.name} ${b.repo} ${b.description}`.toLowerCase().includes(query);
  });
  const fps = (b) => ((state.perf || {})[b.id] || {}).medianFps || 0;
  const rep = (b) => (b.reported ? b.reported.fps[1] : 0);
  const played = (b) => state.playtime[b.id] || 0;
  const sorters = { fit: (a, b) => b.fit.rank - a.fit.rank, fps: (a, b) => fps(b) - fps(a) || b.fit.score - a.fit.score,
    played: (a, b) => played(b) - played(a) || b.fit.score - a.fit.score,
    reported: (a, b) => rep(b) - rep(a) || b.fit.rank - a.fit.rank, name: (a, b) => a.name.localeCompare(b.name) };
  list.sort(sorters[sortBy] || sorters.fit);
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
      ${perfLine(b.id) || reportedLine(b)}
      <div class="meta">${inst ? `<span>Installed ${esc(inst.tag)}${inst.size ? ' · ' + fmtSize(inst.size) : ''}</span>` : ''}${updOf(b.id) ? `<span class="upd">${esc(updOf(b.id).tag)} available</span>` : ''}<span>Played ${fmtTime(state.playtime[b.id] || 0)}</span></div>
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
  if (a === 'menu') {
    const m = btn.nextElementSibling; const open = m.classList.contains('hidden'); closeMenus();
    if (open) { m.classList.remove('hidden'); m.classList.toggle('down', btn.getBoundingClientRect().top - m.offsetHeight < 60); }
    return;
  }
  closeMenus();
  try {
    if (a === 'repo') return M.openExternal(`https://github.com/${b.sourceRepo || b.repo}`);
    if (a === 'settings') return openBuildSettings(b);
    if (a === 'report') return openReport({ kind: 'build', buildId: b.id });
    if (a === 'bench') {
      if (!state.gameDir) { toast('Choose your game files folder first'); return; }
      await M.launch(b, { benchmarkSecs: 90 }); running[id] = true;
      toast(`Measuring ${b.name} for 90 seconds. It closes by itself; don't close it early.`, 6000);
    }
    if (a === 'folder') return M.openPath(state.installed[id].dir);
    if (a === 'log') return M.openPath(state.lastLog[id]);
    if (a === 'stop') { await M.stop(id); return; }
    if (a === 'cancel') { await M.cancelInstall(id); return; }
    if (a === 'pause') { await M.pauseDownload(id); return; }
    if (a === 'resume') { await M.resumeDownload(id); return; }
    if (a === 'uninstall' && !confirm(`Remove ${b.name}? Your playtime is kept.`)) return;
    if (a === 'install') { queueInstall(b); return; }
    if (a === 'uninstall') { await M.uninstall(id); toast(`${b.name} removed`); }
    if (a === 'launch') {
      if (!state.gameDir) { toast('Choose your game files folder first'); $('#pickGame').focus(); return; }
      const warn = await M.preflight().catch(() => []);
      if (warn.length && !confirm(`Before you play ${b.name}:\n\n• ${warn.join('\n• ')}\n\nPlay anyway?`)) return;
      await M.launch(b); running[id] = true; toast(`Starting ${b.name}…`);
    }
  } catch (err) { toast(errText(err), 7000); }
  state = await M.getState(); renderBuilds();
}
$('#builds').onclick = onAction;
$('#featured').onclick = onAction;

// Queue an install/update; the card and Downloads page follow progress via 'downloads' events.
function queueInstall(b) {
  const wasUpdate = !!state.installed[b.id];
  dlActive[b.id] = { id: b.id, name: b.name, status: 'queued', p: 0 }; renderBuilds();
  M.install(b).then(() => toast(`${b.name} ${wasUpdate ? 'updated' : 'is ready to play'}`))
    .catch((err) => { if (!/cancelled/i.test(err.message)) toast(`${b.name}: ${errText(err)}`, 8000); });
}

M.onProgress(({ id, p }) => { if (id === '__update' && p >= 0) $('#updateBtn').textContent = `Updating ${Math.round(p * 100)}%`; });

let paintT = null;
M.onDownloads((list) => {
  const prev = dlActive;
  dlActive = Object.fromEntries(list.active.map((x) => [x.id, x]));
  dlHistory = list.history;
  renderDownloadsBadge();
  // Structural change (start/finish/pause) -> full repaint; progress only -> patch bars in place.
  const structural = Object.keys(prev).length !== list.active.length || list.active.some((x) => !prev[x.id] || prev[x.id].status !== x.status);
  if (structural) {
    clearTimeout(paintT);
    paintT = setTimeout(async () => { state = await M.getState(); renderBuilds(); if (isView('downloads')) renderDownloads(); }, 50);
    return;
  }
  for (const it of list.active) {
    document.querySelectorAll(`[data-id="${CSS.escape(it.id)}"] .dl`).forEach((el) => {
      el.querySelector('i').style.width = `${Math.max(3, (it.p > 0 ? it.p : 0) * 100)}%`;
      el.querySelector('span').textContent = dlLabel(it);
    });
  }
});
M.onUpdates(async () => { state = await M.getState(); renderBuilds(); renderDownloadsBadge(); if (isView('downloads')) renderDownloads(); });
const isView = (v) => !$('#view-' + v).classList.contains('hidden');
let dlHistory = [];

M.onRunning(async ({ id, running: r, secs, error, phase, tail, perf, bench, hints }) => {
  running[id] = r;
  const name = (catalog.builds.find((b) => b.id === id) || {}).name || id;
  if (phase === 'setup') toast(`Running ${name}'s first-time setup. This can take a while…`, 8000);
  else if (error) { lastCrash = { kind: 'build', buildId: id, title: `${name} stopped: ${error}`.slice(0, 120) }; }
  if (error) toast(`${name} stopped: ${error}${hints && hints.length ? '\n\nLikely cause:\n• ' + hints.join('\n• ') : tail ? '\n\n' + tail : ''}\n\nOpen ⋯ → View last log, or press Ctrl+Shift+R to report it.`, 15000);
  else if (!r && secs != null) {
    toast(perf ? `${name}: ${perf.medianFps} fps median (${perf.medianMs} ms), low ${perf.lowFps} fps · measured over ${fmtTime(secs)}`
      : bench ? `${name} closed after ${fmtTime(secs)}, but its log had no frame-rate readings to measure.` : `${name} session ended · ${fmtTime(secs)}`, 8000);
  }
  state = await M.getState(); renderBuilds();
});

function renderSystem(hw) {
  $('#hwChip').textContent = `${hw.gpu} · ${hw.ramGB} GB RAM`;
  const stats = [['Operating system', hw.os], ['Processor', hw.cpu], ['Graphics', hw.gpu]];
  $('#sys').innerHTML = stats.map(([k, v]) => `<div class="stat"><span class="label">${k}</span><b>${esc(v)}</b></div>`).join('');
  renderReadiness();
}

function dayKey(t) { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; }

function playChart(sessions) {
  const days = [];
  for (let i = 13; i >= 0; i--) { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - i); days.push({ d, key: dayKey(d), secs: 0 }); }
  const idx = Object.fromEntries(days.map((x, i) => [x.key, i]));
  for (const s of sessions) if (s.kind !== 'benchmark' && idx[dayKey(s.start)] != null) days[idx[dayKey(s.start)]].secs += s.secs;
  const max = Math.max(1, ...days.map((x) => x.secs));
  const W = 700, H = 150, bw = W / days.length;
  const bars = days.map((x, i) => {
    const h = x.secs ? Math.max(4, (x.secs / max) * (H - 28)) : 2;
    const label = x.d.toLocaleDateString(undefined, { weekday: 'narrow' });
    return `<g><title>${x.d.toLocaleDateString()} · ${fmtTime(x.secs)}</title>
      <rect x="${i * bw + 6}" y="${H - 18 - h}" width="${bw - 12}" height="${h}" rx="5" fill="${x.secs ? 'url(#ptGrad)' : 'rgba(255,255,255,.08)'}"/>
      <text x="${i * bw + bw / 2}" y="${H - 3}" text-anchor="middle">${label}</text></g>`;
  }).join('');
  const week = days.slice(7).reduce((a, x) => a + x.secs, 0);
  return `<div class="chart-card"><div class="chart-head"><span class="label">Last 14 days</span><span class="dim small">This week ${fmtTime(week)}</span></div>
    <svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Playtime per day for the last 14 days">
      <defs><linearGradient id="ptGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd36e"/><stop offset=".5" stop-color="#ff7a45"/><stop offset="1" stop-color="#ff2e88"/></linearGradient></defs>
      ${bars}</svg></div>`;
}

function renderPlaytime() {
  const name = (id) => (catalog.builds.find((b) => b.id === id) || {}).name || id;
  const total = Object.values(state.playtime).reduce((a, b) => a + b, 0);
  const plays = state.sessions.filter((s) => s.kind !== 'benchmark');
  const top = Object.entries(state.playtime).sort((a, b) => b[1] - a[1]);
  $('#pt').innerHTML = `<div class="stats">
      <div class="stat hl"><span class="label">Total</span><b>${fmtTime(total)}</b></div>
      <div class="stat"><span class="label">Sessions</span><b>${plays.length}</b></div>
      <div class="stat"><span class="label">Most played</span><b>${top.length ? esc(name(top[0][0])) : '—'}</b></div>
      <div class="stat"><span class="label">Longest session</span><b>${plays.length ? fmtTime(Math.max(...plays.map((s) => s.secs))) : '—'}</b></div>
    </div>
    ${playChart(state.sessions)}
    <table><tr><th>Build</th><th>Version</th><th>Started</th><th>Length</th><th>Frame rate</th></tr>
    ${state.sessions.slice(0, 50).map((s) => `<tr><td>${esc(name(s.id))}${s.kind === 'benchmark' ? ' <span class="badge">Measure</span>' : ''}</td><td>${esc(s.tag)}</td>
      <td>${new Date(s.start).toLocaleString()}</td><td>${fmtTime(s.secs)}</td>
      <td>${s.perf ? `${s.perf.medianFps} fps <span class="dim small">(low ${s.perf.lowFps})</span>` : '<span class="dim">—</span>'}</td></tr>`).join('')
      || '<tr><td colspan="5" class="dim">No sessions yet. Press Play on an installed build to start tracking.</td></tr>'}</table>`;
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

// Start once every renderer script has loaded (later files define functions used here).
window.addEventListener('DOMContentLoaded', async () => {
  state = await M.getState(); renderGameDir();
  M.scanHardware().then(renderSystem);
  catalog = await M.getCatalog();
  const dls = await M.downloads(); dlActive = Object.fromEntries(dls.active.map((x) => [x.id, x])); dlHistory = dls.history;
  renderBuilds(); renderDownloadsBadge();
  const prefs = await M.getSettings();
  if (prefs.global.checkUpdates) M.checkBuildUpdates(catalog.builds).then(async (u) => {
    state = await M.getState(); renderBuilds();
    const n = Object.keys(u).length; if (n) toast(`${n} installed build${n > 1 ? 's have' : ' has'} an update. See Downloads.`);
  }).catch(() => {});
  const u = await M.checkUpdate().catch(() => null);
  if (u) $('#version').textContent = `v${u.current}${u.dev ? ' (dev)' : ''}`;
  if (u && u.available) { const b = $('#updateBtn'); b.textContent = `Update to v${u.latest}`; b.classList.remove('hidden'); }
});

// ----- My system: readiness checks + recommended settings -----
const RES_LABEL = (r) => r ? r.replace('x', ' × ') : 'build default';
async function renderReadiness() {
  const r = await M.readiness().catch(() => null);
  if (!r) return;
  const icon = { pass: '✓', warn: '!', fail: '✕' };
  const fails = r.checks.filter((c) => c.status === 'fail').length, warns = r.checks.filter((c) => c.status === 'warn').length;
  const verdict = fails ? ['fail', `${fails} problem${fails > 1 ? 's' : ''} to fix`] : warns ? ['warn', `Ready, with ${warns} thing${warns > 1 ? 's' : ''} to watch`] : ['pass', 'Ready to play'];
  const rec = r.recommend;
  const box = document.getElementById('ready') || Object.assign(document.createElement('div'), { id: 'ready' });
  $('#sys').before(box);
  box.innerHTML = `<div class="ready-grid">
    <div class="ready-card"><div class="ready-head ${verdict[0]}"><span class="ready-dot">${icon[verdict[0]]}</span><b>${verdict[1]}</b></div>
      <ul class="checks">${r.checks.map((c) => `<li class="${c.status}"><span class="ck">${icon[c.status]}</span>
        <div><div class="ck-row"><b>${esc(c.label)}</b><span>${esc(c.value)}</span></div>${c.fix ? `<div class="ck-fix">${esc(c.fix)}</div>` : ''}</div></li>`).join('')}</ul></div>
    <div class="ready-card rec"><div class="label">Recommended for this PC</div>
      <div class="rec-main">${rec.console === 'series-s' ? 'Series S' : 'Series X'} · ${RES_LABEL(rec.resolution)}</div>
      <div class="rec-sub">Ray tracing ${rec.rayTracing ? 'on' : 'off'}${r.hw.display ? ` · your display is ${r.hw.display.width} × ${r.hw.display.height} at ${r.hw.display.hz} Hz` : ''}</div>
      <p class="dim small">${esc(rec.why)}</p>
      <button class="primary" id="applyRec">Apply to game settings</button>
      <div class="dim small">Resolution and ray tracing apply to builds that support them.</div></div>
  </div>`;
  $('#applyRec').onclick = async () => {
    await M.setSettings({ console: rec.console, resolution: rec.resolution, rayTracing: rec.rayTracing });
    toast('Recommended settings applied. Change them any time in Game settings.');
  };
}

// ----- Submit form: live repo lookup -----
(() => {
  const form = $('#submitForm'), box = $('#repoInfo');
  const input = form.querySelector('[name=repo]');
  let timer, seq = 0;
  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Turn "Name-1.2.3-win64.zip" into a version-agnostic pattern like ^Name-.*-win64\.zip$
  const toPattern = (name) => {
    let p = escRe(name);
    const dotted = p.replace(/v?\d+(?:\\.\d+)+[\w.-]*?(?=[-_.](?:win|linux|x64|amd64)|\\.(?:zip|exe|tar)|$)/i, '.*');
    // No dotted version: treat a trailing number like "build6" or "-17" before the extension as the version.
    p = dotted !== p ? dotted : p.replace(/(?<![0-9])(?<!x|win|amd|arm|x86_)(build|b|r|v)?\d+(?=\\.(?:zip|exe|7z|tar\\.gz)$)/i, '.*');
    return '^' + p + '$';
  };
  const fmt = (n) => n > 2 ** 20 ? `${(n / 2 ** 20).toFixed(0)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

  async function look() {
    let repo = input.value.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$|\/$/g, '').split('/').slice(0, 2).join('/');
    if (repo !== input.value.trim() && /^[\w.-]+\/[\w.-]+$/.test(repo)) input.value = repo;
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) { box.classList.add('hidden'); return; }
    const my = ++seq;
    box.classList.remove('hidden'); box.innerHTML = '<span class="dim">Looking up…</span>';
    const r = await M.lookupRepo(repo);
    if (my !== seq) return;
    if (r.error) { box.innerHTML = `<span class="bad">✕ ${esc(r.error)}</span>`; return; }
    const nameEl = form.querySelector('[name=name]'), descEl = form.querySelector('[name=description]');
    if (!nameEl.value) nameEl.value = r.name || '';
    if (!descEl.value && r.description) descEl.value = r.description.slice(0, 300);
    if (!r.release) { box.innerHTML = `<span class="warn">! ${esc(repo)} has no releases. The launcher can only list builds that publish one.</span>`; return; }
    const assets = r.release.assets;
    box.innerHTML = `<div><b>${esc(r.release.tag)}</b>${r.release.prerelease ? ' <span class="badge pending">Pre-release</span>' : ''}${r.archived ? ' <span class="badge fit-lo">Archived</span>' : ''}
      <span class="dim small"> · ★ ${r.stars} · pick the file players should download:</span></div>
      <div class="assets">${assets.length ? assets.map((a) => `<button type="button" class="asset" data-name="${esc(a.name)}">${esc(a.name)} <span>${fmt(a.size)}</span></button>`).join('') : '<span class="warn">This release has no files attached.</span>'}</div>`;
  }
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(look, 500); });
  input.addEventListener('blur', () => { clearTimeout(timer); look(); });
  box.addEventListener('click', (e) => {
    const b = e.target.closest('.asset'); if (!b) return;
    box.querySelectorAll('.asset').forEach((x) => x.classList.toggle('on', x === b));
    form.querySelector('[name=assetPattern]').value = toPattern(b.dataset.name);
    if (/\.exe$/i.test(b.dataset.name) && !form.querySelector('[name=win32]').value) form.querySelector('[name=win32]').value = b.dataset.name;
  });
})();

// ----- First-run guide: folder -> download -> play. Hidden once all three are done. -----
function renderOnboarding(rec) {
  const el = $('#onboard');
  const hasDir = !!state.gameDir;
  const installedIds = Object.keys(state.installed);
  const played = (state.sessions || []).some((s) => s.kind !== 'benchmark');
  if (hasDir && installedIds.length && played) { el.innerHTML = ''; return; }
  const target = installedIds.length ? catalog.builds.find((b) => b.id === installedIds[0]) : rec;
  const steps = [
    { done: hasDir, title: 'Choose your game files', body: 'Point the launcher at your own copy of the game.', btn: 'Choose folder', act: 'folder' },
    { done: installedIds.length > 0, title: 'Download a build', body: rec ? `We suggest ${esc(rec.name)} for your PC.` : 'Pick one from the library below.', btn: rec ? `Download ${esc(rec.name)}` : '', act: 'download' },
    { done: played, title: 'Play', body: 'Your playtime and frame rate are tracked automatically.', btn: target ? `Play ${esc(target.name)}` : '', act: 'play' },
  ];
  const current = steps.findIndex((s) => !s.done);
  el.innerHTML = `<div class="onboard"><div class="ob-head"><b>Get started</b><span class="dim small">${steps.filter((s) => s.done).length} of 3 done</span></div>
    <ol>${steps.map((s, i) => `<li class="${s.done ? 'done' : i === current ? 'now' : ''}"><span class="ob-n">${s.done ? '✓' : i + 1}</span>
      <div><b>${s.title}</b><div class="dim small">${s.body}</div>
      ${i === current && s.btn ? `<button class="primary sm" data-ob="${s.act}">${s.btn}</button>` : ''}</div></li>`).join('')}</ol></div>`;
  el.onclick = (e) => {
    const b = e.target.closest('[data-ob]'); if (!b) return;
    if (b.dataset.ob === 'folder') $('#pickGame').click();
    else if (b.dataset.ob === 'download' && rec) document.querySelector(`#builds [data-id="${CSS.escape(rec.id)}"] [data-a="install"]`)?.click();
    else if (b.dataset.ob === 'play' && target) document.querySelector(`#builds [data-id="${CSS.escape(target.id)}"] [data-a="launch"]`)?.click();
  };
}
