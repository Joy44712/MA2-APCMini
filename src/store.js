// The settings file: grandMA2 login, 頁碼綁定, autostart and every 配置.
import { readFileSync, writeFileSync, renameSync, copyFileSync, mkdirSync, readdirSync, unlinkSync } from "node:fs";
import path from "node:path";

/** Read the settings file. A missing file gives `defaults`; an unreadable one is kept aside as *.bad.json. */
export function loadSettings(file, defaults) {
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch (e) {
    if (e.code === "ENOENT") return { settings: defaults, problem: null };
    throw e;
  }
  try {
    return { settings: { ...defaults, ...JSON.parse(text) }, problem: null };
  } catch {
    const aside = file.replace(/\.json$/, ".bad.json");
    copyFileSync(file, aside);
    return { settings: defaults, problem: `設定檔讀不懂，已改用預設值；原檔另存為 ${aside}` };
  }
}

/** Write the settings file whole, so a crash mid-write cannot leave half a file. */
export function saveSettings(file, settings) {
  mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.tmp`;
  writeFileSync(temp, JSON.stringify(settings, null, 2));
  renameSync(temp, file);
}

const DELETED_KEPT = 10;

/**
 * Keep the export text of a 配置 that is about to be deleted as a file in `dir`, so it can be
 * brought back with 匯入. Only the newest DELETED_KEPT files stay. Returns the file's path.
 */
export function keepDeleted(dir, name, text, now = new Date()) {
  mkdirSync(dir, { recursive: true });
  // The stamp sorts by time and comes first, so the oldest files are the first names.
  const stamp = now.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  const file = path.join(dir, `${stamp} ${name.replace(/[<>:"/\\|?*]/g, "_")}.配置.json`);
  writeFileSync(file, text);
  const old = readdirSync(dir).filter((f) => f.endsWith(".配置.json")).sort().slice(0, -DELETED_KEPT);
  for (const f of old) unlinkSync(path.join(dir, f));
  return file;
}

/** The grandMA2 session id kept from the last run, or 0. */
export function loadSession(file) {
  try {
    const id = JSON.parse(readFileSync(file, "utf8"));
    return Number.isInteger(id) && id > 0 ? id : 0;
  } catch {
    return 0;
  }
}

/** Remember the grandMA2 session id so the next start can pick the same session up. */
export function saveSession(file, id) {
  try {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(id));
  } catch {
    // Not being able to remember only costs a session slot after a crash; never worth stopping for.
  }
}
