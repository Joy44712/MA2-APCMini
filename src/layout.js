// Where each APC control sits and which grandMA2 Executor it maps to.
// Pure functions, no I/O.

export const COLUMNS = 8; // columns the APC shows at once
export const MA_COLUMNS = 15; // columns on one grandMA2 page
export const EXEC_ROWS = 6; // pad rows used for button Executors

export const NOTE_TRACK = 100; // 8 small buttons above the faders
export const NOTE_SIDE = 112; // 8 side keys, top to bottom
export const NOTE_SHIFT = 122;
export const CC_FADER = 48; // faders 1-8
export const CC_MASTER = 56; // fader 9

export const SEGMENTS = ["left", "right"];

/** Pad note (0 = bottom-left) to { row, col } with row 0 at the top. */
export function padCell(note) {
  return { row: 7 - Math.floor(note / COLUMNS), col: note % COLUMNS };
}

/** { row, col } with row 0 at the top back to the pad note. */
export function padNote(row, col) {
  return (7 - row) * COLUMNS + col;
}

/** grandMA2 column (0-14) shown at APC column `col`, or null past the page edge. */
export function maColumn(col, segment) {
  const c = SEGMENTS.indexOf(segment) * COLUMNS + col;
  return c < MA_COLUMNS ? c : null;
}

/** Zero-based index of the button Executor at pad row/col (Executor 101 is index 100). */
export function buttonExecIndex(row, col, segment) {
  const c = maColumn(col, segment);
  return c === null ? null : 100 + row * MA_COLUMNS + c;
}

/** Zero-based index of the fader Executor at APC column `col`. */
export function faderExecIndex(col, segment) {
  return maColumn(col, segment);
}

export function otherSegment(segment) {
  return segment === "left" ? "right" : "left";
}
