// Pont sécurisé entre l'interface et le système (fichiers, ffmpeg, écrans)
const { contextBridge, ipcRenderer } = require('electron');

const on = (ch) => (cb) => { const f = (e, d) => cb(d); ipcRenderer.on(ch, f); return () => ipcRenderer.removeListener(ch, f); };

contextBridge.exposeInMainWorld('hc', {
  info: () => ipcRenderer.invoke('app:info'),
  update: { status: () => ipcRenderer.invoke('update:status'), install: () => ipcRenderer.invoke('update:install'), onStatus: on('update:status') },
  settings: { get: () => ipcRenderer.invoke('settings:get'), set: (p) => ipcRenderer.invoke('settings:set', p) },
  secret: { set: (n, v) => ipcRenderer.invoke('secret:set', n, v), has: (n) => ipcRenderer.invoke('secret:has', n) },
  pickFolder: (t) => ipcRenderer.invoke('dialog:folder', t),
  pickFile: (f) => ipcRenderer.invoke('dialog:file', f),
  openPath: (p) => ipcRenderer.invoke('shell:open', p),
  dataUrl: (p) => ipcRenderer.invoke('file:dataurl', p),
  preset: { save: (n, j) => ipcRenderer.invoke('preset:save', n, j), open: () => ipcRenderer.invoke('preset:open') },
  openExternal: (u) => ipcRenderer.invoke('shell:external', u),
  drives: () => ipcRenderer.invoke('drives:list'),
  offload: {
    scan: (s) => ipcRenderer.invoke('offload:scan', s),
    start: (o) => ipcRenderer.invoke('offload:start', o),
    cancel: () => ipcRenderer.invoke('offload:cancel'),
    eject: (r) => ipcRenderer.invoke('offload:eject', r),
    onProgress: on('offload:progress'),
  },
  capture: { sources: () => ipcRenderer.invoke('capture:sources'), prepare: (id, a) => ipcRenderer.invoke('capture:prepare', id, a) },
  stream: {
    encoders: () => ipcRenderer.invoke('stream:encoders'),
    start: (id, o) => ipcRenderer.invoke('stream:start', id, o),
    chunk: (id, buf) => ipcRenderer.send('stream:chunk', id, buf),
    stop: (id) => ipcRenderer.invoke('stream:stop', id),
    onStats: on('stream:stats'),
    onExit: on('stream:exit'),
  },
  edit: {
    probe: (f) => ipcRenderer.invoke('edit:probe', f),
    analyze: (o) => ipcRenderer.invoke('edit:analyze', o),
    cached: (d) => ipcRenderer.invoke('edit:cached', d),
    render: (o) => ipcRenderer.invoke('edit:render', o),
    cancel: () => ipcRenderer.invoke('edit:cancel'),
    pickVideo: () => ipcRenderer.invoke('edit:pickVideo'),
    recent: (d) => ipcRenderer.invoke('edit:recent', d),
    onProgress: on('edit:progress'),
  },
  media: { ask: () => ipcRenderer.invoke('media:ask'), privacy: (w) => ipcRenderer.invoke('mac:privacy', w) },
  screens: () => ipcRenderer.invoke('screens:list'),
  prompter: {
    open: (id) => ipcRenderer.invoke('prompter:open', id),
    close: () => ipcRenderer.invoke('prompter:close'),
    state: (s) => ipcRenderer.send('prompter:state', s),
    cmd: (c) => ipcRenderer.send('prompter:cmd', c),
    pos: (p) => ipcRenderer.send('prompter:pos', p),
    ready: () => ipcRenderer.send('prompter:ready'),
    onState: on('prompter:state'),
    onCmd: on('prompter:cmd'),
    onPos: on('prompter:pos'),
    onReady: on('prompter:ready'),
    onClosed: on('prompter:closed'),
  },
});
