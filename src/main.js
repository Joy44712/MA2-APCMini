// Headless start for development: runs the core from login.json and config.json
// in the project folder and prints status changes. The desktop app is src/app.js.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createCore } from "./core.js";
import { loadSession, saveSession } from "./store.js";

const readJson = (name) => JSON.parse(readFileSync(new URL(`../${name}`, import.meta.url)));
const sessionFile = fileURLToPath(new URL("../session.json", import.meta.url));
const TEXT = { connecting: "grandMA2 連線中", connected: "grandMA2 已連線", error: null };

let last = "";
const core = createCore({
  login: readJson("login.json"),
  config: readJson("config.json"),
  session: loadSession(sessionFile),
  onSession: (id) => saveSession(sessionFile, id),
  onStatus: (s) => {
    const line = `${s.maMessage ?? TEXT[s.ma]}｜${s.apc ? "APC 已連線" : "找不到 APC"}`;
    if (line !== last) console.log(`${new Date().toLocaleTimeString()} ${line}`);
    last = line;
  },
});

function shutdown() {
  core.close();
  setTimeout(() => process.exit(0), 200); // let the last messages go out
}
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, shutdown);
