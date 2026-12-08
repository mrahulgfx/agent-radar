const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("radar", {
  focus: (target) => ipcRenderer.invoke("focus-agent", target),
  hide: () => ipcRenderer.send("hide"),
  resize: (height) => ipcRenderer.send("resize", height),
});
