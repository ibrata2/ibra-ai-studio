const { contextBridge, ipcRenderer } = require('electron');

const inv = (ch) => (...a) => ipcRenderer.invoke(ch, ...a);
const on = (ch) => (fn) => { const l = (_e, d) => fn(d); ipcRenderer.on(ch, l); return () => ipcRenderer.removeListener(ch, l); };

contextBridge.exposeInMainWorld('ibra', {
  info: inv('app:info'), hw: inv('hw:get'),
  getSettings: inv('settings:get'), setSettings: inv('settings:set'),
  disks: inv('disks:list'), chooseFolder: inv('folder:choose'), moveModels: inv('models:move'),
  models: inv('models:list'), download: inv('models:download'), cancelDownload: inv('models:cancel'), deleteModel: inv('models:delete'),
  importModel: inv('models:import'), removeCustom: inv('models:removeCustom'), removeLora: inv('models:removeLora'),
  engineStatus: inv('engine:status'), engineSetup: inv('engine:setup'), engineStart: inv('engine:start'),
  engineRestart: inv('engine:restart'), engineLog: inv('engine:log'),
  galleryList: inv('gallery:list'), galleryAdd: inv('gallery:add'), galleryUpdate: inv('gallery:update'), galleryRemove: inv('gallery:remove'),
  openImage: inv('file:openImage'), saveAs: inv('file:saveAs'), writeDataUrl: inv('file:writeDataUrl'), copyFile: inv('file:copy'),
  showItem: inv('shell:show'), openPath: inv('shell:open'), openExternal: inv('shell:external'),
  onEngine: on('engine:state'), onSetup: on('engine:setup-progress'),
  onDl: on('dl:progress'), onDlDone: on('dl:done'), onDlError: on('dl:error'), onDlCancel: on('dl:cancelled'),
  onBusy: on('busy'), onTheme: on('theme:changed')
});
