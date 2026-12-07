// The only things the window may ask the app to do.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("app", {
  getState: () => ipcRenderer.invoke("get-state"),
  saveLogin: (login) => ipcRenderer.invoke("save-login", login),
  setPageBinding: (on) => ipcRenderer.invoke("set-page-binding", on),
  setProfile: (name) => ipcRenderer.invoke("set-profile", name),
  setKeyPort: (name) => ipcRenderer.invoke("set-key-port", name),
  setAutoStart: (on) => ipcRenderer.invoke("set-auto-start", on),
  openWeb: () => ipcRenderer.invoke("open-web"),
  retryNow: () => ipcRenderer.invoke("retry"),
  minimize: () => ipcRenderer.send("minimize"),
  hideToTray: () => ipcRenderer.send("hide"),
  fit: (height) => ipcRenderer.send("fit", height),
  onState: (listener) => ipcRenderer.on("state", (_e, state) => listener(state)),
  onStatus: (listener) => ipcRenderer.on("status", (_e, status) => listener(status)),
});
