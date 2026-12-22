const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld(
  'desktopAPI',
  Object.freeze({
    isDesktop: true,
    quit: () => ipcRenderer.send('app:quit'),
    toggleFullscreen: () => ipcRenderer.invoke('app:toggle-fullscreen'),
    isFullscreen: () => ipcRenderer.invoke('app:is-fullscreen'),
    minimize: () => ipcRenderer.send('app:minimize'),
    getVersion: () => ipcRenderer.invoke('app:get-version'),
    checkForUpdates: () => ipcRenderer.invoke('app:check-updates'),
    startUpdate: () => ipcRenderer.invoke('app:start-update'),
    onFullscreenChange: (callback) => {
      if (typeof callback !== 'function') return () => {};
      const listener = (_event, isFullscreen) => callback(Boolean(isFullscreen));
      ipcRenderer.on('app:fullscreen-changed', listener);
      return () => ipcRenderer.removeListener('app:fullscreen-changed', listener);
    },
    onUpdateStatus: (callback) => {
      if (typeof callback !== 'function') return () => {};
      const listener = (_event, payload) => callback(payload);
      ipcRenderer.on('app:update-status', listener);
      return () => ipcRenderer.removeListener('app:update-status', listener);
    },
  })
);
