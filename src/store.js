// The settings file: grandMA2 login, 頁碼綁定, autostart and every 配置.
import { readFileSync, writeFileSync, renameSync, copyFileSync, mkdirSync } from "node:fs";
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
