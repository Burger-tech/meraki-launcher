// Keyboard shortcuts. Ignored while typing in a field or when a dialog is open.
const VIEWS = ['library', 'downloads', 'playtime', 'system', 'settings', 'submit'];
const typing = (el) => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
const dialogOpen = () => [...document.querySelectorAll('.modal')].some((m) => !m.classList.contains('hidden'));

function goView(view) {
  const nav = document.querySelector(`.nav[data-view="${view}"]:not([data-filter])`);
  if (nav) nav.click();
}

document.addEventListener('keydown', (e) => {
  if (dialogOpen()) return;
  const mod = e.ctrlKey || e.metaKey;
  // Ctrl+F or / : search the library
  if ((mod && e.key.toLowerCase() === 'f') || (e.key === '/' && !typing(e.target))) {
    e.preventDefault(); goView('library'); const s = $('#search'); s.focus(); s.select(); return;
  }
  // Ctrl+1..5 : switch views
  if (mod && /^[1-6]$/.test(e.key)) { e.preventDefault(); goView(VIEWS[+e.key - 1]); return; }
  // Ctrl+R : refresh catalog and installed-build updates
  if (mod && !e.shiftKey && e.key.toLowerCase() === 'r') {
    e.preventDefault();
    M.getCatalog().then(async (c) => { catalog = c; state = await M.getState(); renderBuilds(); toast('Library refreshed', 1500); });
    return;
  }
  // Ctrl+Shift+R : report a problem (prefilled after a crash)
  if (mod && e.shiftKey && e.key.toLowerCase() === 'r') { e.preventDefault(); openReport(lastCrash || {}); return; }
  // Escape in search clears it
  if (e.key === 'Escape' && e.target.id === 'search' && e.target.value) { e.target.value = ''; e.target.dispatchEvent(new Event('input')); }
  // Enter on the featured panel plays it
  if (e.key === 'Enter' && !typing(e.target) && e.target === document.body) {
    const play = document.querySelector('#featured [data-a="launch"], #continue [data-a="launch"]');
    if (play) play.click();
  }
});

// Show shortcuts on the search box tooltip.
$('#search').title = 'Search (Ctrl+F or /). Views: Ctrl+1 Library, Ctrl+2 Downloads, Ctrl+3 Playtime, Ctrl+4 My system, Ctrl+5 Game settings, Ctrl+6 Submit. Ctrl+R refreshes.';
