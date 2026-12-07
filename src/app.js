// The desktop app: a small settings window and a tray icon around the core.
import { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage, safeStorage, screen, shell } from "electron";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createCore } from "./core.js";
import { RETRY_MS } from "./ma.js";
import { loadSettings, saveSettings, loadSession, saveSession, keepDeleted } from "./store.js";
import { startWeb } from "./web.js";
import { createLog } from "./log.js";
import { HARDKEYS } from "./hardkeys.js";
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
const WINDOW_WIDTH = 380; // the design's width, before WINDOW_ZOOM
const WINDOW_ZOOM = 0.85;
const WINDOW_GAP = 12; // between the window and the screen edges
// Tray icon colours, from the design tokens in src/ui/ma2apc.css.
const ICON_RGB = { accent: [242, 169, 59], muted: [166, 156, 141], ok: [108, 203, 139], busy: [234, 210, 92], err: [242, 118, 107] };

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
let apcSeen = false; // the APC has been connected at least once since the start
let trayState = null;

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

const coreConfig = () => ({ pageBinding: settings.pageBinding, keyPort: settings.keyPort ?? "", ...settings.profiles[settings.activeProfile] });

/**
 * The connection status in the terms both views are drawn in.
 * ma: "ok" | "retry" (attempt 0 = still on the first try) | "login". apc: "ok" | "missing" | "lost".
 */
const viewStatus = (status = core.status) => ({
  ma: status.ma === "connected" ? "ok" : status.maProblem === "refused" ? "login" : "retry",
  apc: status.apc ? "ok" : apcSeen ? "lost" : "missing",
  attempt: status.attempt,
  nextRetryMs: RETRY_MS,
  // The views have their own words for a wrong login and an unreachable grandMA2; other problems are told as they are.
  detail: status.maProblem === "other" ? status.maMessage : null,
  host: settings.login.host,
});

/** Everything the window shows. The password itself never leaves this process. */
const windowState = () => ({
  login: { host: settings.login.host, username: settings.login.username, hasPassword: settings.login.password !== "" },
  pageBinding: settings.pageBinding,
  autoStart: settings.autoStart,
  keyPort: settings.keyPort ?? "",
  keyPorts: core.keyPorts(),
  activeProfile: settings.activeProfile,
  profileNames: Object.keys(settings.profiles),
  status: viewStatus(),
  notice,
});

/** Everything the 自訂網頁 shows besides the live APC picture. */
const webState = () => ({
  activeProfile: settings.activeProfile,
  profileNames: Object.keys(settings.profiles),
  profile: settings.profiles[settings.activeProfile],
  pageBinding: settings.pageBinding,
  status: viewStatus(),
  hardkeys: HARDKEYS,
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
  delete: (a) => {
    // Kept as an export file first, so a 配置 deleted by mistake can be imported again.
    keepDeleted(path.join(path.dirname(settingsFile), "deleted"), String(a.name), exportProfile(settings, a.name));
    deleteProfile(settings, a.name);
  },
  setKey: (a) => setKey(settings, a.name, a.area, a.index, a.key),
  setDimLevel: (a) => setDimLevel(settings, a.name, a.level),
  import: (a) => importProfile(settings, a.text),
};

/** A change asked for by the 自訂網頁. Throws with a message for the user when it is not allowed. */
async function act(action) {
  if (action?.action === "retry") return retryNow();
  const run = ACTIONS[action?.action];
  if (!run) throw new Error("不認得的操作");
  const result = run(action);
  log(`配置變更：${action.action}${action.name ? `「${action.name}」` : ""}`);
  await settingsChanged();
  return result;
}

/** 滑鼠操作: a key or fader worked from the 自訂網頁. Changes no setting, so nothing is saved. */
function input(what) {
  if (what?.kind === "press") core.press(what.zone, what.index, what.down === true);
  else if (what?.kind === "slide") core.slide(what.index, what.value);
  else if (what?.kind === "release") core.releaseMouse();
}

const openWeb = () => web && shell.openExternal(web.url);

/** Try grandMA2 again now instead of waiting for the next automatic attempt. */
function retryNow() {
  log("立即重試");
  core.setLogin(settings.login);
}

/** Where the window sits: bottom right of the work area, just above the tray. `height` is the page's own height. */
function windowBounds(height) {
  const area = screen.getPrimaryDisplay().workArea;
  const width = Math.round(WINDOW_WIDTH * WINDOW_ZOOM);
  const tall = Math.min(Math.ceil(height * WINDOW_ZOOM), area.height - WINDOW_GAP * 2);
  return { x: area.x + area.width - width - WINDOW_GAP, y: area.y + area.height - tall - WINDOW_GAP, width, height: tall };
}

function showWindow() {
  if (win) {
    win.show();
    return win.focus();
  }
  win = new BrowserWindow({
    ...windowBounds(700), // until the page reports its own height ("fit")
    frame: false, // the page draws its own title bar
    resizable: false,
    maximizable: false,
    backgroundColor: "#1A1917",
    title: "MA2 APC",
    webPreferences: { preload: path.join(here, "window", "preload.cjs"), zoomFactor: WINDOW_ZOOM },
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

/** The app mark with a dot for the connection state. Drawn here: a tray icon cannot be an SVG. */
function trayIcon(state) {
  const size = 32;
  const pixels = Buffer.alloc(size * size * 4);
  // Premultiplied BGRA.
  const put = (x, y, [red, green, blue], a = 1) => pixels.set([blue * a, green * a, red * a, 255 * a], (y * size + x) * 4);
  const square = (x0, y0, rgb, a, outline) => {
    for (let y = y0; y < y0 + 12; y++) {
      for (let x = x0; x < x0 + 12; x++) {
        const edge = x < x0 + 2 || x >= x0 + 10 || y < y0 + 2 || y >= y0 + 10;
        if (!outline || edge) put(x, y, rgb, a);
      }
    }
  };
  square(2, 2, ICON_RGB.accent, 1);
  square(18, 2, ICON_RGB.accent, 0.35);
  square(2, 18, ICON_RGB.accent, 0.35);
  square(18, 18, ICON_RGB.muted, 1, true);
  // The dot sits on the bottom right corner: solid, or a ring while retrying or waiting for the APC.
  const rgb = { ok: ICON_RGB.ok, err: ICON_RGB.err, busy: ICON_RGB.busy, off: ICON_RGB.muted }[state];
  const ring = state === "busy" || state === "off";
  for (let y = 14; y < size; y++) {
    for (let x = 14; x < size; x++) {
      const d = Math.hypot(x - 23.5, y - 23.5);
      if (d > 8.5) continue;
      if (d <= 7 && !(ring && d < 4)) put(x, y, rgb);
      else put(x, y, [0, 0, 0], 0);
    }
  }
  return nativeImage.createFromBitmap(pixels, { width: size, height: size, scaleFactor: 2 });
}

function showTray(status) {
  const view = viewStatus(status);
  const [state, text] = view.ma === "login" ? ["err", "grandMA2 登入失敗"]
    : view.ma === "retry" ? ["busy", view.attempt ? "grandMA2 重試中" : "grandMA2 連線中"]
    : view.apc === "lost" ? ["err", "APC 已中斷"]
    : view.apc === "missing" ? ["off", "等待 APC 接上"]
    : ["ok", "已連線"];
  tray.setToolTip(`MA2 APC：${text}`);
  if (state !== trayState) tray.setImage(trayIcon(state));
  trayState = state;
}

function onStatus(status) {
  const line = `grandMA2：${status.maMessage ?? STATUS_TEXT[status.ma]}｜APC：${status.apc ? "已連線" : "找不到"}`;
  if (line !== lastStatusLine) log(line);
  lastStatusLine = line;
  if (status.apc) apcSeen = true;
  win?.webContents.send("status", viewStatus(status));
  web?.broadcast();
  if (tray) showTray(status);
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
    onLog: log,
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
  ipcMain.handle("set-key-port", async (_e, name) => {
    settings.keyPort = String(name ?? "");
    log(`控台實體鍵的 MIDI 埠：${settings.keyPort || "自動"}`);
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
  ipcMain.handle("retry", retryNow);
  ipcMain.on("minimize", () => win?.minimize());
  ipcMain.on("hide", () => win?.hide());
  // The window is as tall as its content, which changes with the connection state.
  ipcMain.on("fit", (_e, height) => {
    if (!win || !Number.isFinite(height)) return;
    win.setBounds(windowBounds(height));
  });
  web = await startWeb({
    port: WEB_PORT,
    getState: webState,
    getLive: () => core.snapshot(),
    act,
    input,
    // A page closed with the mouse still down must not leave a key held in grandMA2.
    onLeave: () => core.releaseMouse(),
    exportFile: (name) => ({ filename: `${name}.配置.json`, text: exportProfile(settings, name) }),
  });

  log(`自訂網頁：${web.url}`);

  tray = new Tray(trayIcon("busy"));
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

// The packaged app is named "MA2 APC"; keep the settings folder it has always used.
if (app.isPackaged) app.setPath("userData", path.join(app.getPath("appData"), "ma2-apcmini"));

// A second copy would fight the first one for the APC.
if (app.requestSingleInstanceLock()) start();
else app.quit();
