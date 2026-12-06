// Reads values out of grandMA2's command line feedback. The Web Remote has no
// request for the Grand Master level or for the page onPC is on, but it can type
// "List SpecialMaster 2.1" and "ListVar *PAGE" and then fetch what they printed.
// Each remote session has its own feedback, so this never shows on the console.

export const FEEDBACK_COMMANDS = { grandMaster: "List SpecialMaster 2.1", pages: "ListVar *PAGE" };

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
