// Checks the rules that must not break: which Executor a pad means, and that a
// fader never makes a level jump. Run: node --test scripts/selftest.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { padCell, padNote, buttonExecIndex, faderExecIndex } from "../src/layout.js";
import { createPickup, retarget, move } from "../src/pickup.js";

test("pads map to the Executor at the same place on the grandMA2 page", () => {
  assert.deepEqual(padCell(56), { row: 0, col: 0 }); // top-left pad
  assert.equal(padNote(0, 0), 56);
  assert.equal(buttonExecIndex(0, 0, "left") + 1, 101);
  assert.equal(buttonExecIndex(1, 0, "left") + 1, 116);
  assert.equal(buttonExecIndex(0, 0, "right") + 1, 109);
  assert.equal(buttonExecIndex(5, 6, "right") + 1, 190);
  assert.equal(buttonExecIndex(0, 7, "right"), null); // a page has only 15 columns
  assert.equal(faderExecIndex(7, "left") + 1, 8);
  assert.equal(faderExecIndex(7, "right"), null);
});

test("a fader stays silent until it reaches the level grandMA2 holds", () => {
  const p = createPickup();
  assert.equal(move(p, 0.2, 0.8), false);
  assert.equal(move(p, 0.5, 0.8), false);
  assert.equal(move(p, 0.79, 0.8), true); // caught up
  assert.equal(move(p, 0.3, 0.79), true); // now in control
});

test("a fast move across the level also takes over", () => {
  const p = createPickup();
  move(p, 0.2, 0.5);
  assert.equal(move(p, 0.9, 0.5), true);
});

test("pointing the fader at another Executor makes it wait again", () => {
  const p = createPickup();
  move(p, 0.5, 0.5);
  retarget(p, 1);
  assert.equal(p.picked, false);
  assert.equal(move(p, 0.6, 1), false);
  retarget(p, 0.6);
  assert.equal(p.picked, true); // already at the new level
});
