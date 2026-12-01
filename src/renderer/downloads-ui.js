// Downloads page: available updates, the active queue, and history. Shares globals with app.js.
const ago = (t) => {
  if (!t) return '';
  const s = Math.round((Date.now() - new Date(t).getTime()) / 1000);
  return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`;
};
const buildOf = (id) => catalog.builds.find((b) => b.id === id);

function renderDownloadsBadge() {
  const active = Object.keys(dlActive).length;
  const upd = Object.keys(state.updates || {}).filter((id) => !dlActive[id]).length;
  const el = $('#countDownloads');
  el.textContent = active ? String(active) : upd ? `${upd} ↑` : '';
  el.classList.toggle('hot', !active && upd > 0);
  el.title = active ? `${active} downloading` : upd ? `${upd} update${upd > 1 ? 's' : ''} available` : '';
}

function renderDownloads() {
  const updates = Object.entries(state.updates || {}).map(([id, u]) => ({ id, ...(typeof u === 'object' ? u : { tag: u }) }))
    .filter((u) => buildOf(u.id) && !dlActive[u.id]);
  const active = Object.values(dlActive);
  const checked = state.updatesCheckedAt ? `Checked ${ago(state.updatesCheckedAt)}` : 'Not checked yet';

  const updHtml = updates.length ? updates.map((u) => {
    const b = buildOf(u.id);
    return `<li class="dl-row" data-id="${esc(u.id)}">
      <div class="dl-main"><b>${esc(b.name)}</b><div class="dim small">${esc(u.from || '?')} → <span class="upd">${esc(u.tag)}</span>${u.date ? ` · released ${ago(u.date)}` : ''}${u.size ? ` · ${mb(u.size)} MB` : ''}${u.source ? ' · new commits (builds from source)' : ''}</div></div>
      ${u.page ? `<button class="link small" data-a="notes" data-url="${esc(u.page)}">${u.source ? 'Commits' : "What's new"}</button>` : ''}
      <button class="primary sm" data-a="install" ${running[u.id] ? 'disabled title="Close the game first"' : ''}>Update</button></li>`;
  }).join('') : `<li class="dl-empty">All installed builds are up to date.</li>`;

  const actHtml = active.length ? active.map((it) => `<li class="dl-row" data-id="${esc(it.id)}">
      <div class="dl-main"><b>${esc(it.name)}</b><div class="dim small">${it.kind === 'update' ? 'Update' : 'Install'}${it.tag ? ' · ' + esc(it.tag) : ''}</div></div>
      <div class="actions" data-id="${esc(it.id)}">${dlControls(it)}</div></li>`).join('')
    : `<li class="dl-empty">Nothing downloading. Pick a build in the Library.</li>`;

  const icon = { done: '✓', failed: '✕', cancelled: '–' };
  const histHtml = dlHistory.length ? dlHistory.slice(0, 30).map((h) => `<li class="dl-row hist ${h.status}" data-id="${esc(h.id)}">
      <span class="h-ic">${icon[h.status] || '•'}</span>
      <div class="dl-main"><b>${esc(h.name)}</b><div class="dim small">${h.status === 'done' ? (h.kind === 'update' ? 'Updated' : 'Installed') : h.status === 'failed' ? 'Failed' : 'Cancelled'}${h.tag ? ' · ' + esc(h.tag) : ''}${h.total ? ` · ${mb(h.total)} MB` : ''}${h.secs ? ` · ${fmtTime(h.secs)}` : ''} · ${ago(h.endedAt)}</div>
        ${h.error ? `<div class="h-err">${esc(h.error)}</div>` : ''}</div>
      ${h.status !== 'done' && buildOf(h.id) ? `<button class="ghost sm" data-a="retry">Retry</button>` : ''}</li>`).join('')
    : `<li class="dl-empty">No downloads yet.</li>`;

  $('#dlView').innerHTML = `
    <section class="dl-sec"><div class="dl-head"><h2>Updates${updates.length ? ` <span class="count hot">${updates.length}</span>` : ''}</h2>
      <span class="dim small">${checked}</span><span class="grow"></span>
      <button class="ghost sm" id="dlCheck">Check now</button>${updates.length > 1 ? '<button class="primary sm" id="dlUpdAll">Update all</button>' : ''}</div>
      <ul class="dl-list">${updHtml}</ul></section>
    <section class="dl-sec"><div class="dl-head"><h2>Downloading${active.length ? ` <span class="count">${active.length}</span>` : ''}</h2><span class="dim small">Two at a time. Paused downloads resume where they stopped.</span></div>
      <ul class="dl-list">${actHtml}</ul></section>
    <section class="dl-sec"><div class="dl-head"><h2>History</h2><span class="grow"></span>${dlHistory.length ? '<button class="link small" id="dlClear">Clear</button>' : ''}</div>
      <ul class="dl-list">${histHtml}</ul></section>`;
}

$('#dlView').addEventListener('click', async (e) => {
  if (e.target.id === 'dlCheck') {
    e.target.disabled = true; e.target.textContent = 'Checking…';
    await M.checkBuildUpdates(catalog.builds).catch(() => {});
    state = await M.getState(); renderDownloads(); renderDownloadsBadge(); renderBuilds(); return;
  }
  if (e.target.id === 'dlUpdAll') {
    for (const id of Object.keys(state.updates || {})) { const b = buildOf(id); if (b && !running[id] && !dlActive[id]) queueInstall(b); }
    return;
  }
  if (e.target.id === 'dlClear') { await M.clearDownloads(); dlHistory = []; renderDownloads(); return; }
  const btn = e.target.closest('[data-a]'); if (!btn) return;
  const id = btn.closest('[data-id]').dataset.id;
  const a = btn.dataset.a;
  if (a === 'notes') return M.openExternal(btn.dataset.url);
  if (a === 'retry') { const b = buildOf(id); if (b) queueInstall(b); return; }
  if (a === 'install') { const b = buildOf(id); if (b) queueInstall(b); return; }
  if (a === 'pause') return M.pauseDownload(id);
  if (a === 'resume') return M.resumeDownload(id);
  if (a === 'cancel') return M.cancelInstall(id);
});
document.querySelector('.nav[data-view="downloads"]').addEventListener('click', renderDownloads);
