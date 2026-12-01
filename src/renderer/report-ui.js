// Report a problem: form, live preview, and hand-off to a prefilled GitHub issue.
const rf = () => $('#reportForm');
function reportData() {
  const f = new FormData(rf());
  const id = f.get('buildId') || '';
  const b = id && catalog.builds.find((x) => x.id === id);
  return { kind: f.get('kind'), title: (f.get('title') || '').trim(), description: (f.get('description') || '').trim(), steps: (f.get('steps') || '').trim(),
    buildId: id || null, buildName: b ? b.name : null, includeSystem: !!f.get('includeSystem'), includeLog: !!f.get('includeLog') && !!id };
}
function fillBuilds(selected) {
  const sel = rf().querySelector('[name=buildId]');
  const installed = catalog.builds.filter((b) => state.installed[b.id]);
  const others = catalog.builds.filter((b) => !state.installed[b.id]);
  const opt = (b) => `<option value="${esc(b.id)}" ${b.id === selected ? 'selected' : ''}>${esc(b.name)}</option>`;
  sel.innerHTML = '<option value="">Not about a specific build</option>' +
    (installed.length ? `<optgroup label="Installed">${installed.map(opt).join('')}</optgroup>` : '') + `<optgroup label="Other builds">${others.map(opt).join('')}</optgroup>`;
}
function syncReportForm() {
  const d = reportData();
  const logBox = rf().querySelector('[name=includeLog]');
  const hasLog = d.buildId && (state.lastLog || {})[d.buildId];
  logBox.disabled = !hasLog;
  logBox.closest('label').title = hasLog ? '' : 'Only available for builds you have played';
  rf().querySelector('.opt-steps').style.display = d.kind === 'idea' ? 'none' : '';
}
let prevT;
async function updatePreview() {
  if (!rf().querySelector('.rep-preview').open) return;
  clearTimeout(prevT);
  prevT = setTimeout(async () => {
    const p = await M.previewReport(reportData());
    $('#reportPreview').textContent = `${p.title}\n\n${p.body}`;
  }, 250);
}
function openReport(prefill = {}) {
  document.querySelector('.nav[data-view="report"]').click();
  fillBuilds(prefill.buildId);
  if (prefill.kind) rf().querySelector(`[name=kind][value=${prefill.kind}]`).checked = true;
  if (prefill.title && !rf().querySelector('[name=title]').value) rf().querySelector('[name=title]').value = prefill.title;
  syncReportForm(); updatePreview();
  rf().querySelector(prefill.title ? '[name=description]' : '[name=title]').focus();
}
document.querySelector('.nav[data-view="report"]').addEventListener('click', () => { if (!rf().querySelector('[name=buildId]').options.length || rf().querySelector('[name=buildId]').options.length < 2) fillBuilds(); syncReportForm(); });
rf().addEventListener('change', () => { syncReportForm(); updatePreview(); });
rf().addEventListener('input', updatePreview);
rf().querySelector('.rep-preview').addEventListener('toggle', updatePreview);
rf().addEventListener('submit', async (e) => {
  e.preventDefault();
  const d = reportData();
  if (!d.title || !d.description) return;
  const r = await M.sendReport(d);
  $('#reportMsg').textContent = r.viaClipboard
    ? 'Opened GitHub. The report was too long for a link, so it is in your clipboard: paste it into the issue (Ctrl+V).'
    : r.logTrimmed ? 'Opened GitHub with the report. The log was shortened to fit; the full report is also in your clipboard.'
    : 'Opened GitHub with your report filled in. Review it and press Submit new issue.';
  toast('Report opened in your browser');
});
