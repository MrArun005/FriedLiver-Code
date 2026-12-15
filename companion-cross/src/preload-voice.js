const { contextBridge, ipcRenderer } = require('electron');

// The voice panel's only bridge: what is heard and what happened to it in, typed words and closing out.
contextBridge.exposeInMainWorld('voice', {
  onState: (fn) => ipcRenderer.on('voice:state', (_e, state) => fn(state)),
  state: () => ipcRenderer.invoke('voice:state'),
  size: (height) => ipcRenderer.send('voice:size', height),
  // It arrives without taking the keyboard; a click in the typing field asks for it.
  focus: () => ipcRenderer.send('voice:focus'),
  type: (text) => ipcRenderer.send('voice:type', text),
  // ✕ or Esc: stop listening and drop what was not sent. The mic: that's all, send it.
  close: () => ipcRenderer.send('voice:close'),
  finish: () => ipcRenderer.send('voice:finish'),
});
