// A plain text record of what happened, for working out afterwards why
// something went wrong at a venue. Never holds the password.
import { appendFileSync, statSync, renameSync, mkdirSync } from "node:fs";
import path from "node:path";

const MAX_BYTES = 1_000_000; // then the file is set aside as *.old.txt and a new one started

export function createLog(file) {
  mkdirSync(path.dirname(file), { recursive: true });
  return (text) => {
    try {
      let size = 0;
      try { size = statSync(file).size; } catch {}
      if (size > MAX_BYTES) renameSync(file, file.replace(/\.txt$/, ".old.txt"));
      const now = new Date();
      const stamp = `${now.toLocaleDateString("sv-SE")} ${now.toLocaleTimeString("sv-SE")}`;
      appendFileSync(file, `${stamp} ${text}\n`);
    } catch {
      // A full or locked disk must not stop the lights from working.
    }
  };
}
