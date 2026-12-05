'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const listeners = new Map();

function on(channel, cb) {
  if (!listeners.has(channel)) {
    listeners.set(channel, []);
    ipcRenderer.on(channel, (evt, payload) => {
      listeners.get(channel).forEach((fn) => fn(payload));
    });
  }
  listeners.get(channel).push(cb);
}

contextBridge.exposeInMainWorld('petAPI', {
  init: () => ipcRenderer.invoke('pet:init'),
  move: (x, y) => ipcRenderer.send('pet:move', { x, y }),
  resize: (w, h, keepBottom = true) => ipcRenderer.send('pet:resize', { w, h, keepBottom }),
  bounds: () => ipcRenderer.invoke('pet:bounds'),
  cursor: () => ipcRenderer.invoke('pet:cursor'),
  workArea: () => ipcRenderer.invoke('pet:workArea'),
  displays: () => ipcRenderer.invoke('pet:displays'),
  awareness: () => ipcRenderer.invoke('pet:awareness'),
  nextDisplay: (dir) => ipcRenderer.invoke('pet:nextDisplay', dir),
  moveToDisplay: (id) => ipcRenderer.invoke('pet:moveToDisplay', id),
  peek: (side, ms) => ipcRenderer.invoke('pet:peek', side, ms),
  dragStart: () => ipcRenderer.send('pet:dragStart'),
  dragEnd: () => ipcRenderer.send('pet:dragEnd'),
  ignoreMouse: (ignore) => ipcRenderer.send('pet:ignoreMouse', ignore),
  contextMenu: () => ipcRenderer.send('pet:contextMenu'),
  savePosition: (x, y) => ipcRenderer.send('pet:savePosition', { x, y }),
  quit: () => ipcRenderer.send('pet:quit'),
  openFolder: () => ipcRenderer.send('pet:openFolder'),
  openSettings: () => ipcRenderer.send('pet:openSettings'),
  reportState: (state) => ipcRenderer.send('pet:state', state),
  loadImage: (file) => ipcRenderer.invoke('pet:asset', file),
  on
});
