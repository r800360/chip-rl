const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('chipRlDesktop', {
  saveTrace: (name, contents) => ipcRenderer.invoke('studio:save-trace', name, contents),
});
