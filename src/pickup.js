// "追上才接手": a fader controls its target only after its physical position
// has reached the value grandMA2 currently holds, so touching it never makes
// the level jump.

const TOLERANCE = 0.03;

export function createPickup() {
  return { physical: null, picked: false };
}

/** Call when the fader is pointed at a different target (page, segment, Shift). */
export function retarget(state, target) {
  state.picked = state.physical !== null && Math.abs(state.physical - target) <= TOLERANCE;
}

/**
 * The fader moved to `position` (0-1) while grandMA2 holds `target` (0-1).
 * Returns true when the move should be sent on.
 */
export function move(state, position, target) {
  const previous = state.physical;
  state.physical = position;
  if (state.picked) return true;
  const reached = Math.abs(position - target) <= TOLERANCE;
  const crossed = previous !== null && (previous - target) * (position - target) < 0;
  state.picked = reached || crossed;
  return state.picked;
}
