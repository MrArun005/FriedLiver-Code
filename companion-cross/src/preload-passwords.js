const { contextBridge, ipcRenderer } = require('electron');

// The passwords window's only bridge: the vault, and nothing else. The main process also checks that each
// vault call comes from this window, so no other page can reach it even if something exposed it.
contextBridge.exposeInMainWorld('companion', {
  vault: {
    available: () => ipcRenderer.invoke('vault:available'),
    list: () => ipcRenderer.invoke('vault:list'),
    add: (entry) => ipcRenderer.invoke('vault:add', entry),
    remove: (id) => ipcRenderer.invoke('vault:remove', id),
    copy: (id) => ipcRenderer.invoke('vault:copy', id),
  },
});
