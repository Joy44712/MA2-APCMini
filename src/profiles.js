// 配置: named sets of key assignments, colours and brightness. These functions
// change `settings.profiles` / `settings.activeProfile` in place and throw an
// Error with a message for the user when asked to do something not allowed.

import { isHardkey } from "./hardkeys.js";

const EXPORT_FORMAT = "ma2-apcmini-配置";
const NAME_MAX = 40;
const FUNCTION_KEYS = 16;
const SIDE_KEYS = 8;
const MAX_PAGE = 10000; // grandMA2's own limit

const fail = (text) => { throw new Error(text); };

/** A key assignment as stored, or throws. `null` means the key is not used. */
function cleanKey(key) {
  if (key === null || key === undefined) return null;
  if (key.type === "buttonPage" || key.type === "faderPage") {
    if (!Number.isInteger(key.page) || key.page < 1 || key.page > MAX_PAGE) fail(`頁碼必須是 1 到 ${MAX_PAGE} 的整數`);
    return { type: key.type, page: key.page };
  }
  if (key.type === "segment") {
    if (key.segment !== "left" && key.segment !== "right") fail("欄段必須是左段或右段");
    return { type: "segment", segment: key.segment };
  }
  if (key.type === "command") {
    if (typeof key.command !== "string" || typeof key.name !== "string") fail("自訂指令鍵缺少名稱或指令");
    if (!/^#[0-9a-fA-F]{6}$/.test(key.color ?? "")) fail("顏色格式不正確");
    return { type: "command", name: key.name.trim(), command: key.command.trim(), color: key.color.toUpperCase() };
  }
  if (key.type === "hardkey") {
    if (!isHardkey(key.key)) fail("不認得的控台實體鍵");
    if (!/^#[0-9a-fA-F]{6}$/.test(key.color ?? "")) fail("顏色格式不正確");
    return { type: "hardkey", key: key.key, color: key.color.toUpperCase() };
  }
  return fail("不認得的按鍵用途");
}

/** A whole 配置 checked and reduced to the fields that belong in one, or throws. */
export function cleanProfile(profile) {
  if (typeof profile !== "object" || profile === null) fail("檔案內容不是配置");
  const { dimLevel, functionRow, sideKeys } = profile;
  if (typeof dimLevel !== "number" || !(dimLevel >= 0 && dimLevel <= 1)) fail("暗階亮度必須在 0 到 1 之間");
  if (!Array.isArray(functionRow) || functionRow.length !== FUNCTION_KEYS) fail(`功能列必須是 ${FUNCTION_KEYS} 顆`);
  if (!Array.isArray(sideKeys) || sideKeys.length !== SIDE_KEYS) fail(`側鍵必須是 ${SIDE_KEYS} 顆`);
  return { dimLevel, functionRow: functionRow.map(cleanKey), sideKeys: sideKeys.map(cleanKey) };
}

function cleanName(settings, name, except) {
  const clean = String(name ?? "").trim();
  if (!clean) fail("配置名稱不可空白");
  if (clean.length > NAME_MAX) fail(`配置名稱最多 ${NAME_MAX} 個字`);
  if (clean !== except && settings.profiles[clean]) fail(`已經有名為「${clean}」的配置`);
  return clean;
}

const existing = (settings, name) => settings.profiles[name] ?? fail(`找不到配置「${name}」`);

/** A name not yet taken: `base`, or `base 2`, `base 3`… */
function freeName(settings, base) {
  const stem = base.trim().slice(0, NAME_MAX - 4) || "配置";
  if (!settings.profiles[stem]) return stem;
  for (let n = 2; ; n++) if (!settings.profiles[`${stem} ${n}`]) return `${stem} ${n}`;
}

/** New 配置 with the given contents; it becomes the one in use. */
export function addProfile(settings, name, profile) {
  const clean = cleanName(settings, name);
  settings.profiles[clean] = cleanProfile(structuredClone(profile));
  settings.activeProfile = clean;
}

/** New 配置 that starts as a copy of `from`, and becomes the one in use. */
export function copyProfile(settings, from, name) {
  const source = existing(settings, from);
  const clean = cleanName(settings, name);
  settings.profiles[clean] = structuredClone(source);
  settings.activeProfile = clean;
}

export function renameProfile(settings, from, name) {
  existing(settings, from);
  const clean = cleanName(settings, name, from);
  if (clean === from) return;
  // Rebuild so the 配置 keeps its place in the list.
  settings.profiles = Object.fromEntries(
    Object.entries(settings.profiles).map(([key, value]) => [key === from ? clean : key, value]));
  if (settings.activeProfile === from) settings.activeProfile = clean;
}

export function deleteProfile(settings, name) {
  existing(settings, name);
  if (Object.keys(settings.profiles).length === 1) fail("至少要保留一份配置");
  delete settings.profiles[name];
  if (settings.activeProfile === name) settings.activeProfile = Object.keys(settings.profiles)[0];
}

export function selectProfile(settings, name) {
  existing(settings, name);
  settings.activeProfile = name;
}

/** Assign one key. `area` is "functionRow" (index 0-15, top row first) or "sideKeys" (index 0-7, top first). */
export function setKey(settings, name, area, index, key) {
  const profile = existing(settings, name);
  if (area !== "functionRow" && area !== "sideKeys") fail("不認得的按鍵位置");
  if (!Number.isInteger(index) || index < 0 || index >= profile[area].length) fail("不認得的按鍵位置");
  profile[area][index] = cleanKey(key);
}

export function setDimLevel(settings, name, level) {
  const profile = existing(settings, name);
  if (typeof level !== "number" || !(level >= 0 && level <= 1)) fail("暗階亮度必須在 0 到 1 之間");
  profile.dimLevel = level;
}

/** Text of an export file. Holds one 配置 and nothing else: no login, no 頁碼綁定. */
export function exportProfile(settings, name) {
  return JSON.stringify({ format: EXPORT_FORMAT, version: 1, name, profile: existing(settings, name) }, null, 2);
}

/** Add the 配置 in an export file, renamed if the name is taken. Returns the name it got. */
export function importProfile(settings, text) {
  let file;
  try {
    file = JSON.parse(text);
  } catch {
    fail("這不是配置檔：內容不是 JSON");
  }
  if (file?.format !== EXPORT_FORMAT) fail("這不是 MA2 APC 外掛匯出的配置檔");
  if (file.version !== 1) fail("這份配置檔來自較新的版本，無法匯入");
  const profile = cleanProfile(file.profile);
  const name = freeName(settings, String(file.name ?? ""));
  settings.profiles[name] = profile;
  settings.activeProfile = name;
  return name;
}
