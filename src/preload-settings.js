'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('settingsAPI', {
  get: () => ipcRenderer.invoke('settings:get'),
  update: (patch) => ipcRenderer.send('settings:update', patch),
  preview: (action) => ipcRenderer.send('settings:preview', action),
  reset: () => ipcRenderer.send('settings:reset'),
  close: () => ipcRenderer.send('settings:close'),
  simulate: (patch) => ipcRenderer.invoke('settings:simulate', patch),
  discord: (action) => ipcRenderer.invoke('settings:discord', action),

  // runtime / actions
  runtime: () => ipcRenderer.invoke('settings:runtime'),
  setVisible: (visible) => ipcRenderer.send('settings:visibility', !!visible),
  setPaused: (paused) => ipcRenderer.invoke('settings:pause', paused),
  sfx: (name) => ipcRenderer.send('settings:sfx', name),
  asset: (file) => ipcRenderer.invoke('pet:asset', file),
  moveToDisplay: (id) => ipcRenderer.invoke('pet:moveToDisplay', id),
  centerPet: () => ipcRenderer.invoke('pet:center'),

  // files / packs
  openFolder: (which) => ipcRenderer.send('settings:openFolder', which),
  exportSettings: () => ipcRenderer.invoke('settings:export'),
  importSettings: () => ipcRenderer.invoke('settings:import'),
  reloadCharacters: () => ipcRenderer.invoke('characters:reload'),
  importSkin: () => ipcRenderer.invoke('skin:import'),

  onChange: (cb) => ipcRenderer.on('settings:changed', (e, s) => cb(s)),
  onAwareness: (cb) => ipcRenderer.on('settings:awareness', (e, s) => cb(s)),
  onDiscord: (cb) => ipcRenderer.on('settings:discord', (e, s) => cb(s)),
  onSkinProgress: (cb) => ipcRenderer.on('settings:skin-progress', (e, p) => cb(p))
});
