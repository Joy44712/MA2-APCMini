// Reads values out of grandMA2's command line feedback. The Web Remote has no
// request for the Grand Master level or for the page onPC is on, but it can type
// "List SpecialMaster 2.1" and "ListVar *PAGE" and then fetch what they printed.
// Each remote session has its own feedback, so this never shows on the console.

export const FEEDBACK_COMMANDS = { grandMaster: "List SpecialMaster 2.1", pages: "ListVar *PAGE", midiRemotes: "List Remote 2.*" };

const PATTERNS = {
  // "SpecialMaster 2.1 Grand  100.00%"
  grandMaster: [/SpecialMaster 2\.1\s+\S+\s+(\d+(?:\.\d+)?)%/, (v) => Math.min(1, Number(v) / 100)],
  // "Global : $BUTTONPAGE = 2"
  buttonPage: [/\$BUTTONPAGE = (\d+)/, Number],
  faderPage: [/\$FADERPAGE = (\d+)/, Number],
};

/**
 * `rows` is the data of a commandHistory answer: newest line first, each row an
 * array holding one string. Returns the most recent value of each kind, or null
 * where the feedback does not mention it.
 */
export function parseFeedback(rows) {
  const found = { grandMaster: null, buttonPage: null, faderPage: null };
  for (const row of rows) {
    const text = String(row?.[0] ?? "");
    for (const [key, [pattern, convert]] of Object.entries(PATTERNS)) {
      if (found[key] !== null) continue;
      const match = pattern.exec(text);
      if (match) found[key] = convert(match[1]);
    }
  }
  return found;
}

const plain = (row) => String(row?.[0] ?? "").replace(/#\[\d+m/g, "").trimEnd();

/**
 * The MIDI remotes printed by the newest "List Remote 2.*" in `rows` (same shape as
 * for parseFeedback), or null when the feedback holds no such listing.
 * Each: { id, name, note, channel ("All" or a number as text), type, keycode }.
 */
export function parseRemotes(rows) {
  const lines = rows.map(plain);
  const at = lines.findIndex((text) => /^Executing : List Remote 2\.\*/.test(text));
  if (at < 0) return null;
  const found = [];
  for (let i = at - 1; i >= 0 && !lines[i].startsWith("Executing"); i--) {
    // "RemoteMidi 11 MIDI Input  100   1        Hardkey  Current Page on Master  1         Button 1  AT       "
    const match = /^RemoteMidi\s+(\d+)\s+(.*?)\s+(\d+)\s+(All|\d+)\s+(None|Exec|CMD|Hardkey)\s+(.*)$/.exec(lines[i]);
    if (!match) continue;
    const [, id, name, note, channel, type, rest] = match;
    found.push({ id: Number(id), name, note: Number(note), channel, type, keycode: rest.split(/\s{2,}/)[3] ?? "None" });
  }
  return found;
}

/**
 * grandMA2 does not escape a double quote inside a feedback line, so a commandHistory
 * answer holding one is not valid JSON. This reads the lines out of such an answer
 * anyway: each row ends at a quote followed by "]" and then "," or "]".
 * Returns { responseType, data } like the parsed answer, or null when `text` is not one.
 */
export function looseHistory(text) {
  const at = text.indexOf('"data"');
  if (at < 0 || !text.includes('"commandHistory"')) return null;
  const data = [];
  for (const match of text.slice(at).matchAll(/\[\s*"(.*?)"\s*\](?=\s*[,\]])/gs)) data.push([match[1]]);
  return data.length ? { responseType: "commandHistory", data } : null;
}
