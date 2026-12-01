// Renders the launcher UI offscreen with mock data and saves PNGs, without showing a window.
//   npx electron scripts/ui-snapshot.js <outDir>
const { app, BrowserWindow } = require('electron');
const fs = require('fs'); const path = require('path');
const out = path.resolve(process.argv[2] || 'snapshots');

// Each shot: a script run in the page after load, then a capture.
const SHOTS = [
  ['library', ''],
  ['library-scrolled', "document.querySelector('main').scrollTop = 520"],
  ['card-menu', "document.querySelector('.card [data-a=menu]')?.click()"],
  ['playtime', "document.querySelector('.nav[data-view=playtime]').click()"],
  ['settings', "document.querySelector('.nav[data-view=settings]').click()"],
  ['build-settings', "openBuildSettings(catalog.builds.find(b => b.id === 'victory-hydra'))"],
  ['system', "document.querySelector('.nav[data-view=system]').click()"],
  ['narrow', '', { width: 980, height: 700 }],
  ['downloading', "document.querySelector('main').scrollTop = 900"],
  ['downloads', "document.querySelector('.nav[data-view=downloads]').click()"],
  ['report', "openReport({ kind: 'build', buildId: 'victory', title: 'VIctory runtime stopped: Exited after 12s with code 1' }); document.querySelector('[name=description]').value = 'Black screen then it closes.'"],
  ['amd-settings', "openBuildSettings(catalog.builds.find(b => b.id === 'victory-amd')); setTimeout(() => { document.querySelector('#ovEnabled').checked = true; document.querySelector('#ovEnabled').dispatchEvent(new Event('change')); document.querySelector('.sheet').scrollTop = 99999 }, 300)"],
  ['consent', 'showConsent()'],
  ['submit', "document.querySelector('.nav[data-view=submit]').click(); const i = document.querySelector('[name=repo]'); i.value = 'https://github.com/ZigZagBoi1/ScarlettPort'; i.dispatchEvent(new Event('blur')); setTimeout(() => document.querySelector('.asset') && document.querySelector('.asset').click(), 300)"],
  ['keys-search', "document.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true })); document.querySelector('#search').value = 'amd'; document.querySelector('#search').dispatchEvent(new Event('input'))"],
  ['settings-privacy', "document.querySelector('.nav[data-view=settings]').click(); setTimeout(() => document.querySelector('main').scrollTop = 99999, 300)"],
];

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  fs.mkdirSync(out, { recursive: true });
  const page = path.join(__dirname, '..', 'src', 'renderer', 'index.html');
  const w = new BrowserWindow({ width: 1240, height: 780, show: false, frame: false, webPreferences: { offscreen: true, preload: path.join(__dirname, 'ui-mock-preload.js'), contextIsolation: true, sandbox: false } });
  let errors = [];
  w.webContents.on('console-message', (_e, level, msg) => { if (level >= 2) errors.push(msg); });
  for (const [name, js, size = { width: 1240, height: 780 }] of SHOTS) {
    errors = [];
    w.setContentSize(size.width, size.height);
    await w.loadFile(page).catch(async () => { await new Promise((r) => setTimeout(r, 300)); await w.loadFile(page); });
    await new Promise((r) => setTimeout(r, 800));
    if (js) await w.webContents.executeJavaScript(js + ';0');
    await new Promise((r) => setTimeout(r, 500));
    const img = await w.webContents.capturePage();
    fs.writeFileSync(path.join(out, name + '.png'), img.toPNG());
    console.log(`${name}.png${errors.length ? '  ERRORS: ' + errors.join(' | ') : ''}`);
  }
  app.quit();
});
