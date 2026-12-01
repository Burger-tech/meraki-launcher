const { contextBridge, ipcRenderer } = require('electron');
const call = (ch) => (...a) => ipcRenderer.invoke(ch, ...a);

contextBridge.exposeInMainWorld('meraki', {
  scanHardware: call('hw:scan'),
  getState: call('state:get'),
  getCatalog: call('catalog:get'),
  pickGameDir: call('game:pick'),
  install: call('build:install'),
  uninstall: call('build:uninstall'),
  launch: call('build:launch'),
  submit: call('build:submit'),
  stop: call('build:stop'),
  checkBuildUpdates: call('build:checkUpdates'),
  openPath: call('open:path'),
  logsDir: call('logs:dir'),
  platform: process.platform,
  openExternal: call('open:external'),
  winCtl: call('win:ctl'),
  checkUpdate: call('update:check'),
  applyUpdate: call('update:apply'),
  onProgress: (fn) => ipcRenderer.on('progress', (_e, d) => fn(d)),
  onRunning: (fn) => ipcRenderer.on('running', (_e, d) => fn(d)),
});
