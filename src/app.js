// The desktop app: a small settings window and a tray icon around the core.
import { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage, safeStorage, shell } from "electron";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createCore } from "./core.js";
import { loadSettings, saveSettings, loadSession, saveSession } from "./store.js";
import { startWeb } from "./web.js";
import { createLog } from "./log.js";
import {
  addProfile, copyProfile, renameProfile, deleteProfile, selectProfile,
  setKey, setDimLevel, exportProfile, importProfile,
} from "./profiles.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const FIRST_PROFILE = "預設";
// Port of the 自訂網頁. Kept above 15000 on purpose: on this kind of PC Windows
// hands out random blocks of ports between 1024 and 15000 to Hyper-V/WSL at every
// boot, and a port inside a block cannot be opened. Another free port is used
// only if some other program already has this one.
const WEB_PORT = 24802;
const STATUS_TEXT = { connecting: "連線中", connected: "已連線", error: "連不上" };

let settings; // in memory the password is plain text; on disk it is encrypted
let settingsFile;
let core;
let web = null;
let log = () => {};
let logFile;
let lastStatusLine = "";
let shippedProfile; // what a new 配置 starts as
let win = null;
let tray = null;
let quitting = false;
let notice = null; // a problem to show in the window, e.g. an unreadable settings file

/** What a first start begins with: the shipped 配置, and the login from stage 1 if it is still there. */
function firstSettings() {
  const readJson = (name) => JSON.parse(readFileSync(path.join(here, "..", name), "utf8"));
  const { pageBinding, ...profile } = readJson("config.json");
  shippedProfile = profile;
  const old = existsSync(path.join(here, "..", "login.json")) ? readJson("login.json") : {};
  return {
    login: { host: old.host ?? "127.0.0.1", username: old.username ?? "", password: old.password ?? "" },
    pageBinding,
    autoStart: false,
    activeProfile: FIRST_PROFILE,
    profiles: { [FIRST_PROFILE]: profile },
  };
}

async function save() {
  const password = await safeStorage.isAsyncEncryptionAvailable()
    ? { enc: (await safeStorage.encryptStringAsync(settings.login.password)).toString("base64") }
    : settings.login.password;
  saveSettings(settingsFile, { ...settings, login: { ...settings.login, password } });
}

async function load() {
  const loaded = loadSettings(settingsFile, firstSettings());
  settings = loaded.settings;
  notice = loaded.problem;
  const stored = settings.login.password;
  if (typeof stored === "object") {
    const { result } = await safeStorage.decryptStringAsync(Buffer.from(stored.enc, "base64"));
    settings.login = { ...settings.login, password: result };
  }
  if (!settings.profiles[settings.activeProfile]) settings.activeProfile = Object.keys(settings.profiles)[0];
}

const coreConfig = () => ({ pageBinding: settings.pageBinding, ...settings.profiles[settings.activeProfile] });

/** Everything the window shows. The password itself never leaves this process. */
const windowState = () => ({
  login: { host: settings.login.host, username: settings.login.username, hasPassword: settings.login.password !== "" },
  pageBinding: settings.pageBinding,
  autoStart: settings.autoStart,
  activeProfile: settings.activeProfile,
  profileNames: Object.keys(settings.profiles),
  status: core.status,
  webUrl: web?.url ?? null,
  notice,
});

/** Everything the 自訂網頁 shows besides the live APC picture. */
const webState = () => ({
  activeProfile: settings.activeProfile,
  profileNames: Object.keys(settings.profiles),
  profile: settings.profiles[settings.activeProfile],
  pageBinding: settings.pageBinding,
  status: core.status,
});

/** Save, apply to the APC at once, and refresh every open view. */
async function settingsChanged() {
  await save();
  core.setConfig(coreConfig());
  win?.webContents.send("state", windowState());
  web?.broadcast();
}

const ACTIONS = {
  select: (a) => selectProfile(settings, a.name),
  create: (a) => addProfile(settings, a.name, shippedProfile),
  copy: (a) => copyProfile(settings, a.from, a.name),
  rename: (a) => renameProfile(settings, a.from, a.name),
  delete: (a) => deleteProfile(settings, a.name),
  setKey: (a) => setKey(settings, a.name, a.area, a.index, a.key),
  setDimLevel: (a) => setDimLevel(settings, a.name, a.level),
  import: (a) => importProfile(settings, a.text),
};

/** A change asked for by the 自訂網頁. Throws with a message for the user when it is not allowed. */
async function act(action) {
  const run = ACTIONS[action?.action];
  if (!run) throw new Error("不認得的操作");
  const result = run(action);
  log(`配置變更：${action.action}${action.name ? `「${action.name}」` : ""}`);
  await settingsChanged();
  return result;
}

const openWeb = () => web && shell.openExternal(web.url);

function showWindow() {
  if (win) {
    win.show();
    return win.focus();
  }
  win = new BrowserWindow({
    width: 380,
    height: 700,
    useContentSize: true,
    resizable: false,
    maximizable: false,
    autoHideMenuBar: true,
    title: "MA2 APC 外掛",
    webPreferences: { preload: path.join(here, "window", "preload.cjs") },
  });
  win.loadFile(path.join(here, "window", "index.html"));
  // Closing only hides: the app keeps running in the tray.
  win.on("close", (e) => {
    if (quitting) return;
    e.preventDefault();
    win.hide();
  });
  win.on("closed", () => { win = null; });
}

function trayIcon() {
  // A plain 16x16 square in the page-key purple (BGRA); replaced when the design supplies an icon.
  const pixels = Buffer.alloc(16 * 16 * 4);
  for (let i = 0; i < pixels.length; i += 4) pixels.set([255, 0, 140, 255], i);
  return nativeImage.createFromBitmap(pixels, { width: 16, height: 16 });
}

function onStatus(status) {
  const line = `grandMA2：${status.maMessage ?? STATUS_TEXT[status.ma]}｜APC：${status.apc ? "已連線" : "找不到"}`;
  if (line !== lastStatusLine) log(line);
  lastStatusLine = line;
  win?.webContents.send("status", status);
  web?.broadcast();
  tray?.setToolTip(`MA2 APC 外掛\ngrandMA2：${STATUS_TEXT[status.ma]}\nAPC：${status.apc ? "已連線" : "找不到"}`);
}

function quit() {
  quitting = true;
  log("結束");
  core.close();
  web?.close();
  setTimeout(() => app.exit(0), 250); // let the lights-off and logout messages go out
}

function applyAutoStart() {
  app.setLoginItemSettings({
    openAtLogin: settings.autoStart,
    path: process.execPath,
    args: app.isPackaged ? [] : [app.getAppPath()],
  });
}

async function start() {
  app.on("second-instance", showWindow);
  app.on("window-all-closed", () => {}); // stay alive in the tray
  // Any other way of quitting (Windows shutting down, app.quit) also turns the lights off.
  app.on("before-quit", (e) => {
    if (quitting) return;
    e.preventDefault();
    quit();
  });
  await app.whenReady();

  logFile = path.join(app.getPath("userData"), "log.txt");
  log = createLog(logFile);
  log(`啟動 ${app.getVersion()}`);
  settingsFile = path.join(app.getPath("userData"), "settings.json");
  await load();
  if (notice) log(notice);
  const sessionFile = path.join(app.getPath("userData"), "session.json");
  core = createCore({
    login: settings.login,
    config: coreConfig(),
    onStatus,
    session: loadSession(sessionFile),
    onSession: (id) => saveSession(sessionFile, id),
  });

  ipcMain.handle("get-state", windowState);
  ipcMain.handle("save-login", async (_e, { host, username, password }) => {
    // An empty password field means "keep the one already saved".
    settings.login = { host: host.trim() || "127.0.0.1", username: username.trim(), password: password || settings.login.password };
    await save();
    log(`登入設定已更新：${settings.login.username}@${settings.login.host}`);
    core.setLogin(settings.login);
    return windowState();
  });
  ipcMain.handle("set-page-binding", async (_e, on) => {
    settings.pageBinding = Boolean(on);
    log(`頁碼綁定：${settings.pageBinding ? "開" : "關"}`);
    await settingsChanged();
    return windowState();
  });
  ipcMain.handle("set-profile", async (_e, name) => {
    if (settings.profiles[name]) {
      selectProfile(settings, name);
      await settingsChanged();
    }
    return windowState();
  });
  ipcMain.handle("set-auto-start", async (_e, on) => {
    settings.autoStart = Boolean(on);
    await save();
    applyAutoStart();
    return windowState();
  });

  ipcMain.handle("open-web", openWeb);
  web = await startWeb({
    port: WEB_PORT,
    getState: webState,
    getLive: () => core.snapshot(),
    act,
    exportFile: (name) => ({ filename: `${name}.配置.json`, text: exportProfile(settings, name) }),
  });

  log(`自訂網頁：${web.url}`);

  tray = new Tray(trayIcon());
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "開啟視窗", click: showWindow },
    { label: "開啟自訂網頁", click: openWeb },
    { label: "開啟紀錄檔", click: () => shell.openPath(logFile) },
    { type: "separator" },
    { label: "結束", click: quit },
  ]));
  tray.on("click", showWindow);
  onStatus(core.status);
  showWindow();
}

// A crash must still log out: grandMA2 allows only a few remote sessions, and one
// left behind stays taken until onPC is restarted.
process.on("uncaughtException", (e) => {
  console.error(e);
  log(`程式錯誤：${e?.stack ?? e}`);
  if (core && !quitting) quit();
  else app.exit(1);
});

// A second copy would fight the first one for the APC.
if (app.requestSingleInstanceLock()) start();
else app.quit();
