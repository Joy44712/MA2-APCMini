// Pad colours. grandMA2 gives hex strings; the APC takes 0-255 RGB.

export const OFF = [0, 0, 0];

export function hexToRgb(hex) {
  const n = parseInt(hex.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function scale(rgb, level) {
  return rgb.map((v) => Math.round(v * level));
}

/**
 * Colour to show for an Executor's appearance. grandMA2 reports a grey border
 * when no appearance colour is set; those show as white.
 */
export function appearanceRgb(hex) {
  const rgb = hexToRgb(hex);
  const max = Math.max(...rgb);
  const min = Math.min(...rgb);
  if (max - min < 32) return [255, 255, 255];
  // Normalise so dark appearance colours are still visible on the pad.
  return rgb.map((v) => Math.round((v / max) * 255));
}
