'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

const listeners = new Map();

function subscribe(channel, callback) {
  if (typeof callback !== 'function') return () => {};
  const wrapped = (_event, payload) => callback(payload);
  listeners.set(callback, wrapped);
  ipcRenderer.on(channel, wrapped);
  return () => {
    ipcRenderer.removeListener(channel, wrapped);
    listeners.delete(callback);
  };
}

contextBridge.exposeInMainWorld('vimcanvas', Object.freeze({
  desktop: (action, payload) => ipcRenderer.invoke('desktop:action', action, payload),
  openDroppedFiles: files => ipcRenderer.invoke('desktop:action', 'open-paths', Array.from(files).map(file => webUtils.getPathForFile(file)).filter(Boolean)),
  onDesktopState: callback => subscribe('desktop:state', callback),
  onBackendReset: callback => subscribe('desktop:reset', callback),
  onImagesChanged: callback => subscribe('desktop:invalidate-images', callback),
  onEditAction: callback => subscribe('desktop:edit', callback),
  platform: process.platform,
  testMode: process.env.VIMCANVAS_TEST_MODE === '1',
  input: (keys) => ipcRenderer.send('nvim:input', String(keys)),
  resize: (columns, rows) => ipcRenderer.send('nvim:resize', { columns, rows }),
  mouse: (payload) => ipcRenderer.send('nvim:mouse', payload),
  refreshBuffer: () => ipcRenderer.invoke('nvim:refresh-buffer'),
  loadImage: (payload) => ipcRenderer.invoke('nvim:load-image', payload),
  setImageLayout: (payload) => ipcRenderer.invoke('nvim:image-layout', payload),
  setPreviewLayout: (payload) => ipcRenderer.invoke('nvim:preview-layout', payload),
  onRedraw: (callback) => subscribe('nvim:redraw', callback),
  onBuffer: (callback) => subscribe('nvim:buffer', callback),
  onStatus: (callback) => subscribe('nvim:status', callback),
  onZoom: (callback) => subscribe('ui:zoom', callback),
}));
