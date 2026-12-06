// Checks the rules that must not break: which Executor a pad means, and that a
// fader never makes a level jump. Run: node --test scripts/selftest.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { padCell, padNote, buttonExecIndex, faderExecIndex } from "../src/layout.js";
import { createPickup, retarget, move } from "../src/pickup.js";
import { parseFeedback } from "../src/feedback.js";
import { appearanceRgb } from "../src/color.js";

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

test("the newest feedback line wins, colour codes and unrelated lines are ignored", () => {
  // As grandMA2 3.9.60 really prints them, newest first.
  const rows = [
    ["SpecialMaster 2.1 Grand   62.50%        "],
    ["#[32m                  Name   #[31mValue    #[32mInfo  #[37m"],
    ["Executing : #[32mList#[37m #[32mSpecialMaster#[37m 2.1"],
    ["Global : $CHANNELPAGE = 5"],
    ["Global : $BUTTONPAGE = 2"],
    ["Global : $FADERPAGE = 3"],
    ["SpecialMaster 2.1 Grand  100.00%        "],
    ["Global : $BUTTONPAGE = 9"],
  ];
  assert.deepEqual(parseFeedback(rows), { grandMaster: 0.625, buttonPage: 2, faderPage: 3 });
  assert.deepEqual(parseFeedback([["Logged in as User 'x'"]]), { grandMaster: null, buttonPage: null, faderPage: null });
});

test("Executors without an appearance colour of their own show white", () => {
  assert.deepEqual(appearanceRgb("#3D3D3D"), [255, 255, 255]); // grey border
  assert.deepEqual(appearanceRgb("#FFFF80"), [255, 255, 255]); // grandMA2's stock colour for a Sequence
  assert.deepEqual(appearanceRgb("#FFFF00"), [255, 255, 0]); // a yellow the user picked stays yellow
  assert.deepEqual(appearanceRgb("#7F0000"), [255, 0, 0]); // dark colours are brightened to be visible
});
