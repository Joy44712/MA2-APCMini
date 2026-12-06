// Pad animations shown instead of Executor state: a rainbow bar while
// grandMA2 is away, and a rainbow sweep when it connects. Pure functions of time.

export const WAVE_MS = 2800;
const WAVE_LEVEL = 0.75; // full brightness on all 64 pads at once is glaring in a dark booth

/** Hue in degrees to a full-brightness [r, g, b]. */
function hueRgb(hue) {
  const h = ((hue % 360) + 360) % 360 / 60;
  const x = Math.round(255 * (1 - Math.abs((h % 2) - 1)));
  return [[255, x, 0], [x, 255, 0], [0, 255, x], [0, x, 255], [x, 0, 255], [255, 0, x]][Math.floor(h)];
}

const dim = (rgb, level) => rgb.map((v) => Math.round(v * level));

/** Top-row pad at `col` (0-7), `t` ms into waiting: a short bar that keeps running to the right. */
export function chaseRgb(t, col) {
  const head = (t / 160) % 8;
  const behind = (head - col + 8) % 8; // how far this pad trails the head
  const level = behind < 3 ? 1 - behind / 3 : 0;
  return dim(hueRgb(t / 20 + col * 20), level * level);
}

/** Pad in column `col`, `t` ms after connecting: every pad lit, a rainbow sweeping left to right twice. */
export function waveRgb(t, col) {
  const fade = Math.min(1, t / 200, (WAVE_MS - t) / 400);
  return dim(hueRgb(col * 45 - (t / WAVE_MS) * 720), Math.max(0, fade) * WAVE_LEVEL);
}
