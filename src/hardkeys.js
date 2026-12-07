// Console keys of grandMA2 that a MIDI remote can press ("Hardkey" type), as
// grandMA2 3.9.60 names them. Order is the order offered in the 自訂網頁.
// [keycode, label on the key]

export const HARDKEYS = [
  ["AT", "At"], ["ENTER", "Please"], ["CLEAR", "Clear"], ["OOPS", "Oops"], ["FULL", "Full"],
  // The three large keys below the command section, for the selected Executor.
  ["DEF_GO_PLUS", "Go"], ["DEF_GO_MINUS", "Go-"], ["DEF_PAUSE", "Pause"], ["GOP_FAST", ">>>"], ["GOM_FAST", "<<<"],
  ["0", "0"], ["1", "1"], ["2", "2"], ["3", "3"], ["4", "4"], ["5", "5"], ["6", "6"], ["7", "7"], ["8", "8"], ["9", "9"],
  ["DOT", "."], ["PLUS", "+"], ["MINUS", "-"], ["THRU", "Thru"], ["IF", "If"],
  ["HIGH", "Highlt"], ["SOLO", "Solo"], ["NEXT", "Next"], ["PREV", "Prev"], ["UP", "Up"], ["DOWN", "Down"], ["SET", "Set"],
  ["FIXTURE", "Fixture"], ["CHANNEL", "Channel"], ["GROUP", "Group"], ["PRESET", "Preset"], ["SEQU", "Sequ"], ["CUE", "Cue"],
  ["EXECUTOR", "Exec"], ["MACRO", "Macro"], ["PAGE", "Page"], ["EFFECT", "Effect"], ["VIEW", "View"], ["GOTO", "Goto"],
  ["STORE", "Store"], ["UPDATE", "Update"], ["EDIT", "Edit"], ["DELETE", "Delete"], ["COPY", "Copy"], ["MOVE", "Move"],
  ["ASSIGN", "Assign"], ["ALIGN", "Align"], ["TIME", "Time"], ["ESC", "Esc"], ["MA", "MA"],
  ["SELECT", "Select"], ["FIX", "Fix"], ["ON", "On"], ["OFF", "Off"], ["TEMP", "Temp"], ["TOP", "Top"], ["LEARN", "Learn"],
  ["BLIND", "Blind"], ["FREEZE", "Freeze"], ["PREVIEW", "Prvw"], ["BLACKOUT", "B.O."],
];

const KEYCODES = new Set(HARDKEYS.map(([code]) => code));
export const isHardkey = (code) => KEYCODES.has(code);

/** What to write after /keycode=. A bare digit would be read as a position in grandMA2's list, where the digit keys start at 86. */
const keycodeValue = (code) => (/^\d$/.test(code) ? String(86 + Number(code)) : code);

// MIDI remotes in grandMA2 that belong to this program carry this name; all others are left alone.
export const REMOTE_NAME = "APC";

/**
 * The grandMA2 commands that make our MIDI remotes press `wanted` ([[note, keycode], …])
 * for notes arriving on MIDI `channel` ("1" to "16").
 * `existing` is every MIDI remote grandMA2 has (see parseRemotes). Ours are reused in
 * order, switched off when there are too many and added after the last one when there
 * are too few; nothing is deleted, so no remote ever changes its number.
 * No command may hold a double quote: grandMA2's feedback of one is not valid JSON.
 */
export function remoteCommands(existing, wanted, channel) {
  const ours = existing.filter((r) => r.name === REMOTE_NAME);
  let nextId = Math.max(0, ...existing.map((r) => r.id)) + 1;
  const commands = [];
  for (let i = 0; i < Math.max(wanted.length, ours.length); i++) {
    const have = ours[i];
    const id = have?.id ?? nextId++;
    if (!have) commands.push(`Store Remote 2.${id}`, `Assign Remote 2.${id} /name=${REMOTE_NAME}`);
    if (!wanted[i]) {
      if (have.type !== "None") commands.push(`Assign Remote 2.${id} /type=None /keycode=None`);
      continue;
    }
    const [note, keycode] = wanted[i];
    if (have?.type === "Hardkey" && have.note === note && have.channel === channel && have.keycode === keycode) continue;
    commands.push(`Assign Remote 2.${id} /note=${note} /channel=${channel} /type=hardkey`, `Assign Remote 2.${id} /keycode=${keycodeValue(keycode)}`);
  }
  return commands;
}
